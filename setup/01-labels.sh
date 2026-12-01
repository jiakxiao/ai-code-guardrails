#!/usr/bin/env bash
# 建标签：阶段标签 + 类型标签 + 策略标签
# 用法：bash setup/01-labels.sh jiakxiao/ai-code-guardrails
set -euo pipefail

REPO="${1:-}"
if [ -z "$REPO" ]; then
  echo "用法：bash setup/01-labels.sh <owner>/<repo>"
  exit 1
fi

create() {
  local name="$1" color="$2" desc="$3"
  gh label create "$name" --color "$color" --description "$desc" --repo "$REPO" --force >/dev/null
  echo "✓ $name"
}

# 阶段
create "stage:spec"    "c5def5" "规格：只写需求与验收标准"
create "stage:design"  "bfd4f2" "设计：方案与回滚方式"
create "stage:dev"     "1d76db" "实现：写代码 + 补测试"
create "stage:review"  "0e8a16" "评审：AI 评审 + 人看"
create "stage:regress" "fbca04" "回归：旧功能复测"
create "stage:release" "d93f0b" "发布：过发布清单"
create "stage:observe" "5319e7" "观察：上线后盯异常"

# 类型
create "type:bug"      "e11d21" "缺陷修复"
create "type:feature"  "a2eeef" "新增能力"
create "type:chore"    "ededed" "流程/配置/文档"

# 策略与人工确认
create "policy-approved" "8a2be2" "维护者已确认清单/工作流改动"
create "blocked"         "b60205" "存在未解决的门禁问题"

echo
echo "完成。下一步：bash setup/02-secrets.sh $REPO"
