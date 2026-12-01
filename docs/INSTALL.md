# 安装：照着点，不用写命令

整个过程大约 15 分钟。标 **[我已完成]** 的部分仓库里已经有了，你不用做。

---

## 第 0 步：把这个仓库当成模板

有两种用法，选一种：

**用法 A（推荐）**：给每个软件项目单独建仓库，把本仓库的文件复制进去。
在 GitHub 网页上：`Add file → Upload files` 把 `.github`、`guardrails`、`scripts`、`docs`、`RELEASE_CHECKLIST.md`、`CHANGELOG.md` 一起拖进去，提交即可。

**用法 B**：直接把本仓库当"门禁项目"，每次让 AI 在这里提 PR，再把成果拷回项目。
适合还没建项目仓库的阶段。

> 注意：`.github` 是隐藏文件夹，Windows 资源管理器里要先打开"显示隐藏文件"。

---

## 第 1 步：开 Copilot Code Review

1. 打开仓库 → **Settings** → 左侧 **Copilot**（没有这一项说明账号还没开通 Copilot，去 github.com/features/copilot 订阅）。
2. 勾选 **Copilot code review**（有的界面叫 "Code review"）。
3. 回到 PR 页面，Reviewers 里就能选 Copilot；工作流 `copilot-review.yml` 也会自动帮你请求。

**要更硬一点（推荐）**：Settings → **Rules → Rulesets** → New branch ruleset →
- Target: `main`
- 勾 **Require a pull request before merging**
- 勾 **Require code review by Copilot**（如果这个选项存在）
- 之后 Copilot 没审完，PR 合不了。

---

## 第 2 步：填 AI 评审的 Key

**位置**：仓库 → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**

| 名称 | 填什么 | 必需 |
| --- | --- | --- |
| `AI_JUDGE_API_KEY` | DeepSeek 的 API Key（platform.deepseek.com 申请） | 是（不填这层就空着） |
| `AI_JUDGE_API_KEY_2` | 另一个厂商的 Key，比如 OpenAI / 通义 / 智谱 | 强烈建议 |

再到同一页的 **Variables** 标签，按需加：

| 名称 | 值 | 说明 |
| --- | --- | --- |
| `AI_JUDGE_BASE_URL` | `https://api.deepseek.com/v1` | 不填默认就是这个 |
| `AI_JUDGE_MODEL` | `deepseek-chat` | 不填默认就是这个 |
| `AI_JUDGE_BASE_URL_2` | `https://api.openai.com/v1` | 第二个模型用 |
| `AI_JUDGE_MODEL_2` | `gpt-4o-mini` | 第二个模型用 |

> 为什么建议两个模型：一个模型审自己写的代码，容易"看着眼熟就放过"。两个不同厂商的模型结论不一致时，本系统按**不通过**处理。

不想在网页点，用脚本：`bash setup/02-secrets.sh 你的账号/仓库名`

---

## 第 3 步：设分支保护（最关键的一步）

**网页操作**：Settings → **Branches** → Add branch protection rule
- Branch name pattern: `main`
- ✅ Require a pull request before merging
- ✅ Require status checks to pass before merging → 搜索并勾选 **`gate-verdict`**
   （如果搜不到，先随便提一个 PR 让工作流跑一次，再回来勾）
- ✅ Require conversation resolution before merging
- ✅ Do not allow bypassing the above settings

**脚本操作**：`bash setup/03-branch-protection.sh 你的账号/仓库名`

做完这一步，AI 就再也无法"直接往 main 里推"了。

---

## 第 4 步：装 CodeRabbit（可选，但性价比很高）

1. 打开 https://github.com/marketplace/coderabbitai  → **Install** → 选择 **Only select repositories** → 勾这个仓库。
2. 它会自动读仓库里的 `.coderabbit.yaml`。
3. 回 PR 页面，它会在几分钟内贴出评审，并且按你写的三条硬性检查（清单落实 / 旧功能没被改坏 / 没有敷衍）给出 pass 或 fail。

公开仓库免费。私有仓库要付费，可以先用本仓库（公开）验证效果。

---

## 第 5 步：建看板（可选）

脚本：`bash setup/04-project.sh 你的账号/仓库名`
它会在你的账号下建一个「AI 交付看板」，带 `Stage`（规格/设计/实现/评审/回归/发布/观察）等字段，并关联仓库。

然后做两件事：
1. 把脚本最后打印的编号填进 Settings → Variables → `PROJECT_NUMBER`、`PROJECT_OWNER`。
2. 打开看板 → 右上 **⋯ → Workflows**，把默认工作流打开（PR 打开自动加入看板）。

---

## 第 6 步：建标签

Settings → **Labels**，或脚本 `bash setup/01-labels.sh 你的账号/仓库名`。

至少要建：

- `stage:spec` `stage:design` `stage:dev` `stage:review` `stage:regress` `stage:release` `stage:observe`
- `policy-approved`（你自己加，表示"我确认这次改清单/流程是合理的"）
- `type:bug` `type:feature` `type:chore`

**没有 `stage:*` 标签的 PR 会被 `gate-stage` 挡下来**，这是故意的：说不清走到哪一步，就不该继续走。

---

## 验证它真的在跑

1. 随便开一个分支，改一行 README，提交，开 PR。
2. 挂一个 `stage:dev` 标签。
3. 30 秒后看 PR 底部：应该出现 `gate-inspect`、`gate-deterministic`、`gate-checklist`、`gate-ai-review`、`gate-stage`、`gate-verdict` 这些检查。
4. 点 **Details** 能看到每一步的日志和中文报告。
5. 故意把清单里的某条写成一句废话（无法验证），看它变红 —— 这说明门禁在起作用。

---

## 出问题怎么办

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 所有检查都不出现 | 工作流文件路径不对，或仓库 Actions 被禁用 | 确认 `.github/workflows/gate.yml` 存在；Settings → Actions → Allow all actions |
| `gate-checklist` 说找不到清单 | PR 描述没写 `REQ-FILE:`，且仓库里没有唯一清单 | 写上一行 `REQ-FILE: guardrails/requirements/xxx.json` |
| `gate-ai-review` 一直跳过 | 没配 `AI_JUDGE_API_KEY` | 加 Secret；这是唯一必须的 Key |
| `gate-stage` 红 | 没挂 `stage:*` 标签，或挂了两个 | 只留一个阶段标签 |
| `gate-policy-lock` 红 | 你改了清单/工作流 | 确认改动是自己想要的，然后加 `policy-approved` 标签即可（只有你能加） |
| Semgrep 太吵 | 规则集 `p/ci` 对老项目偏严 | 在 `gate.yml` 里改成 `--config p/default` 或加 `--exclude` 目录 |
| CodeRabbit 不出评论 | App 没授权到这个仓库 | Marketplace 重新 Install，选 Only select repositories |
| PR-Agent 报错 | 该 Action 版本变动 | 直接删掉 `.github/workflows/qodo-merge.yml`，不影响其余门禁 |
