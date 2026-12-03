"""单元测试：片段前后文拼装。"""

import uuid
from types import SimpleNamespace

from app.models.chunk import Chunk
from app.models.collection import Collection
from app.models.document import Document
from app.services.agent import DocumentQAAgent, EvidenceItem


def _settings(**overrides) -> SimpleNamespace:
    base = {
        "neighbor_context_enabled": True,
        "neighbor_context_chars": 400,
        "neighbor_context_total_chars": 1200,
        "neighbor_context_span": 2,
    }
    base.update(overrides)
    return SimpleNamespace(**base)


def _document() -> Document:
    return Document(
        id=uuid.uuid4(),
        collection_id=uuid.uuid4(),
        filename="手册.md",
        format="md",
        checksum=uuid.uuid4().hex,
        storage_path=f"/tmp/{uuid.uuid4()}.md",
    )


def _chunk(document: Document, ordinal: int, text: str, heading: str = "章") -> Chunk:
    return Chunk(
        id=uuid.uuid4(),
        document_id=document.id,
        fingerprint=uuid.uuid4().hex,
        ordinal=ordinal,
        text=text,
        search_text=text,
        heading_path=heading,
    )


def _agent_with_evidence(entries: list[tuple[Document, Chunk]]) -> DocumentQAAgent:
    collection = Collection(id=uuid.uuid4(), user_id=uuid.uuid4(), name="资料集")
    agent = DocumentQAAgent(
        db=object(),
        collection=collection,
        embedding_config=None,
        document_ids=None,
    )
    for index, (document, chunk) in enumerate(entries, start=1):
        agent.evidence.append(
            EvidenceItem(index=index, chunk=chunk, document=document, rrf_score=1.0)
        )
    return agent


def test_section_context_expands_same_heading_neighbors(monkeypatch) -> None:
    monkeypatch.setattr("app.services.agent.get_settings", lambda: _settings())
    document = _document()
    hit = _chunk(document, 3, "命中片段")
    agent = _agent_with_evidence([(document, hit)])
    rows = {1: "一", 2: "二", 3: "命中片段", 4: "四", 5: "五"}
    agent._section_rows = lambda document_id, heading, low, high: [
        (ordinal, text)
        for ordinal, text in rows.items()
        if low <= ordinal <= high and heading == "章"
    ]

    windows = agent._section_context()

    assert windows == {(document.id, 3): ("一\n二", "四\n五")}


def test_section_context_skips_evidence_and_reused_neighbors(monkeypatch) -> None:
    monkeypatch.setattr("app.services.agent.get_settings", lambda: _settings())
    document = _document()
    first = _chunk(document, 3, "命中甲")
    second = _chunk(document, 5, "命中乙")
    agent = _agent_with_evidence([(document, first), (document, second)])
    rows = {1: "一", 2: "二", 3: "命中甲", 4: "四", 5: "命中乙", 6: "六", 7: "七"}
    agent._section_rows = lambda document_id, heading, low, high: [
        (ordinal, text)
        for ordinal, text in rows.items()
        if low <= ordinal <= high and heading == "章"
    ]

    windows = agent._section_context()

    # 4 只补一次；证据片段自身（3、5）不再作为补充。
    assert windows[document.id, 3] == ("一\n二", "四")
    assert windows[document.id, 5] == ("", "六\n七")


def test_section_context_trims_partial_neighbor_toward_hit(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.services.agent.get_settings",
        lambda: _settings(neighbor_context_chars=4),
    )
    document = _document()
    hit = _chunk(document, 2, "命中")
    agent = _agent_with_evidence([(document, hit)])
    agent._section_rows = lambda document_id, heading, low, high: [
        (1, "ABCDEFG"),
        (2, "命中"),
    ]

    windows = agent._section_context()

    # 上文预算不足时保留靠近命中片段的一侧（尾部）。
    assert windows == {(document.id, 2): ("DEFG", "")}


def test_section_context_stops_when_total_budget_exhausted(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.services.agent.get_settings",
        lambda: _settings(
            neighbor_context_chars=10,
            neighbor_context_total_chars=10,
            neighbor_context_span=1,
        ),
    )
    document = _document()
    first = _chunk(document, 2, "命中甲")
    second = _chunk(document, 5, "命中乙")
    agent = _agent_with_evidence([(document, first), (document, second)])
    rows = {1: "甲乙丙", 2: "命中甲", 3: "丁戊己", 4: "庚辛壬", 5: "命中乙", 6: "子丑寅"}
    agent._section_rows = lambda document_id, heading, low, high: [
        (ordinal, text)
        for ordinal, text in rows.items()
        if low <= ordinal <= high and heading == "章"
    ]

    windows = agent._section_context()

    assert windows[document.id, 2] == ("甲乙丙", "丁戊己")
    # 剩余预算 4：前后各分 2 个字，之后再无预算可用。
    assert windows[document.id, 5] == ("辛壬", "子丑")


def test_section_context_splits_budget_between_both_sides(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.services.agent.get_settings",
        lambda: _settings(neighbor_context_chars=6, neighbor_context_span=1),
    )
    document = _document()
    hit = _chunk(document, 2, "命中")
    agent = _agent_with_evidence([(document, hit)])
    agent._section_rows = lambda document_id, heading, low, high: [
        (1, "ABCDEFGHIJ"),
        (2, "命中"),
        (3, "KLMNOPQRST"),
    ]

    windows = agent._section_context()

    # 单条预算 6：上文取尾 3 个字，下文取头 3 个字，各自靠近命中片段的一侧。
    assert windows == {(document.id, 2): ("HIJ", "KLM")}


def test_section_context_disabled_returns_empty(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.services.agent.get_settings",
        lambda: _settings(neighbor_context_enabled=False),
    )
    document = _document()
    hit = _chunk(document, 2, "命中")
    agent = _agent_with_evidence([(document, hit)])

    assert agent._section_context() == {}


def test_build_context_marks_section_context_as_secondary(monkeypatch) -> None:
    monkeypatch.setattr("app.services.agent.get_settings", lambda: _settings())
    document = _document()
    hit = _chunk(document, 2, "命中片段正文")
    agent = _agent_with_evidence([(document, hit)])
    agent._section_rows = lambda document_id, heading, low, high: [
        (1, "上文引导句"),
        (2, "命中片段正文"),
        (3, "下文分项"),
    ]

    context = agent.build_context()

    assert "命中片段正文" in context
    assert "（同章节上文，只作衔接补充，不要单独引用：上文引导句）" in context
    assert "（同章节下文，只作衔接补充，不要单独引用：下文分项）" in context
