/** 右侧文档预览抽屉：原文、渲染 HTML、图片与 PDF 分支。 */

import { useCallback, useEffect, useRef, useState } from "react";
import { documentFileUrl, documentRenderUrl } from "../api/documents";
import { useFocusTrap } from "../app/useFocusTrap";
import { useThemeMode } from "../lib/preferences";
import type { PreviewRequest } from "../lib/previewContext";

// 浏览器能直接显示的格式：PDF 交给内置阅读器，图片用 <img>，都不经过服务端排版。
const PDF_FORMATS = new Set(["pdf"]);
// PPT 的版式、图片、动画只有原文件才保留；浏览器无法原样渲染，默认交给本地软件。
const PPT_FORMATS = new Set(["pptx", "ppt"]);
const IMAGE_FORMATS = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg"]);
// HTML 原文件自带样式，不能只改 body，否则白卡片上会出现浅色字。
const RAW_HTML_FORMATS = new Set(["html", "htm"]);
// 与后端 rendering.py 的 _RENDERERS 保持一致；多出来的格式会走「下载查看」。
const RENDER_FORMATS = new Set([
  "docx",
  "xlsx",
  "pptx",
  "md",
  "markdown",
  "txt",
  "csv",
  "epub",
  "html",
  "htm",
]);

/** 按句末标点切分，用短句做种子更容易在段落里命中。 */
function seedPhrases(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }
  const parts: string[] = [];
  let buffer = "";
  for (const char of trimmed) {
    buffer += char;
    if ("。！？；\n".includes(char)) {
      const sentence = buffer.trim();
      if (sentence.length >= 10) {
        parts.push(sentence);
      }
      buffer = "";
    }
  }
  const tail = buffer.trim();
  if (tail.length >= 10) {
    parts.push(tail);
  }
  return [trimmed, ...parts];
}

/**
 * 在预览文档里定位引用文字并高亮。
 *
 * 这里只处理同一个文本节点内的匹配：渲染出来的每个段落是独立元素，
 * 引用片段通常完整落在一段之内；跨段匹配交给底部"引用片段"兜底。
 */
function highlightInFrame(frame: HTMLIFrameElement, needle: string): boolean {
  const doc = frame.contentDocument;
  if (!doc || !doc.body) {
    return false;
  }
  // 同一个 iframe 再次定位时先还原旧 mark，避免叠加嵌套或保留上一处高亮。
  for (const mark of doc.querySelectorAll("mark.__hit")) {
    mark.replaceWith(...mark.childNodes);
  }
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.nodeValue && node.nodeValue.trim()) {
      nodes.push(node);
    }
  }

  for (const phrase of seedPhrases(needle)) {
    for (const node of nodes) {
      const value = node.nodeValue ?? "";
      const index = value.indexOf(phrase);
      if (index < 0) {
        continue;
      }
      const range = doc.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + phrase.length);
      const mark = doc.createElement("mark");
      mark.className = "__hit";
      range.surroundContents(mark);
      mark.scrollIntoView({ block: "center" });
      return true;
    }
  }
  return false;
}

interface Props {
  request: PreviewRequest | null;
  onClose: () => void;
}

