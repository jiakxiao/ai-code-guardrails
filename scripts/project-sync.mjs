#!/usr/bin/env node
/**
 * Projects 看板同步（把阶段标签同步成看板上的 Stage 字段）
 *
 * 需要：PROJECT_OWNER、PROJECT_NUMBER、PROJECT_STAGE_FIELD（字段名，默认 "Stage"）
 * 缺任何一个都会安全退出，不影响其他门禁。
 *
 * 用法：node scripts/project-sync.mjs --stage "回归测试"
 */
import { spawnSync } from 'node:child_process';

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
const owner = process.env.PROJECT_OWNER ?? '';
const number = process.env.PROJECT_NUMBER ?? '';
const fieldName = process.env.PROJECT_STAGE_FIELD ?? 'Stage';
const repo = process.env.GITHUB_REPOSITORY ?? '';
const itemNumber = process.env.PR_NUMBER ?? process.env.ISSUE_NUMBER ?? '';
const stage = String(args.stage ?? process.env.STAGE_NAME ?? '').trim();

if (!owner || !number || !repo || !itemNumber || !stage) {
  console.log('跳过 Projects 同步：缺少 PROJECT_OWNER / PROJECT_NUMBER / PR_NUMBER / stage。');
  process.exit(0);
}

function gh(query, variables = {}) {
  const body = JSON.stringify({ query, variables });
  const result = spawnSync('gh', ['api', 'graphql', '--input', '-'], { input: body, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || 'gh api graphql 失败');
  return JSON.parse(result.stdout);
}

try {
  const projectQuery = `query($owner: String!, $number: Int!) {
    user(login: $owner) {
      projectV2(number: $number) {
        id
        fields(first: 50) {
          nodes {
            ... on ProjectV2SingleSelectField { id name options { id name } }
          }
        }
      }
    }
  }`;

  const data = gh(projectQuery, { owner, number: Number(number) });
  const project = data?.data?.user?.projectV2;
  if (!project) throw new Error(`找不到 Projects 编号 ${number}`);

  const field = (project.fields?.nodes ?? []).find((node) => node?.name === fieldName);
  if (!field) throw new Error(`项目里没有名为 ${fieldName} 的单选字段`);
  const option = (field.options ?? []).find((entry) => entry.name === stage);
  if (!option) throw new Error(`字段 ${fieldName} 里没有选项 ${stage}`);

  const nodeId = spawnSync('gh', ['api', `repos/${repo}/issues/${itemNumber}`, '--jq', '.node_id'], { encoding: 'utf8' }).stdout.trim();
  if (!nodeId) throw new Error('取不到条目 node_id');

  const addMutation = `mutation($project: ID!, $content: ID!) {
    addProjectV2ItemById(input: { projectId: $project, contentId: $content }) { item { id } }
  }`;
  const added = gh(addMutation, { project: project.id, content: nodeId });
  const itemId = added?.data?.addProjectV2ItemById?.item?.id;
  if (!itemId) throw new Error('加入项目失败');

  const updateMutation = `mutation($project: ID!, $item: ID!, $field: ID!, $option: String!) {
    updateProjectV2ItemFieldValue(input: {
      projectId: $project, itemId: $item, fieldId: $field,
      value: { singleSelectOptionId: $option }
    }) { projectV2Item { id } }
  }`;
  gh(updateMutation, { project: project.id, item: itemId, field: field.id, option: option.id });
  console.log(`已把 #${itemNumber} 的 ${fieldName} 设为「${stage}」`);
} catch (error) {
  console.log(`::warning::Projects 同步跳过：${error.message}`);
  process.exit(0);
}
