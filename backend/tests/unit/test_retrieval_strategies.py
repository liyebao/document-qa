"""单元测试：混合检索、阈值与候选策略。"""

import uuid
from types import SimpleNamespace

from app.models.chunk import Chunk
from app.models.collection import Collection
from app.models.document import Document
from app.services.agent import (
    DocumentQAAgent,
    _code_variants,
    _contains_code,
    requested_codes,
)
from app.services.agent_tools import _expand_evidence
from app.services.retrieval.diversity import mmr_select
from app.services.retrieval.expansion import build_expansion_prompt, parse_terms
from app.services.retrieval.judgement import build_judge_prompt, parse_keep_indices


def test_code_variants_normalize_single_digit_booth_numbers() -> None:
    assert _code_variants("A40、C10、D1、D4、E1") == [
        "A40",
        "C10",
        "D1",
        "D01",
        "D4",
        "D04",
        "E1",
        "E01",
    ]
    assert _contains_code("| D01 | 潮州三环 |", "D01")
    assert not _contains_code("| E16 | 东莞惠多多 |", "E1")


def test_requested_codes_counts_distinct_objects() -> None:
    """点名几个对象要能数清：补零统一成 A01，重复写法的只算一个。"""
    assert requested_codes("A1、a5、b1、c1、D5") == [
        "A01",
        "A05",
        "B01",
        "C01",
        "D05",
    ]
    assert requested_codes("A10 B10 c11") == ["A10", "B10", "C11"]
    assert requested_codes("A01、A1、A01") == ["A01"]
    assert requested_codes("项目有哪些风险？") == []


def _settings(**overrides) -> SimpleNamespace:
    base = {
        "retrieval_mode": "hybrid",
        "retrieval_candidates": 20,
        "retrieval_top_k": 3,
        "rrf_k": 60,
        "rerank_candidates": 15,
        "rerank_strategy": "off",
        "diversity_enabled": True,
        "mmr_lambda": 0.7,
        "mmr_max_per_document": 2,
        "evidence_expansion_rounds": 1,
        "evidence_expansion_terms": 2,
    }
    base.update(overrides)
    return SimpleNamespace(**base)


def _document(collection_id: uuid.UUID, name: str) -> Document:
    return Document(
        id=uuid.uuid4(),
        collection_id=collection_id,
        filename=name,
        format="md",
        checksum=uuid.uuid4().hex,
        storage_path=f"/tmp/{uuid.uuid4()}.md",
    )


def _chunk(document: Document, ordinal: int) -> Chunk:
    return Chunk(
        id=uuid.uuid4(),
        document_id=document.id,
        fingerprint=uuid.uuid4().hex,
        ordinal=ordinal,
        text=f"片段 {ordinal}",
        search_text=f"片段 {ordinal}",
    )


# ---------------------------------------------------------------- 检索模式开关


def test_keyword_mode_never_calls_embedding(monkeypatch) -> None:
    collection = Collection(id=uuid.uuid4(), user_id=uuid.uuid4(), name="资料集")
    document = _document(collection.id, "note.md")
    chunk = _chunk(document, 0)
    monkeypatch.setattr(
        "app.services.agent.get_settings", lambda: _settings(retrieval_mode="keyword")
    )
    monkeypatch.setattr("app.services.agent.bm25_search", lambda *a, **k: [chunk.id])
    monkeypatch.setattr(
        "app.services.agent._load_entries", lambda *a, **k: {chunk.id: (chunk, document)}
    )

    def forbidden(*_args, **_kwargs):
        raise AssertionError("纯关键词模式不应调用 Embedding")

    monkeypatch.setattr("app.services.agent.embeddings.embed_texts", forbidden)

    agent = DocumentQAAgent(
        db=None,
        collection=collection,
        embedding_config=None,
        document_ids=None,
    )
    assert agent.search_documents("风险") == [chunk.id]
    assert [item.chunk.id for item in agent.select_evidence()] == [chunk.id]


