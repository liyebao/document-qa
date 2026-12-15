"""单元测试：切片长度、重叠与标题层级。"""

from app.services.chunking import chunk_blocks, estimate_tokens
from app.services.parsers.base import TextBlock


def test_estimate_tokens_counts_chinese_and_latin() -> None:
    assert estimate_tokens("项目风险") == 4
    assert estimate_tokens("RAG retrieval") == 2
    assert estimate_tokens("") == 0


def test_chunk_blocks_preserve_source_metadata() -> None:
    blocks = [
        TextBlock(text="第一段内容。" * 60, page=1, heading_path="第一章"),
        TextBlock(text="第二段内容。" * 60, page=2, heading_path="第一章"),
    ]
    chunks = chunk_blocks(blocks, target_tokens=120, min_tokens=60, overlap_tokens=10)

    assert len(chunks) >= 2
    assert chunks[0].page_start == 1
    assert all(chunk.heading_path == "第一章" for chunk in chunks)
    assert all(chunk.search_text.startswith("第一章") for chunk in chunks)
    assert [chunk.ordinal for chunk in chunks] == list(range(len(chunks)))
    assert all(len(chunk.fingerprint) == 64 for chunk in chunks)


def test_chunk_blocks_split_on_heading_change() -> None:
    blocks = [
        TextBlock(text="甲部分内容。" * 80, page=None, heading_path="甲"),
        TextBlock(text="乙部分内容。" * 80, page=None, heading_path="乙"),
    ]
    chunks = chunk_blocks(blocks, target_tokens=100, min_tokens=50, overlap_tokens=5)

    headings = {chunk.heading_path for chunk in chunks}
    assert "甲" in headings
    assert "乙" in headings


def test_chunk_blocks_ignore_empty_blocks() -> None:
    chunks = chunk_blocks(
        [TextBlock(text="   "), TextBlock(text="有效内容。" * 20)],
        target_tokens=100,
        min_tokens=50,
        overlap_tokens=5,
    )
    assert len(chunks) == 1
    assert "有效内容" in chunks[0].text


def test_finished_pages_and_slides_have_precise_citation_locations():
    blocks = [TextBlock("移交资料。", page=1), TextBlock("编号为ZX-804。", page=2)]
    chunks = chunk_blocks(blocks)
    assert [(c.page_start, c.page_end) for c in chunks] == [(1, 1), (2, 2)]
    slides = [TextBlock("内容", page=i, heading_path="培训") for i in (1, 2)]
    assert len(chunk_blocks(slides, heading_split_tokens=0)) == 2


def test_unfinished_sentence_keeps_both_pages_in_search_text():
    blocks = [TextBlock("编号为", page=1), TextBlock("ZX-804。", page=2)]
    chunk, = chunk_blocks(blocks, document_title="归档.pdf")
    assert (chunk.page_start, chunk.page_end) == (1, 2)
    assert "【位置】第 1–2 页" in chunk.search_text


def test_merged_chunk_keeps_section_headings() -> None:
    """两个小节被合并进同一块时，小节标题必须留在正文里。"""
    from app.services.parsers.base import TextBlock

    blocks = [
        TextBlock(text="第一个误解的正文。", heading_path="开篇 > 误解一：以为要训练"),
        TextBlock(text="第二个误解的正文。", heading_path="开篇 > 误解二：以为丢给模型"),
        TextBlock(text="第三个误解的正文。", heading_path="开篇 > 误解三：以为本地效果差"),
    ]
    chunks = chunk_blocks(blocks, target_tokens=1000, min_tokens=1000)
    assert len(chunks) == 1
    assert "误解一" in chunks[0].text
    assert "误解二" in chunks[0].text
    assert "误解三" in chunks[0].text
