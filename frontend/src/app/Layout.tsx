/** 应用外壳：侧边栏、移动端抽屉与主区域。 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Outlet, useLocation } from "react-router-dom";
import { AnswerToast } from "../components/AnswerToast";
import { PreviewProvider } from "../components/PreviewProvider";
import { ReindexToast } from "../components/ReindexToast";
import { NewConversationDialog } from "./NewConversationDialog";
import { useRecentConversations } from "./recent";
import { BrandMark, Sidebar } from "./Sidebar";
import { useFocusTrap } from "./useFocusTrap";
import {
  DEFAULT_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  clampSidebarWidth,
  getSidebarMaxWidth,
  readSidebarWidth,
  saveSidebarWidth,
} from "./sidebarWidth";

const SIDEBAR_COLLAPSED_KEY = "kb:sidebar-collapsed";
const SIDEBAR_WIDTH_COLLAPSED = 72;

/** 桌面侧边栏折叠偏好：读不到就当展开（首次访问的默认形态）。 */
function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * 应用外壳：左侧固定侧边栏 + 右侧主内容区。
 * 主内容区高度锁定一屏，页面自己决定滚动位置——对话页因此能把输入框
 * 稳定贴在主区域底部，资料集/设置页则在自己的滚动容器里正常滚动。
 */
