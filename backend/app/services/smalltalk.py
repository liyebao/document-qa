"""寒暄识别：直接作答，跳过检索。"""

import re

from app.models.message import MESSAGE_ROLE_USER, Message

_GREETINGS = {
    "你好",
    "您好",
    "你好呀",
    "您好啊",
    "嗨",
    "哈喽",
    "hello",
    "hi",
    "hey",
    "早上好",
    "上午好",
    "中午好",
    "下午好",
    "晚上好",
    "早安",
    "午安",
    "晚安",
    "在吗",
    "在不在",
}
_THANKS = {"谢谢", "谢谢你", "感谢", "多谢", "辛苦了", "谢谢啦"}
_GOODBYES = {"再见", "拜拜", "告辞", "回头见", "下次见"}
_WELLBEING = {"你好吗", "您好吗", "最近怎么样", "最近可好"}
_USER_IDENTITY = {
    "我是谁",
    "我叫什么",
    "我叫什么名字",
    "我的名字是什么",
    "我的名字叫什么",
    "你知道我是谁吗",
}
_ASSISTANT_IDENTITY = {
    "你是谁",
    "你叫什么",
    "你叫什么名字",
    "你是机器人吗",
    "你是ai吗",
}
_CAPABILITIES = {
    "你能做什么",
    "你会做什么",
    "你有什么功能",
    "你怎么使用",
    "使用说明",
    "帮助",
}
_SELF_INTRO = re.compile(
    r"^(?:我叫|我的名字是|我的名字叫|请叫我|叫我|你可以叫我|我是)"
    r"([\u4e00-\u9fffA-Za-z0-9·]{1,20})$"
)
_NON_NAMES = {
    "谁",
    "什么",
    "哪",
    "哪个",
    "学生",
    "老师",
    "工程师",
    "用户",
    "中国人",
    "人",
    "机器人",
    "开发者",
}
_ORG_SUFFIXES = ("公司", "集团", "大学", "学院", "政府", "委员会", "有限公司")


def _normalize(text: str) -> str:
    return re.sub(r"[\s，。！？!?、~～]+", "", text).casefold()


def _self_intro_name(text: str) -> str | None:
    if re.search(r"[,，;；!?！？]", text.rstrip("。.!！？? ")):
        return None
    match = _SELF_INTRO.fullmatch(_normalize(text))
    if match is None:
        return None
    name = match.group(1)
    if name in _NON_NAMES or name.endswith(_ORG_SUFFIXES):
        return None
    return name


def _known_name(history: list[Message]) -> str | None:
    for message in reversed(history):
        if message.role != MESSAGE_ROLE_USER:
            continue
        name = _self_intro_name(message.content)
        if name:
            return name
    return None


def self_introduction_name(question: str) -> str | None:
    return _self_intro_name(question)


def smalltalk_reply(
    question: str, history: list[Message], display_name: str | None = None
) -> str | None:
    text = _normalize(question)
    if not text:
        return None

    name = display_name or _known_name(history)
    if text in _USER_IDENTITY:
        if name:
            return f"根据你之前的自我介绍，你叫{name}。"
        return "你还没有告诉我怎么称呼你。可以告诉我你的名字或昵称吗？"

    introduced_name = self_introduction_name(question)
    if introduced_name:
        return (
            f"你好，{introduced_name}！已记住这个称呼，"
            f"以后在不同资料库里都会用「{introduced_name}」称呼你。想了解什么？"
        )

    if name:
        normalized_name = _normalize(name)
        for greeting in _GREETINGS:
            if text in {f"{greeting}{normalized_name}", f"{normalized_name}{greeting}"}:
                return f"{name}，你好！我可以帮你检索和归纳当前知识库中的资料。你想了解什么？"

    if text in _ASSISTANT_IDENTITY:
        return "我是知识助手，可以基于当前知识库帮你检索资料、归纳内容、对比文件和统计数据。"
    if text in _CAPABILITIES:
        return (
            "我可以帮你检索主题、企业、人名或原文，归纳和对比多份文件，"
            "统计名单、薪资等表格数据。你可以直接告诉我具体问题。"
        )
    if text in _WELLBEING:
        return "我很好，谢谢关心！今天想了解什么？"
    if text in _THANKS:
        return "不客气！如果还有想确认的内容，随时问我。"
    if text in _GOODBYES:
        return "再见！需要时随时回来查询资料。"
    if text in _GREETINGS:
        if name:
            return f"{name}，你好！我可以帮你检索和归纳当前知识库中的资料。你想了解什么？"
        return "你好！我是知识助手，可以帮你检索、归纳和统计当前知识库中的资料。你想了解什么？"
    return None
