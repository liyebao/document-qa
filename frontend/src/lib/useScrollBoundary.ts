import { useEffect, type RefObject } from "react";

function isScrollable(element: HTMLElement): boolean {
  const style = window.getComputedStyle(element);
  return (
    /(auto|scroll)/.test(style.overflowY) &&
    element.scrollHeight > element.clientHeight + 1
  );
}

function scrollableParent(element: HTMLElement): HTMLElement | null {
  let parent = element.parentElement;
  while (parent && parent !== document.body) {
    if (isScrollable(parent)) {
      return parent;
    }
    parent = parent.parentElement;
  }
  return null;
}

function wheelDelta(event: WheelEvent, element: HTMLElement): number {
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) {
    return event.deltaY * 16;
  }
  if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
    return event.deltaY * element.clientHeight;
  }
  return event.deltaY;
}

/**
 * 列表滚动边界处理。
 *
 * 列表内部能滚时完全不拦截，交给浏览器原生滚动；
 * 列表到达顶部/底部时，由这一个处理器把滚轮直接交给外层页面。
 * 列表自身使用 overscroll-behavior: contain，避免原生滚动链与这里重复接管。
 */
export function useScrollBoundary(
  ref: RefObject<HTMLElement | null>,
  enabled = true,
): void {
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const current = ref.current;
    if (!current) {
      return;
    }
    const element: HTMLElement = current;
    const page = scrollableParent(element);
    if (!page) {
      return;
    }
    const pageElement: HTMLElement = page;
    let frame = 0;

    function smoothPage(delta: number): boolean {
      const pageMax = pageElement.scrollHeight - pageElement.clientHeight;
      const start = pageElement.scrollTop;
      const target = Math.min(Math.max(start + delta, 0), pageMax);
      if (target === start) {
        return false;
      }
      if (frame !== 0) {
        window.cancelAnimationFrame(frame);
      }
      const startedAt = performance.now();
      const duration = 180;

      function step(now: number) {
        const progress = Math.min(1, (now - startedAt) / duration);
        const eased = 1 - (1 - progress) ** 3;
        pageElement.scrollTop = start + (target - start) * eased;
        if (progress < 1) {
          frame = window.requestAnimationFrame(step);
        } else {
          frame = 0;
        }
      }

      frame = window.requestAnimationFrame(step);
      return true;
    }

    function onWheel(event: WheelEvent) {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      ) {
        return;
      }
      const delta = wheelDelta(event, element);
      if (!delta) {
        return;
      }
      const pageMax = pageElement.scrollHeight - pageElement.clientHeight;
      // 页面已经在最底部时，向上滚动优先把页面滚回来，
      // 否则标题/筛选区会一直留在视口外，看起来像“那块不能滚”。
      if (delta < 0 && pageElement.scrollTop >= pageMax - 2) {
        if (smoothPage(delta)) {
          event.preventDefault();
        }
        return;
      }
      const max = element.scrollHeight - element.clientHeight;
      const atBottom = element.scrollTop >= max - 1;
      const atTop = element.scrollTop <= 1;
      if ((delta > 0 && !atBottom) || (delta < 0 && !atTop)) {
        return;
      }
      if (smoothPage(delta)) {
        event.preventDefault();
      }
    }

    element.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      element.removeEventListener("wheel", onWheel);
      if (frame !== 0) {
        window.cancelAnimationFrame(frame);
      }
    };
  }, [ref, enabled]);
}

/**
 * 页面空白/标题/筛选栏的滚轮兜底。
 *
 * 不接管任何列表内部事件（列表、卡片、空隙仍由 useScrollBoundary 处理），
 * 只让标题、边距、筛选栏这些没有滚动目标的地方也能平滑滚动页面。
 */
export function usePageWheelFallback(
  ref: RefObject<HTMLElement | null>,
  enabled = true,
): void {
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const root = ref.current;
    if (!root) {
      return;
    }
    const rootElement: HTMLElement = root;
    // Layout 传入的通常就是页面滚动容器；即使当前还没撑出高度也先绑定，
    // 等数据加载后页面变长，仍然能收到滚轮事件。
    const rootIsScrollContainer = /(auto|scroll)/.test(
      window.getComputedStyle(rootElement).overflowY,
    );

    function currentPage(): HTMLElement | null {
      return rootIsScrollContainer
        ? rootElement
        : scrollableParent(rootElement);
    }

    let target: number | null = null;
    let frame = 0;
    let idleTimer = 0;

    function animate() {
      const pageElement = currentPage();
      if (!pageElement || target === null) {
        frame = 0;
        return;
      }
      const distance = target - pageElement.scrollTop;
      if (Math.abs(distance) < 0.5) {
        pageElement.scrollTop = target;
        target = null;
        frame = 0;
        return;
      }
      pageElement.scrollTop += distance * 0.22;
      frame = window.requestAnimationFrame(animate);
    }

    function onWheel(event: WheelEvent) {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      ) {
        return;
      }
      const eventTarget = event.target;
      if (!(eventTarget instanceof HTMLElement)) {
        return;
      }
      // 滚动锁存时 event.target 可能仍是上一个列表；按鼠标实际位置重新判断。
      const pointerTarget = document.elementFromPoint(
        event.clientX,
        event.clientY,
      );
      const effectiveTarget =
        pointerTarget instanceof HTMLElement ? pointerTarget : eventTarget;
      // 列表、卡片、空隙、输入框和弹窗都不在这里接管。
      if (
        effectiveTarget.closest(
          ".collection-list, .file-list, .conversation-list, [role='dialog'], [role='listbox'], [role='menu'], aside, textarea, select",
        )
      ) {
        return;
      }
      const delta = wheelDelta(event, rootElement);
      if (!delta) {
        return;
      }
      const pageElement = currentPage();
      if (!pageElement) {
        return;
      }
      const pageMax = pageElement.scrollHeight - pageElement.clientHeight;
      const currentTarget = target ?? pageElement.scrollTop;
      const nextTarget = Math.min(Math.max(currentTarget + delta, 0), pageMax);
      if (nextTarget === currentTarget) {
        return;
      }
      event.preventDefault();
      target = nextTarget;
      if (idleTimer !== 0) {
        window.clearTimeout(idleTimer);
      }
      idleTimer = window.setTimeout(() => {
        if (frame === 0) {
          target = null;
        }
        idleTimer = 0;
      }, 320);
      if (frame === 0) {
        frame = window.requestAnimationFrame(animate);
      }
    }

    // 捕获阶段先判断鼠标实际位置，避免滚动锁存把事件留给旧列表。
    window.addEventListener("wheel", onWheel, {
      capture: true,
      passive: false,
    });
    return () => {
      window.removeEventListener("wheel", onWheel, { capture: true });
      if (frame !== 0) {
        window.cancelAnimationFrame(frame);
      }
      if (idleTimer !== 0) {
        window.clearTimeout(idleTimer);
      }
    };
  }, [ref, enabled]);
}
