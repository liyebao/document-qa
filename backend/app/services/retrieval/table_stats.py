"""表格文件的确定性统计。

「这个表有多少行」「有多少家单位」是可以精确算出来的事实，不该让模型从片段
里目测：片段会重复表头、合并单元格会留下空值，模型很容易给出「无法确认」。
这里直接读原文件，给出行数与去重后的主体数，并写明口径。
"""

import csv
from collections import Counter
from pathlib import Path

from openpyxl import load_workbook

# 一次最多统计三份，避免计数问题把整批附件都读一遍。
MAX_STATS_DOCUMENTS = 3
SUPPORTED_FORMATS = {"xlsx", "csv", "pptx"}
# 表头里出现这些词时，这一列代表「一个主体」，去重后就是问题问的「多少家/多少个」。
_SUBJECT_KEYWORDS = ("单位", "公司", "企业", "机构", "供应商", "客户", "厂商", "学校")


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
    header_rows = 1 if _looks_like_header(rows[0]) else 0
    total = len(rows)
    data_rows = total - header_rows
    header_text = f"表头 {header_rows} 行，" if header_rows else ""
    note = (
        f"表格共 {total} 行，{header_text}数据行 {data_rows} 行"
        "（按表格行统计，合并单元格留下的空值行也计入数据行）"
    )
    if header_rows:
        column = _subject_column(rows[0])
        if column is not None:
            distinct = _distinct_subjects(rows[1:], column)
            if distinct:
                label = rows[0][column].strip()
                note += (
                    f"；「{label}」列去重后 {distinct} 个"
                    "（合并单元格按上方最近的非空值归属）"
                )
        profiles = _column_profiles(rows[0], rows[1:])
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
