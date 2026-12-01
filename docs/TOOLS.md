# 你要的这些工具，现在分别落在哪里

先把一件事说清楚：

> **Otta + Pulse、GitHub Delivery OS、ReleaseReady 这三个，我核实了 GitHub Marketplace 和公开仓库，找不到可安装的官方应用。**
> 所以我没有照名字硬配（那样只会给你一堆点不动的按钮），而是把它们各自想解决的问题，做成了仓库内可运行的原生实现。
> 区别只有一个：我的版本不收费、不需要注册第三方、也不可能"服务下线"。

| 你点名要的 | 现在怎么实现的 | 要不要你授权 |
| --- | --- | --- |
| **GitHub Actions** | `.github/workflows/gate.yml` 等 6 个工作流，七道关卡串联 | 不需要，已就位 |
| **GitHub Copilot Code Review** | `.github/copilot-instructions.md` 写死工作守则 + `copilot-review.yml` 自动请求评审 | **要**：开通 Copilot 并在仓库设置里打开 Code review |
| **Otta + Pulse**（AI 智能体交付管控） | `scripts/stage-gate.mjs` + `guardrails/stages.json`：一个 PR 只能处于一个阶段，阶段条件不满足不许往下走 | 不需要 |
| **GitHub Delivery OS**（交付流程看板） | 阶段标签 + `project-sync.yml` + Projects「AI 交付看板」（`setup/04-project.sh` 一键建） | 要（点一次建看板） |
| **ReleaseReady**（发布前检查门） | `scripts/release-gate.mjs` + `RELEASE_CHECKLIST.md`：清单没勾完 / 版本对不上 / 日志没写 → 禁止发版 | 不需要 |
| **CodeRabbit** | `.coderabbit.yaml`：三条 `error` 级硬性检查（清单落实、旧功能没被改坏、没有敷衍） | **要**：Marketplace 安装 App 并授权仓库 |
| **Qodo Merge（PR-Agent）** | `.pr_agent.toml` + `qodo-merge.yml`，用 DeepSeek 当评审模型，作为补充视角 | 半要：只要有 `AI_JUDGE_API_KEY`，不用注册 Qodo 账号 |
| **GitHub Projects** | `setup/04-project.sh` 建看板 + Stage 字段 + `project-sync.yml` 自动同步 | 要（点一次授权 project 权限） |

## 它们不是平级的，分工是这样的

```
                ┌──────────── 你（只做判断）────────────┐
                │  确认清单、点人明确认、勾发布清单      │
                └───────────────┬──────────────────────┘
                                │
  AI 写代码 ──► PR ──► ① 考卷上锁（policy-lock）
                      ② 确定性检查（Actions：测试/密钥/静态扫描）
                      ③ 清单证据（verify-requirements + 你的 requirements.json）
                      ④ 独立评审（ai-judge，双模型）
                          ├─ 补充视角：Copilot Review
                          ├─ 补充视角：CodeRabbit
                          └─ 补充视角：PR-Agent
                      ⑤ 阶段门禁（stage-gate）
                      ⑥ 汇总（gate-verdict，唯一的必需检查）
  PR 合并 ──► ⑦ 发布门禁（release-gate）──► tag / Release
```

**④ 里的三个"补充视角"是可叠加的**：同时开着更保险，但它们都可能有误判。
真正决定"能不能合"的是 ②③④ 里**能拿出证据的那部分**，不是任何单个模型的评分。

## 如果以后你还是想用那些第三方服务

可以，但要知道它们各自要什么：

- **CodeRabbit**：GitHub Marketplace 安装 → 授权仓库 → 免费只对公开仓库。
- **Qodo Merge**：开源版可以自托管（本仓库已在跑）；它的商业版是另一套账号体系。
- **Otta / Pulse、Delivery OS、ReleaseReady**：我检索不到可安装的官方实体。如果你有具体链接，发我，我按那个链接的实际文档重新对接，不瞎猜。
