#!/usr/bin/env bash
# 配置 AI 评审要用的密钥与变量
# 用法：bash setup/02-secrets.sh jiakxiao/ai-code-guardrails
#
# 只需要一个 key 就能启动：DeepSeek 的 API key。
# 第二个模型（可选）能显著降低"裁判也幻觉"的概率，建议有的话一定配上。
set -euo pipefail

REPO="${1:-}"
if [ -z "$REPO" ]; then
  echo "用法：bash setup/02-secrets.sh <owner>/<repo>"
  exit 1
fi

echo "1) 主评审模型"
read -r -p "   API Key（回车跳过）: " key1
if [ -n "$key1" ]; then
  printf '%s' "$key1" | gh secret set AI_JUDGE_API_KEY --repo "$REPO"
  echo "   ✓ AI_JUDGE_API_KEY 已设置"
fi

read -r -p "   接口地址（回车用 DeepSeek 默认 https://api.deepseek.com/v1）: " base1
if [ -n "$base1" ]; then gh variable set AI_JUDGE_BASE_URL --body "$base1" --repo "$REPO"; fi

read -r -p "   模型名（回车用 deepseek-chat）: " model1
if [ -n "$model1" ]; then gh variable set AI_JUDGE_MODEL --body "$model1" --repo "$REPO"; fi

echo
echo "2) 第二个评审模型（强烈建议，用来交叉复核，避免同一个模型自己给自己放水）"
read -r -p "   API Key（回车跳过）: " key2
if [ -n "$key2" ]; then
  printf '%s' "$key2" | gh secret set AI_JUDGE_API_KEY_2 --repo "$REPO"
  read -r -p "   接口地址（例如 https://api.openai.com/v1）: " base2
  read -r -p "   模型名（例如 gpt-4o-mini）: " model2
  gh variable set AI_JUDGE_BASE_URL_2 --body "$base2" --repo "$REPO"
  gh variable set AI_JUDGE_MODEL_2 --body "$model2" --repo "$REPO"
  echo "   ✓ 已配置交叉复核"
fi

echo
echo "3) Projects 看板同步（可选）"
read -r -p "   看板编号 PROJECT_NUMBER（回车跳过）: " pnum
if [ -n "$pnum" ]; then
  gh variable set PROJECT_NUMBER --body "$pnum" --repo "$REPO"
  gh variable set PROJECT_OWNER --body "$(gh repo view "$REPO" --json owner --jq .owner.login)" --repo "$REPO"
  gh variable set PROJECT_STAGE_FIELD --body "Stage" --repo "$REPO"
fi

echo
echo "完成。可用 gh secret list --repo $REPO 查看（只列名字，不显示值）。"
