#!/usr/bin/env bash
# 建 GitHub Projects 看板（阶段泳道 + 自定义字段）
# 用法：bash setup/04-project.sh jiakxiao/ai-code-guardrails
#
# 需要 gh 已登录，且账号有 project 权限（gh auth refresh -s project）
set -euo pipefail

REPO="${1:-}"
if [ -z "$REPO" ]; then
  echo "用法：bash setup/04-project.sh <owner>/<repo>"
  exit 1
fi

OWNER="${REPO%%/*}"

echo "1) 创建看板"
NUMBER=$(gh project create --owner "$OWNER" --title "AI 交付看板" --format json | grep -o '"number":[0-9]*' | grep -o '[0-9]*')
echo "   ✓ 看板编号：$NUMBER"

echo "2) 添加 Stage 单选字段"
gh project field-create "$NUMBER" --owner "$OWNER" \
  --name "Stage" --data-type SINGLE_SELECT \
  --single-select-options "规格,设计,实现,评审,回归,发布,观察" >/dev/null
echo "   ✓ Stage 字段（7 个阶段）"

echo "3) 添加辅助字段"
gh project field-create "$NUMBER" --owner "$OWNER" --name "写码模型" --data-type SINGLE_SELECT \
  --single-select-options "豆包,DeepSeek,Copilot,人工" >/dev/null || true
gh project field-create "$NUMBER" --owner "$OWNER" --name "门禁状态" --data-type SINGLE_SELECT \
  --single-select-options "绿,黄,红" >/dev/null || true
echo "   ✓ 写码模型 / 门禁状态"

echo "4) 关联仓库"
gh project link "$NUMBER" --owner "$OWNER" --repo "$REPO" >/dev/null 2>&1 || \
  echo "   ⚠️ 自动关联失败，请在看板 Settings 里手动关联仓库"

echo
echo "完成。把这个编号写进仓库变量："
echo "  gh variable set PROJECT_NUMBER --body \"$NUMBER\" --repo $REPO"
echo "  gh variable set PROJECT_OWNER  --body \"$OWNER\" --repo $REPO"
echo
echo "然后到看板界面：把 Stage 设为 Board 视图的分组字段，就是一条泳道看板。"
