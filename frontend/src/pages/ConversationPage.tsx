/** 对话页：消息流、检索信息面板与输入区。 */

import {
  FormEvent,
  KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowUp,
  ArrowUpRight,
  ChevronRight,
  Files,
  MessageSquareText,
  Square,
} from "lucide-react";
import { ApiError, errorMessage } from "../api/client";
import { Alert } from "../components/Alert";
import { getConversation } from "../api/conversations";
import { listDocuments } from "../api/documents";
import type { ConversationDetail, DocumentItem, Message } from "../api/types";
import { ChatMessage } from "../components/ChatMessage";
import { ChatModelPicker } from "../components/ChatModelPicker";
import { DeleteMessageDialog } from "../components/DeleteMessageDialog";
import { FishLoader } from "../components/FishLoader";
import { RetrievalTrace } from "../components/RetrievalTrace";
import { ScopePicker } from "../components/ScopePicker";
import {
  consumeAnswer,
  getAnswer,
  startAnswer,
  stopAnswer,
  useAnswer,
} from "../app/chatStreams";
import { notifyConversationsChanged, subscribeConversationRenamed } from "../app/recent";
import { shouldShowPendingQuestion } from "../lib/pendingQuestion";
import { createRequestSequence } from "../lib/requestSequence";

const MAX_QUESTION_INPUT_HEIGHT = 200;

