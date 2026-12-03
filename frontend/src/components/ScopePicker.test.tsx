/** 单元测试：检索范围选择。 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentItem } from "../api/types";
import { ScopePicker } from "./ScopePicker";

function documentItem(id: string, filename: string): DocumentItem {
  return {
    id,
    collection_id: "collection-1",
    filename,
    format: filename.split(".").pop() ?? "",
    checksum: id,
    version: 1,
    status: "ready",
    progress: 100,
    progress_stage: "已完成",
    reindex_status: null,
    reindex_progress: 0,
    reindex_progress_stage: null,
    reindex_error: null,
    failure_reason: null,
    source_type: "upload",
    source_url: null,
    fetched_at: null,
    is_enabled: true,
    is_current: true,
    created_at: "2026-12-01T10:00:00Z",
  };
}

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

function renderPicker(
  documents: DocumentItem[],
  selectedIds: string[] = [],
  onChange = vi.fn(),
) {
  act(() =>
    root.render(
      <ScopePicker
        documents={documents}
        selectedIds={selectedIds}
        onChange={onChange}
      />,
    ),
  );
  return onChange;
}

function openPicker() {
  const trigger = Array.from(container.querySelectorAll("button")).find((item) =>
    item.textContent?.includes("整个资料集"),
  );
  act(() =>
    trigger!.dispatchEvent(new MouseEvent("click", { bubbles: true })),
  );
  return container.querySelector<HTMLElement>('[role="dialog"]');
}

describe("ScopePicker", () => {
  it("勾选文件时把文档 ID 交给父组件", () => {
    const documents = [
      documentItem("d1", "制度.pdf"),
      documentItem("d2", "名单.xlsx"),
    ];
    const onChange = renderPicker(documents);

    const dialog = openPicker();
    expect(dialog?.textContent).toContain("检索范围");
    expect(dialog?.textContent).toContain("制度.pdf");
    expect(dialog?.textContent).toContain("共 2 份可检索文件");

    const checkbox = dialog!.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    );
    act(() => checkbox!.click());

    expect(onChange).toHaveBeenCalledWith(["d1"]);
  });

  it("可以一键恢复整个资料集", () => {
    const onChange = renderPicker(
      [documentItem("d1", "制度.pdf")],
      ["d1"],
    );

    expect(container.textContent).toContain("已选 1 份");
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog).toBeNull();

    const trigger = Array.from(container.querySelectorAll("button")).find((item) =>
      item.textContent?.includes("已选 1 份"),
    );
    act(() =>
      trigger!.dispatchEvent(new MouseEvent("click", { bubbles: true })),
    );
    const reset = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((item) => item.textContent?.includes("恢复整个资料集"));
    act(() => reset!.click());

    expect(onChange).toHaveBeenCalledWith([]);
  });

  it("按 Esc 关闭弹层，空资料集给出提示", () => {
    renderPicker([]);
    const dialog = openPicker();
    expect(dialog?.textContent).toContain("当前资料集还没有可检索的文件。");

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });

    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });
});
