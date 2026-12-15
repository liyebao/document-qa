"""通过后端 API 运行离线问题集，记录实际回答、引用与检索排名。

用法（先在 backend 虚拟环境中安装依赖；单用户模式无需登录）：
    backend\\.venv\\Scripts\\python.exe evaluation\\run_evaluation.py ^
        --collection-id <资料集 ID> --dataset evaluation\\dataset.cs2.jsonl ^
        --base-url http://127.0.0.1:8002

检索排名优先从接口返回的 ``retrieval_trace.ranking`` 读取（随消息落库），
拿不到时才回退解析 ``logs/backend.log`` 里的 ``retrieval_trace`` 行。
结果写入 evaluation/reports/，报告只记录本次实际运行数据。
"""

import argparse
import json
from datetime import datetime
from pathlib import Path

import httpx

try:  # 作为脚本直接执行时，同目录模块可被导入；作为包导入时用相对导入。
    from analyze_traces import attach_retrieval, load_traces
    from metrics import summarize
except ImportError:  # pragma: no cover
    from evaluation.analyze_traces import attach_retrieval, load_traces
    from evaluation.metrics import summarize

DEFAULT_BASE_URL = "http://localhost:8000"
REPORTS_DIR = Path(__file__).resolve().parent / "reports"


def load_dataset(path: Path) -> list[dict]:
    records: list[dict] = []
    with path.open("r", encoding="utf-8") as handle:
        for line_number, line in enumerate(handle, start=1):
            line = line.strip()
            if not line:
                continue
            try:
                records.append(json.loads(line))
            except json.JSONDecodeError as exc:
                raise SystemExit(f"数据集第 {line_number} 行不是合法 JSON：{exc}") from exc
    return records


def _ranked_from_trace(trace: dict | None) -> tuple[list[str], list[str]]:
    """从落库的检索轨迹取融合排名（片段级、文档级）。"""
    chunk_ids: list[str] = []
    documents: list[str] = []
    if not isinstance(trace, dict):
        return chunk_ids, documents
    for item in trace.get("ranking") or []:
        chunk_id = item.get("chunk_id")
        if chunk_id and chunk_id not in chunk_ids:
            chunk_ids.append(chunk_id)
        name = item.get("document_name")
        if name and name not in documents:
            documents.append(name)
    return chunk_ids, documents


def run_case(client: httpx.Client, collection_id: str, case: dict) -> dict:
    record = {
        "question": case["question"],
        "category": case.get("category", "未分类"),
        "expected_refusal": bool(case.get("expected_refusal", False)),
        "expected_points": case.get("expected_points", []),
        "expected_evidence": case.get("expected_evidence", []),
        "expected_files": case.get("expected_files", []),
        "expected_chunk_ids": case.get("expected_chunk_ids", []),
        "conversation_id": None,
        "ranking_available": False,
    }
    try:
        conversation = client.post(
            f"/api/collections/{collection_id}/conversations",
            json={},
        )
        conversation.raise_for_status()
        conversation_id = conversation.json()["id"]
        record["conversation_id"] = conversation_id

        answer = client.post(
            f"/api/conversations/{conversation_id}/messages",
            json={"content": case["question"]},
        )
        answer.raise_for_status()
        assistant = answer.json()["assistant_message"]
        trace = assistant.get("retrieval_trace") or {}
        if not isinstance(trace.get("ranking"), list):
            # 老消息或接口裁剪时不带排名：补一次详情请求。
            detail = client.get(f"/api/conversations/{conversation_id}")
            if detail.status_code == 200:
                for message in reversed(detail.json().get("messages", [])):
                    if message.get("role") == "assistant" and message.get("retrieval_trace"):
                        trace = message["retrieval_trace"]
                        break
        chunk_ids, documents = _ranked_from_trace(trace)
        record.update(
            {
                "answer": assistant["content"],
                "status": assistant["status"],
                "citations": [
                    {
                        "chunk_id": citation["chunk_id"],
                        "document_id": citation.get("document_id"),
                        "document_name": citation["document_name"],
                        "source_location": citation["source_location"],
                    }
                    for citation in assistant["citations"]
                ],
                "ranking_available": isinstance(trace.get("ranking"), list),
                "ranking_source": "api" if isinstance(trace.get("ranking"), list) else None,
                "retrieved_chunk_ids": chunk_ids,
                "retrieved_documents": documents,
                "retrieval_trace": {
                    "queries": trace.get("queries", []),
                    "searches": trace.get("searches", 0),
                    "expanded": trace.get("expanded", 0),
                },
            }
        )
    except httpx.HTTPError as exc:
        record.update({"error": str(exc), "answer": "", "citations": []})
    return record


