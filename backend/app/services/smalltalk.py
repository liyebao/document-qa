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
    "你会干什么",
    "你都会做什么",
    "你都会干什么",
    "你能干什么",
    "你能干嘛",
    "你会干嘛",
    "你能干啥",
    "你会干啥",
    "你会什么",
    "你会些什么",
    "你有什么功能",
    "你都有什么功能",
    "你有什么能力",
    "你能帮我做什么",
    "你能帮我什么",
    "你可以帮我做什么",
    "你能为我做什么",
    "你能帮助我什么",
    "你擅长什么",
    "你擅长做什么",
    "你怎么使用",
    "怎么用你",
    "使用说明",
    "帮助",
}
_ASSISTANT_IDENTITY.update(
    {
        "介绍一下你自己",
        "你自我介绍一下",
        "请介绍一下你自己",
        "你是什么",
    }
)
_CASUAL_CHAT = {
    "你吃饭了吗",
    "吃了吗",
    "你今天怎么样",
    "今天过得怎么样",
    "你在干什么",
    "你在干嘛",
    "你在做什么",
}
_WEATHER_WORDS = ("天气", "气温", "下雨", "下雪", "空气质量")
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
        return (
            "我是这个知识库配套的知识助手，可以基于你上传的资料帮你检索、"
            "总结、对比和统计；资料里没有的内容会直接说明。"
        )
    if text in _CAPABILITIES:
        return (
            "我可以基于当前知识库帮你：\n"
            "1. 查找：按主题、术语、人名、编号或展位找到原文，并附来源引用；\n"
            "2. 总结：概括单份文件、提取要点、核对数字、日期和表格；\n"
            "3. 对比与统计：跨文件比较、计数去重、汇总名单和薪资区间；\n"
            "4. 追问：围绕当前资料继续问班级、企业、条款或具体页面。\n\n"
            "我不会联网搜索，也不会用资料外的知识补答；图片资料暂不支持 OCR。\n"
        )
    if text in _CASUAL_CHAT:
        return "我随时在。想查资料、做总结或对比文件，直接告诉我就行。"
    if (
        any(word in text for word in _WEATHER_WORDS)
        and len(text) <= 20
        and not any(word in text for word in ("资料", "文件", "文档", "知识库"))
    ):
        return (
            "我不能联网查询实时天气。如果你把天气资料或相关文件上传到知识库，"
            "我可以帮你查找和总结。"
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
