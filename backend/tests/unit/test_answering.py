"""单元测试：回答流程编排与流式事件。"""

import uuid
from datetime import UTC, datetime
from types import SimpleNamespace

from app.models.chunk import Chunk
from app.models.collection import Collection
from app.models.conversation import Conversation
from app.models.document import Document
from app.models.message import MESSAGE_ROLE_ASSISTANT, MESSAGE_STATUS_COMPLETED
from app.models.user import User
from app.services import answering
from app.services.answering import (
    INSUFFICIENT_TEXT,
    SYSTEM_PROMPT,
    DocumentQAAgent,
    _tidy_answer,
)


def _document(collection_id: uuid.UUID, name: str = "note.md") -> Document:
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


def _agent(collection: Collection) -> DocumentQAAgent:
    return DocumentQAAgent(
        db=None,  # 选择逻辑不访问数据库
        collection=collection,
        embedding_config=None,  # 选择逻辑不调用模型
        document_ids=None,
    )


def test_select_evidence_limits_context_and_reports_coverage() -> None:
    collection = Collection(id=uuid.uuid4(), user_id=uuid.uuid4(), name="测试资料集")
    document = _document(collection.id)
    agent = _agent(collection)
    chunks = [_chunk(document, ordinal) for ordinal in range(7)]
    for chunk in chunks:
        agent._chunks[chunk.id] = (chunk, document)
    ranked = [chunk.id for chunk in chunks]
    agent._ranked_lists = [ranked, ranked]
    for index, chunk in enumerate(chunks):
        agent._chunk_queries[chunk.id] = {0} if index < 5 else {1}

    evidence = agent.select_evidence()

    assert len(evidence) == 5
    assert [item.index for item in evidence] == [1, 2, 3, 4, 5]
    assert agent.coverage(2) == [True, False]


def test_select_evidence_with_no_candidates() -> None:
    collection = Collection(id=uuid.uuid4(), user_id=uuid.uuid4(), name="空资料集")
    agent = _agent(collection)

    assert agent.select_evidence() == []
    assert agent.coverage(2) == [False, False]


def test_answer_policy_requires_table_aggregation_and_topic_isolation() -> None:
    assert "先筛选对应记录，再列全该范围内的行" in SYSTEM_PROMPT
    assert "缺失值不得当作 0" in SYSTEM_PROMPT
    assert "用户切换到新人物、新公司、新文件或新事件时" in SYSTEM_PROMPT


def test_insufficient_answer_requests_concrete_clues_without_claiming_absence() -> None:
    assert "未检索到" in INSUFFICIENT_TEXT
    assert "相关文件名、完整名称、事件或时间" in INSUFFICIENT_TEXT
    assert "没有" not in INSUFFICIENT_TEXT


class _SmalltalkDB:
    def __init__(self, user: User | None = None) -> None:
        self.items: list = []
        self.user = user

    def get(self, model, _id):
        if model is User:
            return self.user
        raise AssertionError("unexpected database lookup")

    def add(self, item) -> None:
        self.items.append(item)

    def add_all(self, items) -> None:
        self.items.extend(items)

    def flush(self) -> None:
        pass

    def commit(self) -> None:
        pass

    def refresh(self, message) -> None:
        message.id = uuid.uuid4()
        message.created_at = datetime.now(UTC)
        message.retrieval_trace = {}

    def close(self) -> None:
        pass


def _smalltalk_entities() -> tuple[Conversation, Collection]:
    collection = Collection(id=uuid.uuid4(), user_id=uuid.uuid4(), name="测试资料集")
    conversation = Conversation(
        id=uuid.uuid4(), collection_id=collection.id, title="测试会话"
    )
    return conversation, collection


def test_answer_system_prompt_uses_display_name_without_treating_it_as_evidence() -> None:
    prompt = answering._answer_system_prompt("测试用户甲")

    assert "用「测试用户甲」称呼" in prompt
    assert "不要把它当作知识库事实" in prompt
    assert answering._answer_system_prompt(None) == SYSTEM_PROMPT


