#!/usr/bin/env node
/**
 * 需求清单核验器（第 2 层门禁）
 *
 * 作用：把"这次改动到底有没有按清单落实"变成可以机器判定的证据。
 * 每条需求都必须绑定一种可验证方式，验证不通过就让 PR 变红。
 *
 * 用法：
 *   node scripts/verify-requirements.mjs \
 *     --requirements guardrails/requirements/current.json \
 *     --changed changed-files.txt \
 *     --out gate-report.json --md gate-report.md --strict
 *
 * 退出码：0 = 全部必需项通过；1 = 有用例失败；2 = 清单缺失/格式错误
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/* ------------------------------------------------------------------ 参数 */

function parseArgs(argv) {
  const out = { strict: false };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith('--')) continue;
    const name = key.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) out[name] = true;
    else {
      out[name] = next;
      i++;
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const ROOT = process.cwd();
const reqPath = path.resolve(ROOT, args.requirements ?? 'guardrails/requirements/current.json');
const strict = args.strict !== false;
const mdPath = args.md ? path.resolve(ROOT, args.md) : null;
const outPath = args.out ? path.resolve(ROOT, args.out) : null;

/* -------------------------------------------------------------- 工具函数 */

const MAX_EVIDENCE = 1800;

function clip(text, limit = MAX_EVIDENCE) {
  const value = String(text ?? '').trim();
  return value.length > limit ? `${value.slice(0, limit)}\n…（已截断）` : value;
}

function readChangedFiles() {
  let list = [];
  if (args.changed && fs.existsSync(path.resolve(ROOT, args.changed))) {
    list = fs
      .readFileSync(path.resolve(ROOT, args.changed), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  } else {
    list = String(process.env.CHANGED_FILES ?? '')
      .split(/[\n,]/)
      .map((line) => line.trim())
      .filter(Boolean);
  }
  // 需求清单本身是"考卷"，不是"答案"：
  // 否则一条 "不许出现 TODO" 的规则会因为把 pattern 写在自己身上而永远判红。
  return list.filter((file) => !file.replace(/^\.\//, '').startsWith('guardrails/'));
}

function walk(dir, acc = [], depth = 0) {
  if (depth > 6) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.next') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc, depth + 1);
    else acc.push(full);
  }
  return acc;
}

function looksBinary(buffer) {
  return buffer.includes(0);
}

/* ------------------------------------------------------------ 各验证方式 */

function verifyCommand(spec) {
  const command = spec.command;
  if (!command) return { status: 'fail', evidence: '配置错误：command 类型缺少 command 字段' };
  const timeout = Number(spec.timeout ?? 300) * 1000;

  if (Array.isArray(command)) {
    const [bin, ...rest] = command;
    const result = spawnSync(bin, rest, {
      cwd: ROOT,
      encoding: 'utf8',
      timeout,
      env: process.env,
    });
    return {
      status: result.status === 0 ? 'pass' : 'fail',
      evidence: clip(`$ ${command.join(' ')}\n${result.stdout ?? ''}${result.stderr ?? ''}`),
    };
  }

  // 字符串命令按 shell 执行：允许管道与 &&，但要求清单由人工/AI 明确写出
  const result = spawnSync(String(command), {
    cwd: ROOT,
    encoding: 'utf8',
    timeout,
    shell: true, // nosemgrep
    env: process.env,
  });
  return {
    status: result.status === 0 ? 'pass' : 'fail',
    evidence: clip(`$ ${command}\n${result.stdout ?? ''}${result.stderr ?? ''}`),
  };
}

function verifyGrep(spec) {
  const pattern = String(spec.pattern ?? '');
  if (!pattern) return { status: 'fail', evidence: '配置错误：grep 类型缺少 pattern 字段' };
  const flags = String(spec.flags ?? 'm');
  let regex;
  try {
    regex = new RegExp(pattern, flags);
  } catch (error) {
    return { status: 'fail', evidence: `正则无效：${error.message}` };
  }

  const expect = String(spec.expect ?? 'absent');
  const files =
    spec.scope === 'repo' || spec.scope === 'all'
      ? walk(ROOT)
      : readChangedFiles().map((file) => path.resolve(ROOT, file));

  const hits = [];
  for (const file of files) {
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
    const buffer = fs.readFileSync(file);
    if (looksBinary(buffer)) continue;
    const lines = buffer.toString('utf8').split('\n');
    lines.forEach((line, index) => {
      if (regex.test(line)) hits.push(`${path.relative(ROOT, file)}:${index + 1}: ${line.trim()}`);
    });
  }

  const matched = hits.length > 0;
  const ok = expect === 'present' ? matched : !matched;
  return {
    status: ok ? 'pass' : 'fail',
    evidence: clip(
      matched ? hits.slice(0, 20).join('\n') : `未匹配到 /${pattern}/（期望：${expect === 'present' ? '出现' : '不出现'}）`,
    ),
  };
}

function verifyFileContains(spec) {
  const target = path.resolve(ROOT, spec.path ?? '');
  if (!spec.path) return { status: 'fail', evidence: '配置错误：缺少 path 字段' };
  if (!fs.existsSync(target)) return { status: 'fail', evidence: `文件不存在：${spec.path}` };
  const text = fs.readFileSync(target, 'utf8');
  if (!spec.pattern) {
    return text.trim().length > 0
      ? { status: 'pass', evidence: `${spec.path} 非空（${text.length} 字符）` }
      : { status: 'fail', evidence: `${spec.path} 为空` };
  }
  let ok;
  try {
    ok = spec.pattern.startsWith('/')
      ? new RegExp(spec.pattern.slice(1, spec.pattern.lastIndexOf('/')), spec.pattern.slice(spec.pattern.lastIndexOf('/') + 1)).test(text)
      : text.includes(spec.pattern);
  } catch {
    ok = text.includes(spec.pattern);
  }
  return {
    status: ok ? 'pass' : 'fail',
    evidence: ok ? `${spec.path} 命中「${spec.pattern}」` : `${spec.path} 未命中「${spec.pattern}」`,
  };
}

function verifyHuman(spec, id) {
  const body = String(process.env.PR_BODY ?? '');
  const labels = String(process.env.PR_LABELS ?? '');
  const checked = new RegExp(`-\\s*\\[x\\]\\s*${id}\\b`, 'i').test(body);
  const labelled = labels.split(',').map((item) => item.trim()).includes(`verified:${id}`);
  return {
    status: checked || labelled ? 'pass' : 'fail',
    evidence:
      checked || labelled
        ? `人工确认已记录（${spec.note ?? 'PR 勾选或 verified 标签'}）`
        : `等待人工确认：请在 PR 描述里勾选 "- [x] ${id}"，或由维护者添加 verified:${id} 标签`,
  };
}

function verifyItem(item) {
  const spec = item.verify ?? {};
  switch (spec.type) {
    case 'command':
    case 'test':
      return verifyCommand(spec);
    case 'grep':
      return verifyGrep(spec);
    case 'file_contains':
      return verifyFileContains(spec);
    case 'human':
      return verifyHuman(spec, item.id);
    case 'llm':
      return {
        status: 'pending',
        evidence: '交由 ai-review 层由独立模型对照 diff 判定（证据必须引用文件与行号）',
      };
    default:
      return { status: 'fail', evidence: `未知验证类型：${spec.type ?? '(空)'}` };
  }
}

/* ------------------------------------------------------------------ 主流程 */

if (!fs.existsSync(reqPath)) {
  const message = `未找到需求清单：${path.relative(ROOT, reqPath)}`;
  console.error(message);
  const md = [
    '## ❌ 需求清单核验未执行',
    '',
    `${message}`,
    '',
    'AI 生成的每个改动都必须带一份清单（`guardrails/requirements/*.json`），',
    '并在 PR 描述里写一行 `REQ-FILE: guardrails/requirements/<任务>.json`。',
    '没有清单不能合并，这条规则存在的意义就是防止"看起来做完了"。',
  ].join('\n');
  if (mdPath) fs.writeFileSync(mdPath, md);
  if (outPath) fs.writeFileSync(outPath, JSON.stringify({ ok: false, error: message }, null, 2));
  if (strict) process.exit(2);
  process.exit(0);
}

let spec;
try {
  spec = JSON.parse(fs.readFileSync(reqPath, 'utf8'));
} catch (error) {
  console.error(`需求清单不是合法 JSON：${error.message}`);
  process.exit(2);
}

const items = Array.isArray(spec.items) ? spec.items : [];
const results = items.map((item, index) => {
  const id = item.id ?? `R${index + 1}`;
  const result = verifyItem({ ...item, id });
  return {
    id,
    statement: item.statement ?? '(未填写要求)',
    required: item.required !== false,
    verifyType: item.verify?.type ?? 'unknown',
    status: result.status,
    evidence: result.evidence,
  };
});

const requiredFail = results.filter((row) => row.required && row.status === 'fail');
const pending = results.filter((row) => row.status === 'pending');
const passed = results.filter((row) => row.status === 'pass');
const ok = requiredFail.length === 0;

const report = {
  task: spec.task ?? path.basename(reqPath, '.json'),
  model: spec.model ?? '(未标注)',
  generatedAt: new Date().toISOString(),
  requirementsFile: path.relative(ROOT, reqPath),
  ok,
  summary: {
    total: results.length,
    pass: passed.length,
    fail: results.filter((row) => row.status === 'fail').length,
    pendingLlm: pending.length,
  },
  items: results,
};

const ICON = { pass: '✅', fail: '❌', pending: '🤖' };
const md = [
  `## ${ok ? '✅' : '❌'} 需求清单核验 · ${report.task}`,
  '',
  `- 清单文件：\`${report.requirementsFile}\``,
  `- 生成方：${report.model}`,
  `- 结果：通过 ${passed.length} / 失败 ${results.filter((r) => r.status === 'fail').length} / 待 AI 复核 ${pending.length}`,
  '',
  '| 编号 | 要求 | 验证方式 | 结果 | 证据 |',
  '| --- | --- | --- | --- | --- |',
  ...results.map(
    (row) =>
      `| ${row.id} | ${String(row.statement).replace(/\|/g, '\\|')} | ${row.verifyType} | ${ICON[row.status] ?? row.status} | ${String(
        row.evidence ?? '',
      )
        .replace(/\|/g, '\\|')
        .replace(/\n/g, '<br>')
        .slice(0, 900)} |`,
  ),
  '',
  ok
    ? '> 确定性证据全部通过。仍需等待 AI 评审层与人工确认，才能进入下一阶段。'
    : '> **门禁未通过**：请补齐失败项的证据或修复实现，重新提交。修改清单文件本身需要 `policy-approved` 标签。',
].join('\n');

if (mdPath) fs.writeFileSync(mdPath, md);
if (outPath) fs.writeFileSync(outPath, JSON.stringify(report, null, 2));

if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
}

console.log(md);
process.exit(ok ? 0 : 1);