export function AppLayout() {
  const { pathname } = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [newConversationOpen, setNewConversationOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);
  const [sidebarWidth, setSidebarWidth] = useState(readSidebarWidth);
  const [sidebarMaxWidth, setSidebarMaxWidth] = useState(() =>
    getSidebarMaxWidth(window.innerWidth),
  );
  const [resizing, setResizing] = useState(false);
  const sidebarWidthRef = useRef(sidebarWidth);
  sidebarWidthRef.current = sidebarWidth;
  const recent = useRecentConversations(pathname);
  const drawerPanelRef = useRef<HTMLDivElement>(null);
  const hamburgerRef = useRef<HTMLButtonElement>(null);

  const isConversation = /^\/conversations\/[^/]+/.test(pathname);
  const pageScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleElasticPress = (event: PointerEvent) => {
      const target = (event.target as Element | null)?.closest<HTMLElement>(
        "[data-elastic]",
      );
      if (!target || target.hasAttribute("disabled")) {
        return;
      }
      target.classList.remove("elastic-press");
      // 强制重排，让连续点击也能重新播放同一段 keyframes。
      void target.offsetWidth;
      target.classList.add("elastic-press");
      target.addEventListener(
        "animationend",
        () => target.classList.remove("elastic-press"),
        { once: true },
      );
    };
    document.addEventListener("pointerdown", handleElasticPress);
    return () => document.removeEventListener("pointerdown", handleElasticPress);
  }, []);
  const activeSidebarWidth = sidebarCollapsed ? SIDEBAR_WIDTH_COLLAPSED : sidebarWidth;
  // 宽度按真实像素控制，拖拽上限才能稳定地为右侧主内容保留空间。
  const sidebarStyle = {
    width: `${activeSidebarWidth}px`,
  };

  useFocusTrap(drawerPanelRef, drawerOpen, hamburgerRef);

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const closeNewConversation = useCallback(() => setNewConversationOpen(false), []);
  const openNewConversation = useCallback(() => {
    setDrawerOpen(false);
    setNewConversationOpen(true);
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        // 存不下也不影响本次会话的折叠行为
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const handleViewportResize = () => {
      const viewportWidth = window.innerWidth;
      setSidebarMaxWidth(getSidebarMaxWidth(viewportWidth));
      setSidebarWidth((current) => clampSidebarWidth(current, viewportWidth));
    };
    window.addEventListener("resize", handleViewportResize);
    return () => window.removeEventListener("resize", handleViewportResize);
  }, []);

  const updateSidebarWidth = useCallback((nextWidth: number) => {
    setSidebarWidth(clampSidebarWidth(nextWidth, window.innerWidth));
  }, []);

  const finishResizing = useCallback(() => {
    setResizing(false);
    saveSidebarWidth(sidebarWidthRef.current);
  }, []);

  const handleResizePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setResizing(true);
  };

  const handleResizePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!resizing) {
      return;
    }
    updateSidebarWidth(event.clientX);
  };

  const handleResizePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    finishResizing();
  };

  const handleResizeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 48 : 16;
    let nextWidth: number;
    switch (event.key) {
      case "ArrowLeft":
        nextWidth = sidebarWidth - step;
        break;
      case "ArrowRight":
        nextWidth = sidebarWidth + step;
        break;
      case "Home":
        nextWidth = MIN_SIDEBAR_WIDTH;
        break;
      case "End":
        nextWidth = sidebarMaxWidth;
        break;
      default:
        return;
    }
    event.preventDefault();
    const clamped = clampSidebarWidth(nextWidth, window.innerWidth);
    updateSidebarWidth(clamped);
    saveSidebarWidth(clamped);
  };

  // 路由变化后自动收起移动端抽屉。
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  // 打开抽屉后把焦点送进面板，避免键盘用户还停在背景内容里。
  useEffect(() => {
    if (!drawerOpen) {
      return;
    }
    const timer = window.setTimeout(() => {
      drawerPanelRef.current
        ?.querySelector<HTMLButtonElement>('button[aria-label="关闭导航"]')
        ?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [drawerOpen]);

  return (
    <div
      className={`app-shell flex h-dvh overflow-hidden ${
        resizing ? "cursor-col-resize select-none" : ""
      }`}
    >
      {/* 跳过导航：键盘/读屏用户可以一步越过整条侧边栏直达主内容。 */}
      <a href="#main-content" className="skip-link">
        跳到主要内容
      </a>

      <div
        id="app-sidebar-desktop"
        className={`group/sidebar relative hidden shrink-0 md:block ${
          resizing ? "" : "transition-[width] duration-200 ease-out"
        }`}
        style={sidebarStyle}
      >
        <Sidebar
          pathname={pathname}
          recent={recent}
          collapsed={sidebarCollapsed}
          onToggleCollapsed={toggleSidebar}
          onNewConversation={openNewConversation}
        />
        {!sidebarCollapsed ? (
          <div
            role="separator"
            aria-label="调整侧边栏宽度"
            aria-orientation="vertical"
            aria-valuemin={MIN_SIDEBAR_WIDTH}
            aria-valuemax={sidebarMaxWidth}
            aria-valuenow={sidebarWidth}
            aria-valuetext={`${sidebarWidth} 像素`}
            tabIndex={0}
            title="拖动调整侧边栏宽度，双击恢复默认"
            onPointerDown={handleResizePointerDown}
            onPointerMove={handleResizePointerMove}
            onPointerUp={handleResizePointerUp}
            onPointerCancel={handleResizePointerUp}
            onKeyDown={handleResizeKeyDown}
            onDoubleClick={() => {
              const resetWidth = clampSidebarWidth(
                DEFAULT_SIDEBAR_WIDTH,
                window.innerWidth,
              );
              updateSidebarWidth(resetWidth);
              saveSidebarWidth(resetWidth);
            }}
            className="group/resizer absolute -right-1 top-0 z-40 h-full w-2 cursor-col-resize touch-none outline-none"
          >
            <span
              aria-hidden="true"
              className={`absolute left-1/2 top-0 h-full w-px -translate-x-1/2 transition-colors duration-150 ${
                resizing
                  ? "bg-accent/50"
                  : "bg-transparent group-hover/resizer:bg-accent/30 group-focus-visible/resizer:bg-accent/30"
              }`}
            />
            <span
              aria-hidden="true"
              className={`absolute left-1/2 top-1/2 flex h-10 w-3 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center gap-1 rounded-full border border-ink-line bg-paper-card shadow-sm transition-opacity duration-150 ${
                resizing
                  ? "opacity-100"
                  : "opacity-0 group-hover/resizer:opacity-100 group-focus-visible/resizer:opacity-100"
              }`}
            >
              <span className="h-1 w-1 rounded-full bg-ink-mute" />
              <span className="h-1 w-1 rounded-full bg-ink-mute" />
              <span className="h-1 w-1 rounded-full bg-ink-mute" />
            </span>
          </div>
        ) : null}
      </div>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            aria-label="关闭导航"
            onClick={closeDrawer}
            className="absolute inset-0 animate-fade cursor-default bg-black/40 backdrop-blur-sm"
          />
          <div
            id="app-sidebar"
            ref={drawerPanelRef}
            role="dialog"
            aria-modal="true"
            aria-label="侧边导航"
            className="relative flex h-full w-[86%] max-w-[320px] animate-slide-in flex-col bg-paper-card shadow-lift"
          >
            <Sidebar
              pathname={pathname}
              recent={recent}
              onNewConversation={openNewConversation}
              onNavigate={closeDrawer}
              onClose={closeDrawer}
            />
          </div>
        </div>
      )}

      {/*
        抽屉打开时把背景标记为 aria-hidden：屏幕阅读器不该读到被遮住的内容。
        焦点仍由 useFocusTrap 锁在抽屉里，这里只处理语义层。
      */}
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col"
        aria-hidden={drawerOpen ? true : undefined}
      >
        <header className="flex shrink-0 items-center gap-2 border-b border-ink-line bg-paper-card/95 px-3 py-2.5 backdrop-blur md:hidden">
          <button
            type="button"
            ref={hamburgerRef}
            onClick={() => setDrawerOpen(true)}
            aria-label="打开导航"
            aria-expanded={drawerOpen}
            aria-controls="app-sidebar"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-ink-soft transition hover:bg-paper hover:text-ink"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              aria-hidden="true"
              className="h-5 w-5"
            >
              <path d="M4 7h16M4 12h16M4 17h10" />
            </svg>
          </button>

          <div className="min-w-0 flex-1">
            <BrandMark compact />
          </div>

          <button
            type="button"
            onClick={openNewConversation}
            aria-label="新建对话"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-white shadow-sm transition hover:bg-accent-dark"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
              className="h-4 w-4"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        </header>

        {/* tabIndex=-1：跳过导航链接指向这里后，键盘焦点真正落到主内容上而不是停在地址栏。 */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex min-h-0 flex-1 flex-col overflow-hidden focus:outline-none"
        >
          {/* 预览抽屉挂在页面内容外层：引用卡片与文件列表共用同一块右侧面板。 */}
          <PreviewProvider>
            {isConversation ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <Outlet />
              </div>
            ) : (
              <div
                ref={pageScrollRef}
                className="min-h-0 flex-1 overflow-y-auto"
              >
                <div className="mx-auto flex min-h-full w-full max-w-[1240px] flex-col px-4 py-6 sm:px-7 md:px-10 md:py-9">
                  <Outlet />
                </div>
              </div>
            )}
          </PreviewProvider>
        </main>
      </div>

      <NewConversationDialog
        open={newConversationOpen}
        collections={recent.collections}
        loading={recent.loading}
        error={recent.error}
        onClose={closeNewConversation}
      />

      {/* 后台任务提醒：回答结束与索引重建完成都不受当前页面影响。 */}
      <AnswerToast />
      <ReindexToast />
    </div>
  );
}