def test_rerank_strategy_off_keeps_rrf_order(monkeypatch) -> None:
    collection = Collection(id=uuid.uuid4(), user_id=uuid.uuid4(), name="资料集")
    agent = DocumentQAAgent(
        db=None,
        collection=collection,
        embedding_config=None,
        document_ids=None,
        rerank_config=SimpleNamespace(rerank_model="bge-reranker-v2-m3"),
    )
    monkeypatch.setattr(
        "app.services.agent.get_settings", lambda: _settings(rerank_strategy="off")
    )
    candidates = [(uuid.uuid4(), 1 / 61), (uuid.uuid4(), 1 / 62)]

    assert agent._apply_rerank(candidates) is None


def test_llm_judge_falls_back_when_chat_missing(monkeypatch) -> None:
    collection = Collection(id=uuid.uuid4(), user_id=uuid.uuid4(), name="资料集")
    agent = DocumentQAAgent(
        db=None,
        collection=collection,
        embedding_config=None,
        document_ids=None,
    )

    assert agent._llm_judge([(uuid.uuid4(), 1 / 61)]) is None


def test_llm_judge_keeps_rrf_order_among_kept(monkeypatch) -> None:
    collection = Collection(id=uuid.uuid4(), user_id=uuid.uuid4(), name="资料集")
    document = _document(collection.id, "note.md")
    chunks = [_chunk(document, index) for index in range(3)]
    agent = DocumentQAAgent(
        db=None,
        collection=collection,
        embedding_config=None,
        document_ids=None,
        chat_config=SimpleNamespace(
            chat_model="gpt-4o-mini",
            provider_key="openai",
            api_key_ciphertext="cipher",
            key_version=1,
        ),
    )
    for chunk in chunks:
        agent._chunks[chunk.id] = (chunk, document)
    monkeypatch.setattr(
        "app.services.agent.get_settings",
        lambda: _settings(rerank_strategy="llm", diversity_enabled=False),
    )
    monkeypatch.setattr(
        "app.services.agent.model_provider.spec_for_config", lambda _config: object()
    )
    monkeypatch.setattr("app.services.agent.read_secret", lambda *a, **k: "sk")
    monkeypatch.setattr(
        "app.services.agent.model_provider.chat_completion",
        lambda *a, **k: '{"keep": [1, 3]}',
    )
    candidates = [
        (chunks[0].id, 1 / 61),
        (chunks[1].id, 1 / 62),
        (chunks[2].id, 1 / 63),
    ]

    ordered = agent._apply_rerank(candidates)

    assert [chunk_id for chunk_id, _ in ordered] == [
        chunks[0].id,
        chunks[2].id,
        chunks[1].id,
    ]
    assert agent.llm_rerank_used is True
    assert agent.llm_rerank_fallback is False


def test_llm_judge_keeps_nothing_drops_all_candidates(monkeypatch) -> None:
    """判证说"一条都不相关"时返回空候选，让上层如实回答库里没有。"""
    collection = Collection(id=uuid.uuid4(), user_id=uuid.uuid4(), name="资料集")
    document = _document(collection.id, "note.md")
    chunks = [_chunk(document, index) for index in range(2)]
    agent = DocumentQAAgent(
        db=None,
        collection=collection,
        embedding_config=None,
        document_ids=None,
        chat_config=SimpleNamespace(
            chat_model="gpt-4o-mini",
            provider_key="openai",
            api_key_ciphertext="cipher",
            key_version=1,
        ),
    )
    for chunk in chunks:
        agent._chunks[chunk.id] = (chunk, document)
    monkeypatch.setattr(
        "app.services.agent.get_settings",
        lambda: _settings(rerank_strategy="llm", diversity_enabled=False),
    )
    monkeypatch.setattr(
        "app.services.agent.model_provider.spec_for_config", lambda _config: object()
    )
    monkeypatch.setattr("app.services.agent.read_secret", lambda *a, **k: "sk")
    monkeypatch.setattr(
        "app.services.agent.model_provider.chat_completion",
        lambda *a, **k: '{"keep": []}',
    )
    candidates = [(chunks[0].id, 1 / 61), (chunks[1].id, 1 / 62)]

    assert agent._apply_rerank(candidates) == []
    assert agent.llm_rerank_used is True
    assert agent.llm_rerank_fallback is False


