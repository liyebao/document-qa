/** 单元测试：文档预览面板的分支渲染。 */

import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PreviewRequest } from "../lib/previewContext";
import { DocumentPreviewPanel } from "./DocumentPreviewPanel";

const FIRST: PreviewRequest = {
  documentId: "document-1",
  filename: "报告.md",
  format: "md",
  chunkId: "chunk-1",
  highlightText: "第一段引用",
  location: "第 1 页",
};
const SECOND: PreviewRequest = {
  ...FIRST,
  chunkId: "chunk-2",
  highlightText: "第二段引用",
};

let container: HTMLDivElement;
let root: Root;
let mobile = false;

function Harness() {
  const [request, setRequest] = useState<PreviewRequest | null>(null);
  return (
    <>
      <button type="button" onClick={() => setRequest(FIRST)}>
        打开预览
      </button>
      <button type="button" onClick={() => setRequest(SECOND)}>
        第二处引用
      </button>
      <DocumentPreviewPanel request={request} onClose={() => setRequest(null)} />
    </>
  );
}

function click(name: string) {
  const button = [...container.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === name,
  )!;
  act(() => button.click());
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mobile = false;
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation(() => ({
      matches: mobile,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<Harness />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("DocumentPreviewPanel", () => {
  it("同一文档切换引用时重建 iframe，重新执行高亮", () => {
    click("打开预览");
    const firstFrame = container.querySelector("iframe");
    click("第二处引用");

    expect(container.querySelector("iframe")).not.toBe(firstFrame);
  });

  it("桌面预览不是模态，不设置 aria-modal", () => {
    click("打开预览");
    expect(
      container.querySelector('aside[role="dialog"]')?.getAttribute("aria-modal"),
    ).toBeNull();
  });

  it("移动端关闭后把焦点还给打开预览的按钮", async () => {
    mobile = true;
    act(() => root.render(<Harness key="mobile" />));
    const trigger = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "打开预览",
    )!;
    trigger.focus();
    click("打开预览");
    expect(
      container.querySelector('aside[role="dialog"]')?.getAttribute("aria-modal"),
    ).toBe("true");
    expect(
      container.querySelector('aside[role="dialog"]')?.contains(document.activeElement),
    ).toBe(true);

    act(() =>
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      ),
    );
    expect(container.querySelector('aside[role="dialog"]')).toBeNull();
    await act(
      () =>
        new Promise<void>((resolve) => {
          window.requestAnimationFrame(() => resolve());
        }),
    );
    expect(document.activeElement).toBe(trigger);
  });
});
