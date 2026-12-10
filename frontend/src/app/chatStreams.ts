/** 流式回答的增量状态合并。 */

import { useSyncExternalStore } from "react";
import { errorMessage } from "../api/client";
import { sendMessageStream } from "../api/conversations";
import type { MessageExchange, RetrievalTraceData } from "../api/types";
import { notifyConversationsChanged } from "./recent";

/**
 * 回答流放在模块级：离开对话页时流继续跑，回到页面再把同一份状态接上。
 * 每个会话一个任务，按 conversation_id 隔离，互不共享文本或回调。
 */
export type AnswerStatus = "streaming" | "done" | "error" | "stopped";

export interface AnswerJob {
  conversationId: string;
  title: string;
  question: string;
  status: AnswerStatus;
  text: string;
  trace: RetrievalTraceData | null;
  error: string | null;
  result: MessageExchange | null;
  startedAt: number;
}

const jobs = new Map<string, AnswerJob>();
const controllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();

// 增量按帧合并：每个 token 都通知一次会让整页（含侧边栏）跟着重渲染。
const deltaBuffers = new Map<string, string>();
const deltaFrames = new Map<string, number>();

// 侧边栏只需要状态变化，文本增量不应该让它重排；快照引用不变即不重渲染。
let statusSnapshot: ReadonlyMap<string, AnswerStatus> = new Map();

function rebuildStatusSnapshot(): void {
  const next = new Map<string, AnswerStatus>();
  for (const [id, job] of jobs) {
    if (job.status !== "stopped") {
      next.set(id, job.status);
    }
  }
  let changed = next.size !== statusSnapshot.size;
  if (!changed) {
    for (const [id, status] of next) {
      if (statusSnapshot.get(id) !== status) {
        changed = true;
        break;
      }
    }
  }
  if (changed) {
    statusSnapshot = next;
  }
}

function emit(): void {
  rebuildStatusSnapshot();
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function updateJob(id: string, patch: Partial<AnswerJob>): void {
  const current = jobs.get(id);
  if (!current) {
    return;
  }
  jobs.set(id, { ...current, ...patch });
  emit();
}

function cancelPendingDelta(id: string): void {
  const frame = deltaFrames.get(id);
  if (frame !== undefined) {
    window.cancelAnimationFrame(frame);
    deltaFrames.delete(id);
  }
  deltaBuffers.delete(id);
}

function flushDelta(id: string): void {
  deltaFrames.delete(id);
  const buffered = deltaBuffers.get(id);
  deltaBuffers.delete(id);
  const job = jobs.get(id);
  if (!buffered || !job || job.status !== "streaming") {
    return;
  }
  jobs.set(id, { ...job, text: job.text + buffered });
  emit();
}

function appendDelta(id: string, text: string): void {
  deltaBuffers.set(id, (deltaBuffers.get(id) ?? "") + text);
  if (deltaFrames.has(id)) {
    return;
  }
  deltaFrames.set(
    id,
    window.requestAnimationFrame(() => flushDelta(id)),
  );
}

const ANSWER_FINISHED_EVENT = "kb:answer-finished";

export interface AnswerFinishedDetail {
  conversationId: string;
  title: string;
  status: "done" | "error";
}

function dispatchFinished(detail: AnswerFinishedDetail): void {
  window.dispatchEvent(
    new CustomEvent<AnswerFinishedDetail>(ANSWER_FINISHED_EVENT, { detail }),
  );
}

/** 订阅「某个后台回答结束」；用于右下角提醒，与当前页面无关。 */
export function subscribeAnswerFinished(
  handler: (detail: AnswerFinishedDetail) => void,
): () => void {
  const listener = (event: Event) => {
    handler((event as CustomEvent<AnswerFinishedDetail>).detail);
  };
  window.addEventListener(ANSWER_FINISHED_EVENT, listener);
  return () => window.removeEventListener(ANSWER_FINISHED_EVENT, listener);
}

export function startAnswer(input: {
  conversationId: string;
  title: string;
  question: string;
  documentIds: string[];
}): void {
  const { conversationId } = input;
  if (jobs.get(conversationId)?.status === "streaming") {
    return;
  }
  const controller = new AbortController();
  controllers.set(conversationId, controller);
  jobs.set(conversationId, {
    conversationId,
    title: input.title,
    question: input.question,
    status: "streaming",
    text: "",
    trace: null,
    error: null,
    result: null,
    startedAt: Date.now(),
  });
  emit();

  const finish = (status: "done" | "error", patch: Partial<AnswerJob>) => {
    controllers.delete(conversationId);
    cancelPendingDelta(conversationId);
    const job = jobs.get(conversationId);
    if (!job) {
      return;
    }
    updateJob(conversationId, { ...patch, status });
    if (status === "done") {
      // 首问后后端会按问题内容改标题，「最近」里的名字和时间都要跟着变。
      notifyConversationsChanged();
    }
    dispatchFinished({ conversationId, title: job.title, status });
  };

  void sendMessageStream(
    conversationId,
    input.question,
    input.documentIds,
    {
      onDelta: (text) => appendDelta(conversationId, text),
      onRetrieval: (trace) => {
        if (jobs.get(conversationId)?.status === "streaming") {
          updateJob(conversationId, { trace });
        }
      },
      onDone: (exchange) => {
        finish("done", { result: exchange, text: "", trace: null });
      },
      onError: (message) => {
        finish("error", { error: message, text: "", trace: null });
      },
    },
    { signal: controller.signal },
  ).catch((err: unknown) => {
    controllers.delete(conversationId);
    cancelPendingDelta(conversationId);
    const job = jobs.get(conversationId);
    if (!job || job.status !== "streaming") {
      return;
    }
    if (err instanceof DOMException && err.name === "AbortError") {
      // 用户主动停止：后端保存已生成的部分，页面重新拉取即可看到。
      updateJob(conversationId, { status: "stopped" });
      return;
    }
    finish("error", { error: errorMessage(err) });
  });
}

export function stopAnswer(conversationId: string): void {
  controllers.get(conversationId)?.abort();
}

/** 页面已把结果落到自己状态里，删掉任务；侧边栏的标记随之消失。 */
export function consumeAnswer(conversationId: string): void {
  controllers.get(conversationId)?.abort();
  controllers.delete(conversationId);
  cancelPendingDelta(conversationId);
  if (jobs.delete(conversationId)) {
    emit();
  }
}

export function getAnswer(conversationId: string): AnswerJob | undefined {
  return jobs.get(conversationId);
}

export function useAnswer(conversationId: string): AnswerJob | undefined {
  return useSyncExternalStore(subscribe, () => jobs.get(conversationId));
}

/** 侧边栏用：会话 id → 状态（不含已停止的任务）。 */
export function useAnswerStatuses(): ReadonlyMap<string, AnswerStatus> {
  return useSyncExternalStore(subscribe, () => statusSnapshot);
}

/** 仅供测试：清空所有任务与在途请求。 */
export function clearAllAnswers(): void {
  for (const controller of controllers.values()) {
    controller.abort();
  }
  controllers.clear();
  for (const id of deltaFrames.keys()) {
    cancelPendingDelta(id);
  }
  jobs.clear();
  emit();
}