def _group_summary(records: list[dict]) -> dict:
    """按「应答题 / 应拒答」分组统计。

    拒答题本来就不该召回片段，混在一起会把它们的召回算成 0 分，
    看起来像检索失败，其实是样本口径不同。
    """
    answerable = [record for record in records if not record["expected_refusal"]]
    refusal = [record for record in records if record["expected_refusal"]]
    return {
        "all": {"count": len(records), **summarize(records)},
        "answerable": {"count": len(answerable), **summarize(answerable)},
        "refusal": {"count": len(refusal), **summarize(refusal)},
    }


def write_report(records: list[dict], dataset: Path, base_url: str) -> Path:
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    stem = f"{stamp}-api-{dataset.stem}"
    groups = _group_summary(records)

    payload = {
        "run_at": datetime.now().isoformat(timespec="seconds"),
        "base_url": base_url,
        "dataset": str(dataset),
        "summary": groups["all"],
        "summary_by_group": groups,
        "records": records,
    }
    json_path = REPORTS_DIR / f"{stem}.json"
    json_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    lines = [
        "# 评测报告",
        "",
        f"- 运行时间：{payload['run_at']}",
        f"- 后端地址：{base_url}",
        f"- 数据集：{dataset}",
        "- 检索排名优先使用接口结果，缺失时回退到日志。无排名的题不计入检索指标。",
        "",
        "## 分组汇总（仅本次实际运行）",
        "",
    ]
    for group in ("all", "answerable", "refusal"):
        lines.append(f"### {group}（{groups[group]['count']} 题）")
        lines.append("")
        for key, value in groups[group].items():
            if key == "count":
                continue
            lines.append(f"- {key}: {value}")
        lines.append("")

    lines.extend(["## 逐题记录", ""])
    for index, record in enumerate(records, start=1):
        lines.append(f"### {index}. {record['question']}")
        lines.append("")
        lines.append(f"- 类别：{record['category']}")
        lines.append(f"- 应拒答：{record['expected_refusal']}")
        if record.get("error"):
            lines.append(f"- 运行错误：{record['error']}")
        lines.append(f"- 状态：{record.get('status')}")
        lines.append(f"- 召回片段数：{len(record.get('retrieved_chunk_ids', []))}")
        lines.append(f"- 实际回答：{record.get('answer', '')}")
        lines.append(f"- 引用：{record.get('citations', [])}")
        lines.append("")

    md_path = REPORTS_DIR / f"{stem}.md"
    md_path.write_text("\n".join(lines), encoding="utf-8")
    return md_path


def main() -> None:
    parser = argparse.ArgumentParser(description="运行离线问答评测")
    parser.add_argument("--base-url", default=DEFAULT_BASE_URL)
    parser.add_argument("--collection-id", required=True)
    parser.add_argument("--dataset", type=Path, default=Path(__file__).with_name("dataset.example.jsonl"))
    parser.add_argument(
        "--log",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "logs" / "backend.log",
        help="可选：接口没带排名时回退解析的后端日志",
    )
    parser.add_argument("--no-log", action="store_true", help="完全不读日志，只依赖接口")
    args = parser.parse_args()

    dataset = load_dataset(args.dataset)
    if not dataset:
        parser.error("数据集为空，未执行评测")
    # 不复用连接：uvicorn 默认 5 秒空闲就关连接，逐题跑评测时两次请求之间的间隔
    # 常超过这个值，复用旧连接会得到 "Server disconnected without sending a response"。
    limits = httpx.Limits(max_keepalive_connections=0, max_connections=4)
    with httpx.Client(base_url=args.base_url, timeout=180.0, limits=limits) as client:
        records = []
        for case in dataset:
            record = run_case(client, args.collection_id, case)
            if record.get("error") and "disconnected" in str(record["error"]):
                record = run_case(client, args.collection_id, case)  # 单次重连重试
            records.append(record)

    missing = [record for record in records if not record["ranking_available"]]
    if missing and not args.no_log and args.log.exists():
        trace_missing = attach_retrieval(missing, load_traces(args.log))
        if trace_missing:
            print(f"警告：{trace_missing}/{len(records)} 条记录缺少排名，已从检索指标中排除")
    elif missing:
        print(f"警告：{len(missing)}/{len(records)} 条记录没有检索排名，相关指标会按缺失处理")

    report_path = write_report(records, args.dataset, args.base_url)
    print(f"已写入评测报告：{report_path}")
    groups = _group_summary(records)
    print(json.dumps(groups, ensure_ascii=False, indent=2))
    if groups["all"]["failed"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
