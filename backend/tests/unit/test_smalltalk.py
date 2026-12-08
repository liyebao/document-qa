"""单元测试：寒暄识别与直接作答。"""

from types import SimpleNamespace

import pytest

from app.services.smalltalk import smalltalk_reply


@pytest.mark.parametrize("question", ["你好", "您好！", "嗨", "hello", "早上好", "在吗？"])
def test_greetings_get_direct_reply(question: str) -> None:
    reply = smalltalk_reply(question, [])

    assert reply is not None
    assert "知识" in reply


def test_self_introduction_is_acknowledged_without_claiming_profile_memory() -> None:
    reply = smalltalk_reply("我是测试用户甲", [])

    assert reply is not None
    assert "测试用户甲" in reply
    assert "不同资料库" in reply
    assert "查询你的个人资料" not in reply


def test_persisted_display_name_takes_priority_over_conversation_history() -> None:
    history = [SimpleNamespace(role="user", content="我叫旧称呼")]

    reply = smalltalk_reply("你好", history, display_name="测试用户甲")

    assert reply is not None
    assert "测试用户甲" in reply
    assert "旧称呼" not in reply


def test_new_self_introduction_replaces_persisted_display_name() -> None:
    reply = smalltalk_reply("叫我测试用户乙", [], display_name="测试用户甲")

    assert reply is not None
    assert "测试用户乙" in reply
    assert "测试用户甲" not in reply


def test_greeting_uses_name_from_current_conversation_history() -> None:
    history = [SimpleNamespace(role="user", content="我是测试用户甲")]

    reply = smalltalk_reply("你好", history)

    assert reply is not None
    assert "测试用户甲" in reply


@pytest.mark.parametrize("question", ["你好，测试用户甲", "测试用户甲，你好", "hello 测试用户甲"])
def test_named_greeting_uses_known_name(question: str) -> None:
    history = [SimpleNamespace(role="user", content="我是测试用户甲")]

    reply = smalltalk_reply(question, history)

    assert reply is not None
    assert "测试用户甲" in reply


def test_unknown_named_greeting_still_uses_rag() -> None:
    assert smalltalk_reply("你好，测试用户甲", []) is None


def test_user_identity_uses_known_name_or_asks_for_it() -> None:
    assert "还没有告诉我" in (smalltalk_reply("我是谁", []) or "")
    history = [SimpleNamespace(role="user", content="我叫测试用户甲")]

    assert "测试用户甲" in (smalltalk_reply("我叫什么", history) or "")


def test_assistant_identity_and_capabilities_are_direct_answers() -> None:
    assert "知识助手" in (smalltalk_reply("你是谁", []) or "")
    assert "统计" in (smalltalk_reply("你能做什么", []) or "")


@pytest.mark.parametrize(
    "question",
    [
        "你会干什么",
        "你都会干什么",
        "你能干啥",
        "你有什么功能",
        "你能帮我做什么",
        "介绍一下你自己",
    ],
)
def test_daily_capability_questions_do_not_trigger_rag(question: str) -> None:
    reply = smalltalk_reply(question, [])

    assert reply is not None
    assert "查找" in reply or "知识助手" in reply
    assert "资料外" in reply or "知识库" in reply


def test_live_weather_is_explained_as_unavailable_without_rag() -> None:
    reply = smalltalk_reply("今天天气怎么样", [])

    assert reply is not None
    assert "不能联网" in reply


def test_weather_question_about_documents_still_uses_rag() -> None:
    assert smalltalk_reply("资料里的天气预警有哪些", []) is None


def test_thanks_and_goodbye_get_direct_replies() -> None:
    assert "不客气" in (smalltalk_reply("谢谢", []) or "")
    assert "再见" in (smalltalk_reply("拜拜", []) or "")


@pytest.mark.parametrize(
    "question",
    [
        "你好，诗人甲是谁？",
        "谢谢，A40 展位对应哪家公司？",
        "我是测试用户甲，诗人甲是谁？",
        "你好吗，资料里的安全权限有哪些？",
        "测试用户甲是谁？",
    ],
)
def test_mixed_or_knowledge_questions_still_use_rag(question: str) -> None:
    assert smalltalk_reply(question, []) is None
