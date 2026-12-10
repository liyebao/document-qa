"""单元测试：来源位置（页码/章节/表格）格式化。"""

from types import SimpleNamespace

from app.services.locations import source_location


def _chunk(
    page_start: int | None = 3,
    page_end: int | None = None,
    heading_path: str = "",
    ordinal: int | None = None,
    text: str = "",
) -> SimpleNamespace:
    return SimpleNamespace(
        page_start=page_start,
        page_end=page_end,
        heading_path=heading_path,
        ordinal=ordinal,
        text=text,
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


def test_location_lists_every_section_covered_by_merged_chunk() -> None:
    """跨标题合并的片段必须列出全部小节，而不是只报第一段的标题。"""
    chunk = _chunk(
        page_start=None,
        heading_path="计划与决策",
        text="【计划与决策】\n\n上线日期为 8 月 18 日。\n\n【阶段资金表】\n\n| 阶段 | 金额 |",
    )
    assert source_location(chunk) == "计划与决策、阶段资金表"


def test_location_caps_section_list() -> None:
    chunk = _chunk(
        page_start=None,
        heading_path="甲",
        text="【甲】\n\n一\n\n【乙】\n\n二\n\n【丙】\n\n三\n\n【丁】\n\n四",
    )
    assert source_location(chunk) == "甲、乙、丙 等 4 节"


def test_location_prefers_article_span_over_sections() -> None:
    """法规类片段仍按条文跨度定位，小节列表不覆盖它。"""
    chunk = _chunk(
        page_start=9,
        page_end=10,
        heading_path="第三章",
        text="【第二十四条】\n\n内容。\n\n【第二十五条】\n\n内容。",
    )
    assert source_location(chunk) == "第 9–10 页 · 第二十四条~第二十五条"


def test_location_ignores_inline_brackets() -> None:
    """只有行首独立段落的【】才算小节标记，正文自带的括号不参与。"""
    chunk = _chunk(
        page_start=None,
        heading_path="甲 > 乙",
        text="正文里提到【某个词】但不在行首。",
    )
    assert source_location(chunk) == "乙"
