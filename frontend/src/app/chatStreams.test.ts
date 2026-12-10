/** 单元测试：流式回答的增量合并。 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Message, MessageExchange } from "../api/types";
import {
  clearAllAnswers,
  consumeAnswer,
  getAnswer,
  startAnswer,
  stopAnswer,
  subscribeAnswerFinished,
} from "./chatStreams";

const api = vi.hoisted(() => ({ sendMessageStream: vi.fn() }));

vi.mock("../api/client", () => ({ errorMessage: (error: unknown) => String(error) }));
vi.mock("../api/conversations", () => ({
  sendMessageStream: (...args: unknown[]) => api.sendMessageStream(...args),
}));

type Handlers = {
  onDelta: (text: string) => void;
  onRetrieval: (trace: unknown) => void;
  onDone: (exchange: MessageExchange) => void;
  onError: (message: string) => void;
};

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

function start(conversationId: string) {
  startAnswer({
    conversationId,
    title: `会话 ${conversationId}`,
    question: `问题 ${conversationId}`,
    documentIds: [],
  });
}

afterEach(() => {
  clearAllAnswers();
});

beforeEach(() => {
  api.sendMessageStream.mockReset();
});

describe("chatStreams", () => {
  it("每个会话的流互相隔离，停止只中止自己的请求", async () => {
    const captured: { handlers: Handlers; signal: AbortSignal }[] = [];
    api.sendMessageStream.mockImplementation(
      (
        _id: string,
        _text: string,
        _scope: string[],
        handlers: Handlers,
        options: { signal: AbortSignal },
      ) => {
        captured.push({ handlers, signal: options.signal });
        return new Promise<void>((_resolve, reject) => {
          options.signal.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        });
      },
    );

    start("a");
    start("b");
    expect(captured).toHaveLength(2);
    expect(captured[0].signal).not.toBe(captured[1].signal);

    captured[0].handlers.onDelta("甲");
    captured[1].handlers.onDelta("乙");
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    expect(getAnswer("a")?.text).toBe("甲");
    expect(getAnswer("b")?.text).toBe("乙");

    stopAnswer("a");
    await Promise.resolve();
    expect(captured[0].signal.aborted).toBe(true);
    expect(captured[1].signal.aborted).toBe(false);
    expect(getAnswer("a")?.status).toBe("stopped");
    expect(getAnswer("b")?.status).toBe("streaming");
  });

  it("完成后保存落库结果并广播提醒，消费后任务被清掉", async () => {
    api.sendMessageStream.mockImplementation(
      (_id: string, _text: string, _scope: string[], handlers: Handlers) => {
        handlers.onDelta("回答正文");
        handlers.onDone(exchange("问题", "回答正文"));
        return Promise.resolve();
      },
    );
    const finished = vi.fn();
    const unsubscribe = subscribeAnswerFinished(finished);

    start("a");
    await Promise.resolve();

    const job = getAnswer("a");
    expect(job?.status).toBe("done");
    expect(job?.result?.assistant_message.content).toBe("回答正文");
    expect(finished).toHaveBeenCalledWith({
      conversationId: "a",
      title: "会话 a",
      status: "done",
    });

    consumeAnswer("a");
    expect(getAnswer("a")).toBeUndefined();
    unsubscribe();
  });

  it("失败时记录错误并广播失败提醒", async () => {
    api.sendMessageStream.mockImplementation(
      (_id: string, _text: string, _scope: string[], handlers: Handlers) => {
        handlers.onError("模型暂时不可用");
        return Promise.resolve();
      },
    );
    const finished = vi.fn();
    const unsubscribe = subscribeAnswerFinished(finished);

    start("a");
    await Promise.resolve();

    expect(getAnswer("a")?.status).toBe("error");
    expect(getAnswer("a")?.error).toBe("模型暂时不可用");
    expect(finished).toHaveBeenCalledWith({
      conversationId: "a",
      title: "会话 a",
      status: "error",
    });
    unsubscribe();
  });
});
