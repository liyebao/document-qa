"""单元测试：按格式给出「标题变化才切块」的门槛。"""

from app.core.config import get_settings
from app.services.ingestion import _heading_split_tokens


def test_slides_split_on_every_heading_change() -> None:
    # 幻灯片一页一个知识点，任何标题变化都要断开。
    assert _heading_split_tokens("pptx") == 0
    assert _heading_split_tokens("ppt") == 0


def test_other_formats_use_configured_threshold() -> None:
    expected = get_settings().chunk_heading_split_tokens
    assert _heading_split_tokens("md") == expected
    assert _heading_split_tokens("html") == expected
    assert _heading_split_tokens("epub") == expected
    assert _heading_split_tokens("pdf") == expected
    assert _heading_split_tokens("docx") == expected
    assert _heading_split_tokens("csv") == expected
