"""解析回答里的 [n] 标记并落库引用快照。"""

import re

UNCITED_WARNING = "\n\n（提示：本次回答未标注可核对的引用，请结合原文谨慎参考。）"


# 先隔离围栏和行内代码，防止数组下标被识别成引用，或缩进被正文清理破坏。
_CODE = re.compile(
    r"^ {0,3}(?P<fence>`{3,}|~{3,})[^\n]*\n.*?(?:^ {0,3}(?P=fence)[ \t]*$|\Z)"
    r"|(?<!`)(?P<ticks>`+)(?!`)[^\n]*?(?<!`)(?P=ticks)(?!`)",
    re.M | re.S,
)


def protect_code(answer: str) -> tuple[str, list[str]]:
    blocks: list[str] = []

    def save(match: re.Match[str]) -> str:
        blocks.append(match.group())
        return f"\x00{len(blocks) - 1}\x00"

    return _CODE.sub(save, answer.replace("\x00", "")), blocks


def restore_code(answer: str, blocks: list[str]) -> str:
    return re.sub(r"\x00(\d+)\x00", lambda m: blocks[int(m[1])], answer)


def validate_citations(answer: str, total: int) -> tuple[str, list[int]]:
    """只保留属于本轮候选的引用编号，非法编号直接剔除。"""
    answer, blocks = protect_code(answer)
    used: list[int] = []

    def replace(match: re.Match[str]) -> str:
        index = int(match.group(1))
        if 1 <= index <= total:
            if index not in used:
                used.append(index)
            return f"[{index}]"
        return ""

    cleaned = re.sub(r"\[(\d+)\]", replace, answer)
    cleaned = re.sub(r"[ \t]{2,}", " ", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return restore_code(cleaned, blocks), sorted(used)
