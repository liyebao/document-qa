import { describe, expect, it } from "vitest";
import type { Message } from "../api/types";
import { shouldShowPendingQuestion } from "./pendingQuestion";

function userMessage(createdAt: string, content = "这份资料的核心结论是什么？"): Message {
  return {
    id: createdAt,
    role: "user",
    content,
    status: "completed",
    created_at: createdAt,
    citations: [],
  };
}

describe("shouldShowPendingQuestion", () => {
  const startedAt = new Date("2026-12-02T13:00:00Z").getTime();

  it("重复提问时仍显示本轮问题气泡", () => {
    const old = userMessage("2026-12-02T12:50:00Z");
    expect(shouldShowPendingQuestion("streaming", startedAt, [old])).toBe(true);
  });

  it("本轮问题已落库后不再重复显示", () => {
    const fresh = userMessage("2026-12-02T13:00:01Z");
    expect(shouldShowPendingQuestion("streaming", startedAt, [fresh])).toBe(false);
  });

  it("回答结束后交给服务端消息渲染", () => {
    expect(shouldShowPendingQuestion("done", startedAt, [])).toBe(false);
  });
});
