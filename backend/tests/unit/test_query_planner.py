"""单元测试：查询规划与子问题拆分。"""

from types import SimpleNamespace
from uuid import UUID

from app.core.errors import AppError
from app.services.query_planner import (
    extract_document_ids,
    history_for_question,
    looks_compound,
    looks_followup,
    looks_simple_fact,
    parse_queries,
    plan_queries,
    split_long_query,
)

DOC_A = UUID("00000000-0000-0000-0000-0000000000a1")
DOC_B = UUID("00000000-0000-0000-0000-0000000000b2")


def test_extract_document_ids_matches_explicit_filename() -> None:
    documents = [(DOC_A, "项目风险报告.pdf"), (DOC_B, "预算说明.docx")]
    assert extract_document_ids(
        "请只根据项目风险报告.pdf 回答", documents
    ) == [DOC_A]


def test_extract_document_ids_matches_long_stem() -> None:
    documents = [(DOC_A, "2026年度项目风险报告.pdf")]
    assert extract_document_ids("2026年度项目风险报告里怎么说的？", documents) == [DOC_A]


def test_extract_document_ids_ignores_short_or_absent_names() -> None:
    documents = [(DOC_A, "报告.pdf"), (DOC_B, "预算说明.docx")]
    assert extract_document_ids("报告中提到了什么？", documents) is None


def test_extract_document_ids_returns_empty_for_missing_explicit_file() -> None:
    documents = [(DOC_A, "项目风险报告.pdf")]
    assert extract_document_ids("请根据不存在.pdf 回答", documents) == []


def test_extract_document_ids_is_case_insensitive() -> None:
    documents = [(DOC_A, "Annual-Report.pdf")]
    assert extract_document_ids("annual-report.pdf 的结论", documents) == [DOC_A]


def test_parse_queries_reads_json() -> None:
    raw = '{"queries": ["第一个子问题", "第二子问题"]}'
    assert parse_queries(raw, "原问题") == ["第一个子问题", "第二子问题"]


def test_parse_queries_tolerates_code_fence() -> None:
    raw = '```json\n{"queries": ["改写后的问题"]}\n```'
    assert parse_queries(raw, "原问题") == ["改写后的问题"]


def test_parse_queries_falls_back_on_invalid_output() -> None:
    assert parse_queries("不是 JSON", "原问题") == ["原问题"]
    assert parse_queries('{"queries": []}', "原问题") == ["原问题"]
    assert parse_queries('{"queries": ["", "有效问题"]}', "原问题") == ["有效问题"]


def test_parse_queries_limits_count() -> None:
    raw = '{"queries": ["一", "二", "三", "四", "五"]}'
    assert len(parse_queries(raw, "原问题")) == 4


def test_looks_compound_detects_markers() -> None:
    assert looks_compound("分别说明两份报告的结论以及风险")
    assert not looks_compound("项目的主要风险是什么")


def test_looks_followup_detects_pronouns() -> None:
    assert looks_followup("它后来怎么样了？")
    assert looks_followup("那么这份报告的数据呢？")
    assert not looks_followup("项目的主要风险是什么")


def test_looks_followup_skips_long_self_contained_question() -> None:
    question = "这个项目在进度、成本、质量和人员方面存在哪些主要风险以及分别有哪些应对措施？"
    assert not looks_followup(question)


def test_looks_simple_fact_only_accepts_short_plain_questions() -> None:
    assert looks_simple_fact("项目正式上线日期是什么时候？")
    assert looks_simple_fact("七步全景里第 5 步用什么模型？")
    # 含复合标记或指代承接词的问题仍走改写，避免漏掉子问题。
    assert not looks_simple_fact("上线日期以及总预算分别是多少？")
    assert not looks_simple_fact("它后来怎么样了？")
    # 超过 40 字的长问题不判为简单事实题。
    assert not looks_simple_fact("请结合资料说明" + "甲" * 40 + "的结论")
    assert not looks_simple_fact("")


def test_plan_queries_skips_model_for_simple_fact_question(monkeypatch) -> None:
    def _boom(*_args, **_kwargs):
        raise AssertionError("简单事实问题不应调用改写模型")

    monkeypatch.setattr("app.services.query_planner.model_provider.chat_completion", _boom)
    config = SimpleNamespace(
        id=UUID("00000000-0000-0000-0000-0000000000c3"),
        api_key_ciphertext="",
        key_version=1,
        chat_model="deepseek-flash",
    )

    assert plan_queries("项目正式上线日期是什么时候？", [], config) == [
        "项目正式上线日期是什么时候？"
    ]


