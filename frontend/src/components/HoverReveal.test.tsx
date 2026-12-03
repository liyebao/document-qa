/** 单元测试：悬停显隐包装组件。 */

import { act } from "react";
import { Simulate } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HoverReveal } from "./HoverReveal";

let container: HTMLDivElement;
let root: Root;

function tooltip(): Element | null {
  return document.body.querySelector('[role="tooltip"]');
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("HoverReveal", () => {
  it("悬停满 1 秒才显示完整文本，移出立即隐藏", () => {
    vi.useFakeTimers();
    act(() =>
      root.render(<HoverReveal label="完整文件名.pdf">截断的文件名…</HoverReveal>),
    );
    const trigger = container.firstElementChild as HTMLElement;

    act(() => {
      Simulate.mouseEnter(trigger);
    });
    act(() => {
      vi.advanceTimersByTime(999);
    });
    expect(tooltip()).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(tooltip()?.textContent).toBe("完整文件名.pdf");

    act(() => {
      Simulate.mouseLeave(trigger);
    });
    expect(tooltip()).toBeNull();
  });

  it("未满 1 秒就移开不会显示提示", () => {
    vi.useFakeTimers();
    act(() =>
      root.render(<HoverReveal label="完整文件名.pdf">截断的文件名…</HoverReveal>),
    );
    const trigger = container.firstElementChild as HTMLElement;

    act(() => {
      Simulate.mouseEnter(trigger);
    });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    act(() => {
      Simulate.mouseLeave(trigger);
    });
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(tooltip()).toBeNull();
  });
});
