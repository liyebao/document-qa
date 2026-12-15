"""单元测试：评测脚本的指标与报告拼装。"""

import json
import math
import sys
from pathlib import Path

import httpx
import pytest

EVALUATION_DIR = Path(__file__).resolve().parents[3] / "evaluation"
if str(EVALUATION_DIR) not in sys.path:
    sys.path.insert(0, str(EVALUATION_DIR))

import run_evaluation  # noqa: E402
import run_regression  # noqa: E402
from analyze_traces import (  # noqa: E402
    attach_retrieval,
    load_traces,
    ranked_values,
    strategy_groups,
)
from metrics import (  # noqa: E402
    citation_file_exact_match,
    first_relevant_rank,
    ndcg_at_k,
    recall_at_k,
    reciprocal_rank,
    refusal_accuracy,
    retrieval_hit_at_k,
    retrieval_mrr,
    retrieval_ndcg_at_k,
    retrieval_recall_at_k,
)


def test_recall_and_mrr_at_rank() -> None:
    ranked = ["a.pdf", "b.pdf", "c.pdf"]
    assert first_relevant_rank(ranked, ["c.pdf"]) == 3
    assert recall_at_k(ranked, ["c.pdf"], 2) == 0.0
    assert recall_at_k(ranked, ["c.pdf"], 3) == 1.0
    assert reciprocal_rank(ranked, ["b.pdf"]) == 0.5
    assert recall_at_k(ranked, [], 5) is None


def test_ndcg_rewards_higher_rank() -> None:
    assert ndcg_at_k(["a.pdf", "b.pdf"], ["a.pdf"], 2) == pytest.approx(1.0)
    assert ndcg_at_k(["a.pdf", "b.pdf"], ["b.pdf"], 2) == pytest.approx(
        1 / math.log2(3)
    )
    assert ndcg_at_k(["a.pdf", "b.pdf"], ["c.pdf"], 2) == pytest.approx(0.0)
    assert ndcg_at_k(["a.pdf"], [], 5) is None


def test_retrieval_ndcg_ignores_cases_without_labels() -> None:
    records = [
        {"retrieved_documents": ["a.pdf", "b.pdf"], "expected_files": ["b.pdf"]},
        {"retrieved_documents": ["c.pdf"], "expected_files": ["d.pdf"]},
        {"retrieved_documents": ["e.pdf"], "expected_files": []},
    ]
    # 第一题命中在第 2 名，第二题未命中；无标注的第三题不参与平均。
    expected = (1 / math.log2(3)) / 2
    assert retrieval_ndcg_at_k(records, 5) == pytest.approx(expected)


def test_retrieval_metrics_ignore_cases_without_labels() -> None:
    records = [
        {"retrieved_documents": ["a.pdf", "b.pdf"], "expected_files": ["b.pdf"]},
        {"retrieved_documents": ["c.pdf"], "expected_files": ["d.pdf"]},
        {"retrieved_documents": ["e.pdf"], "expected_files": []},
    ]
    assert retrieval_recall_at_k(records, 5) == 0.5
    assert retrieval_mrr(records) == 0.25


def test_ranked_values_deduplicates_and_keeps_order() -> None:
    traces = [
        {
            "searches": [
                {
                    "fused": [
                        {"chunk_id": "c1", "document_name": "a.pdf"},
                        {"chunk_id": "c2", "document_name": "b.pdf"},
                    ]
                },
                {
                    "fused": [
                        {"chunk_id": "c2", "document_name": "b.pdf"},
                        {"chunk_id": "c3", "document_name": "a.pdf"},
                    ]
                },
            ]
        }
    ]
    documents, chunks = ranked_values(traces)
    assert documents == ["a.pdf", "b.pdf"]
    assert chunks == ["c1", "c2", "c3"]


def test_load_traces_and_attach_retrieval(tmp_path: Path) -> None:
    log_path = tmp_path / "backend.log"
    payload = {
        "conversation_id": "conv-1",
        "searches": [
            {
                "fused": [
                    {"chunk_id": "c1", "document_name": "a.pdf"},
                ]
            }
        ],
    }
    log_path.write_text(
        "2026-01-01 INFO retrieval_trace "
        + json.dumps(payload, ensure_ascii=False)
        + "\n普通日志\n",
        encoding="utf-8",
    )

    traces = load_traces(log_path)
    records = [
        {"conversation_id": "conv-1", "expected_files": ["a.pdf"]},
        {"conversation_id": "conv-2", "expected_files": ["b.pdf"]},
    ]
    missing = attach_retrieval(records, traces)

    assert missing == 1
    assert records[0]["retrieved_documents"] == ["a.pdf"]
    assert records[0]["retrieved_chunk_ids"] == ["c1"]
    assert records[1]["retrieved_documents"] == []


