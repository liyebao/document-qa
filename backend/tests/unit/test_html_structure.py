"""HTML / Markdown 结构解析回归测试。

覆盖三件事：
1. ``<table>`` 必须整块转成 Markdown 表（表头 + 分隔行），不能逐行平铺；
2. HTML 走 DOM 主路径时必须保留 h1–h6 的 heading_path；
3. Markdown 标题允许前导空格（trafilatura 输出会缩进）。
"""

from app.services.parsers.html import parse_html
from app.services.parsers.html_text import blocks_from_html
from app.services.parsers.markdown import blocks_from_markdown_text

_HTML = """<html><body>
<h1>把一堆文档变成能问的东西</h1>
<h2>全局</h2>
<h3>七步全景</h3>
<table>
  <tr><th>环节</th><th>干什么</th></tr>
  <tr><td>0</td><td>准备底座</td></tr>
  <tr><td>1</td><td>让模型说话</td></tr>
</table>
<p>表格下面是逐节说明。</p>
</body></html>"""


def test_table_becomes_single_markdown_block() -> None:
    blocks = blocks_from_html(_HTML)
    tables = [block for block in blocks if block.kind == "table"]
    assert len(tables) == 1
    text = tables[0].text
    assert "| 环节 | 干什么 |" in text
    assert "| --- | --- |" in text
    # 表体行仍在同一个块里，列关系没被打散
    assert "| 0 | 准备底座 |" in text
    assert "| 1 | 让模型说话 |" in text


def test_table_inherits_heading_path() -> None:
    blocks = blocks_from_html(_HTML)
    table = next(block for block in blocks if block.kind == "table")
    assert table.heading_path.endswith("七步全景")
    assert "全局" in table.heading_path


def test_parse_html_keeps_heading_hierarchy() -> None:
    blocks = parse_html(_HTML.encode("utf-8"))
    assert blocks
    headings = {block.heading_path for block in blocks}
    # DOM 主路径生效：h1/h2/h3 必须进 heading_path
    assert any("七步全景" in path for path in headings)
    assert any(path.startswith("把一堆文档变成能问的东西") for path in headings)


def test_markdown_indented_heading_is_recognized() -> None:
    text = "    # 顶级标题\n\n正文一。\n\n    ## 小节\n\n正文二。\n"
    blocks = blocks_from_markdown_text(text)
    assert [block.heading_path for block in blocks] == ["顶级标题", "顶级标题 > 小节"]


def test_markdown_heading_inside_fence_is_ignored() -> None:
    text = "# 标题\n\n```bash\n# 注释不是标题\necho hi\n```\n\n正文。\n"
    blocks = blocks_from_markdown_text(text)
    assert blocks[0].heading_path == "标题"
    assert "# 注释不是标题" in blocks[0].text
