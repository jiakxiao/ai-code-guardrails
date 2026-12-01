#!/usr/bin/env node
/**
 * AI 评审层（第 3 层门禁）
 *
 * 和"让你用的模型自己说做完了"相反：这里换一个独立模型，只看 diff 和需求清单，
 * 逐条给出 pass / fail / unverifiable，并且必须引用文件与行号作为证据。
 * 没有证据 = 不算通过，这是防止"敷衍式完成"最关键的一条。
 *
 * 用法：
 *   node scripts/ai-judge.mjs --requirements <json> --diff pr.diff --report gate-report.json --out ai-review.md
 *
 * 环境变量：
 *   AI_JUDGE_API_KEY      必填（OpenAI 兼容接口的 key，DeepSeek 也行）
 *   AI_JUDGE_BASE_URL     默认 https://api.deepseek.com/v1
 *   AI_JUDGE_MODEL        默认 deepseek-chat
 *   AI_JUDGE_API_KEY_2    可选：第二个模型的 key，用于交叉复核
 *   AI_JUDGE_BASE_URL_2   可选
 *   AI_JUDGE_MODEL_2      可选（例如另一个厂商的模型，避免同一个模型自己给自己打掩护）
 */
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const name = argv[i].slice(2);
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
const MAX_DIFF = Number(process.env.AI_JUDGE_MAX_DIFF ?? 90000);

const read = (rel, fallback = '') => {
  const file = path.resolve(ROOT, rel ?? '');
  return rel && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : fallback;
};

const requirements = JSON.parse(read(args.requirements, '') || '{"items":[]}');
const diffRaw = read(args.diff, '');
const gateReport = read(args.report, '') ? JSON.parse(read(args.report)) : null;

const diff = diffRaw.length > MAX_DIFF ? `${diffRaw.slice(0, MAX_DIFF)}\n…（diff 过长已截断，请以仓库为准）` : diffRaw;

