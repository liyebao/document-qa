# 评测说明

| 项目 | 内容 |
|---|---|
| 文档版本 | v1.3 |
| 状态 | 已用 7 种格式的合成文件跑通上传、检索和真实模型问答。结果仅适用于该组样本。 |

## 1. 评测集格式

`evaluation/dataset.example.jsonl` 每行一个 JSON 对象，字段如下：

| 字段 | 必填 | 说明 |
|---|---|---|
| `question` | 是 | 用户问题 |
| `category` | 否 | 单文件事实题、精确匹配题、跨文件比较题、组合/多跳题、无答案题 |
| `expected_refusal` | 否 | 是否预期拒答，默认 `false` |
| `expected_points` | 否 | 预期答案要点的字符串列表，用于粗略命中统计 |
| `expected_evidence` | 否 | 预期支持片段或文件的人工标注说明 |
| `expected_files` | 否 | 预期支持该问题的文件名列表，用于文件级 Recall@K/MRR |
| `expected_chunk_ids` | 否 | 预期片段的 UUID 列表，用于片段级 Recall@K/MRR；可从数据库或检索轨迹中人工标注 |

示例数据集只演示格式，不代表真实资料。`expected_files` 必须与上传后的文件名一致（大小写不敏感）；`expected_chunk_ids` 可以为空，此时只统计文件级指标。

## 2. 指标定义

实现见 `evaluation/metrics.py`：

- **拒答准确性**：优先按接口状态判断是否应答。请求出错、状态为 failed 或空回答均计入失败和拒答判断错误。
- **引用存在率**：预期可回答的问题中，至少返回一条引用的比例。
- **引用文件完全匹配率**（`citation_file_exact_match`）按题比较去重后的引用文件与预期文件，漏引、多引均扣分。无文件标注的可答题跳过，预期拒答且没有标注文件的题应无引用。仍需核对具体段落是否支撑结论。
- **答案要点命中率**：预期要点字符串出现在回答中的比例；仅作为人工核对前的粗略指标。
- **Recall@5 / Recall@10**：每题取前 K 项覆盖的不同标注项数除以该题标注总数，再对有标注且有排名的题求均值。文件和片段分别计算。
- **Hit@K** 沿用旧报告中命中任一标注项即得 1 分的算法。例如，预期两份文件只召回一份，Hit 为 1，Recall 为 0.5。
- **MRR**：第一个命中文件/片段的排名倒数；没有命中记 0。
- **人工核对项**：引用是否指向真实片段和正确页码/章节、结论是否被引用支持、冲突资料是否分别展示。
- 接口明确返回空排名时，标注题召回计 0。无排名且无法从日志补齐时，计入 `missing_rankings`，排除出检索指标。无可计算样本的指标显示 `None`。

## 3. 检索轨迹日志

每次问答会向后端日志输出一行 `retrieval_trace` 结构化 JSON，包含：

- 会话 ID、资料集 ID、检索问题数量
- Agent 工具调用轮数、工具实际检索次数、总检索次数
- 使用的 Embedding / 回答服务商与模型标识
- 每个检索问题的向量候选 chunk_id、关键词候选 chunk_id、RRF 融合结果与分数
- 融合候选中每个片段的 chunk_id、document_id、文件名，用于计算文件级 Recall@K/MRR
- 最终进入上下文的片段 ID、被引用的片段 ID
- 复合问题各子问题是否有片段进入上下文
- 计数类问题的全文补证条数（`full_scan_chunks`）与按编号补证条数（`reference_chunks`，含其它文件的同一编号、同一文件里被分页切开的后续片段）；后者用于核对「资料里明明有这条，回答却说无法确认」的情况
- 检索耗时、回答耗时、回答状态（`completed`、`insufficient`、`failed`）与错误码

后端检索日志保留文件名和片段 ID，省略问题原文、检索词、资料正文及 API Key。会话详情和评测报告仍包含查询词，分享前请脱敏。

后端启动时会同时写入控制台和 `logs/backend.log`（5 MB 轮转、保留 3 份），容器内通过 `LOG_DIR=/app/logs` 挂载到宿主 `./logs`。`run_evaluation.py` 优先读取接口的 `retrieval_trace.ranking`。仅在排名缺失时，按 `conversation_id` 读取日志中最近一次检索记录，过滤扩展检索。指定 `--no-log` 可禁用回退。也可以对已有报告单独重算。

```powershell
backend\.venv\Scripts\python evaluation\analyze_traces.py `
  --log logs\backend.log `
  --report evaluation\reports\<运行报告>.json
```

