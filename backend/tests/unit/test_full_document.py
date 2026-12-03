"""单元测试：计数类问题的整篇补证。"""

from types import SimpleNamespace
from uuid import uuid4

from app.services.agent import DocumentQAAgent, EvidenceItem
from app.services.retrieval import full_doc, table_stats


def _chunk(text: str = "原文内容"):
    return SimpleNamespace(
        id=uuid4(),
        text=text,
        fingerprint=None,
        heading_path="第1章",
        page_start=1,
        page_end=None,
        ordinal=1,
    )


def _document():
    return SimpleNamespace(
        id=uuid4(),
        filename="资料.pdf",
        format="pdf",
        storage_path="资料.pdf",
    )


def test_needs_full_document_detects_count_questions() -> None:
    assert full_doc.needs_full_document("这份文件总共有多少条？")
    assert full_doc.needs_full_document("请列出全部章节")
    assert full_doc.needs_full_document("最后一条是什么")
    assert not full_doc.needs_full_document("第 3 页讲了什么")


def test_needs_full_document_accepts_any_measure_word() -> None:
    """换量词不该躲过计数识别：「多少家」「几份」「多少个」都要命中。"""
    for question in (
        "统计一下有多少家参会企业",
        "有几份材料",
        "一共多少个岗位",
        "总数量是多少",
        "合计多少人",
    ):
        assert full_doc.needs_full_document(question), question


def test_needs_full_document_ignores_plain_lookups() -> None:
    for question in ("第71条说什么", "第二条的内容", "这个文件讲了什么"):
        assert not full_doc.needs_full_document(question), question


def test_expand_evidence_for_full_document_appends_missing_chunks(monkeypatch) -> None:
    chunk = _chunk()
    new_chunk = _chunk("后续内容")
    document = _document()
    agent = DocumentQAAgent.__new__(DocumentQAAgent)
    agent.db = None
    agent.collection = SimpleNamespace(id=uuid4())
    agent.full_scan_chunks = 0
    agent.table_stats = {}
    agent.evidence = [
        EvidenceItem(
            index=1, chunk=chunk, document=document, rrf_score=1.0, query_indices={0}
        )
    ]
    agent._chunks = {}
    agent._chunk_queries = {}
    monkeypatch.setattr(
        full_doc,
        "fetch_document_chunks",
        lambda *args, **kwargs: [(chunk, document), (new_chunk, document)],
    )
    monkeypatch.setattr(
        "app.services.agent.get_settings",
        lambda: SimpleNamespace(full_scan_max_chunks=10, full_scan_max_chars=24000),
    )

    added = agent.expand_evidence_for_full_document()

    assert added == 1
    assert len(agent.evidence) == 2
    assert agent.evidence[1].index == 2
    assert agent.evidence[1].chunk is new_chunk
    assert agent.evidence[1].query_indices == {-1}


def test_build_context_uses_neutral_source_labels() -> None:
    chunk = _chunk()
    document = _document()
    agent = DocumentQAAgent.__new__(DocumentQAAgent)
    agent.db = None
    agent.collection = SimpleNamespace(id=uuid4())
    agent.full_scan_chunks = 0
    agent.table_stats = {}
    agent.evidence = [
        EvidenceItem(
            index=1, chunk=chunk, document=document, rrf_score=1.0, query_indices={0}
        )
    ]

    context = agent.build_context()

    assert "原文内容" in context
    assert "资料.pdf" in context
    assert "片段" not in context


def test_full_document_scan_attaches_table_stats(monkeypatch) -> None:
    """计数问题的上下文里要带上按原表格算出的行数。"""
    chunk = _chunk()
    document = _document()
    document.format = "xlsx"
    agent = DocumentQAAgent.__new__(DocumentQAAgent)
    agent.db = None
    agent.collection = SimpleNamespace(id=uuid4())
    agent.full_scan_chunks = 0
    agent.table_stats = {}
    agent.evidence = [
        EvidenceItem(
            index=1, chunk=chunk, document=document, rrf_score=1.0, query_indices={0}
        )
    ]
    agent._chunks = {}
    agent._chunk_queries = {}
    monkeypatch.setattr(
        full_doc, "fetch_document_chunks", lambda *args, **kwargs: [(chunk, document)]
    )
    monkeypatch.setattr(
        "app.services.agent.get_settings",
        lambda: SimpleNamespace(full_scan_max_chunks=10, full_scan_max_chars=24000),
    )
    monkeypatch.setattr(
        table_stats,
        "summarize",
        lambda path, file_format: "表格共 477 行，表头 1 行，数据行 476 行",
    )

    agent.expand_evidence_for_full_document()

    context = agent.build_context()
    assert "文件统计" in context
    assert "数据行 476 行" in context


def test_full_document_scan_can_limit_to_one_document(monkeypatch) -> None:
    """短主题词只扫排名最高的文档，避免把无关文件全塞进上下文。"""
    chunk = _chunk()
    document = _document()
    agent = DocumentQAAgent.__new__(DocumentQAAgent)
    agent.db = None
    agent.collection = SimpleNamespace(id=uuid4())
    agent.full_scan_chunks = 0
    agent.table_stats = {}
    agent.evidence = [
        EvidenceItem(
            index=1, chunk=chunk, document=document, rrf_score=1.0, query_indices={0}
        )
    ]
    agent._chunks = {}
    agent._chunk_queries = {}
    captured: dict = {}

    def fake_fetch(*args, **kwargs):
        captured.update(kwargs)
        return [(chunk, document)]

    monkeypatch.setattr(full_doc, "fetch_document_chunks", fake_fetch)
    monkeypatch.setattr(
        "app.services.agent.get_settings",
        lambda: SimpleNamespace(full_scan_max_chunks=10, full_scan_max_chars=24000),
    )

    agent.expand_evidence_for_full_document(document_ids=[document.id])

    assert captured["document_ids"] == [document.id]