def test_non_streaming_answer_prompt_uses_long_term_display_name(monkeypatch) -> None:
    conversation, collection = _smalltalk_entities()
    user = User(id=conversation.user_id, email="local@localhost", display_name="测试用户甲")
    db = _SmalltalkDB(user)
    chunk = SimpleNamespace(id=uuid.uuid4(), text="原文")
    document = SimpleNamespace(id=uuid.uuid4(), filename="note.md")
    agent = SimpleNamespace(
        evidence=[SimpleNamespace(chunk=chunk, document=document)],
        build_context=lambda: "原文",
        search_planned_queries=lambda *_args: None,
        select_evidence=lambda **_kwargs: None,
            ensure_document_coverage=lambda **_kwargs: 0,
            ensure_type_coverage=lambda *_args, **_kwargs: 0,
            ensure_code_coverage=lambda *_args, **_kwargs: 0,
            ensure_table_coverage=lambda *_args, **_kwargs: 0,
            ensure_evidence_fallback=lambda **_kwargs: 0,
        fill_missing_references=lambda *_args: None,
        coverage=lambda _count: [True],
        cited_chunk_ids=lambda _used: [chunk.id],
        rerank_fallback=False,
        rerank_ms=0.0,
    )
    captured = {}

    def fake_chat(_config, messages, **_kwargs):
        captured.update(messages[0])
        return "依据资料回答。[1]"

    monkeypatch.setattr(answering, "_resolve_embedding_config", lambda *_args: object())
    monkeypatch.setattr(answering, "_resolve_chat_config", lambda *_args: object())
    monkeypatch.setattr(answering, "plan_queries", lambda *_args: ["问题"])
    monkeypatch.setattr(answering, "_resolve_document_scope", lambda *_args: (None, False))
    monkeypatch.setattr(answering, "_resolve_rerank_config", lambda *_args: None)
    monkeypatch.setattr(answering, "DocumentQAAgent", lambda *_args, **_kwargs: agent)
    monkeypatch.setattr(
        answering, "_run_tool_loop", lambda *_args: ({"tool_rounds": 0, "retrieval_calls": 0}, [])
    )
    monkeypatch.setattr(answering, "_expand_evidence", lambda *_args: None)
    monkeypatch.setattr(answering, "needs_full_document", lambda *_args: False)
    monkeypatch.setattr(answering.query_intent, "is_topic_probe", lambda *_args: False)
    monkeypatch.setattr(answering.query_intent, "alignment_hint", lambda *_args: "")
    monkeypatch.setattr(answering, "build_retrieval_trace", lambda *_args: {})
    monkeypatch.setattr(answering, "log_retrieval_trace", lambda *_args, **_kwargs: None)
    monkeypatch.setattr(answering, "source_location", lambda *_args: "note.md")
    monkeypatch.setattr(answering, "_log_answer_warnings", lambda *_args: None)
    monkeypatch.setattr(answering, "_chat", fake_chat)

    answering.answer_question(db, conversation, collection, "资料内容是什么", [])

    assert "用「测试用户甲」称呼" in captured["content"]


def test_non_streaming_smalltalk_skips_retrieval_and_saves_completed_message(
    monkeypatch,
) -> None:
    conversation, collection = _smalltalk_entities()
    user = User(id=conversation.user_id, email="local@localhost", display_name="测试用户甲")
    db = _SmalltalkDB(user)

    def fail_if_called(*_args, **_kwargs):
        raise AssertionError("日常对话不应初始化检索模型")

    monkeypatch.setattr(answering, "_resolve_embedding_config", fail_if_called)

    result = answering.answer_question(db, conversation, collection, "你好", [])

    assert "测试用户甲" in result.message.content
    assert result.message.status == MESSAGE_STATUS_COMPLETED
    assert result.message.role == MESSAGE_ROLE_ASSISTANT
    assert result.citations == []


def test_self_introduction_updates_name_for_other_collections() -> None:
    conversation, collection = _smalltalk_entities()
    other_conversation = Conversation(
        id=uuid.uuid4(),
        user_id=conversation.user_id,
        collection_id=uuid.uuid4(),
        title="另一个资料库",
    )
    other_collection = Collection(
        id=other_conversation.collection_id,
        user_id=conversation.user_id,
        name="另一个资料库",
    )
    user = User(id=conversation.user_id, email="local@localhost", display_name="测试用户甲")
    db = _SmalltalkDB(user)

    answering.answer_question(db, conversation, collection, "叫我测试用户乙", [])
    reply = answering.answer_question(db, other_conversation, other_collection, "你好", [])

    assert user.display_name == "测试用户乙"
    assert "测试用户乙" in reply.message.content


def test_streaming_smalltalk_emits_delta_and_done_without_retrieval(monkeypatch) -> None:
    conversation, collection = _smalltalk_entities()
    user = User(id=conversation.user_id, email="local@localhost")
    db = _SmalltalkDB(user)

    def get(model, object_id):
        if model is Conversation and object_id == conversation.id:
            return conversation
        if model is Collection and object_id == collection.id:
            return collection
        if model is User and object_id == user.id:
            return user
        raise AssertionError("unexpected database lookup")

    db.get = get

    def fail_if_called(*_args, **_kwargs):
        raise AssertionError("日常对话不应初始化检索模型")

    monkeypatch.setattr(answering, "SessionLocal", lambda: db)
    monkeypatch.setattr(answering, "_resolve_embedding_config", fail_if_called)

    events = list(
        answering.stream_answer(
            conversation.id, collection.id, "我是测试用户甲", [], document_scope=None
        )
    )

    assert events[0]["event"] == "delta"
    assert "测试用户甲" in events[0]["data"]["text"]
    assert events[-1]["event"] == "done"
    assert events[-1]["data"]["assistant_message"]["status"] == MESSAGE_STATUS_COMPLETED
    assert events[-1]["data"]["assistant_message"]["retrieval_trace"] == {}
    assert user.display_name == "测试用户甲"


def test_tidy_answer_corrects_declared_file_count() -> None:
    answer = """## 第一条 / 第二十一条（分属 4 份文件）

### 《甲条例》
- 第一条：甲

### 《乙条例》
- 第一条：乙

### 《丙条例》
- 第一条：丙
"""
    tidied = _tidy_answer(answer, "第一条")

    assert "分属 3 份文件" in tidied
    assert "分属 4 份文件" not in tidied
