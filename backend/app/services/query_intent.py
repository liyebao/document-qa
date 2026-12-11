"""问题意图归一化：把同一意图的不同问法收敛到同一个规范化问题。

检索对措辞敏感——同一个问题换个说法，规划出的检索词和召回结果都会变。
这里不针对具体题目做匹配，而是抽取稳定的结构信息（意图类型、点名的
条/章/节、项号），据此生成标准问法，让同义问法走同一条检索路径。

意图指纹（kind + 编号 + 项号）同时是评测口径：同一意图的所有问法指纹
应当一致，指纹不一致就说明归一化漏了一种说法，不需要人工比对答案。
"""

import re
import unicodedata
from dataclasses import dataclass

from app.core.text_utils import normalize_query
from app.services.retrieval import reference_fill

KIND_COUNT = "count"
KIND_LAST = "last"
KIND_SCOPE = "scope"
KIND_CONTENT = "content"
KIND_UNKNOWN = "unknown"

# 同一意图在不同说法里的关键词；中英文混用也归到同一类。
# 与 full_doc 的计数识别保持同一口径：换量词也还是计数问题。
_MEASURE_WORDS = "个家名位项种份条张台件户只篇章节行"
_COUNT_PATTERN = re.compile(rf"多少\s*[{_MEASURE_WORDS}]|几\s*[{_MEASURE_WORDS}]")

_COUNT_MARKERS = (
    "多少条",
    "几条",
    "多少章",
    "几章",
    "条数",
    "总数",
    "总条数",
    "总共",
    "一共",
    "共计",
    "多少页",
    "how many",
    "total number",
)
_LAST_MARKERS = (
    "最后一条",
    "最后条文",
    "末尾一条",
    "末条",
    "last article",
    "last clause",
    "final article",
)
_SCOPE_MARKERS = (
    "有哪些",
    "列出",
    "全部",
    "目录",
    "清单",
    "list all",
    "all articles",
)

_ITEM_PATTERN = re.compile(r"第\s*([0-9]+|[一二三四五六七八九十]+)\s*[项款]")
# 口语说法：「第二个分项」「第 2 小项」。
_ITEM_COLLOQUIAL = re.compile(
    r"第\s*([0-9]+|[一二三四五六七八九十]+)\s*个?\s*(?:分项|小项)"
)
_PAREN_ITEM = re.compile(r"\(\s*([0-9]+|[一二三四五六七八九十]+)\s*\)")
_EN_ITEM = re.compile(r"\b(?:item|paragraph|para)\s*([0-9]+)", re.IGNORECASE)


@dataclass(frozen=True)
class QuestionIntent:
    """一个问题的结构化意图；同义改写应当得到相同的 key。"""

    kind: str
    references: tuple[reference_fill.Reference, ...]
    items: tuple[str, ...]
    key: str
    variants: tuple[str, ...]


def normalize_text(question: str) -> str:
    """全角转半角、折叠空白，保证「７１条」「第 71 条」与「71条」等价。"""
    text = unicodedata.normalize("NFKC", question or "")
    return re.sub(r"\s+", " ", text).strip()


def _extract_items(text: str) -> tuple[str, ...]:
    tokens: list[str] = []
    for pattern in (_ITEM_PATTERN, _ITEM_COLLOQUIAL, _PAREN_ITEM, _EN_ITEM):
        for match in pattern.finditer(text):
            tokens.append(match.group(1))
    items: list[str] = []
    for token in tokens:
        label = f"第{reference_fill.normalize_number(token)}项"
        if label not in items:
            items.append(label)
    return tuple(items)


def _classify(
    text: str,
    references: tuple[reference_fill.Reference, ...],
    items: tuple[str, ...],
) -> str:
    lowered = text.casefold()
    if any(marker in lowered for marker in _LAST_MARKERS):
        return KIND_LAST
    if _COUNT_PATTERN.search(text) or any(marker in lowered for marker in _COUNT_MARKERS):
        return KIND_COUNT
    # 点名了具体编号时，问的就是这一条的内容，哪怕句子里出现「有哪些」。
    if references or items:
        return KIND_CONTENT
    if any(marker in lowered for marker in _SCOPE_MARKERS):
        return KIND_SCOPE
    return KIND_UNKNOWN


def _variants(
    kind: str,
    references: tuple[reference_fill.Reference, ...],
    items: tuple[str, ...],
) -> tuple[str, ...]:
    parts = [reference.label for reference in references] + list(items)
    if kind == KIND_CONTENT and len(references) > 1:
        # 多编号问题本身已带齐编号，再拼一条「三条编号 + 内容」只会稀释语义。
        return ()
    if kind == KIND_CONTENT and parts:
        primary = " ".join(parts) + " 内容 规定 原文"
        secondary = f"{references[0].label} 条文" if references else ""
    elif kind == KIND_COUNT:
        primary, secondary = "全文 一共 多少 条 条号 条文", ""
    elif kind == KIND_LAST:
        primary, secondary = "最后一条 条文 附则 施行", ""
    elif kind == KIND_SCOPE:
        primary, secondary = "全部 章节 目录 清单", ""
    else:
        primary, secondary = "", ""
    return tuple(variant for variant in (primary, secondary) if variant)


def understand(question: str) -> QuestionIntent:
    """把问题归一到「意图 + 编号 + 项号」，并给出标准检索问法。"""
    text = normalize_text(question)
    references = tuple(reference_fill.extract_references(text))
    items = _extract_items(text)
    kind = _classify(text, references, items)
    key_parts = [kind, *(reference.label for reference in references), *items]
    return QuestionIntent(
        kind=kind,
        references=references,
        items=items,
        key="|".join(key_parts),
        variants=_variants(kind, references, items),
    )


