"""表格文件的确定性统计。

「这个表有多少行」「有多少家单位」是可以精确算出来的事实，不该让模型从片段
里目测：片段会重复表头、合并单元格会留下空值，模型很容易给出「无法确认」。
这里直接读原文件，给出行数与去重后的主体数，并写明口径。
"""

import csv
import re
from collections import Counter
from pathlib import Path

from openpyxl import load_workbook

# 一次最多统计三份，避免计数问题把整批附件都读一遍。
MAX_STATS_DOCUMENTS = 3
SUPPORTED_FORMATS = {"xlsx", "csv", "pptx"}
# 表头里出现这些词时，这一列代表「一个主体」，去重后就是问题问的「多少家/多少个」。
_SUBJECT_KEYWORDS = ("单位", "公司", "企业", "机构", "供应商", "客户", "厂商", "学校")
_QUERY_NOISE = re.compile(
    r"什么|什么时候|时间|几点|多久|多少|怎么|如何|请问|查询|查一下|一下|"
    r"帮我|看看|告诉我|有哪些|哪个|哪些|哪里|是否|安排|具体|相关|"
    r"的|是|有|在|和|与|及|吗|呢|啊|呀"
)
_TERM = re.compile(r"[A-Za-z0-9]+|[\u4e00-\u9fff]{2,}")
_EXCERPT_MAX_COLUMNS = 10
# 点名多个展位/编号时，行数上限随对象数放大，但仍要有硬上限防止把整张表塞进上下文。
_MAX_EXCERPT_ROWS = 60
_CODE_TOKEN = re.compile(r"(?<![a-z0-9])([a-z])\s*-?\s*(\d{1,3})(?![0-9])")


def _is_number(value: str) -> bool:
    try:
        float(value.replace(",", "").replace("，", ""))
    except ValueError:
        return False
    return True


def _looks_like_header(values: list[str]) -> bool:
    """首行全是文字、没有数值时按表头处理；数据行通常至少有一个数字。"""
    cells = [value.strip() for value in values if value and value.strip()]
    if not cells:
        return False
    return not any(_is_number(value) for value in cells)


def _header_index(rows: list[list[str]]) -> int | None:
    """找真正的列名行：跳过合并标题和说明行。

    很多 Excel 第一行是「学生体测总表」，说明行又只有一格；把它们当表头会
    得到「列2、列3」这种错误表头。
    """
    for index, row in enumerate(rows[:12]):
        filled = [cell for cell in row if cell and cell.strip()]
        if len(filled) >= 2 and _looks_like_header(row):
            return index
    return None


def _subject_column(header: list[str]) -> int | None:
    for index, cell in enumerate(header):
        if any(keyword in cell for keyword in _SUBJECT_KEYWORDS):
            return index
    return None


def _distinct_subjects(rows: list[list[str]], column: int) -> int:
    """合并单元格只有首行有值：空值按上方最近的非空值归属，再按名称去重。"""
    last = ""
    names: set[str] = set()
    for row in rows:
        value = row[column].strip() if column < len(row) else ""
        if value:
            last = value
        if last:
            names.add(last)
    return len(names)


def _format_number(value: float) -> str:
    if abs(value - round(value)) < 1e-9:
        return str(int(round(value)))
    return f"{value:.2f}".rstrip("0").rstrip(".")


def _query_terms(query: str) -> list[str]:
    """从问题里取用于筛表的实体词；时间/疑问词不参与，避免筛不到行。"""
    cleaned = _QUERY_NOISE.sub(" ", query or "")
    terms: list[str] = []
    for match in _TERM.finditer(cleaned):
        token = match.group(0).strip()
        candidates = [token]
        # 中文没有空格，候选会粘成「区块链长跑」；补 2–4 字子串，
        # 让实体词能分别在表格行里命中。
        if re.fullmatch(r"[\u4e00-\u9fff]{5,}", token):
            candidates.extend(
                token[start : start + size]
                for size in (2, 3, 4)
                for start in range(0, len(token) - size + 1)
            )
        for term in candidates:
            if len(term) < 2 or term in terms:
                continue
            terms.append(term)
    return terms[:16]


