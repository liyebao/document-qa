"""检索分词：入库与查询必须使用同一套规则，否则词频与文档频率会对不上。"""

import re

import jieba

_CJK = re.compile(r"[\u4e00-\u9fff]")
_LATIN_TERM = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.\-]*")
# 「第1条」与「第一条」是同一件事，但分词结果完全不同（前者只剩一个数字 token）。
# 入库与查询都过 tokenize()，在这里统一成中文数字，两侧就自动对齐了。
_ARTICLE_NUMBER = re.compile(r"第\s*(\d{1,4})\s*(条|章|节|款|项|篇|部分)")
_CN_DIGITS = "零一二三四五六七八九"

_STOPWORDS = frozenset(
    """
    的 了 和 是 在 有 与 及 或 就 都 而 也 这 那 其 为 对 从 到 由 以 于 被 把 让 给
    一个 一些 我们 你们 他们 它们 以及 但是 因为 所以 如果 虽然 然后 并且 或者 而且
    可以 需要 进行 通过 关于 对于 根据 按照 由于 因此 其中 其他 相关 一下 这个 那个
    这些 那些 上述 什么 哪些 哪个 怎么 如何 是否 多少 请问 请问 以便 用于 属于
    the a an and or of to in for on with is are was were be been being it this that
    these those as at by from into over under about than then there their its
    """.split()
)


def _to_chinese_number(value: int) -> str:
    """1..9999 转中文数字；超出范围原样返回，避免把年份改写成中文。"""
    if value <= 0 or value > 9999:
        return str(value)
    if value < 10:
        return _CN_DIGITS[value]
    if value < 20:
        return "十" + ("" if value == 10 else _CN_DIGITS[value % 10])
    parts: list[str] = []
    remainder = value
    pending_zero = False
    for factor, unit in ((1000, "千"), (100, "百"), (10, "十"), (1, "")):
        digit, remainder = divmod(remainder, factor)
        if digit:
            if pending_zero:
                parts.append("零")
                pending_zero = False
            parts.append(_CN_DIGITS[digit] + unit)
        elif parts:
            pending_zero = True
    return "".join(parts)


def normalize_article_numbers(text: str) -> str:
    """把「第33条」这类阿拉伯数字条号改写成「第三十三条」。"""
    return _ARTICLE_NUMBER.sub(
        lambda match: f"第{_to_chinese_number(int(match.group(1)))}{match.group(2)}",
        text,
    )


def tokenize(text: str) -> list[str]:
    """使用 jieba 搜索模式切词，过滤单字、停用词与纯标点。"""
    if not text:
        return []
    text = normalize_article_numbers(text)
    tokens: list[str] = []
    for raw in jieba.cut_for_search(text):
        term = raw.strip().lower()
        # 单字通常噪声太大，但“第5章”里的 5 是精确匹配的关键，单独保留数字。
        if (len(term) < 2 and not term.isdigit()) or term in _STOPWORDS:
            continue
        if not (_CJK.search(term) or _LATIN_TERM.fullmatch(term)):
            continue
        tokens.append(term)
    return tokens
