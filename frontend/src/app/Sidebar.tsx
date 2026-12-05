/** 侧边栏：导航、最近会话、主题切换与回收站入口。 */

import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { SidebarSearch } from "../components/SidebarSearch";
import { useAnswerStatuses, type AnswerStatus } from "./chatStreams";
import {
  setThemeMode,
  toggleThemeMode,
  useThemeMode,
  type ThemeMode,
} from "../lib/preferences";
import { ConversationRowMenu } from "./ConversationRowMenu";
import {
  DeleteConversationDialog,
  DeleteManyConversationsDialog,
  RenameDialog,
  type ConversationTarget,
} from "./ConversationDialogs";
import {
  RECENT_GROUP_LIMIT,
  formatActivityLabel,
  groupConversationsByCollection,
  isGroupCollapsed,
  notifyConversationRenamed,
  notifyConversationsChanged,
  parseCollapsedGroups,
  serializeCollapsedGroups,
  takeWithLimit,
  toggleCollapsedGroup,
  type CollapsedGroupMap,
  type RecentCollectionGroup,
  type RecentConversationsState,
} from "./recent";

const COLLAPSED_GROUPS_STORAGE_KEY = "kb:sidebar-collapsed-groups";

export function BrandGlyph({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className={className}>
      <path
        d="M6 4 16 13 26 4M16 13v16M4 11 9 25 16 13 23 26 28 10"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-3">
      <span
        className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-accent text-white shadow-[0_8px_20px_-12px_rgb(var(--accent)/0.65)] ${
          compact ? "h-8 w-8" : "h-9 w-9"
        }`}
        aria-hidden="true"
      >
        <BrandGlyph />
      </span>
      <span className="flex min-w-0 flex-col">
        <span
          className={`truncate font-display font-bold leading-tight tracking-[-0.02em] text-ink ${
            compact ? "text-sm" : "text-ui-base"
          }`}
        >
          个人知识库
        </span>
        <span className="mt-1 truncate text-ui-2xs font-medium tracking-[0.12em] text-ink-mute">
          知识工作台
        </span>
      </span>
    </span>
  );
}

function iconClass() {
  return "h-[18px] w-[18px]";
}

function LibraryIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={iconClass()}
    >
      <rect x="7" y="3.5" width="12" height="15" rx="2.5" />
      <path d="M10 7.5h6M10 11h6M10 14.5h3.5" />
      <path d="M4.5 7v11.5A2.5 2.5 0 0 0 7 21h9" />
    </svg>
  );
}

function CollectionStackIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-4 w-4"
    >
      <path d="m12 3 8 4-8 4-8-4 8-4Z" />
      <path d="m4 12 8 4 8-4M4 16l8 4 8-4" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={iconClass()}
    >
      <path d="M4 7h6M14 7h6M4 17h10M18 17h2" />
      <circle cx="12" cy="7" r="2" />
      <circle cx="16" cy="17" r="2" />
    </svg>
  );
}

function ModelIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={iconClass()}
    >
      <rect x="3.5" y="3.5" width="6" height="6" rx="1.8" />
      <rect x="14.5" y="3.5" width="6" height="6" rx="1.8" />
      <rect x="9" y="14.5" width="6" height="6" rx="1.8" />
      <path d="M9.5 6.5h5M6.5 9.5v3a2 2 0 0 0 2 2h1M17.5 9.5v3a2 2 0 0 1-2 2h-1" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={iconClass()}
    >
      <path d="M4 7h16" />
      <path d="M10 4h4a1 1 0 0 1 1 1v2H9V5a1 1 0 0 1 1-1z" />
      <path d="M6.5 7 7.4 19a1.6 1.6 0 0 0 1.6 1.5h6a1.6 1.6 0 0 0 1.6-1.5L17.5 7" />
      <path d="M10.2 11v5.4M13.8 11v5.4" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={iconClass()}
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m16.5 16.5 4 4" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
      className="h-4 w-4"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
      className="h-4 w-4"
    >
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
      className="h-3.5 w-3.5"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-3.5 w-3.5"
    >
      <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a6.8 6.8 0 0 0 10.5 10.5z" />
    </svg>
  );
}

/** 折叠/展开侧边栏的箭头：折叠态朝右（点开），展开态朝左（收起）。 */
function CollapseIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-4 w-4"
    >
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
      {collapsed ? <path d="m13 10 2 2-2 2" /> : <path d="m15 10-2 2 2 2" />}
    </svg>
  );
}

function MoreIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="h-4 w-4">
      <circle cx="5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="19" cy="12" r="1.6" />
    </svg>
  );
}

/** 「最近」标题右侧的三横：进入多选模式，逐条勾选后批量删除。 */
function SelectIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      aria-hidden="true"
      className="h-4 w-4"
    >
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${open ? "" : "-rotate-90"}`}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

const NAV_BASE =
  "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-ui-sm font-medium transition duration-200 ease-out";

/** 折叠态图标按钮的统一外观，与展开态导航项的高度保持一致。 */
const RAIL_BUTTON =
  "relative flex h-9 w-9 items-center justify-center rounded-xl text-ink-soft transition duration-200 ease-out hover:bg-paper-deep hover:text-ink";

const THEME_OPTIONS: { value: ThemeMode; label: string; Icon: () => JSX.Element }[] = [
  { value: "light", label: "浅色", Icon: SunIcon },
  { value: "dark", label: "深色", Icon: MoonIcon },
];

/** 展开态：底部状态栏里的浅色/深色分段按钮。 */
function ThemeSwitch() {
  const theme = useThemeMode();
  return (
    <div
      role="group"
      aria-label="外观主题"
      className="mt-2 grid grid-cols-2 gap-1 rounded-xl border border-ink-line bg-paper-deep p-1"
    >
      {THEME_OPTIONS.map(({ value, label, Icon }) => {
        const active = theme === value;
        return (
          <button
            key={value}
            type="button"
            onClick={(event) =>
              setThemeMode(value, { x: event.clientX, y: event.clientY })
            }
            aria-pressed={active}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition duration-200 ease-out ${
              active
                ? "bg-paper-card text-accent shadow-sm"
                : "text-ink-mute hover:text-ink"
            }`}
          >
            <Icon />
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** 折叠态：一个图标按钮，点击直接切换到另一种主题，tooltip 说明下一步动作。 */
function ThemeToggleRail() {
  const theme = useThemeMode();
  const label = theme === "dark" ? "切换到浅色模式" : "切换到深色模式";
  return (
    <button
      type="button"
      onClick={(event) =>
        toggleThemeMode({ x: event.clientX, y: event.clientY })
      }
      aria-label={label}
      data-tip={label}
      className={`${RAIL_BUTTON} rail-tip mb-2`}
    >
      {theme === "dark" ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}

function readCollapsedGroups(): CollapsedGroupMap {
  try {
    return parseCollapsedGroups(
      window.localStorage.getItem(COLLAPSED_GROUPS_STORAGE_KEY),
    );
  } catch {
    // 隐私模式等场景下 localStorage 可能不可用，退化成全部展开。
    return {};
  }
}

interface Props {
  pathname: string;
  recent: RecentConversationsState;
  /** 桌面端折叠态（72px 图标栏）；移动端抽屉始终展开，不受影响。 */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onNewConversation: () => void;
  onNavigate?: () => void;
  onClose?: () => void;
}

export function Sidebar({
  pathname,
  recent,
  collapsed = false,
  onToggleCollapsed,
  onNewConversation,
  onNavigate,
  onClose,
}: Props) {
  const libraryActive = pathname === "/" || pathname.startsWith("/collections");
  const systemSettingsActive =
    pathname === "/settings" || pathname.startsWith("/settings/system");
  const modelSettingsActive = pathname.startsWith("/settings/models");
  const conversationCount = recent.items.length;
  const idPrefix = useId();
  // 后台回答的状态标记：正在生成 / 已完成 / 失败，打开会话后自动消失。
  const answerStatuses = useAnswerStatuses();

  // 折叠状态持久化：只记「哪些组被收起」，默认全展开，避免记忆把新组也藏起来。
  const [collapsedGroups, setCollapsedGroups] =
    useState<CollapsedGroupMap>(readCollapsedGroups);
  // “显示更多”只影响本次浏览，不落盘；刷新后回到每组 6 条的紧凑状态。
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [menuTarget, setMenuTarget] = useState<{
    target: ConversationTarget;
    anchor: HTMLElement;
  } | null>(null);
  const [renameTarget, setRenameTarget] = useState<ConversationTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ConversationTarget | null>(null);
  // 多选只作用于「最近」列表：进入后点行变成勾选，底部出现批量删除按钮。
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchTargets, setBatchTargets] = useState<ConversationTarget[] | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [searchFocusRequested, setSearchFocusRequested] = useState(false);

  useEffect(() => {
    if (collapsed || !searchFocusRequested) {
      return;
    }
    const timer = window.setTimeout(() => setSearchFocusRequested(false), 0);
    return () => window.clearTimeout(timer);
  }, [collapsed, searchFocusRequested]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        COLLAPSED_GROUPS_STORAGE_KEY,
        serializeCollapsedGroups(collapsedGroups),
      );
    } catch {
      // 存不下就算了，折叠状态只影响观感
    }
  }, [collapsedGroups]);

  const collectionGroups = groupConversationsByCollection(recent.items);
  const navItems = [
    { to: "/", label: "资料库", active: libraryActive, Icon: LibraryIcon },
    {
      to: "/settings/system",
      label: "系统设置",
      active: systemSettingsActive,
      Icon: SettingsIcon,
    },
    {
      to: "/settings/models",
      label: "模型设置",
      active: modelSettingsActive,
      Icon: ModelIcon,
    },
  ];

  const handleRenameSaved = (title: string) => {
    const id = renameTarget?.id;
    setRenameTarget(null);
    if (id) {
      // 列表和对话页标题都要跟着变：一个走列表事件，一个走标题事件。
      notifyConversationRenamed(id, title);
    }
    notifyConversationsChanged();
    void recent.refresh();
  };

  const handleDeleted = () => {
    setDeleteTarget(null);
    notifyConversationsChanged();
    void recent.refresh();
  };

  const enterSelectMode = () => {
    // 行内菜单会浮在列表上，先收起再进入多选，避免两套操作叠在一起。
    setMenuTarget(null);
    setSelectMode(true);
    setSelectedIds([]);
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds([]);
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const allSelected = conversationCount > 0 && selectedIds.length === conversationCount;

  const toggleSelectAll = () => {
    setSelectedIds(allSelected ? [] : recent.items.map((item) => item.id));
  };

  const requestBatchDelete = () => {
    const targets = recent.items
      .filter((item) => selectedIds.includes(item.id))
      .map((item) => ({ id: item.id, title: item.title }));
    if (targets.length > 0) {
      setBatchTargets(targets);
    }
  };

  const handleBatchDeleted = (ids: string[]) => {
    const rest = selectedIds.filter((id) => !ids.includes(id));
    setSelectedIds(rest);
    // 全部删完就自动退出多选，避免停留在一个空的选择状态里。
    if (rest.length === 0) {
      setSelectMode(false);
    }
    notifyConversationsChanged();
    void recent.refresh();
  };

  // 列表刷新后丢掉已经不存在的选中项，避免删到屏幕上根本没显示的行。
  useEffect(() => {
    if (!selectMode) {
      return;
    }
    const available = new Set(recent.items.map((item) => item.id));
    setSelectedIds((current) => {
      const next = current.filter((id) => available.has(id));
      return next.length === current.length ? current : next;
    });
  }, [recent.items, selectMode]);

  if (collapsed) {
    return (
      <aside className="app-rail flex h-full min-h-0 w-full flex-col items-center border-r border-ink-line py-4">
        <Link
          to="/"
          onClick={onNavigate}
          aria-label="个人知识库首页"
          data-tip="个人知识库"
          className="rail-tip flex h-9 w-9 items-center justify-center rounded-[10px] bg-accent text-white shadow-[0_8px_20px_-12px_rgb(var(--accent)/0.65)]"
        >
          <BrandGlyph />
        </Link>

        {onToggleCollapsed ? (
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label="展开侧边栏"
            aria-expanded={false}
            data-tip="展开侧边栏"
            className={`${RAIL_BUTTON} mt-2`}
          >
            <CollapseIcon collapsed />
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => {
            setSearchFocusRequested(true);
            onToggleCollapsed?.();
          }}
          aria-label="搜索对话、文件与资料集"
          data-tip="搜索"
          className={`${RAIL_BUTTON} mt-3`}
        >
          <SearchIcon />
        </button>

        <button
          type="button"
          onClick={onNewConversation}
          aria-label="新建对话"
          data-tip="新建对话"
          className="mt-2 flex h-9 w-9 items-center justify-center rounded-xl border border-ink-line bg-paper-card/70 text-ink shadow-sm transition duration-200 ease-out hover:border-accent/30 hover:bg-paper-deep hover:text-accent"
        >
          <PlusIcon />
        </button>

        <nav aria-label="主导航" className="mt-3 flex flex-col items-center gap-1">
          {navItems.map(({ to, label, active, Icon }) => (
            <Link
              key={to}
              to={to}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              aria-label={label}
              data-tip={label}
              className={`rail-tip ${RAIL_BUTTON} ${active ? "bg-accent-wash text-accent" : ""}`}
            >
              <Icon />
            </Link>
          ))}
        </nav>

        <div className="mt-auto flex flex-col items-center">
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭导航"
              data-tip="关闭导航"
              className={`${RAIL_BUTTON} rail-tip`}
            >
              <CloseIcon />
            </button>
          ) : null}
          <Link
            to="/trash"
            onClick={onNavigate}
            aria-label="回收站"
            aria-current={pathname === "/trash" ? "page" : undefined}
            data-tip="回收站"
            className={`rail-tip ${RAIL_BUTTON} ${
              pathname === "/trash" ? "bg-accent-wash text-accent" : ""
            }`}
          >
            <TrashIcon />
          </Link>
          <ThemeToggleRail />
          <span
            aria-hidden="true"
            data-tip="本地单用户模式"
            className="rail-tip mt-2 h-1.5 w-1.5 rounded-full bg-jade"
          />
        </div>
      </aside>
    );
  }

  return (
    <aside className="app-rail flex h-full min-h-0 w-full flex-col border-r border-ink-line">
      <div className="flex shrink-0 items-center justify-between gap-2 px-4 pb-3 pt-5">
        <Link to="/" onClick={onNavigate} aria-label="个人知识库首页" className="min-w-0">
          <BrandMark />
        </Link>
        <div className="flex shrink-0 items-center gap-1">
          {onToggleCollapsed ? (
            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label="折叠侧边栏"
              aria-expanded
              data-tip="折叠侧边栏"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-mute transition hover:bg-paper hover:text-ink"
            >
              <CollapseIcon collapsed={false} />
            </button>
          ) : null}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭导航"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-mute transition hover:bg-paper hover:text-ink"
            >
              <CloseIcon />
            </button>
          )}
        </div>
      </div>

      <SidebarSearch
        inputRef={searchInputRef}
        autoFocus={searchFocusRequested}
        onNavigate={onNavigate}
      />

      <div className="shrink-0 px-3 pt-2">
        <button
          type="button"
          onClick={onNewConversation}
          className="group flex w-full items-center gap-2.5 rounded-xl border border-ink-line bg-paper-card/70 px-3 py-2.5 text-ui-sm font-semibold text-ink shadow-sm transition duration-200 ease-out hover:border-accent/30 hover:bg-paper-deep hover:text-accent"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-md border border-ink-line bg-paper-card text-ink-soft transition group-hover:border-accent/20 group-hover:text-accent">
            <PlusIcon />
          </span>
          <span>新建对话</span>
        </button>
      </div>

      <nav
        aria-label="主导航"
        className="mx-3 mt-4 flex shrink-0 flex-col gap-0.5 rounded-2xl border border-ink-line/80 bg-paper-card/55 p-1.5"
      >
        {navItems.map(({ to, label, active, Icon }) => (
          <Link
            key={to}
            to={to}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={`${NAV_BASE} ${
              active
                ? "bg-accent-wash text-accent shadow-sm"
                : "text-ink-soft hover:bg-paper-deep hover:text-ink"
            }`}
          >
            <Icon />
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {active ? (
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
            ) : null}
          </Link>
        ))}
      </nav>

      <div className="mt-5 flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center justify-between gap-2 px-4 pb-1.5">
          {selectMode ? (
            <>
              <span className="text-ui-sm font-semibold text-ink" aria-live="polite">
                已选 {selectedIds.length}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="-my-1 rounded-md px-1.5 py-1 text-xs font-medium text-ink-mute transition hover:bg-paper-deep hover:text-ink"
                >
                  {allSelected ? "取消全选" : "全选"}
                </button>
                <button
                  type="button"
                  onClick={exitSelectMode}
                  className="-my-1 rounded-md px-1.5 py-1 text-xs font-semibold text-accent transition hover:bg-accent-wash"
                >
                  完成
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-ui-xs font-semibold tracking-[0.08em] text-ink-mute">
                最近
              </h2>
              <div className="flex items-center gap-1.5">
                {conversationCount > 0 && (
                  <span className="text-xs tabular-nums text-ink-mute">
                    {conversationCount}
                  </span>
                )}
                {conversationCount > 0 && (
                  <button
                    type="button"
                    onClick={enterSelectMode}
                    aria-label="多选对话"
                    title="多选对话"
                    className="-mr-1 flex h-6 w-6 items-center justify-center rounded-md text-ink-mute transition hover:bg-paper-deep hover:text-ink"
                  >
                    <SelectIcon />
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        <div className="mt-1 min-h-0 flex-1 overflow-y-auto px-2 pb-4" id="recent-list">
          {recent.loading ? (
            <div className="space-y-2 px-2 py-1" aria-label="正在读取最近会话">
              {[0, 1, 2].map((index) => (
                <div key={index} className="h-9 animate-pulse rounded-lg bg-paper-deep" />
              ))}
            </div>
          ) : recent.error ? (
            <div className="mx-2 rounded-xl bg-vermilion-wash px-3 py-3">
              <p className="text-xs leading-5 text-vermilion">{recent.error}</p>
              <button
                type="button"
                onClick={() => void recent.refresh()}
                className="mt-1 text-xs font-semibold text-vermilion underline-offset-2 hover:underline"
              >
                重新加载
              </button>
            </div>
          ) : collectionGroups.length === 0 ? (
            <p className="px-3 py-2 text-xs leading-5 text-ink-mute">
              还没有会话。进入资料集新建对话后，会出现在这里。
            </p>
          ) : (
            collectionGroups.map((group) => (
              <RecentCollectionSection
                key={group.key}
                group={group}
                pathname={pathname}
                idPrefix={idPrefix}
                now={new Date()}
                collapsed={isGroupCollapsed(collapsedGroups, group.key)}
                expanded={expandedGroups[group.key] === true}
                onToggleCollapsed={() =>
                  setCollapsedGroups((current) =>
                    toggleCollapsedGroup(current, group.key),
                  )
                }
                onToggleExpanded={() =>
                  setExpandedGroups((current) => ({
                    ...current,
                    [group.key]: !current[group.key],
                  }))
                }
                onNavigate={onNavigate}
                onOpenMenu={(target, anchor) =>
                  setMenuTarget((current) =>
                    current?.target.id === target.id
                      ? null
                      : { target, anchor },
                  )
                }
                menuOpenId={menuTarget?.target.id ?? null}
                selectMode={selectMode}
                selectedIds={selectedIds}
                onToggleSelect={toggleSelected}
                answerStatuses={answerStatuses}
              />
            ))
          )}
        </div>
      </div>

      <div className="shrink-0 border-t border-ink-line px-3 py-2.5">
        {selectMode ? (
          <button
            type="button"
            onClick={requestBatchDelete}
            disabled={selectedIds.length === 0}
            className="btn-danger w-full disabled:bg-paper-deep disabled:text-ink-mute disabled:shadow-none"
          >
            删除选中{selectedIds.length > 0 ? `（${selectedIds.length}）` : ""}
          </button>
        ) : (
          <>
            <Link
              to="/trash"
              className={`mb-1 flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition duration-200 ease-out ${
                pathname === "/trash"
                  ? "bg-accent-wash text-accent"
                  : "text-ink-soft hover:bg-paper-deep hover:text-ink"
              }`}
            >
              <TrashIcon />
              回收站
            </Link>
            <p className="flex items-center gap-2 px-1 text-xs leading-5 text-ink-mute">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-jade" />
              本地单用户模式 · 资料仅存本机
            </p>
          </>
        )}
        <ThemeSwitch />
      </div>

      {menuTarget ? (
        <ConversationRowMenu
          anchor={menuTarget.anchor}
          title={menuTarget.target.title}
          onClose={() => setMenuTarget(null)}
          onRename={() => {
            setRenameTarget(menuTarget.target);
            setMenuTarget(null);
          }}
          onDelete={() => {
            setDeleteTarget(menuTarget.target);
            setMenuTarget(null);
          }}
        />
      ) : null}

      <RenameDialog
        target={renameTarget}
        onClose={() => setRenameTarget(null)}
        onSaved={handleRenameSaved}
      />
      <DeleteConversationDialog
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={handleDeleted}
      />
      <DeleteManyConversationsDialog
        targets={batchTargets}
        onClose={() => setBatchTargets(null)}
        onDeleted={handleBatchDeleted}
      />
    </aside>
  );
}

interface RecentSectionProps {
  group: RecentCollectionGroup;
  pathname: string;
  idPrefix: string;
  now: Date;
  collapsed: boolean;
  expanded: boolean;
  onToggleCollapsed: () => void;
  onToggleExpanded: () => void;
  onNavigate?: () => void;
  onOpenMenu: (target: ConversationTarget, anchor: HTMLElement) => void;
  menuOpenId: string | null;
  /** 多选模式：行变成勾选项，不再跳转。 */
  selectMode: boolean;
  selectedIds: string[];
  onToggleSelect: (id: string) => void;
  /** 会话 id → 后台回答状态；用于行尾的状态点。 */
  answerStatuses: ReadonlyMap<string, AnswerStatus>;
}

/**
 * 一个资料集分组。用 `content-visibility: auto` 让屏幕外的组跳过渲染与布局，
 * 由于组内最多先渲染 RECENT_GROUP_LIMIT 条，长列表的 DOM 规模也保持可控。
 */
function RecentCollectionSection({
  group,
  pathname,
  idPrefix,
  now,
  collapsed,
  expanded,
  onToggleCollapsed,
  onToggleExpanded,
  onNavigate,
  onOpenMenu,
  menuOpenId,
  selectMode,
  selectedIds,
  onToggleSelect,
  answerStatuses,
}: RecentSectionProps) {
  const safeKey = group.key.replace(/[^a-zA-Z0-9_-]/g, "-");
  const headerId = `${idPrefix}-group-${safeKey}`;
  const listId = `${idPrefix}-items-${safeKey}`;
  const { visible, hiddenCount } = takeWithLimit(group.items, RECENT_GROUP_LIMIT);
  const shown = expanded ? group.items : visible;

  return (
    <section className="cv-group mb-2 last:mb-0" aria-labelledby={headerId}>
      <h3 className="flex items-center gap-1">
        <button
          type="button"
          id={headerId}
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          aria-controls={listId}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2 py-1.5 text-left transition hover:bg-paper-deep"
        >
          <ChevronIcon open={!collapsed} />
          <span className="min-w-0 flex-1 truncate text-ui-sm font-semibold tracking-[0.02em] text-ink-soft">
            {group.label}
          </span>
          <span className="shrink-0 text-xs tabular-nums text-ink-mute">
            {group.count}
          </span>
        </button>
        {group.collectionId ? (
          <Link
            to={`/collections/${group.collectionId}`}
            title="查看资料库文件"
            aria-label={`查看 ${group.label} 的资料库文件`}
            className="shrink-0 rounded-lg p-1.5 text-ink-mute transition hover:bg-paper-deep hover:text-accent"
          >
            <CollectionStackIcon />
          </Link>
        ) : null}
      </h3>

      {/* 折叠时直接不渲染列表：既让 aria-controls 仍指向一个真实存在的容器，
          又真正把行从 DOM 里拿掉（hidden 只是视觉隐藏，节点数照样堆着） */}
      <div id={listId}>
        {collapsed ? null : (
          <ul className="space-y-0.5">
            {shown.map((item) => {
              const active = pathname === `/conversations/${item.id}`;
              const menuOpen = menuOpenId === item.id;
              const checked = selectedIds.includes(item.id);
              const answerStatus = answerStatuses.get(item.id);
              const label = (
                <span className="min-w-0 flex-1">
                  <span
                    className={`flex min-w-0 items-center gap-1.5 text-ui-base font-medium ${
                      !selectMode && active
                        ? "text-accent"
                        : "text-ink-soft group-hover:text-ink"
                    }`}
                  >
                    <span className="truncate" title={item.title}>
                      {item.title}
                    </span>
                    {answerStatus ? <AnswerBadge status={answerStatus} /> : null}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-ink-mute">
                    {formatActivityLabel(item, now)}
                  </span>
                </span>
              );

              if (selectMode) {
                return (
                  <li key={item.id}>
                    <label
                      className={`flex cursor-pointer items-center gap-2.5 rounded-lg py-2 pl-3 pr-3 transition duration-200 ease-out ${
                        checked ? "bg-accent-wash" : "hover:bg-paper-deep"
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="checkbox"
                        checked={checked}
                        onChange={() => onToggleSelect(item.id)}
                        aria-label={`选择「${item.title}」`}
                      />
                      {label}
                    </label>
                  </li>
                );
              }

              return (
                <li key={item.id} className="group relative">
                  <Link
                    to={`/conversations/${item.id}`}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    title={`${item.title} · ${formatActivityLabel(item, now)}`}
                    className={`relative flex items-center gap-2 rounded-lg py-2 pl-3 pr-8 transition duration-200 ease-out ${
                      active ? "bg-accent-wash" : "hover:bg-paper-deep"
                    }`}
                  >
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-r-full bg-accent"
                      />
                    ) : null}
                    {label}
                  </Link>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.preventDefault();
                      onOpenMenu({ id: item.id, title: item.title }, event.currentTarget);
                    }}
                    aria-label={`「${item.title}」的更多操作`}
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    className={`absolute right-1 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-ink-mute transition hover:bg-paper-card hover:text-ink focus-visible:opacity-100 ${
                      menuOpen
                        ? "opacity-100"
                        : "opacity-100 md:opacity-0 md:group-hover:opacity-100"
                    }`}
                  >
                    <MoreIcon />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {!collapsed && hiddenCount > 0 ? (
        <button
          type="button"
          onClick={onToggleExpanded}
          className="mt-0.5 w-full rounded-lg px-2 py-1 text-left text-xs font-medium text-ink-mute transition hover:bg-paper hover:text-accent"
        >
          {expanded ? "收起" : `显示更多（${hiddenCount}）`}
        </button>
      ) : null}
    </section>
  );
}

const ANSWER_BADGE_TONES: Record<AnswerStatus, string> = {
  streaming: "animate-pulse bg-accent",
  done: "bg-jade",
  error: "bg-vermilion",
  stopped: "bg-ink-mute",
};

const ANSWER_BADGE_LABELS: Record<AnswerStatus, string> = {
  streaming: "正在生成回答",
  done: "回答已完成",
  error: "回答失败",
  stopped: "回答已停止",
};

/** 会话行尾的回答状态点；颜色 + 读屏文字表达状态，不额外占行高。 */
function AnswerBadge({ status }: { status: AnswerStatus }) {
  return (
    <span className="flex shrink-0 items-center" title={ANSWER_BADGE_LABELS[status]}>
      <span
        aria-hidden="true"
        className={`size-1.5 rounded-full ${ANSWER_BADGE_TONES[status]}`}
      />
      <span className="sr-only">{ANSWER_BADGE_LABELS[status]}</span>
    </span>
  );
}