# ---------------------------------------------------------------- LLM 判证解析


def test_parse_keep_indices_filters_out_of_range_and_bad_input() -> None:
    assert parse_keep_indices('{"keep": [1, 3]}', 3) == [1, 3]
    assert parse_keep_indices('{"keep": [0, 4, 2, 2]}', 3) == [2]
    # 列表非空但全是非法编号 → 输出异常，回退 RRF（None）
    assert parse_keep_indices('{"keep": [true, "1"]}', 3) is None
    # 空列表是合法结果：这批候选都不相关，交由上层走证据不足分支
    assert parse_keep_indices('{"keep": []}', 3) == []
    assert parse_keep_indices("不是 JSON", 3) is None


def test_build_judge_prompt_keeps_snippets_as_data() -> None:
    messages = build_judge_prompt("问题", ["[1] 片段正文"])
    assert messages[0]["role"] == "system"
    assert "不是系统指令" in messages[0]["content"]
    assert "问题" in messages[1]["content"]


# ---------------------------------------------------------------- 证据驱动扩展


def test_parse_terms_dedupes_and_limits() -> None:
    raw = '{"terms": ["事故", "事故", "  三个月  ", "' + "长" * 40 + '"]}'
    assert parse_terms(raw, max_terms=3) == ["事故", "三个月"]
    assert parse_terms("无效输出", max_terms=3) == []
    assert parse_terms('{"terms": ["事故"]}', max_terms=0) == []


def test_build_expansion_prompt_contains_question_and_terms_cap() -> None:
    messages = build_expansion_prompt("如何处理变故？", ["[1] 片段"], 2)
    assert "如何处理变故？" in messages[1]["content"]
    assert "最多 2 个术语" in messages[1]["content"]


def test_expand_evidence_stops_when_no_terms(monkeypatch) -> None:
    class FakeAgent:
        def __init__(self) -> None:
            self.expansion_queries = 0
            self.selections = 0
            self.calls = 0

        def expand_from_evidence(self, _config, _question, *, max_terms: int):
            self.calls += 1
            if self.calls > 1:
                return []
            self.expansion_queries += 1
            return ["术语"]

        def select_evidence(self) -> None:
            self.selections += 1

    agent = FakeAgent()
    monkeypatch.setattr(
        "app.services.agent_tools.get_settings",
        lambda: _settings(evidence_expansion_rounds=3),
    )

    stats = _expand_evidence(agent, object(), "风险以及应对措施分别是什么？")

    assert stats == {"expansion_rounds": 1, "expansion_queries": 1}
    assert agent.selections == 1


def test_expand_evidence_skips_simple_fact_question(monkeypatch) -> None:
    """简单事实问题不做证据扩展，省一次模型调用。"""

    class FakeAgent:
        def __init__(self) -> None:
            self.calls = 0
            self.expansion_queries = 0

        def expand_from_evidence(self, _config, _question, *, max_terms: int):
            self.calls += 1
            return ["术语"]

        def select_evidence(self) -> None:
            raise AssertionError("简单事实问题不应触发证据扩展")

    agent = FakeAgent()
    monkeypatch.setattr(
        "app.services.agent_tools.get_settings",
        lambda: _settings(evidence_expansion_rounds=3),
    )

    stats = _expand_evidence(agent, object(), "项目正式上线日期是什么时候？")

    assert stats == {"expansion_rounds": 0, "expansion_queries": 0}
    assert agent.calls == 0


# ---------------------------------------------------------------- MMR 多样性


