/** 单元测试：侧边栏搜索交互。 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarSearch } from "./SidebarSearch";

vi.mock("../api/search", () => ({
  searchAll: vi.fn(async () => ({ items: [] })),
}));

let container: HTMLDivElement;
let root: Root;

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
});

function renderSearch() {
  act(() =>
    root.render(
      <MemoryRouter>
        <SidebarSearch />
      </MemoryRouter>,
    ),
  );
}

describe("SidebarSearch", () => {
  it("默认只显示搜索按钮，点击后展开并聚焦输入框", () => {
    renderSearch();

    expect(container.querySelector('input[type="search"]')).toBeNull();
    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-label="搜索对话、文件与资料集"]',
    );
    expect(trigger).toBeDefined();

    act(() => trigger!.click());

    const input = container.querySelector<HTMLInputElement>('input[type="search"]');
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);
  });

  it("点击关闭按钮后恢复默认搜索入口", async () => {
    renderSearch();
    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-label="搜索对话、文件与资料集"]',
    );
    act(() => trigger!.click());

    const close = container.querySelector<HTMLButtonElement>(
      'button[aria-label="收起搜索"]',
    );
    expect(close).not.toBeNull();
    act(() => close!.click());
    // 收起有动画：输入框在过渡结束后才卸载。
    await new Promise((resolve) => setTimeout(resolve, 600));

    expect(container.querySelector('input[type="search"]')).toBeNull();
    expect(
      container.querySelector('button[aria-label="搜索对话、文件与资料集"]'),
    ).not.toBeNull();
  });
});
