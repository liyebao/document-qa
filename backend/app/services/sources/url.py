"""网页导入：抓取 HTML、提取正文，并对目标地址做 SSRF 防护。"""

import ipaddress
import re
import socket
from dataclasses import dataclass
from urllib.parse import urljoin, urlparse

import httpx
import trafilatura

from app.core.errors import AppError
from app.core.text_utils import clean_filename_part
from app.services.parsers.html_text import blocks_from_html

_MAX_BYTES = 5 * 1024 * 1024
_MAX_REDIRECTS = 3
_TIMEOUT = 10.0
_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0 Safari/537.36 KnowledgeBaseBot/0.1"
)
_TITLE_PATTERN = re.compile(r"<title[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)


@dataclass(frozen=True)
class FetchedPage:
    title: str
    content: str
    final_url: str


def _is_public_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    # is_global 同时排除 CGNAT(100.64/10)、benchmark(198.18/15)、保留段和链路本地，
    # 比自行枚举黑名单更稳妥。
    return ip.is_global


def _assert_public_host(hostname: str, port: int) -> tuple[str, ...]:
    try:
        infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise AppError("URL_UNREACHABLE", "无法解析该网址的域名", 422) from exc
    if not infos:
        raise AppError("URL_UNREACHABLE", "无法解析该网址的域名", 422)
    addresses: list[str] = []
    for info in infos:
        address = str(info[4][0]).split("%", 1)[0]
        try:
            ip = ipaddress.ip_address(address)
        except ValueError as exc:
            raise AppError("URL_FORBIDDEN", "网址解析结果不合法", 422) from exc
        if not _is_public_ip(ip):
            raise AppError(
                "URL_FORBIDDEN",
                f"该网址解析到 {ip}，属于内网或保留地址，已拒绝抓取"
                "（如果站点确实公开，请换用域名可被正常解析的链接）",
                422,
            )
        addresses.append(str(ip))
    return tuple(addresses)


def _validated_target(url: str) -> tuple[str, str, int, tuple[str, ...]]:
    try:
        parsed = urlparse(url)
        port = parsed.port
    except ValueError as exc:
        raise AppError("INVALID_URL", "网址格式不正确", 422) from exc
    if parsed.scheme not in {"http", "https"}:
        raise AppError("INVALID_URL", "仅支持 http 或 https 链接", 422)
    if not parsed.hostname:
        raise AppError("INVALID_URL", "网址缺少域名", 422)
    if parsed.username or parsed.password:
        raise AppError("INVALID_URL", "网址不能包含用户名或密码", 422)
    hostname = parsed.hostname.lower()
    if hostname in {"localhost", "localhost.localdomain"}:
        raise AppError("URL_FORBIDDEN", "该网址指向本机地址，已拒绝抓取", 422)
    try:
        hostname = hostname.encode("idna").decode("ascii")
    except UnicodeError as exc:
        raise AppError("INVALID_URL", "网址中的域名格式不正确", 422) from exc
    effective_port = port or (443 if parsed.scheme == "https" else 80)
    addresses = _assert_public_host(hostname, effective_port)
    return url, hostname, effective_port, addresses


def validate_url(url: str) -> str:
    return _validated_target(url)[0]


def _pinned_url(url: str, address: str) -> str:
    """把连接目标固定为数字 IP；原主机另存于 Host 和 SNI。"""
    parsed = urlparse(url)
    host = f"[{address}]" if ":" in address else address
    netloc = f"{host}:{parsed.port}" if parsed.port is not None else host
    return parsed._replace(netloc=netloc).geturl()


def _decode_html(data: bytes, declared: str | None) -> str:
    candidates = [declared, "utf-8", "gb18030"]
    for encoding in candidates:
        if not encoding:
            continue
        try:
            text = data.decode(encoding)
        except (UnicodeDecodeError, LookupError):
            continue
        if text.count("\ufffd") <= max(1, len(text) // 100):
            return text
    return data.decode("utf-8", errors="replace")


def _extract_title(html: str) -> str:
    try:
        metadata = trafilatura.extract_metadata(html)
    except Exception:  # noqa: BLE001  标题提取失败不影响正文
        metadata = None
    title = str(getattr(metadata, "title", "") or "").strip()
    if title:
        return title
    match = _TITLE_PATTERN.search(html)
    if match:
        return re.sub(r"\s+", " ", match.group(1)).strip()
    return ""


def _read_limited(response: httpx.Response) -> bytes:
    chunks: list[bytes] = []
    total = 0
    for chunk in response.iter_bytes():
        total += len(chunk)
        if total > _MAX_BYTES:
            raise AppError("URL_TOO_LARGE", "网页内容超过 5 MB，无法导入", 413)
        chunks.append(chunk)
    return b"".join(chunks)


# 正文过短或几乎全是导航时，说明抽取失败；宁可报错，也不要存一份「只有页眉」的资料。
# 短页面（示例页、纯声明页）内容本来就少，下限放到 60 字，导航判定仍然生效。
MIN_ARTICLE_CHARS = 60
_NAV_WORDS = ("首页", "登录", "注册", "个人中心", "无障碍", "退出", "简", "繁")


def _looks_like_navigation(text: str) -> bool:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if not lines:
        return True
    short_lines = sum(1 for line in lines if len(line) <= 12)
    nav_hits = sum(text.count(word) for word in _NAV_WORDS)
    return len(text) < 600 and (short_lines / len(lines) > 0.6 or nav_hits >= 3)


def _dom_body(html: str) -> str:
    """trafilatura 抽不出正文时的兜底：按 DOM 顺序取块并保留标题层级。

    和文件上传走同一条路径（``blocks_from_html``），同一份页面「导入链接」
    和「上传 HTML」才得到一致的内容。
    """
    try:
        blocks = blocks_from_html(html)
    except Exception:  # noqa: BLE001 - 兜底失败就当作没有正文
        return ""
    parts: list[str] = []
    current = ""
    for block in blocks:
        text = block.text.strip()
        if not text:
            continue
        leaf = (block.heading_path or "").split(" > ")[-1].strip()
        if leaf and leaf != current:
            parts.append(f"## {leaf}")
            current = leaf
        parts.append(text)
    return "\n\n".join(parts).strip()


def fetch_page(url: str) -> FetchedPage:
    """抓取网页并提取正文；每次重定向都重新做地址校验。"""
    current = url.strip()
    if not current:
        raise AppError("INVALID_URL", "网址不能为空", 422)

    for _ in range(_MAX_REDIRECTS + 1):
        target, hostname, _port, addresses = _validated_target(current)
        host_header = f"[{hostname}]" if ":" in hostname else hostname
        if urlparse(target).port is not None:
            host_header = f"{host_header}:{urlparse(target).port}"
        redirect_to: str | None = None
        fetched = False
        last_error: httpx.HTTPError | None = None
        for address in addresses:
            # 数字 IP 不会触发第二次域名解析，从连接前即消除 DNS rebinding 窗口。
            connect_url = _pinned_url(target, address)
            try:
                with httpx.Client(
                    timeout=_TIMEOUT,
                    follow_redirects=False,
                    trust_env=False,
                    headers={
                        "Host": host_header,
                        "User-Agent": _USER_AGENT,
                        "Accept": "text/html,application/xhtml+xml",
                        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.6",
                    },
                ) as client:
                    with client.stream(
                        "GET", connect_url, extensions={"sni_hostname": hostname}
                    ) as response:
                        if response.status_code in {301, 302, 303, 307, 308}:
                            location = response.headers.get("location")
                            if not location:
                                raise AppError("URL_FETCH_FAILED", "网页重定向缺少目标地址", 422)
                            redirect_to = urljoin(target, location)
                            break
                        if response.status_code != 200:
                            raise AppError(
                                "URL_FETCH_FAILED",
                                f"网页返回状态码 {response.status_code}，无法导入",
                                422,
                            )
                        content_type = response.headers.get("content-type", "").lower()
                        if "html" not in content_type and "text/" not in content_type:
                            raise AppError("URL_UNSUPPORTED", "该链接不是可解析的网页内容", 422)
                        declared = response.charset_encoding
                        html = _decode_html(_read_limited(response), declared)
                fetched = True
                break
            except httpx.HTTPError as exc:
                last_error = exc
        if redirect_to is not None:
            current = redirect_to
            continue
        if not fetched:
            raise AppError(
                "URL_UNREACHABLE", "抓取网页失败，请检查链接或稍后重试", 422
            ) from last_error

        title = _extract_title(html)
        try:
            content = trafilatura.extract(
                html,
                url=target,
                include_comments=False,
                include_tables=True,
                favor_recall=True,
                output_format="markdown",
            )
        except TypeError:
            content = trafilatura.extract(
                html,
                url=target,
                include_comments=False,
                include_tables=True,
            )
        body = (content or "").strip()
        # 政府站、文库类页面常用脚本渲染正文，trafilatura 会返回空或一行标题；
        # 这时用 DOM 兜底（同一份 HTML 上传时走的也是这条路）。
        if len(body) < MIN_ARTICLE_CHARS or _looks_like_navigation(body):
            fallback = _dom_body(html)
            if len(fallback) > len(body):
                body = fallback
        if not body:
            raise AppError(
                "URL_NO_CONTENT",
                "未能从该网页提取正文，可能需要登录或是脚本渲染页面",
                422,
            )
        if len(body) < MIN_ARTICLE_CHARS or _looks_like_navigation(body):
            raise AppError(
                "URL_NO_CONTENT",
                "只抓到了网页导航或页眉，没有取得正文；这类页面通常由脚本渲染或需要登录，请换一个可直接阅读的链接",
                422,
            )
        return FetchedPage(
            title=title or urlparse(target).hostname or "网页",
            content=body,
            final_url=target,
        )

    raise AppError("URL_TOO_MANY_REDIRECTS", "网页重定向次数过多，无法导入", 422)


def build_markdown_filename(title: str, fallback: str = "网页") -> str:
    return f"{clean_filename_part(title, fallback)}.md"
