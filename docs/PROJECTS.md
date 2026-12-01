# Projects 看板怎么用

目标很简单：**打开一个页面，就知道每件事走到哪一步、卡在哪、是谁写的代码。**

## 建（一次性）

```bash
gh auth refresh -s project        # 第一次需要授权 project 权限
bash setup/04-project.sh 你的账号/仓库名
```

脚本会建好看板、`Stage` 单选字段（规格/设计/实现/评审/回归/发布/观察）、`写码模型`、`门禁状态`，并关联仓库。

然后到仓库 Settings → Variables 填 `PROJECT_NUMBER`、`PROJECT_OWNER`，`project-sync.yml` 就会把阶段标签同步成看板上的列。

## 建议的三个视图

| 视图 | 分组/筛选 | 看什么 |
| --- | --- | --- |
| **Board（按 Stage 分组）** | Group by: `Stage` | 整体进度，哪一列堆着不动就是卡点 |
| **红灯优先** | Filter: `门禁状态:红` | 今天必须先处理的事 |
| **按模型看** | Group by: `写码模型` | 哪个模型产出更容易被召回，用数据决定以后让它写什么 |

## 和标签的对应

| 标签 | 看板列 |
| --- | --- |
| `stage:spec` | 规格 |
| `stage:design` | 设计 |
| `stage:dev` | 实现 |
| `stage:review` | 评审 |
| `stage:regress` | 回归 |
| `stage:release` | 发布 |
| `stage:observe` | 观察 |

标签是"事实"，看板是"视图"。**永远以标签为准**：标签错，看板就错，门禁也跟着错。

## 为什么不用更复杂的工具

Jira / Linear 能做更细的流程，但对"一个人 + 几个 AI"的场景，成本大于收益：
你要的是"看得见卡在哪"，不是"给每个环节配审批人"。
真到多人协作、需要工时和燃尽图的时候，再换也不迟——阶段标签这套东西换平台也能带走。
