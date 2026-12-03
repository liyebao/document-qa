/** 单元测试：预览抽屉的开关与宽度。 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePreview } from "../lib/previewContext";
import { PreviewProvider } from "./PreviewProvider";

function OpenPreview() {
  const { openPreview } = usePreview();
  return (
    <button
      type="button"
      onClick={() =>
        openPreview({
          documentId: "document-1",
          filename: "报告.pdf",
          format: "pdf",
        })
      }
    >
      打开原文
    </button>
  );
}

let container: HTMLDivElement;
let root: Root;
let layout: HTMLDivElement;

function separator(): HTMLDivElement {
  return container.querySelector<HTMLDivElement>('[role="separator"]')!;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <MemoryRouter>
        <PreviewProvider>
          <OpenPreview />
        </PreviewProvider>
      </MemoryRouter>,
    ),
  );
  layout = container.querySelector<HTMLDivElement>('[style*="--preview-width"]')!;
  vi.spyOn(layout, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 1000,
    bottom: 800,
    width: 1000,
    height: 800,
    toJSON: () => ({}),
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PreviewProvider separator", () => {
  it("支持 Tab 聚焦，左右方向键调宽，Home/End 与双击重置", () => {
    act(() => container.querySelector("button")!.click());
    const control = separator();
    control.focus();
    expect(document.activeElement).toBe(control);

    act(() =>
      control.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      ),
    );
    expect(layout.style.getPropertyValue("--preview-width")).toBe("428px");
    act(() =>
      control.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
      ),
    );
    expect(layout.style.getPropertyValue("--preview-width")).toBe("460px");

    act(() =>
      control.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true })),
    );
    expect(layout.style.getPropertyValue("--preview-width")).toBe("min(720px, 46%)");
    act(() =>
      control.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
      ),
    );
    act(() =>
      control.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })),
    );
    expect(layout.style.getPropertyValue("--preview-width")).toBe("min(720px, 46%)");

    act(() =>
      control.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
      ),
    );
    act(() => control.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(layout.style.getPropertyValue("--preview-width")).toBe("min(720px, 46%)");
  });
});