def _term_matches(term: str, text: str) -> bool:
    """编号按数字值匹配：A1 可命中 A01，但不能命中 A10 或 C100。"""
    folded = text.casefold()
    value = term.casefold()
    code = re.fullmatch(r"([a-z])\s*-?\s*(\d{1,3})", value)
    if code:
        letter, digits = code.group(1), int(code.group(2))
        for match in re.finditer(
            r"(?<![a-z0-9])([a-z])\s*-?\s*(\d{1,3})(?![0-9])",
            folded,
        ):
            if match.group(1) == letter and int(match.group(2)) == digits:
                return True
        return False
    if value.isdigit():
        return bool(re.search(rf"(?<!\d){re.escape(value)}(?!\d)", folded))
    return value in folded


def _row_score(row: list[str], terms: list[str]) -> int:
    text = " ".join(row)
    return sum(1 for term in terms if _term_matches(term, text))


def _fill_first_column(rows: list[list[str]]) -> list[list[str]]:
    """把首列的合并单元格向上填充，只用于匹配，不改展示内容。

    Excel 里同一展位的多条职位只在第一行写展位号，后续行首列为空。
    不填充时按行匹配只会命中每个展位的第一行，摘录看起来就像「一个展位
    只有一条职位」。填充后同一展位的所有行都算命中，才能整段列出。
    """
    filled: list[list[str]] = []
    last = ""
    for row in rows:
        copied = list(row)
        value = copied[0].strip() if copied else ""
        if value:
            last = value
        elif last and copied:
            copied[0] = last
        filled.append(copied)
    return filled


def _code_terms(terms: list[str]) -> list[str]:
    """从查询词里挑出 A01/C10 这类编号，用于保证逐项覆盖。"""
    codes: list[str] = []
    for term in terms:
        match = re.fullmatch(r"([a-z])(\d{1,3})", term.casefold())
        if not match:
            continue
        code = f"{match.group(1).upper()}{match.group(2).zfill(2)}"
        if code not in codes:
            codes.append(code)
    return codes


def _row_has_code(row: list[str], code: str) -> bool:
    match = re.fullmatch(r"([A-Za-z])(\d{1,3})", code)
    if not match:
        return False
    letter, digits = match.group(1).casefold(), int(match.group(2))
    text = " ".join(row).casefold()
    return any(
        token.group(1) == letter and int(token.group(2)) == digits
        for token in _CODE_TOKEN.finditer(text)
    )


def _priority_order(
    hits: list[int], filled: list[list[str]], codes: list[str]
) -> list[int]:
    """点名编号优先：先把每个点名的编号都排进来，再按原顺序补其余命中行。"""
    ordered: list[int] = []
    for code in codes:
        for index in hits:
            if index not in ordered and _row_has_code(filled[index], code):
                ordered.append(index)
    ordered.extend(index for index in hits if index not in ordered)
    return ordered


def _markdown_cell(value: str) -> str:
    return value.replace("|", "\\|").replace("\n", " ").strip() or " "


