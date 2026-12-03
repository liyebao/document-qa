/** 单元测试：对话页与检索信息面板。 */

import { act } from "react";
import { Simulate } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import type { ConversationDetail, Message, MessageExchange } from "../api/types";
import { clearAllAnswers, getAnswer } from "../app/chatStreams";
import { notifyConversationRenamed } from "../app/recent";
import { ConversationPage } from "./ConversationPage";

const api = vi.hoisted(() => ({
  getConversation: vi.fn(),
  listDocuments: vi.fn(),
  sendMessageStream: vi.fn(),
}));

vi.mock("../api/client", () => {
  class ApiError extends Error {
    readonly status: number;
    readonly code: string;

    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  }
  return { ApiError, errorMessage: (error: unknown) => String(error) };
});
vi.mock("../api/conversations", () => ({
  getConversation: (id: string) => api.getConversation(id),
  sendMessageStream: (...args: unknown[]) => api.sendMessageStream(...args),
  deleteMessage: vi.fn(),
}));
vi.mock("../api/documents", () => ({
  listDocuments: (id: string) => api.listDocuments(id),
}));
vi.mock("../components/ChatMessage", () => ({
  ChatMessage: ({ message }: { message: { content: string } }) => (
    <p>{message.content}</p>
  ),
}));
vi.mock("../components/ChatModelPicker", () => ({ ChatModelPicker: () => null }));
vi.mock("../components/RetrievalTrace", () => ({ RetrievalTrace: () => null }));

function detail(id: string, title = id): ConversationDetail {
  return {
    id,
    collection_id: "collection-1",
    title,
    created_at: "2026-11-20T10:00:00Z",
    messages: [],
  };
}

function message(id: string, role: Message["role"], content: string): Message {
  return {
    id,
    role,
    content,
    status: "completed",
    created_at: "2026-11-20T10:00:00Z",
    citations: [],
  };
}

function exchange(userContent: string, assistantContent: string): MessageExchange {
  return {
    user_message: message("user-1", "user", userContent),
    assistant_message: message("assistant-1", "assistant", assistantContent),
  };
}

type StreamHandlers = Parameters<typeof api.sendMessageStream>[3];

let container: HTMLDivElement;
let root: Root;
let navigate: ReturnType<typeof useNavigate>;

function Harness() {
  navigate = useNavigate();
  return (
    <Routes>
      <Route path="/conversations/:conversationId" element={<ConversationPage />} />
      <Route path="/" element={<p>知识库首页</p>} />
    </Routes>
  );
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function nextFrame() {
  await act(async () => {
    await new Promise<void>((resolve) =>
      window.requestAnimationFrame(() => resolve()),
    );
  });
}

function typeQuestion(text: string) {
  const textarea = container.querySelector("textarea")!;
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )!.set!;
  act(() => {
    setValue.call(textarea, text);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => Simulate.submit(container.querySelector("form")!));
}

function captureStream() {
  const captured: { handlers: StreamHandlers; signal: AbortSignal }[] = [];
  api.sendMessageStream.mockImplementation(
    (_id, _text, _scope, handlers, options) => {
      captured.push({ handlers, signal: options.signal });
      return new Promise<void>(() => undefined);
    },
  );
  return captured;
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
  clearAllAnswers();
  vi.unstubAllGlobals();
});

describe("ConversationPage background answers", () => {
  it("切换页面不中止回答流，增量只出现在发起问题的会话里", async () => {
    api.getConversation.mockImplementation((id: string) => Promise.resolve(detail(id)));
    const captured = captureStream();
    renderPage();
    await settle();
    expect(container.querySelector("h1")?.textContent).toBe("a");

    typeQuestion("问题 A");
    expect(container.querySelector('button[aria-label="停止生成"]')).not.toBeNull();
    expect(captured).toHaveLength(1);
    expect(getAnswer("a")?.question).toBe("问题 A");

    // 切到另一个会话：旧会话的流继续跑，不被中止。
    act(() => navigate("/conversations/b"));
    expect(captured[0].signal.aborted).toBe(false);
    await settle();
    expect(container.querySelector("h1")?.textContent).toBe("b");

    act(() => captured[0].handlers.onDelta("增量一"));
    await nextFrame();
    expect(container.textContent).not.toContain("增量一");
    expect(container.textContent).not.toContain("问题 A");

    // 回到原会话：接上同一条流，问题与已有增量都还在。
    act(() => navigate("/conversations/a"));
    await settle();
    expect(captured[0].signal.aborted).toBe(false);
    expect(container.textContent).toContain("问题 A");
    expect(container.textContent).toContain("增量一");

    act(() => captured[0].handlers.onDelta("增量二"));
    await nextFrame();
    expect(container.textContent).toContain("增量一增量二");
  });

  it("回答结束后重新拉取落库消息，并清掉后台任务", async () => {
    let detailA = detail("a");
    api.getConversation.mockImplementation((id: string) =>
      Promise.resolve(id === "a" ? detailA : detail(id)),
    );
    const captured = captureStream();
    renderPage();
    await settle();

    typeQuestion("问题 A");
    act(() => navigate("/conversations/b"));
    await settle();

    // 在别的页面回答完成：结果先留在后台任务里。
    detailA = {
      ...detail("a"),
      messages: [message("user-1", "user", "问题 A"), message("assistant-1", "assistant", "完整回答")],
    };
    act(() => captured[0].handlers.onDone(exchange("问题 A", "完整回答")));
    expect(getAnswer("a")?.status).toBe("done");

    act(() => navigate("/conversations/a"));
    await settle();
    await settle();

    expect(container.textContent).toContain("完整回答");
    expect(getAnswer("a")).toBeUndefined();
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

  it("输入内容变多时先增高，达到上限后改为内部滚动", async () => {
    api.getConversation.mockResolvedValue(detail("a"));
    renderPage();
    await settle();

    const textarea = container.querySelector("textarea")!;
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!;
    let scrollHeight = 132;
    Object.defineProperty(textarea, "scrollHeight", {
      configurable: true,
      get: () => scrollHeight,
    });

    act(() => {
      setValue.call(textarea, "第一行\n第二行\n第三行\n第四行");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(textarea.style.height).toBe("132px");
    expect(textarea.style.overflowY).toBe("hidden");

    scrollHeight = 260;
    act(() => {
      setValue.call(textarea, "更多的内容\n".repeat(20));
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(textarea.style.height).toBe("200px");
    expect(textarea.style.overflowY).toBe("auto");
  });

  it("会话已不存在时自动回到首页，而不是停在报错页", async () => {
    api.getConversation.mockRejectedValue(
      new ApiError(404, "NOT_FOUND", "会话不存在"),
    );
    renderPage();
    await settle();
    await settle();

    expect(container.textContent).toContain("知识库首页");
    expect(container.textContent).not.toContain("会话不存在");
  });
});
