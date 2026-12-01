import {
  FormEvent,
  KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, useParams } from "react-router-dom";
import { errorMessage } from "../api/client";
import { getConversation, sendMessageStream } from "../api/conversations";
import { listDocuments } from "../api/documents";
import type {
  ConversationDetail,
  DocumentItem,
  Message,
  RetrievalTraceData,
} from "../api/types";
import { ChatMessage } from "../components/ChatMessage";
import { RetrievalTrace } from "../components/RetrievalTrace";
import { notifyConversationsChanged, subscribeConversationRenamed } from "../app/recent";
import { createRequestSequence } from "../lib/requestSequence";

export function ConversationPage() {
  const params = useParams<{ conversationId: string }>();
  const conversationId = params.conversationId ?? "";

  const [conversation, setConversation] = useState<ConversationDetail | null>(null);
  const [question, setQuestion] = useState("");
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [scopeIds, setScopeIds] = useState<string[]>([]);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [streamTrace, setStreamTrace] = useState<RetrievalTraceData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestSequence = useRef(createRequestSequence());
  const conversationIdRef = useRef(conversationId);
  const streamSequence = useRef(0);
  conversationIdRef.current = conversationId;
  // 只有用户停留在底部时才自动跟随；上翻查看历史时不抢滚动位置。
  const stickToBottom = useRef(true);
  // 上一次由代码设置的滚动位置，用来把"自动贴底"与"用户上翻"区分开。
  const lastProgrammatic = useRef(-1);
  // 当前是否有真实的用户操作（滚轮、拖动、按键），避免程序滚动污染跟随状态。
  const userInteracting = useRef(false);
  const interactionTimer = useRef<number | null>(null);
  // 流式增量先攒在 ref 里，按帧合并成一次 state 更新，避免每个 token 都全量重渲染。
  const streamBuffer = useRef("");
  const streamFrame = useRef<number | null>(null);

  const load = useCallback(async () => {
    if (!conversationId) {
      return;
    }
    const request = requestSequence.current.begin();
    const isCurrent = () =>
      requestSequence.current.isCurrent(request) &&
      conversationIdRef.current === conversationId;
    setLoading(true);
    try {
      const detail = await getConversation(conversationId);
      if (!isCurrent()) {
        return;
      }
      setConversation(detail);
      const items = await listDocuments(detail.collection_id);
      if (!isCurrent()) {
        return;
      }
      const usable = items.filter(
        (item) => item.status === "ready" && item.is_current && item.is_enabled,
      );
      setDocuments(usable);
      setScopeIds((current) =>
        current.filter((id) => usable.some((item) => item.id === id)),
      );
      setError(null);
    } catch (err) {
      if (isCurrent()) {
        setError(errorMessage(err));
      }
    } finally {
      if (isCurrent()) {
        setLoading(false);
      }
    }
  }, [conversationId]);

  useEffect(() => {
    void load();
  }, [load]);

  const flushStream = useCallback(() => {
    streamFrame.current = null;
    setStreamText(streamBuffer.current);
  }, []);

  const appendDelta = useCallback(
    (text: string) => {
      streamBuffer.current += text;
      if (streamFrame.current === null) {
        streamFrame.current = window.requestAnimationFrame(flushStream);
      }
    },
    [flushStream],
  );

  const resetStream = useCallback(() => {
    if (streamFrame.current !== null) {
      window.cancelAnimationFrame(streamFrame.current);
      streamFrame.current = null;
    }
    streamBuffer.current = "";
    setStreamText("");
    setStreamTrace(null);
  }, []);

  useEffect(() => {
    const sequence = requestSequence.current;
    return () => {
      if (streamFrame.current !== null) {
        window.cancelAnimationFrame(streamFrame.current);
      }
      abortRef.current?.abort();
      sequence.invalidate();
      streamSequence.current += 1;
    };
  }, []);

  // 路由切换时先废除旧详情/流会话，再清空属于上一页面的所有交互状态。
  useEffect(() => {
    const sequence = requestSequence.current;
    abortRef.current?.abort();
    abortRef.current = null;
    streamSequence.current += 1;
    resetStream();
    setConversation(null);
    setDocuments([]);
    setScopeIds([]);
    setScopeOpen(false);
    setQuestion("");
    setSending(false);
    setError(null);
    setLoading(Boolean(conversationId));
    stickToBottom.current = true;

    return () => {
      sequence.invalidate();
      abortRef.current?.abort();
      abortRef.current = null;
      streamSequence.current += 1;
    };
  }, [conversationId, resetStream]);

  useEffect(
    () =>
      subscribeConversationRenamed(({ id, title }) => {
        if (id !== conversationIdRef.current) {
          return;
        }
        setConversation((current) =>
          current?.id === id ? { ...current, title } : current,
        );
      }),
    [],
  );

  // 切换到另一个会话时重新跟随底部：进入时应看到最新一条消息，而不是历史开头。
  useEffect(() => {
    stickToBottom.current = true;
  }, [conversationId]);

  const scrollToBottom = useCallback(() => {
    const container = scrollRef.current;
    if (!container) {
      return;
    }
    container.scrollTop = container.scrollHeight;
    // 记下程序设定的位置，供 handleScroll 区分"自动贴底"和"用户上翻"。
    lastProgrammatic.current = container.scrollTop;
  }, []);

  useEffect(() => {
    if (!stickToBottom.current) {
      return;
    }
    // 消息刚渲染的那一帧 scrollHeight 还没算准（字体、引用卡片都有影响），
    // 等下一帧再贴底，避免停在中间。直接赋值而不是 smooth：平滑滚动会和渲染抢主线程。
    const frame = window.requestAnimationFrame(scrollToBottom);
    return () => window.cancelAnimationFrame(frame);
  }, [conversation?.messages.length, sending, streamText, scrollToBottom]);

  // 字体、图片、引用卡片展开都会继续改变内容高度，只在仍跟随底部时补一次贴底。
  useEffect(() => {
    const container = scrollRef.current;
    const inner = container?.firstElementChild;
    if (!container || !(inner instanceof HTMLElement)) {
      return;
    }
    const observer = new ResizeObserver(() => {
      if (!stickToBottom.current) {
        return;
      }
      container.scrollTop = container.scrollHeight;
      lastProgrammatic.current = container.scrollTop;
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, [conversationId, loading]);

  /** 只有真正的用户操作才改变"是否跟随底部"，程序滚动与内容重排不算。 */
  function markInteraction() {
    userInteracting.current = true;
    if (interactionTimer.current !== null) {
      window.clearTimeout(interactionTimer.current);
    }
    interactionTimer.current = window.setTimeout(() => {
      userInteracting.current = false;
    }, 600);
  }

  function handleScroll() {
    const container = scrollRef.current;
    if (!container || !userInteracting.current) {
      return;
    }
    stickToBottom.current =
      container.scrollHeight - container.scrollTop - container.clientHeight < 120;
  }

  async function submitQuestion() {
    const content = question.trim();
    if (!content || sending || !conversation) {
      return;
    }
    setSending(true);
    setError(null);
    setQuestion("");
    resetStream();
    // 用户主动提问时重新跟随底部，忽略此前上翻留下的状态。
    stickToBottom.current = true;

    const pendingId = `pending-${Date.now()}`;
    const pendingMessage: Message = {
      id: pendingId,
      role: "user",
      content,
      status: "completed",
      created_at: new Date().toISOString(),
      citations: [],
    };
    setConversation((current) =>
      current ? { ...current, messages: [...current.messages, pendingMessage] } : current,
    );

    const controller = new AbortController();
    abortRef.current = controller;
    const streamRequest = streamSequence.current + 1;
    streamSequence.current = streamRequest;
    const ownsStream = () =>
      streamSequence.current === streamRequest &&
      conversationIdRef.current === conversationId;

    try {
      await sendMessageStream(
        conversationId,
        content,
        scopeIds,
        {
          onDelta: (text) => {
            if (ownsStream() && !controller.signal.aborted) {
              appendDelta(text);
            }
          },
          onRetrieval: (trace) => {
            if (ownsStream() && !controller.signal.aborted) {
              setStreamTrace(trace);
            }
          },
          onDone: ({ user_message, assistant_message }) => {
            if (!ownsStream() || controller.signal.aborted) {
              return;
            }
            setConversation((current) =>
              current
                ? {
                    ...current,
                    messages: [
                      ...current.messages.map((message) =>
                        message.id === pendingId ? user_message : message,
                      ),
                      assistant_message,
                    ],
                  }
                : current,
            );
            resetStream();
            // 首问后后端会按问题内容改会话标题，通知侧边栏刷新「最近」里的名字。
            notifyConversationsChanged();
          },
          onError: (message) => {
            if (!ownsStream() || controller.signal.aborted) {
              return;
            }
            setError(message);
            resetStream();
            void getConversation(conversationId)
              .then((detail) => {
                if (ownsStream()) {
                  setConversation(detail);
                }
              })
              .catch(() => undefined);
          },
        },
        { signal: controller.signal },
      );
    } catch (err) {
      if (!ownsStream()) {
        return;
      }
      setConversation((current) =>
        current
          ? {
              ...current,
              messages: current.messages.filter((message) => message.id !== pendingId),
            }
          : current,
      );
      if (err instanceof DOMException && err.name === "AbortError") {
        // 用户主动停止：后端会保存已生成的部分，重新拉取即可看到。
        setError("已停止生成");
        void getConversation(conversationId)
          .then((detail) => {
            if (ownsStream()) {
              setConversation(detail);
            }
          })
          .catch(() => undefined);
      } else {
        setError(errorMessage(err));
        setQuestion(content);
      }
    } finally {
      if (ownsStream()) {
        abortRef.current = null;
        setSending(false);
        resetStream();
      }
    }
  }

  function stopStream() {
    abortRef.current?.abort();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submitQuestion();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submitQuestion();
    }
  }

  if (loading) {
    return <p className="py-10 text-xs text-ink-mute">读取会话…</p>;
  }

  if (!conversation) {
    return (
      <div className="space-y-4">
        <p className="border-l-2 border-vermilion bg-vermilion-wash px-3 py-2 text-xs text-vermilion">
          {error ?? "会话不存在"}
        </p>
        <Link to="/" className="link-quiet text-ui-sm">
          ← 返回资料集列表
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col px-3 pt-3 sm:px-6 sm:pt-5">
      <div className="flex w-full shrink-0 items-start gap-3 border-b border-ink-line pb-4">
        <div className="min-w-0 flex-1">
          <Link
            to={`/collections/${conversation.collection_id}`}
            className="font-mono text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-ink-mute transition hover:text-accent"
          >
            ← Back to collection
          </Link>
          <h1 className="display-title mt-2 truncate text-xl sm:text-2xl">
            {conversation.title}
          </h1>
        </div>

        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setScopeOpen((open) => !open)}
            aria-expanded={scopeOpen}
            className="inline-flex items-center gap-2 rounded-lg border border-ink-line bg-paper-card px-3 py-2 text-xs font-medium text-ink-soft transition hover:border-accent/40 hover:text-accent"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
            {scopeIds.length === 0 ? "整个资料集" : `已选 ${scopeIds.length} 份`}
            <span className="text-[10px] text-ink-mute" aria-hidden="true">
              {scopeOpen ? "▴" : "▾"}
            </span>
          </button>

          {scopeOpen && (
            <div className="absolute right-0 top-full z-20 mt-2 w-72 rounded-xl border border-ink-line bg-paper-card p-2 shadow-lift">
              <div className="flex items-center justify-between px-2 py-1">
                <span className="text-xs font-semibold text-ink-soft">检索范围</span>
                {scopeIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setScopeIds([])}
                    className="text-xs font-medium text-accent transition hover:text-accent-dark"
                  >
                    恢复整个资料集
                  </button>
                )}
              </div>
              <div className="mt-1 max-h-56 overflow-y-auto">
                {documents.length === 0 ? (
                  <p className="px-2 py-3 text-sm text-ink-mute">
                    当前资料集还没有可检索的文件。
                  </p>
                ) : (
                  documents.map((document) => (
                    <label
                      key={document.id}
                      className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm text-ink-soft transition hover:bg-paper hover:text-ink"
                    >
                      <input
                        type="checkbox"
                        checked={scopeIds.includes(document.id)}
                        onChange={(event) =>
                          setScopeIds((current) =>
                            event.target.checked
                              ? [...current, document.id]
                              : current.filter((id) => id !== document.id),
                          )
                        }
                      />
                      <span className="truncate">{document.filename}</span>
                      <span className="ml-auto shrink-0 text-xs text-ink-mute">
                        {document.format}
                      </span>
                    </label>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        onWheel={markInteraction}
        onTouchMove={markInteraction}
        onPointerDown={markInteraction}
        className="mt-3 min-h-0 flex-1 overflow-y-auto"
      >
        <div className="mx-auto w-full max-w-3xl space-y-6 py-4">
          {error && (
            <p
              role="alert"
              className="border-l-2 border-vermilion bg-vermilion-wash px-3.5 py-2.5 text-sm leading-relaxed text-vermilion"
            >
              {error}
            </p>
          )}

          {conversation.messages.length === 0 ? (
            <div className="flex min-h-[46vh] flex-col items-center justify-center py-8 text-center">
              <div
                className="relative flex size-20 items-center justify-center rounded-[24px] border border-accent/15 bg-paper-card text-accent shadow-card"
                aria-hidden="true"
              >
                <span className="absolute inset-2 rounded-[18px] border border-accent/10" />
                <svg viewBox="0 0 32 32" fill="none" className="h-9 w-9">
                  <path
                    d="M7 8h13a5 5 0 0 1 5 5v7a5 5 0 0 1-5 5H12l-5 4V8Z"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M12 14h8M12 18h5"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
              <p className="eyebrow mt-7 text-accent">Ask your knowledge</p>
              <h2 className="display-title mt-3 text-3xl sm:text-4xl">
                从资料中，找到答案。
              </h2>
              <p className="mt-3 max-w-md text-sm leading-6 text-ink-soft">
                询问结论、数据或定义。每个回答都会标注来源，点击引用即可核对原文。
              </p>
              <div className="mt-7 grid w-full max-w-2xl gap-2 sm:grid-cols-3">
                {[
                  "这份资料的核心结论是什么？",
                  "帮我整理关键数据与依据",
                  "有哪些需要进一步验证的观点？",
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => setQuestion(prompt)}
                    className="prompt-chip min-h-[76px] flex-col items-start justify-between"
                  >
                    <span>{prompt}</span>
                    <span className="font-mono text-xs text-accent" aria-hidden="true">
                      ↗
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            conversation.messages.map((message) => (
              <ChatMessage key={message.id} message={message} />
            ))
          )}

          {streamText && (
            <ChatMessage
              streaming
              message={{
                id: "streaming",
                role: "assistant",
                content: streamText,
                status: "completed",
                created_at: new Date().toISOString(),
                citations: [],
                retrieval_trace: streamTrace ?? undefined,
              }}
            />
          )}

          {sending && !streamText && (
            <div className="flex items-center gap-3 text-sm text-ink-mute">
              {streamTrace ? (
                <div className="min-w-0 flex-1">
                  <RetrievalTrace trace={streamTrace} />
                </div>
              ) : null}
              <span className="flex gap-1" aria-hidden="true">
                {[0, 1, 2].map((index) => (
                  <span
                    key={index}
                    className="size-1.5 animate-blink rounded-full bg-accent"
                    style={{ animationDelay: `${index * 160}ms` }}
                  />
                ))}
              </span>
              正在检索资料并生成回答…
            </div>
          )}
        </div>
      </div>

      {/* 输入框固定在主区域底部：滚动只发生在消息区，输入区不随内容移动。 */}
      <div
        className="shrink-0 border-t border-ink-line bg-paper/90 backdrop-blur-xl"
        // iOS 上避免输入条被 Home 指示条压住；桌面端 env() 取 0，不会多出空隙。
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <form onSubmit={handleSubmit} className="mx-auto w-full max-w-3xl pb-4 pt-4">
          <div className="question-composer flex items-end gap-2 p-2">
            <textarea
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={handleKeyDown}
              rows={1}
              maxLength={4000}
              aria-label="提问内容"
              placeholder="围绕当前资料集提问…"
              className="min-h-[52px] flex-1 resize-none bg-transparent px-3 py-3 text-sm leading-6 text-ink outline-none placeholder:text-ink-mute"
            />
            {sending ? (
              <button
                type="button"
                onClick={stopStream}
                className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-ink-line px-4 text-sm font-medium text-ink-soft transition hover:border-vermilion/40 hover:text-vermilion"
              >
                停止生成
              </button>
            ) : (
              <button
                type="submit"
                disabled={!question.trim()}
                className="btn-primary min-h-11 shrink-0 px-4"
              >
                发送
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="h-4 w-4"
                >
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </button>
            )}
          </div>
          <p className="mt-2 flex items-center justify-between gap-3 px-1 text-xs text-ink-mute">
            <span className="truncate">Enter 发送 · Shift + Enter 换行</span>
            <span className="hidden shrink-0 sm:inline">回答仅依据本资料集</span>
            <span className="shrink-0 font-mono">{question.length} / 4000</span>
          </p>
        </form>
      </div>
    </div>
  );
}