export function DocumentPreviewPanel({ request, onClose }: Props) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const [located, setLocated] = useState(true);
  const [showParsed, setShowParsed] = useState(false);
  const [readyKey, setReadyKey] = useState("");
  const loadedKeyRef = useRef<string | null>(null);
  const [isMobile, setIsMobile] = useState(
    () =>
      typeof window.matchMedia === "function" &&
      window.matchMedia("(max-width: 767px)").matches,
  );
  const theme = useThemeMode();
  const previewOpen = request !== null;

  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return;
    }
    const media = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useFocusTrap(panelRef, previewOpen && isMobile);

  useEffect(() => {
    if (previewOpen && isMobile) {
      panelRef.current?.focus();
    }
  }, [previewOpen, isMobile]);

  const format = request?.format ?? "";
  const isImage = IMAGE_FORMATS.has(format);
  const isPdf = PDF_FORMATS.has(format);
  const isPpt = PPT_FORMATS.has(format);
  const isRendered = RENDER_FORMATS.has(format);
  const isRawHtml = RAW_HTML_FORMATS.has(format);
  const unsupported = Boolean(request) && !isImage && !isPdf && !isRendered;
  const originalView = isPpt && !showParsed;
  // PDF/图片/原文件视图不经过服务端排版，脚本进不去，只能靠 #page 或底部片段核对。
  const canHighlight = isRendered && !originalView;

  const syncFrameTheme = useCallback(
    (frame: HTMLIFrameElement | null) => {
      const doc = frame?.contentDocument;
      if (!doc) {
        return;
      }
      doc.documentElement.dataset.theme = theme;
      let style = doc.getElementById("kb-preview-theme") as HTMLStyleElement | null;
      if (!style) {
        style = doc.createElement("style");
        style.id = "kb-preview-theme";
        (doc.head ?? doc.documentElement).appendChild(style);
      }
      style.textContent =
        theme === "dark"
          ? isRawHtml
            ? `
              html, body { background: #11151c !important; color: #e5e9f2 !important; }
              body *:not(img):not(svg):not(video):not(canvas) {
                color: #e5e9f2 !important;
                background: transparent !important;
                border-color: #2a3342 !important;
                box-shadow: none !important;
              }
              body a { color: #a5b4fc !important; }
              mark.__hit { background: #7c5a12 !important; color: #fff6d8 !important; }
            `
            : `
              html, body { background: #11151c !important; color: #e5e9f2 !important; }
              a { color: #a5b4fc !important; }
              table, th, td { border-color: #2a3342 !important; }
              th { background: #1a2330 !important; }
              mark.__hit { background: #7c5a12 !important; color: #fff6d8 !important; }
            `
          : "";
    },
    [isRawHtml, theme],
  );

  const fileUrl = request
    ? documentFileUrl(request.documentId, request.page ?? null)
    : "";
  const src = !request
    ? ""
    : isImage || isPdf || originalView
      ? fileUrl
      : isRendered
        ? documentRenderUrl(request.documentId)
        : fileUrl;

  const frameKey = request
    ? [
        src,
        request.documentId,
        request.chunkId,
        request.highlightText,
        request.page,
      ].join("|")
    : "";

  useEffect(() => {
    setLocated(true);
    setShowParsed(false);
  }, [request]);

  useEffect(() => {
    if (!request) {
      return;
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [request, onClose]);

  useEffect(() => {
    if (!isRendered || loadedKeyRef.current !== frameKey) {
      return;
    }
    // 换主题时先藏一帧，等 iframe 内部主题样式应用完再淡入，避免白底闪一下。
    setReadyKey("");
    const frame = frameRef.current;
    const raf = window.requestAnimationFrame(() => {
      syncFrameTheme(frame);
      setReadyKey(frameKey);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [frameKey, isRendered, syncFrameTheme]);

  const handleLoad = useCallback(() => {
    const frame = frameRef.current;
    if (!frame || !request) {
      return;
    }
    loadedKeyRef.current = frameKey;
    syncFrameTheme(frame);
    if (!canHighlight || !request.highlightText) {
      setReadyKey(frameKey);
      return;
    }
    try {
      setLocated(highlightInFrame(frame, request.highlightText));
    } catch {
      // 跨源或文档结构异常时放弃高亮，不影响阅读原文。
      setLocated(false);
    }
    setReadyKey(frameKey);
  }, [canHighlight, frameKey, request, syncFrameTheme]);

  if (!request) {
    return null;
  }

  return (
    <>
      {/* 窄屏没有并排空间，退化成全屏浮层；md 以上面板直接参与布局，不再遮挡对话。 */}
      {isMobile ? (
        <button
          type="button"
          aria-label="关闭预览"
          onClick={onClose}
          className="fixed inset-0 z-40 cursor-default bg-ink/25 md:hidden"
        />
      ) : null}
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal={isMobile ? true : undefined}
        tabIndex={isMobile ? -1 : undefined}
        aria-label={`${request.filename} 预览`}
        // 宽度由 PreviewProvider 的 --preview-width 控制（分隔条可拖），
        // 再叠 min/max 兜底，防止拖到任意一边看不见。
        className="fixed inset-0 z-50 flex w-full flex-col bg-paper-card/95 backdrop-blur-xl md:static md:z-auto md:w-[var(--preview-width)] md:min-w-[320px] md:max-w-[72%] md:shrink-0 md:rounded-2xl md:border md:border-ink-line/70 md:shadow-glass"
      >
        <header className="flex shrink-0 items-start gap-3 border-b border-ink-line/70 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2">
              <span className="lab-badge shrink-0 uppercase">{format || "FILE"}</span>
              <span className="truncate text-sm font-semibold text-ink">
                {request.filename}
              </span>
            </p>
            <p className="mt-1 font-mono text-ui-xs text-ink-mute">
              {request.location || "原文件预览"}
              {!located ? " · 未能在页面中定位到引用位置" : ""}
            </p>
          </div>
          <a
            href={src}
            target="_blank"
            rel="noreferrer"
            className="shrink-0 rounded-md px-1.5 py-1 text-xs font-medium text-accent transition hover:bg-accent/10"
          >
            {unsupported || originalView ? "下载原文件" : "新窗口"} ↗
          </a>
          {isPpt && showParsed ? (
            <button
              type="button"
              onClick={() => setShowParsed(false)}
              className="shrink-0 text-xs font-medium text-ink-mute transition hover:text-accent"
            >
              原文件
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 text-xs font-medium text-ink-mute transition hover:text-ink"
          >
            关闭
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-hidden bg-paper">
          {originalView ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
              <p className="text-sm font-semibold text-ink">PowerPoint 原文件</p>
              <p className="max-w-sm text-xs leading-6 text-ink-mute">
                浏览器无法原样显示 PPT 的版式、图片和动画。下载后用本机 PowerPoint / WPS
                打开即可看到原文件；需要快速核对引用时也可以切换到文字版。
              </p>
              <a
                href={fileUrl}
                className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white transition hover:bg-accent-dark"
              >
                打开原文件 ↓
              </a>
              <button
                type="button"
                onClick={() => setShowParsed(true)}
                className="rounded-lg px-3 py-2 text-xs font-medium text-accent transition hover:bg-accent-wash"
              >
                查看文字版
              </button>
            </div>
          ) : unsupported ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
              <p className="text-sm font-semibold text-ink">该格式暂不支持在线预览</p>
              <p className="max-w-sm text-xs leading-6 text-ink-mute">
                当前格式：{format || "未知"}
                。可以下载原文件后用本地程序打开，或在资料集中重新上传为
                PDF、Word、PPT、Excel、Markdown 或文本。
              </p>
              <a
                href={fileUrl}
                className="rounded-lg border border-ink-line bg-paper-card px-3 py-2 text-xs font-medium text-accent transition hover:border-accent"
              >
                下载原文件
              </a>
            </div>
          ) : isImage ? (
            <img
              src={src}
              alt={request.filename}
              className="h-full w-full object-contain"
              onError={() => setLocated(false)}
            />
          ) : isPdf ? (
            // PDF 由浏览器内置阅读器渲染：沙箱 iframe 会禁用它，所以不加 sandbox。
            <iframe
              key={frameKey}
              src={src}
              title={`${request.filename} 预览`}
              onLoad={() => setReadyKey(frameKey)}
              // 内置 PDF 阅读器不继承页面 CSS；深色模式用反相滤镜近似暗色纸张。
              style={
                theme === "dark"
                  ? { filter: "invert(0.9) hue-rotate(180deg)" }
                  : undefined
              }
              className={`h-full w-full border-0 ${
                theme === "dark" ? "bg-transparent" : "bg-white"
              } transition-[filter,opacity] duration-300 ${
                readyKey === frameKey ? "opacity-100" : "opacity-0"
              }`}
            />
          ) : (
            <iframe
              key={frameKey}
              ref={frameRef}
              src={src}
              title={`${request.filename} 预览`}
              onLoad={handleLoad}
              // 不加 allow-scripts：上传的 HTML 里即使带脚本也不会执行；
              // 保留 allow-same-origin 让父页面能读取内容做引用高亮。
              sandbox="allow-same-origin"
              className={`h-full w-full border-0 bg-paper transition-opacity duration-150 ${
                readyKey === frameKey ? "opacity-100" : "opacity-0"
              }`}
            />
          )}
        </div>

        {!unsupported && request.highlightText ? (
          <footer className="shrink-0 border-t border-ink-line/70 bg-paper-sunken/60 px-4 py-3 backdrop-blur-sm">
            <p className="eyebrow">引用片段 · {request.location}</p>
            <p className="mt-1.5 max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-6 text-ink-soft">
              <mark className="rounded bg-ochre/25 px-0.5 text-ink">
                {request.highlightText}
              </mark>
            </p>
          </footer>
        ) : null}
      </aside>
    </>
  );
}
