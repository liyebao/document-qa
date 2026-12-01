"""表格行数统计：计数问题要用算出来的数字，而不是模型目测。"""

import csv

from openpyxl import Workbook

from app.services.retrieval import table_stats


def _write_xlsx(path, rows: list[list]) -> None:
    workbook = Workbook()
    sheet = workbook.active
    for row in rows:
        sheet.append(row)
    workbook.save(path)
    workbook.close()


def test_xlsx_row_count_excludes_header(tmp_path) -> None:
    path = tmp_path / "参会企业.xlsx"
    _write_xlsx(
        path,
        [
            ["展位号", "用人单位名称", "职位名称", "岗位数"],
            ["A01", "甲公司", "工程师", 2],
            ["A02", "乙公司", "助理", 3],
            ["A03", "丙公司", "专员", 1],
        ],
    )

    note = table_stats.summarize(path, "xlsx")

    assert note is not None
    assert "共 4 行" in note
    assert "表头 1 行" in note
    assert "数据行 3 行" in note


def test_xlsx_without_header_counts_every_row(tmp_path) -> None:
    path = tmp_path / "数据.xlsx"
    _write_xlsx(path, [["A01", 2], ["A02", 3]])

    note = table_stats.summarize(path, "xlsx")

    assert note is not None
    assert "共 2 行" in note
    assert "数据行 2 行" in note


def test_csv_row_count_is_supported(tmp_path) -> None:
    path = tmp_path / "名单.csv"
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["单位", "人数"])
        writer.writerow(["甲公司", 10])
        writer.writerow(["乙公司", 20])

    note = table_stats.summarize(path, "csv")

    assert note is not None
    assert "数据行 2 行" in note


def test_unsupported_format_returns_none(tmp_path) -> None:
    path = tmp_path / "x.pdf"
    path.write_bytes(b"%PDF-1.4")
    assert table_stats.summarize(path, "pdf") is None


def test_missing_file_returns_none(tmp_path) -> None:
    assert table_stats.summarize(tmp_path / "missing.xlsx", "xlsx") is None


def test_distinct_subjects_ignore_merged_empty_cells(tmp_path) -> None:
    """合并单元格只有第一行有企业名，去重时按上方最近的非空值归属。"""
    path = tmp_path / "参会企业.xlsx"
    _write_xlsx(
        path,
        [
            ["展位号", "用人单位名称", "职位名称", "岗位数"],
            ["A01", "甲公司", "工程师", 2],
            ["", "", "助理", 3],
            ["A02", "乙公司", "专员", 1],
        ],
    )

    note = table_stats.summarize(path, "xlsx")

    assert note is not None
    assert "数据行 3 行" in note
    assert "「用人单位名称」列去重后 2 个" in note
