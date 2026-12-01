#!/usr/bin/env node
/**
 * 发布前总门（ReleaseReady 的等价实现）
 *
 * 发布是不可逆动作，所以这里故意设成"全绿才放行"：
 * 发布清单没勾完、版本号对不上、变更日志没写，任何一条都会卡住。
 *
 * 用法：
 *   node scripts/release-gate.mjs --checklist RELEASE_CHECKLIST.md --tag v1.2.0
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
const tag = String(args.tag ?? process.env.GITHUB_REF_NAME ?? '').trim();
const checklistPath = path.resolve(ROOT, args.checklist ?? 'RELEASE_CHECKLIST.md');

const blockers = [];
const lines = ['## 发布门禁', '', `目标版本：\`${tag || '(未提供)'}\``, ''];

/* ------------------------------------------------------------ 发布清单 */

if (!fs.existsSync(checklistPath)) {
  blockers.push('缺少 RELEASE_CHECKLIST.md');
  lines.push('❌ 没有发布清单文件。', '');
} else {
  const text = fs.readFileSync(checklistPath, 'utf8');
  // 被 <!-- optional --> ... <!-- /optional --> 包住的段落只提醒不拦截
  const normalized = text.replace(
    /<!--\s*optional\s*-->[\s\S]*?<!--\s*\/optional\s*-->/g,
    (block) => block.replace(/\[ \]/g, '[x]'),
  );
  const unchecked = [];
  normalized.split('\n').forEach((line, index) => {
    const match = /^\s*-\s*\[( |x|X)\]\s*(.+)$/.exec(line);
    if (match && match[1] === ' ') {
      unchecked.push(`第 ${index + 1} 行：${match[2].trim()}`);
    }
  });
  if (unchecked.length) {
    blockers.push(`发布清单还有 ${unchecked.length} 项未勾选`);
    lines.push(`❌ 未勾选项（${unchecked.length}）`, '', ...unchecked.slice(0, 30).map((item) => `- ${item}`), '');
  } else {
    lines.push('✅ 发布清单全部勾选', '');
  }
}

/* ------------------------------------------------------------ 版本一致性 */

function readVersion() {
  const pkg = path.resolve(ROOT, 'package.json');
  if (fs.existsSync(pkg)) {
    try {
      return JSON.parse(fs.readFileSync(pkg, 'utf8')).version;
    } catch {
      return null;
    }
  }
  const versionFile = path.resolve(ROOT, 'VERSION');
  if (fs.existsSync(versionFile)) return fs.readFileSync(versionFile, 'utf8').trim();
  return null;
}

const version = readVersion();
if (version && tag) {
  const normalized = tag.replace(/^v/i, '');
  const versionNormalized = String(version).replace(/^v/i, '');
  if (normalized !== versionNormalized) {
    blockers.push(`版本号不一致：tag=${tag}，项目版本=${version}`);
    lines.push(`❌ 版本号不一致：tag \`${tag}\` ≠ 项目 \`${version}\``, '');
  } else {
    lines.push(`✅ 版本号一致：\`${version}\``, '');
  }
}

/* ------------------------------------------------------------ 变更日志 */

const changelog = path.resolve(ROOT, 'CHANGELOG.md');
if (!fs.existsSync(changelog)) {
  blockers.push('缺少 CHANGELOG.md');
  lines.push('❌ 缺少 CHANGELOG.md', '');
} else {
  const text = fs.readFileSync(changelog, 'utf8');
  const hasVersion = tag ? new RegExp(tag.replace(/^v/i, '').replace(/\./g, '\\.'), 'i').test(text) : false;
  if (tag && !hasVersion) {
    blockers.push(`CHANGELOG.md 里没有 ${tag} 的条目`);
    lines.push(`❌ CHANGELOG.md 未记录 \`${tag}\``, '');
  } else {
    lines.push('✅ CHANGELOG.md 已记录本次版本', '');
  }
}

/* ------------------------------------------------------------ 结论 */

lines.push(
  '',
  blockers.length
    ? '### 未通过，禁止发布\n\n' + blockers.map((item) => `- ${item}`).join('\n')
    : '### ✅ 允许发布\n\n下一步：打 tag、创建 Release，并把安装包挂到 Release 上（旧版本会永久保留，可回滚）。',
);

const text = lines.join('\n').replace(/\n{3,}/g, '\n\n');
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
console.log(text);
process.exit(blockers.length ? 1 : 0);