export function ConversationPage() {
  const params = useParams<{ conversationId: string }>();
  const conversationId = params.conversationId ?? "";
  const navigate = useNavigate();

  const [conversation, setConversation] = useState<ConversationDetail | null>(null);
  const [question, setQuestion] = useState("");
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [scopeIds, setScopeIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Message | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const questionInputRef = useRef<HTMLTextAreaElement>(null);
  const requestSequence = useRef(createRequestSequence());
  const conversationIdRef = useRef(conversationId);
  conversationIdRef.current = conversationId;
  // 当前会话的后台回答任务：离开页面也继续跑，回来直接接上同一份流。
  const answer = useAnswer(conversationId);
  const sending = answer?.status === "streaming";
  // 只有用户停留在底部时才自动跟随；上翻查看历史时不抢滚动位置。
  const stickToBottom = useRef(true);
  // 上一次由代码设置的滚动位置，用来把"自动贴底"与"用户上翻"区分开。
  const lastProgrammatic = useRef(-1);
  // 当前是否有真实的用户操作（滚轮、拖动、按键），避免程序滚动污染跟随状态。
  const userInteracting = useRef(false);
  const interactionTimer = useRef<number | null>(null);

  useLayoutEffect(() => {
    const input = questionInputRef.current;
    if (!input) {
      return;
    }
    input.style.height = "auto";
    const contentHeight = input.scrollHeight;
    input.style.height = `${Math.max(54, Math.min(contentHeight, MAX_QUESTION_INPUT_HEIGHT))}px`;
    input.style.overflowY = contentHeight > MAX_QUESTION_INPUT_HEIGHT ? "auto" : "hidden";
  }, [question]);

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
      if (!isCurrent()) {
        return;
      }
      // 会话已被删除或链接失效：回到首页，避免把一次过期访问显示成项目报错。
      if (err instanceof ApiError && err.status === 404) {
        navigate("/", { replace: true });
        return;
      }
      setError(errorMessage(err));
    } finally {
      if (isCurrent()) {
        setLoading(false);
      }
    }
  }, [conversationId, navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const sequence = requestSequence.current;
    return () => {
      // 只作废本页的请求序号；在途的回答流属于会话本身，切页不中止。
      sequence.invalidate();
    };
  }, []);

  // 路由切换时清空属于上一页面的交互状态；后台任务按会话 id 独立保留。
  useEffect(() => {
    const sequence = requestSequence.current;
    setConversation(null);
    setDocuments([]);
    setScopeIds([]);
    setQuestion("");
    setError(null);
    setLoading(Boolean(conversationId));
    stickToBottom.current = true;

    return () => {
      sequence.invalidate();
    };
  }, [conversationId]);

  // 回答结束（完成/失败/停止）：重新拉取落库后的消息，再清掉任务与侧边栏标记。
  const answerStatus = answer?.status;
  useEffect(() => {
    if (!answerStatus || answerStatus === "streaming") {
      return;
    }
    const job = getAnswer(conversationId);
    if (!job) {
      return;
    }
    if (job.status === "stopped") {
      setError("已停止生成");
    }
    if (job.status === "error") {
      setError(job.error ?? "回答失败，请稍后重试");
      setQuestion((current) => current || job.question);
    }
    const request = requestSequence.current.begin();
    // 重新拉取期间用户可能已经问了下一题：只清理自己这轮的任务。
    const jobStartedAt = job.startedAt;
    void getConversation(conversationId)
      .then((detail) => {
        if (
          requestSequence.current.isCurrent(request) &&
          conversationIdRef.current === conversationId
        ) {
          setConversation(detail);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (conversationIdRef.current !== conversationId) {
          return;
        }
        setLoading(false);
        const current = getAnswer(conversationId);
        if (
          current &&
          current.startedAt === jobStartedAt &&
          current.status !== "streaming"
        ) {
          consumeAnswer(conversationId);
        }
      });
  }, [answerStatus, conversationId]);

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
  }, [conversation?.messages.length, sending, answer?.text, scrollToBottom]);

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

  function submitQuestion() {
    const content = question.trim();
    if (!content || !conversation || answer?.status === "streaming") {
      return;
    }
    setError(null);
    setQuestion("");
    // 用户主动提问时重新跟随底部，忽略此前上翻留下的状态。
    stickToBottom.current = true;
    // 流归模块级 store 管：切页不中止，回到本会话再把同一份状态接上。
    startAnswer({
      conversationId,
      title: conversation.title,
      question: content,
      documentIds: scopeIds,
    });
  }

  function stopStream() {
    stopAnswer(conversationId);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submitQuestion();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submitQuestion();
    }
  }

  /** 删除的是一问一答：预览统一显示这一组里的问题原文。 */
  function pairQuestion(message: Message): string {
    if (message.role === "user") {
      return message.content;
    }
    const messages = conversation?.messages ?? [];
    const index = messages.findIndex((item) => item.id === message.id);
    const previous = index > 0 ? messages[index - 1] : null;
    return previous?.role === "user" ? previous.content : message.content;
  }

  function handleMessageDeleted(messageIds: string[]) {
    setConversation((current) =>
      current
        ? {
            ...current,
            messages: current.messages.filter(
              (message) => !messageIds.includes(message.id),
            ),
          }
        : current,
    );
    setDeleteTarget(null);
    // 「最近」按最后一条消息排序，删完要刷新侧边栏时间。
    notifyConversationsChanged();
  }

  // 完成但还没重新拉取时，先用流里返回的落库消息补上，避免答案闪一下又消失。
  const displayMessages = useMemo(() => {
    if (!conversation) {
      return [];
    }
    const base = conversation.messages;
    const exchange = answer?.status === "done" ? answer.result : null;
    if (!exchange) {
      return base;
    }
    const ids = new Set(base.map((message) => message.id));
    const extra = [exchange.user_message, exchange.assistant_message].filter(
      (message) => !ids.has(message.id),
    );
    return extra.length > 0 ? [...base, ...extra] : base;
  }, [conversation, answer?.status, answer?.result]);

  // 回答进行中且问题还没落库（刚提交，或离开后又回来）时，本地补一条问题气泡。
  const pendingQuestionText =
    answer &&
    shouldShowPendingQuestion(
      answer.status,
      answer.startedAt,
      conversation?.messages ?? [],
    )
      ? answer.question
      : null;

  if (loading) {
    return <p className="py-10 text-xs text-ink-mute">读取会话…</p>;
  }

  if (!conversation) {
    return (
      <div className="space-y-4">
        <Alert tone="danger" title="无法打开这个会话">
          {error ?? "会话不存在"}
        </Alert>
        <Link to="/" className="link-quiet text-ui-sm">
          ← 返回资料集列表
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col px-3 pt-3 sm:px-6 sm:pt-5">
      <div className="flex w-full shrink-0 items-start gap-3 border-b border-ink-line/70 pb-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 font-mono text-ui-2xs font-semibold uppercase tracking-[0.12em] text-ink-mute">
            <Link
              to={`/collections/${conversation.collection_id}`}
              aria-label="返回资料集"
              className="transition hover:text-accent"
            >
              资料集
            </Link>
            <ChevronRight aria-hidden="true" strokeWidth={1.9} className="h-3 w-3" />
            <span className="truncate text-ink-mute/75">会话</span>
          </div>
          <h1 className="display-title mt-1.5 truncate text-xl sm:text-2xl">
            {conversation.title}
          </h1>
        </div>
        <span className="lab-badge mt-0.5 hidden shrink-0 sm:inline-flex">
          <Files aria-hidden="true" strokeWidth={1.7} className="h-3 w-3" />
          {documents.length} 份可检索文件
        </span>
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
            <Alert tone="danger" title="请求失败">
              {error}
            </Alert>
          )}

          {displayMessages.length === 0 ? (
            <div className="flex min-h-[46vh] flex-col items-center justify-center py-8 text-center">
              <div
                className="relative flex size-20 items-center justify-center overflow-hidden rounded-[24px] border border-accent/20 bg-paper-card text-accent shadow-card"
                aria-hidden="true"
              >
                <span className="absolute inset-2 rounded-[18px] border border-accent/10" />
                <span className="absolute inset-0 bg-[radial-gradient(circle_at_50%_18%,rgb(var(--accent)/0.14),transparent_62%)]" />
                <MessageSquareText strokeWidth={1.6} className="relative h-9 w-9" />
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
                    <ArrowUpRight
                      aria-hidden="true"
                      strokeWidth={1.9}
                      className="h-3 w-3 text-accent"
                    />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            displayMessages.map((message) => (
              <ChatMessage
                key={message.id}
                message={message}
                onDelete={setDeleteTarget}
              />
            ))
          )}

          {pendingQuestionText && answer && (
            <ChatMessage
              key="pending-question"
              streaming
              message={{
                id: "pending-question",
                role: "user",
                content: pendingQuestionText,
                status: "completed",
                created_at: new Date(answer.startedAt).toISOString(),
                citations: [],
              }}
            />
          )}

          {answer?.status === "streaming" && answer.text && (
            <ChatMessage
              streaming
              message={{
                id: "streaming",
                role: "assistant",
                content: answer.text,
                status: "completed",
                created_at: new Date(answer.startedAt).toISOString(),
                citations: [],
                retrieval_trace: answer.trace ?? undefined,
              }}
            />
          )}

          {sending && !answer?.text && (
            <div className="flex items-center gap-3 text-sm text-ink-mute">
              {answer?.trace ? (
                <div className="min-w-0 flex-1">
                  <RetrievalTrace trace={answer.trace} />
                </div>
              ) : null}
              <FishLoader />
              <span>正在检索资料并生成回答…</span>
            </div>
          )}
        </div>
      </div>

      {/* 输入框固定在主区域底部：滚动只发生在消息区，输入区不随内容移动。 */}
      <div
        className="shrink-0 border-t border-ink-line/60 bg-paper/85 backdrop-blur-xl"
        // iOS 上避免输入条被 Home 指示条压住；桌面端 env() 取 0，不会多出空隙。
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <form onSubmit={handleSubmit} className="mx-auto w-full max-w-3xl pb-4 pt-4">
          <div className="question-composer p-2">
            <textarea
              ref={questionInputRef}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={handleKeyDown}
              rows={1}
              maxLength={4000}
              aria-label="提问内容"
              placeholder="围绕当前资料集提问…"
              className="block min-h-[54px] w-full resize-none overflow-y-hidden bg-transparent px-3 pb-1 pt-3 text-sm leading-6 text-ink outline-none placeholder:text-ink-mute"
            />
            <div className="flex items-center justify-between gap-3 px-1 pb-0.5 pt-1.5">
              <div className="flex min-w-0 items-center gap-2">
                <ScopePicker
                  documents={documents}
                  selectedIds={scopeIds}
                  onChange={setScopeIds}
                />
                <ChatModelPicker />
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="hidden font-mono text-ui-xs tabular-nums text-ink-mute sm:inline">
                  {question.length} / 4000
                </span>
                {sending ? (
                  <button
                    type="button"
                    onClick={stopStream}
                    aria-label="停止生成"
                    title="停止生成"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-paper transition duration-200 hover:bg-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                  >
                    <Square
                      aria-hidden="true"
                      className="h-3 w-3"
                      fill="currentColor"
                      strokeWidth={0}
                    />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!question.trim()}
                    data-elastic
                    aria-label="发送"
                    title="发送"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-paper shadow-[0_12px_26px_-16px_rgb(var(--accent)/0.95)] transition duration-200 hover:bg-accent-dark disabled:cursor-not-allowed disabled:bg-ink-line disabled:text-ink-mute disabled:shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                  >
                    <ArrowUp aria-hidden="true" strokeWidth={2.2} className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
          <p className="mt-2 flex items-center justify-between gap-3 px-1 text-xs text-ink-mute">
            <span className="truncate">Enter 发送 · Shift + Enter 换行</span>
            <span className="hidden shrink-0 sm:inline">回答仅依据本资料集</span>
          </p>
        </form>
      </div>

      <DeleteMessageDialog
        conversationId={conversationId}
        target={deleteTarget}
        preview={deleteTarget ? pairQuestion(deleteTarget) : ""}
        onClose={() => setDeleteTarget(null)}
        onDeleted={handleMessageDeleted}
      />
    </div>
  );
}