def expand_queries(question: str, limit: int = 1) -> list[str]:
    """原问题 + 至多 limit 条标准问法；用于同一子问题的补充检索。"""
    seen = {normalize_query(question)}
    expanded = [question]
    if limit <= 0:
        return expanded
    for variant in understand(question).variants:
        if normalize_query(variant) in seen:
            continue
        expanded.append(variant)
        seen.add(normalize_query(variant))
        if len(expanded) > limit:
            break
    return expanded


# 只给编号、没提具体问题的问法。用户想看的就是该条原文，不是「第一个……」。
_REFERENCE_ONLY_PATTERN = re.compile(
    r"^[\s第0-9０-９一二三四五六七八九十百千零〇两条款项章节篇件个目和与及"
    r"、，。；：,.;:（）()【】\[\]「」《》]+$"
)


def is_reference_only(question: str) -> bool:
    """问题里只有条款/章节编号，没有其他要求（如「第一条」「第13条」）。"""
    stripped = question.strip()
    return bool(stripped) and bool(_REFERENCE_ONLY_PATTERN.match(stripped))


def reference_only_hint(question: str) -> str:
    """只给编号的问题补一句明确指令。

    这类问题字面上很短，检索容易命中「第一个动作」之类无关内容，
    模型也会把「第X条」误读成「第X个」，所以要显式说明要做什么。
    """
    if not is_reference_only(question):
        return ""
    references = understand(question).references
    labels = "、".join(f"「{item.label}」" for item in references)
    if not labels:
        return ""
    if len(references) > 1:
        return (
            f"用户点名的条款编号有 {len(references)} 个：{labels}，没有其他要求。"
            "请逐个编号分别回答，每个编号按文件列出原文要点，不要只答其中一个。"
            "同一条号出现在多份文件里就分节写；每个结论后标注 [编号] 引用；"
            "不要把「第X条」理解成「第X个」，"
            "也不要反问用户想问什么；资料里没有该条号的文件不要列出，"
            "也不要把别的编号（如「第（十四）项」）说成该条。"
        )
    return (
        f"用户只给出了条款编号 {labels}，没有其他要求："
        "请直接按文件分别列出该编号条款的原文要点；同一条号出现在多份文件里就分节写。"
        "不要把「第X条」理解成「第X个」，也不要反问用户想问什么；"
        "资料里没有该条号的文件不要列出，也不要把别的编号（如「第（十四）项」）说成该条。"
    )


def alignment_hint(question: str) -> str:
    """把问题里的编号写法对齐到原文，给模型一条换算说明。

    这不是补充事实，只是编号体系的换算：问题里的「02条」即「第二条」，
    「第2项」与原文的「（二）」「第二项」「item 2」是同一项。
    """
    intent = understand(question)
    notes: list[str] = []
    if intent.references:
        labels = "、".join(f"「{reference.label}」" for reference in intent.references)
        notes.append(f"问题里的编号已规范为 {labels}（例如「02条」就是「第二条」）")
    if intent.items:
        labels = "、".join(intent.items)
        notes.append(
            f"问题中的 {labels} 是条内分项编号，原文可能写成「（二）」「第二项」"
            "或「item 2」，按序号一一对应"
        )
    if not notes:
        return ""
    return (
        "\n\n编号说明（用于对齐写法，不是资料内容）："
        + "；".join(notes)
        + "。不要因为写法不同就判定资料中没有该项。"
    )


_SUMMARY_PATTERN = re.compile(
    r"核心结论|主要结论|结论是什么|总结|概括|主旨|核心观点|主要观点|要点|"
    r"讲了什么|讲什么|内容是什么|整体讲|全文讲|核心内容"
)


_TYPE_HINTS = {
    "pdf": re.compile(r"论文|文章|paper|学术|白皮书|报告"),
    "pptx": re.compile(r"课件|幻灯片|演示文稿|ppt|slide"),
    "xlsx": re.compile(r"表格|统计表|报表|excel|工作表"),
    "csv": re.compile(r"表格|统计表|报表|csv"),
    "epub": re.compile(r"电子书|小说|epub"),
    "docx": re.compile(r"文档|word"),
}


def document_type_hints(question: str) -> list[str]:
    """用户用「论文/课件/表格」等泛称时，返回可能对应的文件格式。"""
    text = normalize_text(question)
    return [fmt for fmt, pattern in _TYPE_HINTS.items() if pattern.search(text)]


def is_summary_question(question: str) -> bool:
    """总结/结论类问题：需要先给结论，而不是按文件逐段复述。"""
    return bool(_SUMMARY_PATTERN.search(normalize_text(question)))


_ALL_DOCUMENTS_PATTERN = re.compile(
    r"这些文件|这些资料|所有文件|所有资料|全部文件|全部资料|各自文件|"
    r"每份文件|每个文件|各个文件|这批文件|资料里的文件|文件清单|文件列表"
)


def asks_about_all_documents(question: str) -> bool:
    """问题要求覆盖资料集里的每一份文件，而不是某一份。

    「这些文件分别是什么类型、讲什么」不含「总结/讲什么」也会要求逐份说明；
    只按总结类问题判断会让最后几份文件没有证据，回答就漏掉它们。
    """
    return bool(_ALL_DOCUMENTS_PATTERN.search(normalize_text(question)))


def is_topic_probe(question: str) -> bool:
    """短主题词问题：没有编号、没有数量，只给了一个题目。

    这类问法往往是文档里的标题或栏目名，用户用词和原文用词未必一致，
    单靠模型临时想检索词很容易漏掉整段，应该用原文做确定性兜底。
    """
    text = normalize_text(question)
    if not text or len(text) > 12:
        return False
    intent = understand(text)
    return (
        intent.kind == KIND_UNKNOWN
        and not intent.references
        and not intent.items
    )
