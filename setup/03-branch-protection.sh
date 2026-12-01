#!/usr/bin/env bash
# 分支保护：main 只能走 PR，且必须通过 gate-verdict 才能合并
# 用法：bash setup/03-branch-protection.sh jiakxiao/ai-code-guardrails [分支名，默认 main]
#
# 说明：单人开发时 GitHub 不允许自己批准自己的 PR，
# 所以这里 required_approving_review_count 设为 0，
# 人工闸门改由 "policy-approved 标签 + 发布清单勾选 + 手写 AI 自检表" 承担。
set -euo pipefail

REPO="${1:-}"
BRANCH="${2:-main}"
if [ -z "$REPO" ]; then
  echo "用法：bash setup/03-branch-protection.sh <owner>/<repo> [branch]"
  exit 1
fi

check_context() {
  # 检查项名称必须与 Actions 里的 job name 一致
  gh api "repos/$REPO/commits/$BRANCH/check-runs" --paginate 2>/dev/null \
    | grep -o '"name": *"[^"]*"' | sort -u || true
}

echo "正在设置 $REPO 的 $BRANCH 分支保护……"
gh api -X PUT "repos/$REPO/branches/$BRANCH/protection" \
  -H "Accept: application/vnd.github+json" \
  --input - <<'JSON'
{
  "required_status_checks": {
    "strict": true,
    "contexts": ["gate-verdict"]
  },
  "enforce_admins": false,
  "required_pull_request_reviews": null,
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false,
  "required_conversation_resolution": true
}
JSON

echo "✓ 已要求：必须通过 gate-verdict 检查 + 所有评审对话已解决"
echo
echo "提示：如果 GitHub 提示找不到 gate-verdict 这个检查项，说明还没有 PR 跑过工作流。"
echo "      先随便提一个 PR 让它跑一次，再执行本脚本；或在网页 Settings → Branches 里从下拉框选。"
echo
echo "当前可用的检查项："
check_context
