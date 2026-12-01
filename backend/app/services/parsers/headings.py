"""跨格式共用的「编号型标题」识别规则。

PDF、DOC 这类格式拿不到字号和样式信息，只能靠「第X章、一、、（一）、1.2、
附录」这类编号判断层级；把规则抽成独立模块，多个解析器共用同一套判定，
避免不同格式对同一行文字给出不同的标题路径。
"""

from __future__ import annotations

import re

from app.services.parsers.base import TextBlock, normalize_text

# 只有编号足以说明层级；靠字号区分的版式不在正则里猜。
_CHAPTER = re.compile(r"^第\s*[〇零一二三四五六七八九十百千0-9]+\s*(章|节|篇|部分)\s*\S*")
_APPENDIX = re.compile(r"^附\s*录\s*[A-Za-z〇零一二三四五六七八九十0-9]*\s*\S*")
_CN_TOP = re.compile(r"^[一二三四五六七八九十]+\s*[、.．]\s*\S+")
_CN_SUB = re.compile(r"^[（(][一二三四五六七八九十]+[）)]\s*\S+")
# 「第一条　为了……制定本条例。」：法规按条编号、没有「第X章」时，条文号
# 就是唯一能定位的层级。条号后面必须跟空白、行尾或另一个条号（PDF 常把条号
# 抽重），避免把「第三条中规定」这类正文引用误判成标题。
_ARTICLE = re.compile(r"^第\s*[〇零一二三四五六七八九十百千0-9]+\s*条")
# 条文标题只取到第一个句读：整条正文太长，不能整行当标题。
_ARTICLE_TITLE_MAX = 32
_ARTICLE_STOPS = "，。；：、"


def _article_match(text: str) -> re.Match[str] | None:
    match = _ARTICLE.match(text)
    if match is None:
        return None
    rest = text[match.end() :]
    if rest and not (rest[0].isspace() or rest.startswith("第")):
        return None
    return match

# 每段编号最多两位：文档编号极少超过 99，而「2024.10.01」「2024 年」这类
# 正文日期一旦被当成标题，会把真正的章标题从标题栈里顶掉。
_NUM_MULTI = re.compile(r"^(\d{1,2}(?:\.\d{1,2}){1,3})\s*[、.．]?\s*(\S.*)$")
_NUM_SINGLE = re.compile(r"^(\d{1,3})\s*[、.．]\s*(\S.*)$")
_NUM_SPACE = re.compile(r"^(\d{1,2})\s+(\S.*)$")
# 编号后面跟这些词时几乎一定是正文里的数值（3.14 是圆周率 / 12.5% / 2024 年），
# 不是小节标题。
_NUM_TEXT_STOPWORDS = ("是", "为", "约", "等于", "占", "倍", "%", "％", "年", "月", "日", "元", "万", "亿")
_SENTENCE_MARKS = "。！？；"

MAX_HEADING_LENGTH = 60


def collapse_repeated_text(text: str) -> str:
    """把「整行被原样抄了两遍」的文本折半。

    pypdf 对双栏版式/页眉重复的 PDF 常把同一行提取两次（「第四章　财产的管理
    和使用第四章　财产的管理和使用」）；原样入库会让标题路径与正文都带上重复，
    检索时又变成两份词频。
    """
    compact = text.strip()
    length = len(compact)
    if length < 8 or length % 2:
        return compact
    half = length // 2
    left, right = compact[:half], compact[half:]
    return left if left == right else compact


def collapse_article_prefix(text: str) -> str:
    """去掉条号的重复前缀。

    法规 PDF 里同一行的条号常被抽取两次（「第三条第三条　保护……」），整行
    并没有被复制，所以 ``collapse_repeated_text`` 抓不到；不处理的话条号既
    进不了标题栈，正文里也会留下重复。
    """
    match = _article_match(text)
    if not match:
        return text
    token = match.group(0)
    rest = text[len(token) :]
    if rest.startswith(token):
        return token + rest[len(token) :]
    return text


def _article_title(text: str) -> str:
    """把「第一条　为了保护……，制定本条例。」裁成可当标题的一小段。"""
    head = text[:_ARTICLE_TITLE_MAX]
    for mark in _ARTICLE_STOPS:
        index = head.find(mark)
        if index > 0:
            head = head[:index]
            break
    return head.strip()