def query_excerpt(
    path: Path,
    file_format: str,
    query: str,
    *,
    max_rows: int = 12,
) -> str | None:
    """从原表筛出与问题实体最相关的行，渲染成可直接展示的 Markdown 表格。

    top_k 片段通常只覆盖表格的几行，模型会因此误判「资料里只有这些」。
    这里按问题实体从原表重新筛行：例如问「区块链体测」时，把各年级区块链班
    的行一次给全；问「24区块链」时，优先只给同时命中 24 和区块链的行。
    """
    if file_format not in {"xlsx", "csv"} or not path.is_file():
        return None
    terms = _query_terms(query)
    if not terms:
        return None
    try:
        rows = _read_rows(path, file_format)
    except Exception:  # noqa: BLE001  原表读不到不影响普通证据回答
        return None
    rows = [row for row in rows if any(cell for cell in row)]
    if len(rows) < 3:
        return None
    header_index = _header_index(rows)
    if header_index is None:
        return None
    header = [cell.strip() for cell in rows[header_index]]
    data = rows[header_index + 1 :]
    # 合并单元格只在首行写值：匹配用填充后的副本，展示仍用原行。
    filled = _fill_first_column(data)
    scored = [
        (_row_score(filled_row, terms), row)
        for filled_row, row in zip(filled, data)
    ]
    best = max((score for score, _ in scored), default=0)
    if best <= 0:
        return None
    # 问「24区块链」时，表里必须真的出现 24；否则另一份只讲区块链的课程表
    # 也会被塞进摘录，主回答就会混入无关文件。
    # 纯数字才是班级/年级实体；C10 这类展位号不能要求另一张表也出现 10。
    required_numbers = [term for term in terms if term.isdigit()]
    if required_numbers and not all(
        any(_term_matches(number, " ".join(row)) for row in filled)
        for number in required_numbers
    ):
        return None
    # 只有「唯一最高分且大于 1」时才按最高分筛选（如问「24区块链」要排除其他年级）；
    # 点名多个编号时每行通常只命中一个编号，此时必须把所有命中行都留下。
    threshold = best if best > 1 else 1
    hits = [index for index, (score, _) in enumerate(scored) if score >= threshold]
    codes = _code_terms(terms)
    if codes:
        # 一个展位常有多条职位，行数上限按点名对象数放大；同时仍有硬上限。
        max_rows = min(_MAX_EXCERPT_ROWS, max(max_rows, 4 * len(codes)))
    selected = sorted(_priority_order(hits, filled, codes)[:max_rows])
    matched = [data[index] for index in selected]
    width = max((len(row) for row in matched), default=0)
    width = min(width, len(header), _EXCERPT_MAX_COLUMNS)
    if width <= 0:
        return None
    columns = list(range(width))
    lines = [
        "按问题实体从原表筛出的相关行（表头为原表列名，输出时逐字沿用；"
        f"共命中 {len(hits)} 行）：",
        "| " + " | ".join(_markdown_cell(header[index]) for index in columns) + " |",
        "| " + " | ".join("---" for _ in columns) + " |",
    ]
    for row in matched:
        padded = [row[index] if index < len(row) else "" for index in columns]
        lines.append("| " + " | ".join(_markdown_cell(cell) for cell in padded) + " |")
    if len(hits) > len(matched):
        lines.append(f"（仅显示前 {len(matched)} 行，其余匹配行未展开）")
    return "\n".join(lines)


def _column_profiles(header: list[str], rows: list[list[str]], limit: int = 6) -> str:
    """按列给出确定性统计：分类列给取值分布，数值列给合计/均值/极值。

    比例、排名类问题（存活率、头等舱人数、业绩最高）靠片段目测不可靠，
    这里直接按原表算，模型只需要引用。
    """
    profiles: list[str] = []
    width = min(len(header), max((len(row) for row in rows), default=0), limit)
    for index in range(width):
        name = (header[index] or f"第{index + 1}列").strip()
        values = [row[index].strip() for row in rows if index < len(row) and row[index].strip()]
        if not values:
            continue
        lowered = name.lower()
        if lowered in {"id", "postcode", "邮编", "编号", "序号"} or lowered.endswith("_id") or lowered.endswith("id"):
            profiles.append(f"{name}：共 {len(set(values))} 个不同值")
            continue
        numbers: list[float] = []
        numeric = True
        for value in values:
            try:
                numbers.append(float(value.replace(",", "").replace("，", "")))
            except ValueError:
                numeric = False
                break
        if numeric and len(numbers) >= 3:
            distinct = {int(round(number)) for number in numbers}
            is_booleanish = all(abs(number - round(number)) < 1e-9 for number in numbers)
            if is_booleanish and len(distinct) <= 6:
                counter = Counter(int(round(number)) for number in numbers)
                total = len(numbers)
                parts = "，".join(
                    f"{key} {count}（{count / total:.1%}）"
                    for key, count in sorted(counter.items())
                )
                profiles.append(f"{name}：{parts}")
                continue
            total_value = sum(numbers)
            profiles.append(
                f"{name}：合计 {_format_number(total_value)}，"
                f"均值 {_format_number(total_value / len(numbers))}，"
                f"最小 {_format_number(min(numbers))}，最大 {_format_number(max(numbers))}"
            )
            continue
        counter = Counter(values)
        if len(counter) <= 12:
            parts = "，".join(f"{key} {count}" for key, count in counter.most_common(6))
            profiles.append(f"{name}：{parts}")
        elif len(counter) <= len(values) * 0.5:
            top_value, top_count = counter.most_common(1)[0]
            profiles.append(f"{name}：共 {len(counter)} 种取值，最多的是「{top_value}」（{top_count} 次）")
    text = "；".join(profiles)
    return text[:420]


