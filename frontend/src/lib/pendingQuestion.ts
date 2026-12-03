/** 回答进行中，判断是否需要在本地补一条「已提交、未落库」的问题气泡。 */

import type { Message } from "../api/types";
import type { AnswerStatus } from "../app/chatStreams";

/**
 * 之前的实现用「内容相同」判断问题是否已落库，导致重复提问时新问题气泡被吞掉。
 * 这里按时间判断：本轮开始之后落库的 user 消息才算答完，之前的不算。
 */
export function shouldShowPendingQuestion(
  status: AnswerStatus | undefined,
  startedAt: number,
  messages: Message[],
): boolean {
  if (status !== "streaming") {
    return false;
  }
  return !messages.some(
    (message) =>
      message.role === "user" &&
      new Date(message.created_at).getTime() >= startedAt - 3000,
  );
}