def heading_for(line: str, stack: list[tuple[int, str]]) -> tuple[int, str] | None:
    """判断一行是否是标题，返回 (层级, 标题文本)。

    ``stack`` 是当前标题栈，用来处理“第一章”下面的“一、”“（一）”这类
    相对层级；层级只影响标题路径的裁剪，不影响正文。
    """
    text = collapse_article_prefix(collapse_repeated_text(line))
    if not text:
        return None
    # 条文要在长度判定之前处理：整条正文常常超过 60 字，但条号本身就是标题。
    if _article_match(text):
        # 条是同一章下的兄弟节点，不能一条套一条：层级取「最近的章/节」的下一级，
        # 没有章的时候条本身就是顶层。
        parents = [
            level
            for level, title in stack
            if _CHAPTER.match(title) or _APPENDIX.match(title)
        ]
        return (min(max(parents) + 1, 4) if parents else 1), _article_title(text)
    if len(text) > MAX_HEADING_LENGTH:
        return None
    if any(mark in text for mark in _SENTENCE_MARKS):
        return None
    if text.endswith(("，", ",", "、", "：", ":")):
        return None

    chapter = _CHAPTER.match(text)
    if chapter:
        return (2 if chapter.group(1) == "节" else 1), text
    if _APPENDIX.match(text):
        return 1, text
    if _CN_TOP.match(text):
        level = 2 if any(lv == 1 for lv, _ in stack) else 1
        return level, text
    if _CN_SUB.match(text):
        # 条内分项彼此是同级，不能层层加深：按「（二）」再加深一级的话，
        # 一个条文里的（一）…（六）会串成六级路径，永远退不出来。
        parent = max(
            (lv for lv, title in stack if not _CN_SUB.match(title)), default=0
        )
        return parent + 1, text

    multi = _NUM_MULTI.match(text)
    if multi:
        if multi.group(2).startswith(_NUM_TEXT_STOPWORDS):
            return None
        return min(multi.group(1).count(".") + 1, 4), text
    single = _NUM_SINGLE.match(text) or _NUM_SPACE.match(text)
    if single:
        title = single.group(2)
        if title.startswith(_NUM_TEXT_STOPWORDS):
            return None
        # 单级数字标题最容易和有序列表混淆：要求短、不带句读。
        if len(title) <= 30 and not any(mark in title for mark in "，,；;：:"):
            return 1, text
    return None


def push_heading(stack: list[tuple[int, str]], level: int, title: str) -> None:
    """把标题压入标题栈，并裁掉层级不低于它的旧标题。"""
    stack[:] = [(lv, item) for lv, item in stack if lv < level]
    stack.append((level, title))


def is_inline_heading(line: str) -> bool:
    """「（一）……」这类编号是条内分项，不是章节标题。

    它们既标识层级，本身又是正文：法律条文的「（一）监督理事会……」下一行
    往往接着「和会计资料；」。按纯标题处理会把分项首行整段丢掉，所以解析器
    要把它同时写进标题栈和正文。
    """
    return bool(
        _CN_SUB.match(line.strip()) or _ARTICLE.match(line.strip())
    )


def heading_path(stack: list[tuple[int, str]], *, content: str | None = None) -> str:
    """把标题栈拼成路径。

    传入 ``content`` 时，尾部的「（一）……」只在正文确实从这一项开始时才算
    章节标号：条内分项是正文的一部分，不能一直挂在后面每一块上——否则
    「第三章」末尾的「（五）将受益人……」会变成后续好几页的章节名。
    """
    if content is None:
        return " > ".join(title for _, title in stack)
    kept = list(stack)
    head = content.lstrip()[:12]
    while kept and _CN_SUB.match(kept[-1][1]) and not head.startswith(kept[-1][1][:6]):
        kept.pop()
    return " > ".join(title for _, title in kept)


def paragraphs_to_blocks(
    paragraphs: list[str],
    *,
    heading_prefix: str = "",
    page: int | None = None,
    stack: list[tuple[int, str]] | None = None,
) -> list[TextBlock]:
    """把纯文本段落序列转成文本块。

    DOC 只有段落文本、没有样式表信息，用同一套编号规则推断标题；
    识别为标题的段落只进入标题路径，不再重复计入正文（与 PDF 一致，
    标题文本仍会通过 ``heading_path`` 进入检索用的 search_text）。

    传入 ``stack`` 可跨页复用标题栈，语义与 PDF 的 ``_blocks_from_page`` 一致。
    """
    if stack is None:
        stack = []
    prefix = [item for item in heading_prefix.split(" > ") if item]
    blocks: list[TextBlock] = []
    buffer: list[str] = []

    def flush() -> None:
        content = normalize_text("\n".join(buffer))
        buffer.clear()
        if not content:
            return
        parts = [*prefix, heading_path(stack, content=content)] if stack else prefix
        blocks.append(
            TextBlock(
                text=content,
                page=page,
                heading_path=" > ".join(part for part in parts if part),
            )
        )

    for paragraph in paragraphs:
        text = paragraph.strip()
        if not text:
            flush()
            continue
        heading = heading_for(text, stack)
        if heading is not None:
            flush()
            push_heading(stack, *heading)
            # 与 PDF 一致：条内分项要保留在正文里，否则分项首行会整段丢失。
            if is_inline_heading(text):
                buffer.append(text)
            continue
        buffer.append(text)

    flush()
    return blocks
