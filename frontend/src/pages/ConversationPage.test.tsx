import { act } from "react";
import { Simulate } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationDetail, MessageExchange } from "../api/types";
import { notifyConversationRenamed } from "../app/recent";
import { ConversationPage } from "./ConversationPage";

const api = vi.hoisted(() => ({
  getConversation: vi.fn(),
  listDocuments: vi.fn(),
  sendMessageStream: vi.fn(),
}));

vi.mock("../api/client", () => ({ errorMessage: (error: unknown) => String(error) }));
vi.mock("../api/conversations", () => ({
  getConversation: (id: string) => api.getConversation(id),
  sendMessageStream: (...args: unknown[]) => api.sendMessageStream(...args),
}));
vi.mock("../api/documents", () => ({
  listDocuments: (id: string) => api.listDocuments(id),
}));
vi.mock("../components/ChatMessage", () => ({
  ChatMessage: ({ message }: { message: { content: string } }) => (
    <p>{message.content}</p>
  ),
}));
vi.mock("../components/RetrievalTrace", () => ({ RetrievalTrace: () => null }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function detail(id: string, title = id): ConversationDetail {
  return {
    id,
    collection_id: "collection-1",
    title,
    created_at: "2026-11-20T10:00:00Z",
    messages: [],
  };
}

let container: HTMLDivElement;
let root: Root;
let navigate: ReturnType<typeof useNavigate>;

function Harness() {
  navigate = useNavigate();
  return (
    <Routes>
      <Route path="/conversations/:conversationId" element={<ConversationPage />} />
    </Routes>
  );
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  api.getConversation.mockReset();
  api.sendMessageStream.mockReset();
  api.listDocuments.mockReset().mockResolvedValue([]);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

function renderPage() {
  act(() =>
    root.render(
      <MemoryRouter initialEntries={["/conversations/a"]}>
        <Harness />
      </MemoryRouter>,
    ),
  );
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("ConversationPage request ownership", () => {
  it("切换会话时取消旧 SSE，并忽略旧详情与流回调", async () => {
    const firstA = deferred<ConversationDetail>();
    const secondA = deferred<ConversationDetail>();
    const B = deferred<ConversationDetail>();
    api.getConversation
      .mockReturnValueOnce(firstA.promise)
      .mockReturnValueOnce(B.promise)
      .mockReturnValueOnce(secondA.promise);

    let handlers!: Parameters<typeof api.sendMessageStream>[3];
    let signal!: AbortSignal;
    api.sendMessageStream.mockImplementation(
      (_id, _text, _scope, nextHandlers, options) => {
        handlers = nextHandlers;
        signal = options.signal;
        return new Promise<void>(() => undefined);
      },
    );
    renderPage();

    act(() => navigate("/conversations/b"));
    await act(async () => {
      B.resolve(detail("b"));
      await B.promise;
    });
    await settle();
    const textarea = container.querySelector("textarea")!;
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!;
    act(() => {
      setValue.call(textarea, "旧会话的问题");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => Simulate.submit(container.querySelector("form")!));

    act(() => navigate("/conversations/a"));
    expect(signal.aborted).toBe(true);
    expect(container.textContent).toContain("读取会话");

    await act(async () => firstA.resolve(detail("a", "过期详情")));
    expect(container.textContent).toContain("读取会话");
    await act(async () => secondA.resolve(detail("a", "当前会话")));

    const staleDone: MessageExchange = {
      user_message: {
        id: "old-user",
        role: "user",
        content: "旧消息",
        status: "completed",
        created_at: "",
        citations: [],
      },
      assistant_message: {
        id: "old-assistant",
        role: "assistant",
        content: "旧回答",
        status: "completed",
        created_at: "",
        citations: [],
      },
    };
    act(() => handlers.onDone(staleDone));
    act(() => handlers.onDelta("旧增量"));

    expect(container.querySelector("h1")?.textContent).toBe("当前会话");
    expect(container.textContent).not.toContain("旧消息");
    expect(container.textContent).not.toContain("旧增量");
  });

  it("只把当前会话的重命名通知应用到标题", async () => {
    api.getConversation.mockResolvedValue(detail("a", "原标题"));
    renderPage();
    await settle();
    expect(container.innerHTML).toContain("原标题");
    expect(api.listDocuments).toHaveBeenCalledWith("collection-1");

    act(() => notifyConversationRenamed("other", "别的会话"));
    expect(container.querySelector("h1")?.textContent).toBe("原标题");
    act(() => notifyConversationRenamed("a", "新标题"));
    expect(container.querySelector("h1")?.textContent).toBe("新标题");
  });
});
