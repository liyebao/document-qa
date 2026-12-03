/** 单元测试：回收站页面。 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrashItem } from "../api/trash";
import { TrashPage } from "./TrashPage";

const api = vi.hoisted(() => ({
  listTrash: vi.fn(),
  restoreTrashItem: vi.fn(),
  purgeTrashItem: vi.fn(),
}));

vi.mock("../api/trash", () => ({
  listTrash: () => api.listTrash(),
  restoreTrashItem: (kind: string, id: string) => api.restoreTrashItem(kind, id),
  purgeTrashItem: (kind: string, id: string) => api.purgeTrashItem(kind, id),
}));

function item(id: string): TrashItem {
  return {
    id,
    kind: "document",
    name: `文件 ${id}`,
    detail: "已删除",
    collection_id: "collection-1",
    collection_name: "资料集",
    deleted_at: "2026-11-20T10:00:00Z",
  };
}

let container: HTMLDivElement;
let root: Root;

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  api.listTrash.mockReset().mockResolvedValue({ items: [item("one"), item("two")] });
  api.restoreTrashItem.mockReset().mockReturnValue(new Promise(() => undefined));
  api.purgeTrashItem.mockReset().mockResolvedValue(undefined);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <MemoryRouter>
        <TrashPage />
      </MemoryRouter>,
    );
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("TrashPage single-item operations", () => {
  it("一个单项操作未结束时，其它单项操作不能并发启动", async () => {
    await settle();
    const buttons = [...container.querySelectorAll("button")];
    const restore = buttons.find((button) => button.textContent === "恢复")!;
    const purge = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "彻底删除",
    )!;

    await act(async () => {
      restore.click();
    });
    await act(async () => {
      purge.click();
    });

    expect(api.restoreTrashItem).toHaveBeenCalledTimes(1);
    expect(api.purgeTrashItem).not.toHaveBeenCalled();
    expect(
      [...container.querySelectorAll("button")].every(
        (button) =>
          (button.textContent !== "恢复" && button.textContent !== "彻底删除") ||
          button.disabled,
      ),
    ).toBe(true);
  });
});
