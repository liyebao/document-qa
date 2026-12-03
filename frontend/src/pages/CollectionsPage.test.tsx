/** 单元测试：资料库列表页。 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CollectionSummary } from "../api/types";
import { CollectionsPage } from "./CollectionsPage";

const api = vi.hoisted(() => ({
  listCollections: vi.fn(),
  deleteCollection: vi.fn(),
}));

vi.mock("../api/collections", () => ({
  listCollections: () => api.listCollections(),
  deleteCollection: (id: string) => api.deleteCollection(id),
  createCollection: vi.fn(),
}));

function collection(id: string, name: string, count: number): CollectionSummary {
  return {
    id,
    name,
    document_count: count,
    embedding_provider: null,
    embedding_model: null,
    embedding_dimension: null,
    index_version: 1,
    reindex_status: "idle",
    reindex_started_at: null,
    reindex_finished_at: null,
    reindex_error: null,
    reindex_chunk_count: null,
    reindex_progress: 0,
    reindex_progress_stage: null,
    created_at: "2026-11-20T10:00:00Z",
  };
}

let container: HTMLDivElement;
let root: Root;

function button(name: string): HTMLButtonElement {
  return [...container.querySelectorAll("button")].find(
    (candidate) => candidate.textContent?.trim() === name,
  )!;
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  api.listCollections
    .mockReset()
    .mockResolvedValue([
      collection("a", "Alpha", 1),
      collection("b", "Beta", 0),
      collection("c", "Gamma", 2),
    ]);
  api.deleteCollection.mockReset().mockResolvedValue(undefined);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <MemoryRouter>
        <CollectionsPage />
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

describe("CollectionsPage visible selection", () => {
  it("筛选收缩选择，批量删除只包含可见已选项", async () => {
    await settle();
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="多选资料集"]')!
        .click();
    });
    await act(async () => {
      button("全选").click();
    });
    expect(container.textContent).toContain("已选 3");

    const emptyTab = [
      ...container.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    ].find((candidate) => candidate.textContent?.includes("空资料库"))!;
    await act(async () => {
      emptyTab.click();
    });
    expect(container.textContent).toContain("已选 1");
    expect(container.textContent).toContain("取消全选");

    await act(async () => {
      button("删除选中（1）").click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(api.deleteCollection).toHaveBeenCalledTimes(1);
    expect(api.deleteCollection).toHaveBeenCalledWith("b");
  });
});
