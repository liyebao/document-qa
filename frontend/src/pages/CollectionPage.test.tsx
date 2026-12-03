/** 单元测试：资料集详情页。 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CollectionOut, DocumentItem } from "../api/types";
import { CollectionPage } from "./CollectionPage";

const api = vi.hoisted(() => ({
  getCollection: vi.fn(),
  listDocuments: vi.fn(),
  listConversations: vi.fn(),
  setDocumentEnabled: vi.fn(),
}));

vi.mock("../api/collections", () => ({
  getCollection: (id: string) => api.getCollection(id),
  listConversations: (id: string) => api.listConversations(id),
  createConversation: vi.fn(),
  reindexCollection: vi.fn(),
  renameCollection: vi.fn(),
}));
vi.mock("../api/documents", () => ({
  listDocuments: (id: string) => api.listDocuments(id),
  setDocumentEnabled: (id: string, enabled: boolean) =>
    api.setDocumentEnabled(id, enabled),
  createTextDocument: vi.fn(),
  deleteDocument: vi.fn(),
  importUrlDocument: vi.fn(),
  replaceDocument: vi.fn(),
  retryDocument: vi.fn(),
  uploadDocument: vi.fn(),
}));
vi.mock("../api/conversations", () => ({ deleteConversation: vi.fn() }));
vi.mock("../components/CollectionHeader", () => ({
  CollectionHeader: ({ collection }: { collection: CollectionOut }) => (
    <h1>{collection.name}</h1>
  ),
}));
vi.mock("../components/ConversationSection", () => ({ ConversationSection: () => null }));
vi.mock("../components/DocumentSection", () => ({
  DocumentSection: ({
    documents,
    onToggle,
  }: {
    documents: DocumentItem[];
    onToggle: (document: DocumentItem) => void;
  }) => (
    <div>
      {documents.map((document) => (
        <button key={document.id} type="button" onClick={() => onToggle(document)}>
          {document.id}:{String(document.is_enabled)}
        </button>
      ))}
    </div>
  ),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function collection(id: string): CollectionOut {
  return {
    id,
    name: `资料集 ${id}`,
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

function doc(id: string, enabled = true): DocumentItem {
  return {
    id,
    collection_id: "a",
    filename: `${id}.pdf`,
    format: "pdf",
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
    is_enabled: enabled,
    is_current: true,
    created_at: "2026-11-20T10:00:00Z",
  };
}

let container: HTMLDivElement;
let root: Root;
let navigate: ReturnType<typeof useNavigate>;

function Harness() {
  navigate = useNavigate();
  return (
    <Routes>
      <Route path="/collections/:collectionId" element={<CollectionPage />} />
    </Routes>
  );
}

function renderPage() {
  act(() =>
    root.render(
      <MemoryRouter initialEntries={["/collections/a"]}>
        <Harness />
      </MemoryRouter>,
    ),
  );
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  api.getCollection.mockReset();
  api.listDocuments.mockReset().mockResolvedValue([]);
  api.listConversations.mockReset().mockResolvedValue([]);
  api.setDocumentEnabled.mockReset().mockResolvedValue(undefined);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("CollectionPage stale responses", () => {
  it("切换资料集后丢弃旧 loadAll 结果", async () => {
    const oldCollection = deferred<CollectionOut>();
    const currentCollection = deferred<CollectionOut>();
    api.getCollection
      .mockReturnValueOnce(oldCollection.promise)
      .mockReturnValueOnce(currentCollection.promise);
    renderPage();

    act(() => navigate("/collections/b"));
    await act(async () => {
      currentCollection.resolve(collection("b"));
      await currentCollection.promise;
    });
    await settle();
    expect(container.querySelector("h1")?.textContent).toBe("资料集 b");

    await act(async () => {
      oldCollection.resolve(collection("a"));
      await oldCollection.promise;
    });
    expect(container.querySelector("h1")?.textContent).toBe("资料集 b");
  });

  it("较晚发起的文档刷新不被较早响应覆盖", async () => {
    api.getCollection.mockResolvedValue(collection("a"));
    api.listDocuments.mockResolvedValueOnce([doc("one"), doc("two")]);
    const firstRefresh = deferred<DocumentItem[]>();
    const secondRefresh = deferred<DocumentItem[]>();
    api.listDocuments
      .mockReturnValueOnce(firstRefresh.promise)
      .mockReturnValueOnce(secondRefresh.promise);
    renderPage();
    await settle();

    const buttons = [...container.querySelectorAll("button")];
    await act(async () => {
      buttons[0].click();
    });
    await act(async () => {
      buttons[1].click();
    });
    await act(async () => {
      secondRefresh.resolve([doc("one"), doc("two", false)]);
      await secondRefresh.promise;
    });
    await settle();
    expect(container.textContent).toContain("two:false");

    await act(async () => {
      firstRefresh.resolve([doc("one", false), doc("two")]);
      await firstRefresh.promise;
    });
    expect(container.textContent).toContain("two:false");
    expect(container.textContent).not.toContain("two:true");
  });
});
