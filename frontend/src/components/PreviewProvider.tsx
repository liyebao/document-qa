/** 预览抽屉的上下文与分栏宽度。 */

import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation } from "react-router-dom";
import {
  PreviewContext,
  type PreviewRequest,
  type PreviewContextValue,
} from "../lib/previewContext";
import { DocumentChunksPanel } from "./DocumentChunksPanel";
import { DocumentPreviewPanel } from "./DocumentPreviewPanel";

// 两侧最小宽度，避免把任意一边拖成看不见。
const MIN_PANEL = 320;
const MIN_MAIN = 360;

/**
 * 全局预览面板：引用卡片和文件列表都通过 usePreview 打开同一块面板。
 *
 * 桌面端做成左右分栏（对话在左、原文在右），中间的分隔条可以拖动调整比例；
 * 面板自身在 md 以下会退化成全屏浮层，见 DocumentPreviewPanel。
 */
export function PreviewProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<PreviewRequest | null>(null);
  // 只存在组件状态里：同一个对话内反复打开沿用宽度，离开页面即恢复默认。
  const [panelWidth, setPanelWidth] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const { pathname } = useLocation();

  const openPreview = useCallback((next: PreviewRequest) => {
    setRequest(next);
  }, []);
  const closePreview = useCallback(() => {
    setRequest(null);
  }, []);

  // Provider 在 Layout 内不会随路由卸载：原文和它专属的分栏比例都属于当前页面，
  // 换会话/换页面时一起重置，回到旧对话看到的是默认布局。
  useEffect(() => {
    closePreview();
    setPanelWidth(null);
  }, [pathname, closePreview]);

  const value = useMemo<PreviewContextValue>(
    () => ({ openPreview, closePreview }),
    [openPreview, closePreview],
  );

  const handlePointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    // 拖动期间固定光标并禁用选中，否则会连同正文一起被选中。
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }, []);

  const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (!dragging.current || !container) {
      return;
    }
    const rect = container.getBoundingClientRect();
    const wanted = rect.right - event.clientX;
    const max = Math.max(MIN_PANEL, rect.width - MIN_MAIN);
    setPanelWidth(Math.min(Math.max(wanted, MIN_PANEL), max));
  }, []);

  const stopDragging = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    dragging.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  }, []);

  const resetWidth = useCallback(() => {
    setPanelWidth(null);
  }, []);

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        resetWidth();
        return;
      }
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
        return;
      }
      event.preventDefault();
      const container = containerRef.current;
      if (!container) {
        return;
      }
      const rect = container.getBoundingClientRect();
      const max = Math.max(MIN_PANEL, rect.width - MIN_MAIN);
      const current = panelWidth ?? Math.min(720, rect.width * 0.46);
      const delta = event.key === "ArrowLeft" ? 32 : -32;
      setPanelWidth(Math.min(Math.max(current + delta, MIN_PANEL), max));
    },
    [panelWidth, resetWidth],
  );

  const containerWidth = containerRef.current?.getBoundingClientRect().width || 1080;
  const maxPanelWidth = Math.max(MIN_PANEL, containerWidth - MIN_MAIN);
  const currentPanelWidth =
    panelWidth ?? Math.round(Math.min(720, containerWidth * 0.46));

  const layoutStyle = {
    "--preview-width": panelWidth === null ? "min(720px, 46%)" : `${panelWidth}px`,
  } as CSSProperties;

  return (
    <PreviewContext.Provider value={value}>
      <div ref={containerRef} className="flex min-h-0 flex-1 gap-2" style={layoutStyle}>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>

        {request ? (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="拖动或使用左右方向键调整宽度，Home/End 或双击恢复默认"
            title="拖动或左右方向键调宽，Home/End 或双击恢复默认"
            aria-valuemin={MIN_PANEL}
            aria-valuemax={maxPanelWidth}
            aria-valuenow={currentPanelWidth}
            tabIndex={0}
            onKeyDown={handleKeyDown}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={stopDragging}
            onPointerCancel={stopDragging}
            onDoubleClick={resetWidth}
            className="group hidden w-1.5 shrink-0 cursor-col-resize touch-none items-center justify-center rounded-full transition hover:bg-accent/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent md:flex"
          >
            <span className="h-10 w-1 rounded-full bg-ink-line transition group-hover:bg-accent/60" />
          </div>
        ) : null}

        {request?.view === "chunks" ? (
          <DocumentChunksPanel request={request} onClose={closePreview} />
        ) : (
          <DocumentPreviewPanel request={request} onClose={closePreview} />
        )}
      </div>
    </PreviewContext.Provider>
  );
}