def test_history_for_question_drops_previous_topic_for_standalone_question() -> None:
    history = [
        SimpleNamespace(role="user", content="诗人甲是谁？"),
        SimpleNamespace(role="assistant", content="当前资料无法确认。"),
    ]

    assert history_for_question("七步全景", history) == []
    assert history_for_question("诗人甲是谁？", history) == []


def test_history_for_question_keeps_context_for_followup() -> None:
    history = [SimpleNamespace(role="user", content="诗人甲是谁？")]

    assert history_for_question("它生活在哪个朝代？", history) == history
    assert history_for_question("这个人物还有哪些作品？", history) == history
    assert history_for_question("", history) == []


def test_split_long_query_packs_sentences_without_losing_text() -> None:
    question = ("甲" * 140 + "。") * 3

    queries = split_long_query(question)

    assert len(queries) == 2
    assert all(len(query) <= 300 for query in queries)
    assert "".join(queries) == question


def test_split_long_query_handles_single_oversized_sentence() -> None:
    question = "甲" * 650

    queries = split_long_query(question)

    assert [len(query) for query in queries] == [300, 300, 50]
    assert "".join(queries) == question


def test_parse_queries_splits_long_original_when_planning_output_is_invalid() -> None:
    question = "甲" * 650

    assert parse_queries("不是 JSON", question) == split_long_query(question)
    assert parse_queries('{"queries": ["' + "乙" * 301 + '"]}', question) == split_long_query(
        question
    )


def test_plan_queries_plans_long_question_without_followup_markers(monkeypatch) -> None:
    question = "甲" * 301
    config = SimpleNamespace(
        provider_key="openai",
        api_key_ciphertext=b"ciphertext",
        key_version=1,
        chat_model="test-model",
    )
    captured: dict = {}

    def fake_chat(_spec, _key, _model, messages, **kwargs):
        captured.update(messages=messages, kwargs=kwargs)
        return '{"queries": ["第一部分", "第二部分"]}'

    monkeypatch.setattr("app.services.query_planner.model_provider.spec_for_config", lambda _config: object())
    monkeypatch.setattr("app.services.query_planner.read_secret", lambda *_: b"key")
    monkeypatch.setattr("app.services.query_planner.model_provider.chat_completion", fake_chat)

    assert plan_queries(question, [], config) == ["第一部分", "第二部分"]
    assert captured["kwargs"]["max_tokens"] >= 1000
    assert "不超过 300 字" in captured["messages"][0]["content"]


def test_plan_queries_splits_long_question_without_model_config() -> None:
    question = "甲" * 650

    assert plan_queries(question, [], None) == split_long_query(question)


def test_plan_queries_splits_long_question_when_planning_fails(monkeypatch) -> None:
    question = "甲" * 650
    config = SimpleNamespace(
        provider_key="openai",
        api_key_ciphertext=b"ciphertext",
        key_version=1,
        chat_model="test-model",
    )

    def fake_chat(*_args, **_kwargs):
        raise AppError("MODEL_UNAVAILABLE", "模型不可用")

    monkeypatch.setattr("app.services.query_planner.model_provider.spec_for_config", lambda _config: object())
    monkeypatch.setattr("app.services.query_planner.read_secret", lambda *_: b"key")
    monkeypatch.setattr("app.services.query_planner.model_provider.chat_completion", fake_chat)

    assert plan_queries(question, [], config) == split_long_query(question)


def test_plan_queries_does_not_leak_history_into_compound_question(monkeypatch) -> None:
    question = "诗人甲和诗人乙分别是谁？"
    history = [SimpleNamespace(role="user", content="东莞市某某光学科技股份有限公司招聘岗位")]
    config = SimpleNamespace(
        provider_key="openai",
        api_key_ciphertext=b"ciphertext",
        key_version=1,
        chat_model="test-model",
    )
    captured: list[dict] = []

    def fake_chat(_spec, _key, _model, messages, **_kwargs):
        captured.extend(messages)
        return '{"queries": ["诗人甲是谁", "诗人乙是谁"]}'

    monkeypatch.setattr("app.services.query_planner.model_provider.spec_for_config", lambda _config: object())
    monkeypatch.setattr("app.services.query_planner.read_secret", lambda *_: b"key")
    monkeypatch.setattr("app.services.query_planner.model_provider.chat_completion", fake_chat)

    assert plan_queries(question, history, config) == ["诗人甲是谁", "诗人乙是谁"]
    assert "某某光学" not in "\n".join(message["content"] for message in captured)
