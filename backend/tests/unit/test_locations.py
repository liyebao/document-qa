"""单元测试：来源位置（页码/章节/表格）格式化。"""

from types import SimpleNamespace

from app.services.locations import source_location


def _chunk(
    page_start: int | None = 3,
    page_end: int | None = None,
    heading_path: str = "",
    ordinal: int | None = None,
) -> SimpleNamespace:
    return SimpleNamespace(
        page_start=page_start,
        page_end=page_end,
        heading_path=heading_path,
        ordinal=ordinal,
    )


def test_location_combines_page_and_last_heading() -> None:
    chunk = _chunk(heading_path="第一章 风险 > 3.2 预算风险")
    assert source_location(chunk) == "第 3 页 · 3.2 预算风险"


def test_location_keeps_page_range() -> None:
    chunk = _chunk(page_start=3, page_end=5, heading_path="3.2 预算风险")
    assert source_location(chunk) == "第 3–5 页 · 3.2 预算风险"


def test_location_falls_back_to_heading_then_ordinal() -> None:
    assert source_location(_chunk(page_start=None, heading_path="甲 > 乙")) == "乙"
    # 网页/HTML 没有页码时用片段序号定位，比「正文」可核验。
    assert source_location(_chunk(page_start=None, ordinal=3)) == "第 4 段"
    assert source_location(_chunk(page_start=None, ordinal=0)) == "第 1 段"
    # 连序号都没有（老数据/纯内存对象）才退回「正文」。
    assert source_location(_chunk(page_start=None)) == "正文"