def test_attach_retrieval_records_strategy_and_groups() -> None:
    traces = {
        "conv-1": [
            {"retrieval_mode": "hybrid", "rerank_strategy": "llm", "searches": []},
            {"retrieval_mode": "keyword", "rerank_strategy": "off", "searches": []},
        ]
    }
    records = [{"conversation_id": "conv-1"}, {"conversation_id": "conv-2"}]

    attach_retrieval(records, traces)

    # 取最近一条轨迹，代表本轮实际生效的配置。
    assert records[0]["retrieval_mode"] == "keyword"
    assert records[0]["rerank_strategy"] == "off"
    assert set(strategy_groups(records)) == {"keyword/off", "未知/未知"}


def test_missing_and_empty_rankings_and_partial_recall():
    rows = [
        {"expected_files": ["a", "b"], "retrieved_documents": ["a"], "retrieved_chunk_ids": ["c1"]},
        {"expected_files": ["a"], "ranking_available": False},
        {"expected_files": ["a"], "ranking_available": True, "retrieved_documents": []},
    ]
    assert attach_retrieval(rows, {}) == 1
    assert rows[0]["retrieved_chunk_ids"] == ["c1"]
    assert retrieval_recall_at_k(rows, 5) == 0.25
    assert retrieval_hit_at_k(rows, 5) == 0.5
    assert ndcg_at_k(["a", "a"], ["a"], 5) == 1.0


def test_refusal_accuracy_uses_status_and_penalizes_errors():
    rows = [
        {"error": "timeout", "expected_refusal": False},
        {"answer": "无法回答", "status": "failed", "expected_refusal": True},
        {"answer": "请补充线索", "status": "insufficient", "expected_refusal": True},
        {"answer": "一期为128万元，二期当前资料无法确认", "status": "completed"},
    ]
    assert refusal_accuracy(rows) == 0.5


def test_citation_files_reject_extra_and_missing_sources():
    citations = [{"document_name": "A"}, {"document_name": "b"}]
    row = {"expected_files": ["a", "b"], "answer": "有依据", "citations": citations}
    assert citation_file_exact_match([
        row,
        {**row, "expected_files": ["a"]},
        {**row, "citations": citations[:1]},
        {"answer": "无法确认", "expected_refusal": True, "citations": []},
        {"answer": "无文件标注"},
    ]) == 0.5


def test_real_log_prefix_and_expansion_exclusion(tmp_path):
    log = tmp_path / "backend.log"
    searches = [
        {"query_index": -1, "fused": [{"document_name": "扩展", "chunk_id": "c2"}]},
        {"query_index": 0, "fused": [{"document_name": "原始", "chunk_id": "c1"}]},
    ]
    data = json.dumps({"conversation_id": "abc", "searches": searches})
    log.write_text("INFO retrieval_trace retrieval_trace " + data, encoding="utf8")
    assert ranked_values(load_traces(log)["abc"]) == (["原始"], ["c1"])


def test_regression_empty_filter_and_missing_collection(monkeypatch):
    case = {"collection": "样本", "question": "预算"}
    monkeypatch.setattr(run_regression, "load_cases", lambda: [case])
    monkeypatch.setattr(sys, "argv", ["run_regression", "--filter", "不存在"])
    monkeypatch.setattr(httpx, "get", lambda *a, **kw: pytest.fail("空题集不应请求接口"))
    assert run_regression.main() == 2
    monkeypatch.setattr(sys, "argv", ["run_regression"])
    response = httpx.Response(200, request=httpx.Request("GET", "http://test"), json=[])
    monkeypatch.setattr(httpx, "get", lambda *a, **kw: response)
    assert run_regression.main() == 2


def test_evaluation_exit_status_and_failed_report(monkeypatch, tmp_path):
    dataset = tmp_path / "test.jsonl"
    monkeypatch.setattr(run_evaluation, "REPORTS_DIR", tmp_path)
    monkeypatch.setattr(sys, "argv", [
        "run_evaluation", "--collection-id", "demo", "--dataset", str(dataset), "--no-log"
    ])
    dataset.write_text("", encoding="utf-8")
    with pytest.raises(SystemExit) as empty:
        run_evaluation.main()
    assert empty.value.code == 2

    dataset.write_text('{"question":"预算"}', encoding="utf-8")

    def timeout(*args, **kwargs):
        raise httpx.ReadTimeout("timeout")

    monkeypatch.setattr(httpx.Client, "post", timeout)
    with pytest.raises(SystemExit) as failed:
        run_evaluation.main()
    assert failed.value.code == 1
    report = next(tmp_path.glob("*-api-test.json"))
    assert json.loads(report.read_text(encoding="utf-8"))["summary"]["failed"] == 1