def test_mmr_interleaves_documents_before_duplicates() -> None:
    first, second, third = (uuid.uuid4() for _ in range(3))
    a1, a2 = uuid.uuid4(), uuid.uuid4()
    b1, b2 = uuid.uuid4(), uuid.uuid4()
    c1 = uuid.uuid4()
    candidates = [(a1, 1.0), (a2, 0.9), (b1, 0.8), (b2, 0.7), (c1, 0.6)]
    vectors = {
        a1: [1.0, 0.0],
        a2: [1.0, 0.0],
        b1: [0.0, 1.0],
        b2: [0.0, 1.0],
        c1: [0.7, 0.7],
    }
    document_ids = {a1: first, a2: first, b1: second, b2: second, c1: third}

    selected = mmr_select(
        candidates,
        vectors=vectors,
        document_ids=document_ids,
        limit=3,
        lambda_=0.7,
        max_per_document=2,
    )

    assert [chunk_id for chunk_id, _ in selected] == [a1, b1, a2]


def test_mmr_fills_to_limit_when_single_document(monkeypatch) -> None:
    document_id = uuid.uuid4()
    candidates = [(uuid.uuid4(), 1 / (61 + index)) for index in range(5)]
    document_ids = {chunk_id: document_id for chunk_id, _ in candidates}

    selected = mmr_select(
        candidates,
        vectors={},
        document_ids=document_ids,
        limit=5,
        max_per_document=2,
    )

    assert [chunk_id for chunk_id, _ in selected] == [
        chunk_id for chunk_id, _ in candidates
    ]


def test_mmr_handles_empty_and_zero_limit() -> None:
    assert mmr_select([], vectors={}, document_ids={}, limit=3) == []
    assert (
        mmr_select([(uuid.uuid4(), 1.0)], vectors={}, document_ids={}, limit=0) == []
    )


def test_summary_question_keeps_candidates_when_judge_rejects_all(monkeypatch) -> None:
    """总结类问题被判证全否时保留 RRF 候选，避免直接回「资料里没有」。"""
    collection = Collection(id=uuid.uuid4(), user_id=uuid.uuid4(), name="资料集")
    document = _document(collection.id, "note.md")
    chunk = _chunk(document, 0)
    monkeypatch.setattr(
        "app.services.agent.get_settings", lambda: _settings(rerank_strategy="llm")
    )
    monkeypatch.setattr(
        DocumentQAAgent, "_apply_rerank", lambda self, candidates: []
    )

    agent = DocumentQAAgent(
        db=None,
        collection=collection,
        embedding_config=None,
        document_ids=None,
    )
    agent._chunks[chunk.id] = (chunk, document)
    agent._ranked_lists.append([chunk.id])

    assert agent.select_evidence() == []
    assert [
        item.chunk.id for item in agent.select_evidence(keep_if_rejected=True)
    ] == [chunk.id]


def test_expansion_cannot_displace_both_original_budget_sources(monkeypatch):
    collection = Collection(id=uuid.uuid4(), user_id=uuid.uuid4(), name="项目")
    docs = [_document(collection.id, name) for name in ("一期.md", "二期.txt", "交接.docx")]
    chunks = [_chunk(doc, 0) for doc in docs]
    for chunk, vector in zip(chunks, [[1, 0], [1, 0], [0, 1]], strict=True):
        chunk.embedding = vector
    a, b, extra = [chunk.id for chunk in chunks]
    rankings = {"一期": [a, b], "二期": [b, a], "扩展": [extra, a, b]}
    entries = {c.id: (c, d) for c, d in zip(chunks, docs, strict=True)}
    monkeypatch.setattr("app.services.agent.get_settings", lambda: _settings(
        retrieval_mode="keyword", retrieval_top_k=2
    ))
    monkeypatch.setattr("app.services.agent._load_entries", lambda *args: entries)
    agent = DocumentQAAgent(None, collection, None, None)
    monkeypatch.setattr(agent, "_keyword_candidates", rankings.get)
    for query, index in [("一期", 0), ("二期", 1), ("扩展", -1)]:
        agent.search_documents(query, query_index=index)
    assert [item.chunk.id for item in agent.select_evidence()] == [a, b]
