# 需求清单（每个任务一份）

这里的每个 `.json` 都是一份"考卷"。门禁会照着它逐条检查 AI 有没有真的做到。

## 命名

`<类型>-<编号>-<一句话>.json`，例如：

- `FEAT-001-export-csv.json`
- `FIX-014-chinese-garbled.json`

## PR 里怎么指定用哪份

PR 描述里写一行：

```
REQ-FILE: guardrails/requirements/FEAT-001-export-csv.json
```

只有一个清单文件时会自动识别；也支持 `current.json`（正在做的那件事）。

## 字段

```json
{
  "task": "任务名",
  "model": "哪个模型写的",
  "goal": "一句话目标",
  "nonGoals": ["明确不做什么"],
  "items": [
    {
      "id": "R1",
      "statement": "一条可验证的陈述",
      "required": true,
      "verify": { "type": "command", "command": ["npm", "test"], "timeout": 300 }
    }
  ]
}
```

`statement` 必须是"跑一遍就能看出真假"的话。写"完成导出功能"不合格，写"点击后下载含表头的 CSV"合格。

## verify 的五种方式

| type | 用途 | 写法 |
| --- | --- | --- |
| `command` | 跑命令，退出码 0 算通过（最硬的证据） | `{"type":"command","command":["npm","test","--","--testPathPattern=export"]}` |
| `file_contains` | 文件里必须出现某段内容 | `{"type":"file_contains","path":"README.md","pattern":"CSV"}` |
| `grep` | 本次改动里必须/不得出现某种模式 | `{"type":"grep","pattern":"TODO","scope":"changed","expect":"absent"}` |
| `human` | 只有人能判断，勾选后放行 | PR 描述里勾 `- [x] R7`，或维护者加 `verified:R7` 标签 |
| `llm` | 交给独立模型判断题，必须引用文件行号 | `{"type":"llm"}` |

`command` 建议写成数组（不经 shell，最稳）；字符串也行，会按 shell 执行。

## 写清单的偷懒办法

直接让 AI 先产出清单，再让它写代码：

> 先把这件事拆成 5–10 条可以验证的验收标准，写成 guardrails/requirements 下的 json，逐条注明验证方式。
> 我确认后再开始写代码。

这样它就没有"边写边降低标准"的机会。