const changedFiles = [...diffRaw.matchAll(/^diff --git a\/(.+?) b\//gm)].map((match) => match[1]);
const deletedFiles = [...diffRaw.matchAll(/^deleted file mode .*\n(?:.*\n)*?diff --git a\/(.+?) b\//gm)].map((m) => m[1]);

/* ------------------------------------------------------- 确定性红旗检测 */

const RED_FLAG_RULES = [
  { re: /^\+\s*.*\b(TODO|FIXME|XXX)\b/, level: 'high', why: '留下 TODO 当作已完成' },
  { re: /^\+\s*.*\.(skip|todo)\(|^\+\s*.*\bxit\(|^\+\s*.*@pytest\.mark\.skip/, level: 'high', why: '把测试跳过/注释掉来让门禁变绿' },
  { re: /^\+\s*catch\s*(\([^)]*\))?\s*\{\s*\}/, level: 'high', why: '空 catch 吞掉错误' },
  { re: /^\+\s*except\s.*:\s*pass\b/, level: 'high', why: '静默吞异常' },
  { re: /^\+\s*.*@ts-ignore|^\+\s*.*eslint-disable-next-line|^\+\s*.*# type: ignore/, level: 'medium', why: '用忽略指令绕过检查' },
  { re: /^\+\s*.*not implemented|^\+\s*.*未实现|^\+\s*.*placeholder/i, level: 'high', why: '占位实现冒充功能' },
  { re: /^\+\s*return\s+(null|undefined|\[\]|\{\})\s*;?\s*\/\/.*(stub|临时|暂时)/i, level: 'high', why: '桩代码当作实现' },
  { re: /^\+\s*.*\b(console\.log|print)\(.*(debug|测试)/i, level: 'low', why: '残留调试输出' },
];

function detectRedFlags() {
  const flags = [];
  const lines = diff.split('\n');
  let currentFile = '';
  for (const line of lines) {
    const fileMatch = /^diff --git a\/(.+?) b\//.exec(line);
    if (fileMatch) {
      currentFile = fileMatch[1];
      continue;
    }
    for (const rule of RED_FLAG_RULES) {
      if (rule.re.test(line)) {
        flags.push({ file: currentFile, line: line.trim().slice(0, 160), level: rule.level, why: rule.why });
        break;
      }
    }
  }
  if (deletedFiles.some((file) => /test|spec/i.test(file))) {
    flags.push({ file: deletedFiles.join(', '), line: '', level: 'high', why: '删除了测试文件' });
  }
  const touchedTests = changedFiles.filter((file) => /(^|\/)(test|tests|spec|__tests__)\b|\.(test|spec)\./i.test(file));
  if (requirements.items?.length && !touchedTests.length) {
    flags.push({ file: '(整体)', line: '', level: 'medium', why: '本次改动没有新增或修改任何测试文件' });
  }
  return dedupe(flags);
}

const dedupe = (list) => list.filter((item, index) => list.findIndex((other) => other.file === item.file && other.line === item.line && other.why === item.why) === index);

/* ------------------------------------------------------------ 模型调用 */

const SYSTEM_PROMPT = `你是一名严格、挑剔的资深工程师，负责在合并前审查 AI 生成的代码改动。
你的默认立场是"怀疑"：AI 经常声称已完成，实际只做了表面功夫。

审查规则：
1. 只根据给出的需求清单与 diff 判断，不要臆测仓库里没有出现的内容。
2. 每条需求必须给出 verdict：pass / fail / unverifiable。
   - pass：diff 里有直接证据证明该需求被落实（引用文件路径 + 关键行内容）。
   - fail：未落实、做错、只做了表面处理、破坏了原有行为。
   - unverifiable：diff 中信息不足，无法确认（等同于不通过，需补充证据）。
3. evidence 字段必须具体：写文件名、函数名、测试名或关键代码行；禁止写"代码看起来合理"这类空话。
4. 特别检查：边界条件、错误处理、旧功能是否被改动、测试是否真的覆盖了需求、是否删改测试、是否有占位/桩代码、是否有硬编码或密钥。
5. 不要给鼓励性评价，不要复述需求。

只输出 JSON，不要输出 Markdown 代码块，格式如下：
{
  "overall": "pass" | "fail",
  "items": [{"id": "R1", "verdict": "pass|fail|unverifiable", "evidence": "...", "reason": "..."}],
  "risks": ["..."],
  "shallow_work": ["如果是敷衍式完成，指出具体位置和表现"]
}`;

async function callModel({ baseUrl, apiKey, model, label }) {
  const endpoint = `${baseUrl.replace(/\/$/, '')}/chat/completions`;
  const payload = {
    model,
    temperature: 0,
    max_tokens: 4096,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'user',
        content: [
          `# 需求清单（任务：${requirements.task ?? '未命名'}）`,
          JSON.stringify(requirements.items ?? [], null, 2),
          '',
          '# 确定性检查结果（部分需求已有机器证据）',
          JSON.stringify(gateReport?.items ?? [], null, 2),
          '',
          '# 本次改动 diff',
          '```diff',
          diff,
          '```',
        ].join('\n'),
      },
    ],
  };

  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Number(process.env.AI_JUDGE_TIMEOUT ?? 180) * 1000);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const text = await response.text();
      if (!response.ok) {
        // 429 / 5xx 值得重试，4xx 是配置问题，重试没用
        if (response.status === 429 || response.status >= 500) throw new Error(`${label} HTTP ${response.status}: ${text.slice(0, 300)}`);
        throw new Error(`${label} HTTP ${response.status}（检查 key、base_url、model 是否正确）：${text.slice(0, 300)}`);
      }
      const json = JSON.parse(text);
      const content = json.choices?.[0]?.message?.content ?? '';
      return { label, model, verdict: parseVerdict(content) };
    } catch (error) {
      lastError = error;
      if (String(error.message).includes('HTTP 4')) break;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

function parseVerdict(content) {
  const cleaned = String(content).replace(/^```(?:json)?/m, '').replace(/```$/m, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error('模型返回的不是合法 JSON');
  }
}

/* -------------------------------------------------------------- 主流程 */

const primaryKey = process.env.AI_JUDGE_API_KEY ?? '';
const baseUrl = process.env.AI_JUDGE_BASE_URL ?? 'https://api.deepseek.com/v1';
const model = process.env.AI_JUDGE_MODEL ?? 'deepseek-chat';
const secondKey = process.env.AI_JUDGE_API_KEY_2 ?? '';
const baseUrl2 = process.env.AI_JUDGE_BASE_URL_2 ?? baseUrl;
const model2 = process.env.AI_JUDGE_MODEL_2 ?? '';

const md = [];
const results = [];
let fatal = null;

if (!primaryKey) {
  md.push('## ⚠️ AI 评审层未执行', '', '没有配置 `AI_JUDGE_API_KEY`。这一层是空的，PR 目前只靠确定性证据和人工把关。');
} else {
  try {
    const primary = await callModel({ baseUrl, apiKey: primaryKey, model, label: '主评审' });
    results.push(primary);
    if (secondKey && model2) {
      try {
        results.push(await callModel({ baseUrl: baseUrl2, apiKey: secondKey, model: model2, label: '复核' }));
      } catch (error) {
        md.push(`> 第二模型调用失败（不影响主结论）：${error.message}`);
      }
    }
  } catch (error) {
    fatal = error.message;
  }
}

const redFlags = detectRedFlags();
const requiredItems = (requirements.items ?? []).filter((item) => item.required !== false);

function verdictOf(result, id) {
  return result?.verdict?.items?.find((item) => item.id === id)?.verdict ?? 'unverifiable';
}

let allPass = true;
const rows = requiredItems.map((item) => {
  const id = item.id;
  const perModel = results.map((result) => ({
    label: result.label,
    model: result.model,
    verdict: verdictOf(result, id),
    reason: result.verdict?.items?.find((entry) => entry.id === id)?.evidence ?? '',
  }));
  let final = 'unverifiable';
  if (perModel.length) {
    const verdicts = perModel.map((entry) => entry.verdict);
    final = verdicts.every((value) => value === 'pass') ? 'pass' : verdicts.includes('fail') ? 'fail' : verdicts.includes('unverifiable') && verdicts.every((v) => v === 'unverifiable') ? 'unverifiable' : 'split';
  }
  if (final !== 'pass') allPass = false;
  return { id, statement: item.statement, perModel, final, verifyType: item.verify?.type };
});

const highFlags = redFlags.filter((flag) => flag.level === 'high');
if (highFlags.length) allPass = false;

const noModel = results.length === 0;
const overall = noModel ? 'skipped' : fatal ? 'error' : allPass ? 'pass' : 'fail';
const ICON = { pass: '✅', error: '⚠️', skipped: '⚠️ 未执行', fail: '❌' };

md.unshift(
  `## ${ICON[overall]} AI 评审 · ${requirements.task ?? '未命名任务'}`,
  '',
  results.length
    ? `评审模型：${results.map((result) => `${result.label}=${result.model}`).join('，')}${results.length > 1 ? '（交叉复核：两者结论不一致按不通过处理）' : ''}`
    : '评审模型：未调用',
  '',
  results.length
    ? ['| 编号 | 要求 | ' + results.map((r) => r.label).join(' | ') + ' | 结论 |', '| --- | --- | ' + results.map(() => '---').join(' | ') + ' | --- |',
      ...rows.map((row) => `| ${row.id} | ${String(row.statement ?? '').replace(/\|/g, '\\|')} | ${row.perModel.map((entry) => `${entry.verdict}${entry.reason ? `：${String(entry.reason).replace(/\|/g, '\\|').replace(/\n/g, ' ').slice(0, 220)}` : ''}`).join(' | ')} | ${row.final} |`)].join('\n')
    : '',
);

if (redFlags.length) {
  md.push('', '### 敷衍迹象（自动检测）', '', '| 级别 | 文件 | 表现 |', '| --- | --- | --- |',
    ...redFlags.slice(0, 30).map((flag) => `| ${flag.level} | \`${flag.file}\` | ${flag.why}${flag.line ? `：\`${flag.line.replace(/\|/g, '\\|')}\`` : ''} |`));
}

const risks = results.flatMap((result) => (result.verdict?.risks ?? []).map((risk) => `[${result.label}] ${risk}`));
if (risks.length) md.push('', '### 风险点', '', ...risks.slice(0, 20).map((risk) => `- ${risk}`));

const shallow = results.flatMap((result) => (result.verdict?.shallow_work ?? []).map((item) => `[${result.label}] ${item}`));
if (shallow.length) md.push('', '### 疑似敷衍', '', ...shallow.slice(0, 20).map((item) => `- ${item}`));

if (fatal) md.push('', `> AI 评审调用失败：${fatal}`);

md.push(
  '',
  {
    pass: '> AI 评审通过。仍需人工确认关键业务判断，再合并。',
    skipped: '> 这一层没有运行（缺 `AI_JUDGE_API_KEY`），PR 目前只靠确定性证据与人工把关。',
    error: '> 评审接口调用失败，按"未能验证"处理，暂不放行。可在 Actions 里 Re-run 重试；若持续失败，检查 key / base_url / model。',
    fail: '> **AI 评审未通过**：每条未通过的项都要在代码或测试中补上可核验的证据；只改清单、删测试、加 TODO 不算完成。',
  }[overall],
);

const text = md.join('\n').replace(/\n{3,}/g, '\n\n');
if (args.out) fs.writeFileSync(path.resolve(ROOT, args.out), `${text}\n`);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
console.log(text);

process.exit(overall === 'pass' || overall === 'skipped' ? 0 : 1);