脚本输出 `<时间>-trace-<报告名>.json/.md`，并按召回模式与重排策略分组。

## 4. 运行方式

先启动后端并准备一个已建立索引的资料集。单用户模式无需登录：

```powershell
cd backend
.\.venv\Scripts\python ..\evaluation\run_evaluation.py `
  --collection-id <资料集 UUID> `
  --dataset ..\evaluation\dataset.example.jsonl
```

脚本会为每道题创建独立会话，记录 `conversation_id`、实际回答、状态、引用以及 `expected_files` / `expected_chunk_ids`，输出到 `evaluation/reports/<时间>-api-<数据集>.json` 与同名 `.md`。报告已包含检索指标。空数据集退出码为 2，运行失败会先保存报告再以 1 退出。正常执行只代表完成评测，仍需核对指标。

固定题库脚本 `run_regression.py` 会分别统计执行、跳过和失败的题数。全部通过返回 0，有失败返回 1，没有匹配题或存在跳过且没有失败返回 2。

### 多格式复测

新建空资料集，上传 [samples](../evaluation/samples/) 中的全部 7 份文件，等状态均为 ready 后，在仓库根目录执行以下命令。替换资料集 UUID 和本机端口。运行会调用所配置的模型。

```powershell
backend\.venv\Scripts\python -X utf8 evaluation\run_evaluation.py `
  --base-url http://127.0.0.1:8002 `
  --collection-id <资料集 UUID> `
  --dataset evaluation\multiformat.example.jsonl
```

重点检查一期与二期预算是否各有来源、PDF 归档编号能否定位到第 2 页，以及“预算和首席设计师”是否只为预算附上依据。切片规则只在解析入库时应用，旧片段仅重算向量不会改变页码。

2026-12-15 在隔离资料集上使用 Ollama 的 `bge-m3:latest`、`deepseek-flash` 和混合检索，重排为 auto，未配置独立重排模型。7 份文件全部入库，8 道题中 7 道有全部或部分答案，1 道需拒答。最后一次运行中，7 道可答题均命中预期要点，文件级 Recall@5 为 1.0，8 道题的引用文件集合均符合预期，拒答题没有引用。上一轮虽然 7 道可答题均有引用，但部分可答题多引了 4 份文件，按文件集合核对只有 7/8 匹配。

这组题用于复现已知问题，未做片段 ID 标注，也没有覆盖扫描件、长文档或大规模资料集。不能据此估计真实业务准确率。

## 5. 问法鲁棒性评测

`evaluation/paraphrase_cases.json` 按「意图」组织用例：同一意图下面挂多条问法（同义改写、语序调整、术语替换、口语化、中英文混用、全角数字等），每条用例声明期望的意图指纹与预期事实。

意图指纹由 `app/services/query_intent.py` 生成，格式为 `意图|编号|项号`（如 `content|第七十一条|第二项`、`count`、`last`）。同一意图的所有问法必须得到同一个指纹，这是「换一种问法仍走同一条检索路径」的可直接断言版本。

先做不调用模型的归一化检查（可放进 CI）：

```powershell
cd backend
.\.venv\Scripts\python ..\evaluation\evaluate_paraphrases.py --offline
```

再做真实接口评测（每个问法单独开会话，避免上下文影响结论）：

```powershell
cd backend
.\.venv\Scripts\python ..\evaluation\evaluate_paraphrases.py `
  --base-url http://127.0.0.1:8002 `
  --collection-id <资料集 UUID>
```

报告输出到 `evaluation/reports/<时间>-paraphrase.json` 与同名 `.md`，指标口径：

| 指标 | 含义 |
|---|---|
| 意图稳定性 | 所有问法归一到期望指纹的比例 |
| 作答率 | 状态正常且没有落入「无法确认」的比例 |
| 要点命中率 | 回答包含该意图预期事实的比例 |
| 文件覆盖 | 预期文件都出现在引用里的比例 |
| 引用稳定性 | 与首个问法的引用集合 Jaccard 均值 |
| 回答稳定性 | 与首个问法的回答字符二元组 Jaccard 均值 |

只报告本次实际运行的数据；新增资料或修改提示词后需要重跑并保留新旧报告。

## 6. 记录要求

- 报告只写本次实际运行的环境、结果与失败案例。
- 修改切片长度、候选数量、RRF 参数、提示词或模型后，需要重新运行并保留新旧报告。
- 不得把外部文章的准确率、阈值或延迟写入本项目结论。
- 评测材料中的个人资料与 Key 不得提交到 Git（`evaluation/reports/` 已忽略，仅保留 `.gitkeep`）。
