"""条号归一、条文不跨块、PDF 页眉页脚、依据截断、引用条号、网页 DOM 兜底。"""

from app.services.answering import _drop_refusal_citations, _is_pure_refusal, _tidy_answer
from app.services.chunking import chunk_blocks
from app.services.locations import source_location
from app.services.parsers.base import TextBlock
from app.services.parsers.pdf import (
    _blocks_from_page,
    _clean_page_lines,
    _line_key,
    _repeated_line_keys,
)
from app.services.retrieval.tokenizer import normalize_article_numbers, tokenize
from app.services.sources.url import _dom_body


def test_arabic_article_numbers_become_chinese_tokens() -> None:
    assert "第一条" in tokenize("第1条")
    assert "第三十三条" in tokenize("第33条")
    assert normalize_article_numbers("第10章 第3节") == "第十章 第三节"
    # 非条号数字不动，避免把年份、网址改坏
    assert normalize_article_numbers("2026/11/27 第708号") == "2026/11/27 第708号"


def test_sub_items_do_not_split_an_article() -> None:
    blocks = [
        TextBlock(text="第一章 总则", heading_path="第一章 总则"),
        TextBlock(text="第一条　目的。", heading_path="第一章 总则 > 第一条　目的"),
        TextBlock(text="（一）第一项内容。", heading_path="第一章 总则 > 第一条　目的 > （一）第一项"),
        TextBlock(text="（二）第二项内容。", heading_path="第一章 总则 > 第一条　目的 > （二）第二项"),
        TextBlock(text="第二条　范围。", heading_path="第一章 总则 > 第二条　范围"),
    ]
    # 普通文档只在条/章级变化时切：分项（一）（二）（三）留在同一条里
    chunks = chunk_blocks(blocks, min_tokens=1, target_tokens=10_000)
    article = next(chunk for chunk in chunks if "第一条" in chunk.text)
    assert "（一）" in article.text and "（二）" in article.text
    assert not any(chunk.text.lstrip().startswith("（三）") for chunk in chunks)


def test_repeated_page_chrome_is_detected_across_pages() -> None:
    pages = [
        ["2026/11/27 19:55 基金会管理条例 _ 中国政府网", "https://www.gov.cn/x.htm 11/27", "第一条 正文"],
        ["2026/11/27 19:55 基金会管理条例 _ 中国政府网", "https://www.gov.cn/x.htm 11/28", "第二条 正文"],
        ["2026/11/27 19:55 基金会管理条例 _ 中国政府网", "https://www.gov.cn/x.htm 11/29", "第三条 正文"],
    ]
    repeated = _repeated_line_keys(pages)
    assert "2026/11/27 19:55 基金会管理条例 _ 中国政府网" in repeated
    assert "https://www.gov.cn/x.htm" in repeated
    assert _line_key("https://www.gov.cn/x.htm 11/27") == "https://www.gov.cn/x.htm"


def test_toc_anchor_lines_are_dropped() -> None:
    lines = ["【第三十五条　理事长、副理事长和秘书长是基金会的负责人】", "第三十五条　理事长是基金会的法定代表人。"]
    kept = _clean_page_lines(lines, set())
    assert all("【" not in line for line in kept)
    blocks = _blocks_from_page(kept, 1, [])
    assert any("法定代表人" in block.text for block in blocks)


def test_tidy_answer_only_trims_evidence_section() -> None:
    answer = (
        "当前资料无法确认完整清单。\n\n依据：\n"
        + "".join(f"- 依据{i} [1]\n" for i in range(1, 9))
        + "\n补充说明：\n- 甲\n- 乙"
    )
    tidied = _tidy_answer(answer, "问题")
    assert "（其余 2 条依据已省略）" in tidied
    assert "- 甲" in tidied and "- 乙" in tidied
    assert tidied.count("（其余") == 1


def test_pure_refusal_drops_citations() -> None:
    assert _is_pure_refusal("当前资料无法确认，可以补充线索。")
    assert not _is_pure_refusal("当前资料无法确认A，但可以确认B。\n依据：\n- x [1]")
    cleaned, used = _drop_refusal_citations("当前资料无法确认这一点 [3]。", [3])
    assert used == []
    assert "[" not in cleaned


def test_source_location_reports_article_span() -> None:
    chunk = type(
        "C",
        (),
        {
            "text": "第二十四条　内容。\n第二十五条　内容。",
            "page_start": 9,
            "page_end": 10,
            "heading_path": "第三章 > 第二十四条　内容",
            "ordinal": 3,
        },
    )()
    assert source_location(chunk) == "第 9–10 页 · 第二十四条~第二十五条"


def test_url_dom_fallback_extracts_short_page() -> None:
    html = "<html><body><nav>首页 登录 注册</nav><h1>示例域</h1><p>这段文字描述示例域名的用途，用于文档与示例。</p></body></html>"
    body = _dom_body(html)
    assert "示例域" in body and "示例域名" in body
