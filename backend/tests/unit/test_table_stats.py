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


def _write_fitness_table(path) -> None:
    _write_xlsx(
        path,
        [
            ["序号", "学院", "班级", "人数", "人脸注册时间", "测试时间", "长跑时间"],
            [141, "人工智能学院", "24级区块链1班", 37, "11-28", "11-29", "12-05"],
            [165, "人工智能学院", "25级区块链1班", 42, "11-29", "11-30", "12-05"],
            [265, "人工智能学院", "26级区块链1班", 41, "12-01", "12-02", "12-06"],
        ],
    )


def test_query_excerpt_selects_specific_class(tmp_path) -> None:
    """问「24区块链」时只给同时命中 24 和区块链的行，不把其他年级一起塞进去。"""
    path = tmp_path / "体测安排.xlsx"
    _write_fitness_table(path)

    excerpt = table_stats.query_excerpt(path, "xlsx", "24区块链")

    assert excerpt is not None
    assert "24级区块链1班" in excerpt
    assert "25级区块链1班" not in excerpt
    assert "| 序号 | 学院 | 班级 |" in excerpt


def test_query_excerpt_keeps_all_matching_rows(tmp_path) -> None:
    """问区块链整体时，把各年级区块链班一次列全，而不是只给命中的一行。"""
    path = tmp_path / "体测安排.xlsx"
    _write_fitness_table(path)

    excerpt = table_stats.query_excerpt(path, "xlsx", "区块链长跑时间")

    assert excerpt is not None
    assert "共命中 3 行" in excerpt
    assert "24级区块链1班" in excerpt
    assert "25级区块链1班" in excerpt
    assert "26级区块链1班" in excerpt


def test_query_excerpt_without_entity_returns_none(tmp_path) -> None:
    path = tmp_path / "体测安排.xlsx"
    _write_fitness_table(path)
    assert table_stats.query_excerpt(path, "xlsx", "什么时候") is None


def test_query_excerpt_requires_numeric_entity(tmp_path) -> None:
    """问 24 级时，只有区块链但没有 24 的课程表不应被当作匹配表。"""
    path = tmp_path / "课程表.xlsx"
    _write_xlsx(
        path,
        [
            ["课程名称", "学分", "学期"],
            ["区块链技术原理与应用", 3, "第一学期"],
            ["区块链应用测试", 2, "第二学期"],
        ],
    )
    assert table_stats.query_excerpt(path, "xlsx", "24区块链") is None


def test_query_excerpt_code_prefix_does_not_filter_other_table(tmp_path) -> None:
    """C10 是展位号，不应要求体测表里也出现数字 10。"""
    path = tmp_path / "体测安排.xlsx"
    _write_fitness_table(path)

    excerpt = table_stats.query_excerpt(path, "xlsx", "C10、区块链")

    assert excerpt is not None
    assert "共命中 3 行" in excerpt


def test_query_excerpt_keeps_all_requested_codes(tmp_path) -> None:
    """A1 不能误命中 A10；A10/C10/D11 多编号应各自保留一行。"""
    path = tmp_path / "参会企业.xlsx"
    _write_xlsx(
        path,
        [
            ["展位号", "用人单位名称", "职位名称", "岗位数"],
            ["A01", "甲公司", "工程师", 2],
            ["A10", "乙公司", "审计助理", 3],
            ["C10", "丙公司", "店长", 4],
            ["D11", "丁公司", "实习生", 5],
        ],
    )

    excerpt = table_stats.query_excerpt(path, "xlsx", "A1、a10、C10、d11")

    assert excerpt is not None
    assert "A10" in excerpt
    assert "C10" in excerpt
    assert "D11" in excerpt
    # A1 按数字值视为 A01，但不能误命中 A10。
    assert "A01" in excerpt
    assert "A10 | 乙公司" in excerpt


def test_query_excerpt_expands_merged_booth_rows(tmp_path) -> None:
    """合并单元格：同一展位的后续行首列为空，但必须一起出现在摘录里。

    真实表格里 A01 有 6 条职位，只有首行写展位号。按行匹配时若不向上填充，
    摘录只会包含首行，回答就会变成「一个展位只有一条职位」。
    """
    path = tmp_path / "参会企业.xlsx"
    _write_xlsx(
        path,
        [
            ["展位号", "用人单位名称", "职位名称", "岗位数"],
            ["A01", "甲公司", "工程师", 2],
            ["", "", "技术员", 3],
            ["", "", "质检员", 1],
            ["B01", "乙公司", "店长", 4],
            ["", "", "店员", 5],
        ],
    )

    excerpt = table_stats.query_excerpt(path, "xlsx", "A1、b1")

    assert excerpt is not None
    assert "共命中 5 行" in excerpt
    assert "工程师" in excerpt
    assert "技术员" in excerpt
    assert "质检员" in excerpt
    assert "店长" in excerpt
    assert "店员" in excerpt


def test_query_excerpt_raises_row_cap_for_many_codes(tmp_path) -> None:
    """点名对象多时，行数上限要随对象数放大，不能固定卡在 12 行。"""
    rows: list[list] = [["展位号", "用人单位名称", "职位名称", "岗位数"]]
    codes = [f"A{index:02d}" for index in range(1, 9)]
    for code in codes:
        # 每个展位 3 条职位，只有首行写展位号。
        rows.append([code, "某公司", "岗位一", 1])
        rows.append(["", "", "岗位二", 1])
        rows.append(["", "", "岗位三", 1])
    path = tmp_path / "多展位.xlsx"
    _write_xlsx(path, rows)

    excerpt = table_stats.query_excerpt(path, "xlsx", "、".join(codes))

    assert excerpt is not None
    assert "仅显示前" not in excerpt
    for code in codes:
        assert code in excerpt
    assert excerpt.count("岗位三") == 8


def test_query_excerpt_skips_merged_title_rows(tmp_path) -> None:
    """Excel 前面的合并标题/说明行不能被当成表头。"""
    path = tmp_path / "带标题的体测表.xlsx"
    _write_xlsx(
        path,
        [
            ["学生体测总表", "", "", ""],
            ["说明：人脸注册在体测前一天", "", "", ""],
            ["序号", "学院", "班级", "测试时间"],
            [141, "人工智能学院", "24级区块链1班", "11-29 周日 17:00-17:30"],
            [165, "人工智能学院", "25级区块链1班", "11-30 周一 13:30-14:00"],
        ],
    )

    excerpt = table_stats.query_excerpt(path, "xlsx", "区块链体测")

    assert excerpt is not None
    assert "| 序号 | 学院 | 班级 | 测试时间 |" in excerpt
    assert "列2" not in excerpt
    assert "24级区块链1班" in excerpt
