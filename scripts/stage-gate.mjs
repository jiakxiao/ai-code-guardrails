#!/usr/bin/env node
/**
 * 阶段门禁（第 4 层门禁）
 *
 * 把"需求→设计→实现→自测→评审→回归→发布"拆成带标签的阶段，
 * 每个阶段都有必须先满足的条件；条件不满足就不能往下一阶段走。
 * 这就是 Otta/Pulse 那类"交付管控"真正在管的东西，只不过这里用仓库文件实现，不依赖第三方。
 *
 * 用法：
 *   node scripts/stage-gate.mjs --stages guardrails/stages.json --report gate-report.json
 *
 * 环境变量：PR_NUMBER / GITHUB_REPOSITORY / GITHUB_TOKEN / PR_LABELS / CHANGED_FILES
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
const stagesFile = path.resolve(ROOT, args.stages ?? 'guardrails/stages.json');

const labels = String(process.env.PR_LABELS ?? '')
  .split(',')
  .map((label) => label.trim())
  .filter(Boolean);

const changedFiles = String(process.env.CHANGED_FILES ?? '')
  .split(/[\n,]/)
  .map((file) => file.trim())
  .filter(Boolean);

function readJson(rel) {
  const file = path.resolve(ROOT, rel ?? '');
  if (!rel || !fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

const config = readJson(args.stages ?? 'guardrails/stages.json') ?? { stages: [] };
const gateReport = readJson(args.report ?? 'gate-report.json');

const repo = process.env.GITHUB_REPOSITORY ?? '';
const prNumber = process.env.PR_NUMBER ?? '';
const token = process.env.GITHUB_TOKEN ?? '';

async function api(urlPath) {
  if (!token || !repo) return null;
  const response = await fetch(`https://api.github.com/repos/${repo}${urlPath}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
  });
  if (!response.ok) return null;
  return response.json();
}

async function humanApprovals() {
  if (!prNumber) return null;
  const reviews = await api(`/pulls/${prNumber}/reviews`);
  if (!Array.isArray(reviews)) return null;
  const approvals = reviews.filter((review) => review.state === 'APPROVED' && !String(review.user?.login ?? '').endsWith('[bot]'));
  return approvals.length;
}

const CHECKS = {
  'requirements-file': () => {
    if (!gateReport) return { ok: false, evidence: '缺少 gate-report.json（清单核验未运行）' };
    return { ok: gateReport.ok === true, evidence: `清单 ${gateReport.requirementsFile ?? ''}：${gateReport.ok ? '全部通过' : '存在失败项'}` };
  },
  'tests-touched': () => {
    const touched = changedFiles.filter((file) => /(^|\/)(test|tests|spec|__tests__)\b|\.(test|spec)\./i.test(file));
    return { ok: touched.length > 0, evidence: touched.length ? touched.slice(0, 6).join(', ') : '本次 diff 没有触及任何测试文件' };
  },
  'docs-touched': () => {
    const touched = changedFiles.filter((file) => /^(docs\/|README|CHANGELOG)/i.test(file));
    return { ok: touched.length > 0, evidence: touched.length ? touched.slice(0, 6).join(', ') : '没有更新文档/变更日志' };
  },
  'changelog-entry': () => {
    const file = path.resolve(ROOT, 'CHANGELOG.md');
    return fs.existsSync(file) && fs.readFileSync(file, 'utf8').trim().length > 40
      ? { ok: true, evidence: 'CHANGELOG.md 有内容' }
      : { ok: false, evidence: 'CHANGELOG.md 缺失或为空' };
  },
  'human-approval': async () => {
    const count = await humanApprovals();
    if (count === null) return { ok: false, evidence: '无法读取评审状态（缺 token 或 PR 编号）' };
    return { ok: count > 0, evidence: `人工批准数：${count}` };
  },
  'policy-approved': () => {
    const has = labels.includes('policy-approved');
    return { ok: has, evidence: has ? '维护者已确认清单/流程改动' : '改动涉及清单或工作流，需要维护者加 policy-approved 标签' };
  },
};

const stages = config.stages ?? [];
if (!stages.length) {
  console.log('没有配置阶段定义，跳过阶段门禁。');
  process.exit(0);
}

const active = stages.filter((stage) => labels.includes(stage.label));
const lines = ['## 阶段门禁', ''];

if (active.length === 0) {
  lines.push(`❌ 没有为这个 PR 指定阶段标签。可用的标签：${stages.map((stage) => `\`${stage.label}\``).join('、')}`);
  lines.push('', '> 阶段标签是"这件事现在走到哪一步"的唯一声明，缺了它就没法判断该验证什么。');
  const text = lines.join('\n');
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
  console.log(text);
  process.exit(1);
}

if (active.length > 1) {
  lines.push(`❌ 同时存在多个阶段标签：${active.map((stage) => stage.label).join('、')}。一个 PR 只能处于一个阶段。`);
  console.log(lines.join('\n'));
  process.exit(1);
}

const stage = active[0];
const index = stages.findIndex((entry) => entry.label === stage.label);
lines.push(`当前阶段：**${stage.name ?? stage.id}**（第 ${index + 1}/${stages.length} 步）`, '');

const blocking = [];
lines.push('| 条件 | 结果 | 证据 |', '| --- | --- | --- |');
for (const requirement of stage.requires ?? []) {
  const check = CHECKS[requirement];
  if (!check) {
    lines.push(`| ${requirement} | ⚠️ 未知条件 | 检查 stages.json 拼写 |`);
    continue;
  }
  const result = await check();
  if (!result.ok) blocking.push(`${requirement}：${result.evidence}`);
  lines.push(`| ${requirement} | ${result.ok ? '✅' : '❌'} | ${String(result.evidence).replace(/\|/g, '\\|')} |`);
}

const nextStage = stages[index + 1];
lines.push('');
if (blocking.length) {
  lines.push('### 未满足，不能进入下一阶段', '', ...blocking.map((item) => `- ${item}`));
} else {
  lines.push(`✅ 本阶段条件已满足。${nextStage ? `下一步：满足条件后添加标签 \`${nextStage.label}\`（${nextStage.name ?? nextStage.id}）。` : '这是最后一个阶段，可以发布。'}`);
}

const text = lines.join('\n');
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
console.log(text);
process.exit(blocking.length ? 1 : 0);