def summarize_pptx(path: Path) -> str | None:
    """演示文稿的确定性统计：总页数 + 每页标题。"""
    try:
        from pptx import Presentation

        presentation = Presentation(path)
    except Exception:  # noqa: BLE001
        return None
    titles: list[str] = []
    for index, slide in enumerate(presentation.slides, start=1):
        title = ""
        if slide.shapes.title is not None and slide.shapes.title.text:
            title = " ".join(slide.shapes.title.text.split())
        titles.append(f"{index}.{title}" if title else f"{index}.")
    if not titles:
        return None
    shown = titles[:12]
    more = f"；另有 {len(titles) - len(shown)} 页" if len(titles) > len(shown) else ""
    return f"演示文稿共 {len(titles)} 页；每页标题：{'；'.join(shown)}{more}"


def summarize(path: Path, file_format: str) -> str | None:
    """返回形如「表格共 477 行……；「用人单位名称」去重后 190 个」的统计说明。"""
    if file_format == "pptx":
        return summarize_pptx(path) if path.is_file() else None
    if file_format not in SUPPORTED_FORMATS or not path.is_file():
        return None
    try:
        rows = _read_rows(path, file_format)
    except Exception:  # noqa: BLE001  解析失败不影响其它依据，交给模型照常回答
        return None
    rows = [row for row in rows if any(cell for cell in row)]
    if not rows:
        return None
    header_index = _header_index(rows)
    header_rows = 1 if header_index is not None else 0
    total = len(rows)
    data_rows = len(rows[header_index + 1 :]) if header_index is not None else total
    header_text = f"表头 {header_rows} 行，" if header_rows else ""
    note = (
        f"表格共 {total} 行，{header_text}数据行 {data_rows} 行"
        "（按表格行统计，合并单元格留下的空值行也计入数据行）"
    )
    if header_index is not None:
        column = _subject_column(rows[header_index])
        if column is not None:
            distinct = _distinct_subjects(rows[header_index + 1 :], column)
            if distinct:
                label = rows[header_index][column].strip()
                note += (
                    f"；「{label}」列去重后 {distinct} 个"
                    "（合并单元格按上方最近的非空值归属）"
                )
        profiles = _column_profiles(rows[header_index], rows[header_index + 1 :])
        if profiles:
            note += f"；列统计：{profiles}"
    return note


def _read_rows(path: Path, file_format: str) -> list[list[str]]:
    if file_format == "xlsx":
        workbook = load_workbook(path, read_only=True, data_only=True)
        try:
            # 多工作表时取行数最多的一张：合并所有表会把表头和不同结构混在一起。
            best: list[list[str]] = []
            for sheet in workbook.worksheets:
                rows = [
                    ["" if cell is None else str(cell).strip() for cell in row]
                    for row in sheet.iter_rows(values_only=True)
                ]
                rows = [row for row in rows if any(cell for cell in row)]
                if len(rows) > len(best):
                    best = rows
            return best
        finally:
            workbook.close()

    with path.open("r", encoding="utf-8-sig", errors="replace", newline="") as handle:
        return [[cell.strip() for cell in row] for row in csv.reader(handle)]
