/**
 * 视图过渡（View Transitions）的路由封装。
 *
 * 容器转换要成立，必须满足三件事：
 * 1. 拍旧快照前，被点的那张卡片已经有 view-transition-name；
 * 2. 导航引起的 React 状态更新同步落地，否则新快照会拍到旧的页面；
 * 3. 期间给 <html> 打 data-vt，让 CSS 能在「切主题」和「换路由」之间分流动画。
 *
 * 浏览器不支持或用户开启「减少动态效果」时，退化为普通跳转，功能不受影响。
 */

import { flushSync } from "react-dom";

type NavigateFn = (to: string) => void;

interface ContainerTransitionOptions {
  to: string;
  navigate: NavigateFn;
  /** 在旧页面上做标记（例如给被点的卡片加 collection-hero）；必须早于快照。 */
  mark?: () => void;
}

function supportsViewTransition(): boolean {
  return typeof document !== "undefined" && "startViewTransition" in document;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** 只对普通左键点击做过渡；带修饰键或中键时交给浏览器新开标签页。 */
export function isPlainLeftClick(event: MouseEvent): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

export function startContainerTransition({
  to,
  navigate,
  mark,
}: ContainerTransitionOptions): void {
  if (!supportsViewTransition() || prefersReducedMotion()) {
    navigate(to);
    return;
  }

  const root = document.documentElement;
  // 旧快照读取样式时就靠这个属性让 .collection-hero 生效。
  root.dataset.vt = "route";
  try {
    mark?.();
  } catch {
    // 标记失败只是没有容器动画，不影响跳转。
  }

  try {
    const transition = document.startViewTransition(() => {
      // flushSync 保证新页面的 DOM 在浏览器拍新快照前就已经提交。
      flushSync(() => navigate(to));
    });
    const clear = () => {
      delete root.dataset.vt;
    };
    transition.finished.then(clear, clear);
  } catch {
    // 上一个过渡未结束时再次触发会抛错，这时直接落地新路由。
    delete root.dataset.vt;
    navigate(to);
  }
}
