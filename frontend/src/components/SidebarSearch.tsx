/** 侧边栏搜索框与结果面板。 */

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MutableRefObject,
} from "react";
import { useNavigate } from "react-router-dom";
import { errorMessage } from "../api/client";
import { searchAll, type SearchItem } from "../api/search";
import { formatMessageTime } from "../lib/dateTime";
import { groupSearchItems, searchItemPath, stepIndex } from "./sidebarSearchModel";

/** 搜索请求的防抖时长：太短会打满接口，太长会让人觉得没反应。 */
const SEARCH_DEBOUNCE_MS = 250;

type SearchStatus = "idle" | "loading" | "ready" | "error";

interface SidebarSearchProps {
  /** 点击结果后通知外层关闭移动端抽屉。 */
  onNavigate?: () => void;
  /** 允许侧边栏从折叠态展开后把焦点直接交给搜索框。 */
  inputRef?: MutableRefObject<HTMLInputElement | null>;
  /** 从折叠态进入时直接展开搜索。 */
  autoFocus?: boolean;
}

export function SidebarSearch({
  onNavigate,
  inputRef,
  autoFocus = false,
}: SidebarSearchProps) {
  const navigate = useNavigate();
  const listboxId = useId();
  const inputId = useId();
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<SearchItem[]>([]);
  const [status, setStatus] = useState<SearchStatus>("idle");
  const [message, setMessage] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(autoFocus);
  const [closing, setClosing] = useState(false);
  // 序号守卫：后发的响应才允许写状态，防止慢请求覆盖新结果。
  const requestSeq = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);
  // 外部 ref 与内部 ref 合并：父级（折叠态展开）需要能主动聚焦搜索框。
  const localInputRef = useRef<HTMLInputElement | null>(null);
  const setInputRef = (node: HTMLInputElement | null) => {
    localInputRef.current = node;
    if (inputRef) {
      inputRef.current = node;
    }
  };

  const cancelClose = useCallback(() => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    setClosing(false);
  }, []);

  /** 先播放右→左的模糊收拢，动画结束再真正卸载输入框。 */
  const collapseSearch = useCallback(() => {
    setOpen(false);
    setClosing(true);
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
    }
    closeTimer.current = window.setTimeout(() => {
      setExpanded(false);
      setClosing(false);
      setQuery("");
      setItems([]);
      setStatus("idle");
      setMessage("");
      setActiveIndex(-1);
      localInputRef.current?.blur();
      closeTimer.current = null;
    }, 460);
  }, []);

  useEffect(() => {
    if (autoFocus) {
      cancelClose();
      setExpanded(true);
      localInputRef.current?.focus();
    }
  }, [autoFocus, cancelClose]);

  useEffect(
    () => () => {
      if (closeTimer.current !== null) {
        window.clearTimeout(closeTimer.current);
      }
    },
    [],
  );

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        cancelClose();
        setExpanded(true);
        setEditable(true);
        window.setTimeout(() => localInputRef.current?.focus(), 0);
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [cancelClose]);

  useEffect(() => {
    if (!expanded) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        collapseSearch();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [expanded, collapseSearch]);

  // 浏览器自动填充（密码管理器/表单记忆）不走用户操作，改 autocomplete 属性拦不住。
  // 这里用两层防御：输入框先只读，用户真正按下指针或键盘后才可编辑；
  // 再加一道兜底，挂载后短时间内出现的、没有输入痕迹的内容直接丢弃。
  const [editable, setEditable] = useState(false);
  const userTyped = useRef(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (userTyped.current) {
        return;
      }
      setQuery((current) => (current ? "" : current));
      setOpen(false);
      setItems([]);
      setStatus("idle");
    }, 250);
    return () => window.clearTimeout(timer);
  }, []);

  const trimmed = query.trim();
  const groups = useMemo(() => groupSearchItems(items), [items]);
  const flatItems = useMemo(() => groups.flatMap((group) => group.items), [groups]);

  useEffect(() => {
    if (!trimmed) {
      // 清空输入就回到空闲态，并丢弃在途请求的结果。
      requestSeq.current += 1;
      setItems([]);
      setStatus("idle");
      setMessage("");
      setActiveIndex(-1);
      return;
    }

    const seq = requestSeq.current + 1;
    requestSeq.current = seq;
    setStatus("loading");
    const timer = window.setTimeout(() => {
      searchAll(trimmed)
        .then((response) => {
          if (seq !== requestSeq.current) {
            return;
          }
          setItems(response.items ?? []);
          setStatus("ready");
          setMessage("");
          setActiveIndex(-1);
        })
        .catch((error: unknown) => {
          if (seq !== requestSeq.current) {
            return;
          }
          setItems([]);
          setStatus("error");
          setMessage(errorMessage(error));
        });
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [trimmed]);

  const commit = useCallback(
    (item: SearchItem | undefined) => {
      if (!item) {
        return;
      }
      collapseSearch();
      navigate(searchItemPath(item));
      onNavigate?.();
    },
    [collapseSearch, navigate, onNavigate],
  );

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (flatItems.length === 0) {
        return;
      }
      event.preventDefault();
      setActiveIndex((current) =>
        stepIndex(current, event.key === "ArrowDown" ? 1 : -1, flatItems.length),
      );
      setOpen(true);
      return;
    }
    if (event.key === "Enter") {
      if (activeIndex >= 0 && flatItems.length > 0) {
        event.preventDefault();
        commit(flatItems[activeIndex]);
      }
      return;
    }
    if (event.key === "Escape") {
      // 先清空再收起：不清空的话用户按 Esc 只是藏起结果，输入框里还留着旧词。
      event.preventDefault();
      if (query) {
        setQuery("");
      } else {
        collapseSearch();
      }
    }
  };

  const showPanel = open && trimmed.length > 0;
  const activeId = activeIndex >= 0 ? `${listboxId}-option-${activeIndex}` : undefined;

  return (
    <div className="relative px-3 pb-1 pt-1" ref={rootRef}>
      {expanded ? (
        <div
          className={`search-reveal relative${closing ? " search-collapse" : ""}`}
          aria-hidden={closing}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-mute"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m16.5 16.5 4 4" />
          </svg>
          <label htmlFor={inputId} className="sr-only">
            搜索对话、文件与资料集
          </label>
          <input
            id={inputId}
            ref={setInputRef}
            type="search"
            name="sidebar-search"
            value={query}
            autoFocus
            // 只读直到用户主动操作：浏览器不会填充 readOnly 字段，这是唯一稳定的拦截点。
            readOnly={!editable}
            // Chrome 会无视 autocomplete="off"，把保存的邮箱/账号填进任何文本框；
            // 这两个属性仍然保留，配合密码管理器忽略标记减少误填。
            autoComplete="new-password"
            data-lpignore="true"
            data-1p-ignore="true"
            spellCheck={false}
            placeholder="搜索对话 / 文件"
            role="combobox"
            aria-expanded={showPanel}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            onPointerDown={() => setEditable(true)}
            onChange={(event) => {
              // 自动填充的 inputType 是 insertReplacementText；用户输入是 insertText、
              // paste、deleteContentBackward 等。只丢弃前者，不影响正常输入。
              const { inputType } = event.nativeEvent as InputEvent;
              if (inputType === "insertReplacementText") {
                setQuery("");
                setOpen(false);
                return;
              }
              userTyped.current = true;
              setEditable(true);
              setQuery(event.target.value);
              setOpen(true);
            }}
            onFocus={() => {
              setEditable(true);
              setOpen(true);
            }}
            onBlur={() => {
              // 延迟收起，给「点击结果」留出时间，否则 blur 先触发会把面板拆掉。
              window.setTimeout(() => setOpen(false), 120);
            }}
            onKeyDown={(event) => {
              // 键盘用户可能直接 Tab 进来打字，先解锁再处理导航键。
              setEditable(true);
              handleKeyDown(event);
            }}
            className="field h-10 w-full rounded-xl bg-paper-card/80 py-2 pl-9 pr-9 text-ui-sm"
          />
          <button
            type="button"
            aria-label="收起搜索"
            onClick={collapseSearch}
            className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-ink-mute transition hover:bg-paper-deep hover:text-ink"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              aria-hidden="true"
              className="h-3.5 w-3.5"
            >
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
      ) : (
        <button
          type="button"
          aria-label="搜索对话、文件与资料集"
          aria-expanded={false}
          onClick={() => {
            cancelClose();
            setExpanded(true);
            setEditable(true);
            window.setTimeout(() => localInputRef.current?.focus(), 0);
          }}
          className="group flex h-10 w-full items-center gap-2.5 rounded-xl border border-transparent px-3 text-left text-ui-sm text-ink-mute transition duration-200 ease-out hover:border-ink-line hover:bg-paper-card/70 hover:text-ink"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="h-4 w-4 shrink-0"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m16.5 16.5 4 4" />
          </svg>
          <span className="min-w-0 flex-1 truncate">搜索对话、文件</span>
          <span
            aria-hidden="true"
            className="rounded-md border border-ink-line px-1.5 py-0.5 font-mono text-ui-2xs text-ink-mute"
          >
            Ctrl K
          </span>
        </button>
      )}

      {showPanel ? (
        <div className="search-results absolute left-2 right-2 top-full z-30 mt-1 overflow-hidden rounded-xl border border-ink-line bg-paper shadow-card">
          <div
            id={listboxId}
            role="listbox"
            aria-label="搜索结果"
            className="max-h-[340px] overflow-y-auto p-1"
          >
            {status === "loading" && flatItems.length === 0 ? (
              <p role="status" className="px-2 py-3 text-xs text-ink-mute">
                正在搜索…
              </p>
            ) : null}

            {status === "error" ? (
              <div role="alert" className="px-2 py-2 text-xs text-vermilion">
                <p>{message || "搜索失败，请重试"}</p>
              </div>
            ) : null}

            {status === "ready" && flatItems.length === 0 ? (
              <p role="status" className="px-2 py-3 text-xs text-ink-mute">
                没有找到与「{trimmed}」相关的内容
              </p>
            ) : null}

            {groups.map((group) => (
              <div key={group.kind} className="pb-1">
                <p className="px-2 py-1 text-xs font-semibold tracking-wide text-ink-mute">
                  {group.label}
                  <span className="ml-1 font-normal text-ink-soft">
                    {group.items.length}
                  </span>
                </p>
                {group.items.map((item) => {
                  const index = flatItems.indexOf(item);
                  const active = index === activeIndex;
                  return (
                    <button
                      key={`${item.kind}-${item.id}`}
                      type="button"
                      id={`${listboxId}-option-${index}`}
                      role="option"
                      aria-selected={active}
                      // 阻止 mousedown 抢焦点，否则输入框先 blur，面板来不及响应点击。
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => commit(item)}
                      className={`flex w-full flex-col items-start rounded-lg px-2 py-1.5 text-left transition ${
                        active
                          ? "bg-accent-wash text-accent"
                          : "text-ink hover:bg-paper-deep"
                      }`}
                    >
                      <span className="w-full truncate text-ui-sm font-medium">
                        {item.label}
                      </span>
                      <span className="flex w-full items-center justify-between gap-2">
                        {item.sublabel ? (
                          <span className="min-w-0 flex-1 truncate text-xs text-ink-mute">
                            {item.sublabel}
                          </span>
                        ) : (
                          <span className="min-w-0 flex-1" />
                        )}
                        {item.timestamp ? (
                          <time
                            dateTime={item.timestamp}
                            className="shrink-0 text-ui-2xs tabular-nums text-ink-mute"
                          >
                            {formatMessageTime(item.timestamp)}
                          </time>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
