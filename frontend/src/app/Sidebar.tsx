/** 侧边栏：导航、最近会话、主题切换与回收站入口。 */

import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ChevronDown,
  Cpu,
  Layers,
  Library,
  ListChecks,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  SlidersHorizontal,
  Sun,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import { SidebarSearch } from "../components/SidebarSearch";
import { useAnswerStatuses, type AnswerStatus } from "./chatStreams";
import { deleteConversation } from "../api/conversations";
import { restoreTrashItem } from "../api/trash";
import { errorMessage } from "../api/client";
import { showToast, showUndoToast } from "../lib/toast";
import {
  setThemeMode,
  toggleThemeMode,
  useThemeMode,
  type ThemeMode,
} from "../lib/preferences";
import { ConversationRowMenu } from "./ConversationRowMenu";
import { RenameDialog, type ConversationTarget } from "./ConversationDialogs";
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
        className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-accent text-white shadow-[0_10px_24px_-14px_rgb(var(--accent)/0.85)] ring-1 ring-inset ring-white/25 ${
          compact ? "h-8 w-8" : "h-9 w-9"
        }`}
        aria-hidden="true"
      >
        <span className="absolute inset-0 bg-[linear-gradient(140deg,rgb(255_255_255/0.28),transparent_58%)]" />
        <BrandGlyph className="relative h-[1.125rem] w-[1.125rem]" />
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

/** 导航图标统一描边与尺寸，保持实验室仪表的细线质感。 */
const navIconProps = {
  className: "h-[18px] w-[18px]",
  strokeWidth: 1.7,
  "aria-hidden": true,
} as const;

const NAV_BASE =
  "group relative flex items-center gap-3 rounded-xl px-3 py-2 text-ui-sm font-medium transition duration-200 ease-out";

/** 折叠态图标按钮的统一外观，与展开态导航项的高度保持一致。 */
const RAIL_BUTTON =
  "relative flex h-9 w-9 items-center justify-center rounded-xl text-ink-soft transition duration-200 ease-out hover:bg-paper-deep hover:text-ink";

const THEME_OPTIONS: { value: ThemeMode; label: string; Icon: LucideIcon }[] = [
  { value: "light", label: "浅色", Icon: Sun },
  { value: "dark", label: "深色", Icon: Moon },
];

/** 当前路由的发光指示条：贴在导航项左缘，随选中态出现。 */
function ActiveRail() {
  return (
    <span
      aria-hidden="true"
      className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-accent shadow-glow"
    />
  );
}

/** 展开态：底部状态栏里的浅色/深色分段按钮。 */
function ThemeSwitch() {
  const theme = useThemeMode();
  return (
    <div
      role="group"
      aria-label="外观主题"
      className="mt-2 grid grid-cols-2 gap-1 rounded-xl border border-ink-line/80 bg-paper-sunken/70 p-1"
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
                ? "bg-paper-card text-accent shadow-sm ring-1 ring-inset ring-accent/20"
                : "text-ink-mute hover:text-ink"
            }`}
          >
            <Icon className="h-3 w-3" strokeWidth={1.9} aria-hidden="true" />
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
      onClick={(event) => toggleThemeMode({ x: event.clientX, y: event.clientY })}
      aria-label={label}
      data-tip={label}
      className={`${RAIL_BUTTON} rail-tip mb-2`}
    >
      {theme === "dark" ? (
        <Sun className="h-[18px] w-[18px]" strokeWidth={1.7} aria-hidden="true" />
      ) : (
        <Moon className="h-[18px] w-[18px]" strokeWidth={1.7} aria-hidden="true" />
      )}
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
  // 多选只作用于「最近」列表：进入后点行变成勾选，底部出现批量删除按钮。
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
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
  const navItems: { to: string; label: string; active: boolean; Icon: LucideIcon }[] = [
    { to: "/", label: "资料库", active: libraryActive, Icon: Library },
    {
      to: "/settings/models",
      label: "模型设置",
      active: modelSettingsActive,
      Icon: Cpu,
    },
    {
      to: "/settings/system",
      label: "系统设置",
      active: systemSettingsActive,
      Icon: SlidersHorizontal,
    },
    { to: "/trash", label: "回收站", active: pathname === "/trash", Icon: Trash2 },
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

  /**
   * 删除会话：后端只是移到回收站，属于可撤销操作，
   * 因此不弹确认框，直接执行并给一条带「撤销」的提示。
   */
  const removeConversations = async (targets: ConversationTarget[]) => {
    if (targets.length === 0) {
      return;
    }
    const results = await Promise.allSettled(
      targets.map((target) => deleteConversation(target.id)),
    );
    const removed = targets.filter((_, index) => results[index].status === "fulfilled");
    const failed = targets.length - removed.length;
    notifyConversationsChanged();
    void recent.refresh();

    if (removed.length > 0) {
      showUndoToast({
        message:
          removed.length === 1
            ? `已将「${removed[0].title}」移到回收站`
            : `已将 ${removed.length} 段对话移到回收站`,
        description: "可立即撤销，也可稍后在回收站恢复",
        undo: async () => {
          await Promise.all(
            removed.map((target) => restoreTrashItem("conversation", target.id)),
          );
          notifyConversationsChanged();
          void recent.refresh();
        },
      });
    }
    if (failed > 0) {
      const rejection = results.find(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      );
      showToast({
        tone: "error",
        message: `有 ${failed} 段对话未能删除`,
        description: rejection ? errorMessage(rejection.reason) : undefined,
      });
    }
    return removed.map((target) => target.id);
  };

  const handleRowDelete = (target: ConversationTarget) => {
    setMenuTarget(null);
    void removeConversations([target]);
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

  /** 批量删除与单条一致：移到回收站可撤销，直接执行并给撤销提示。 */
  const runBatchDelete = async () => {
    const targets = recent.items
      .filter((item) => selectedIds.includes(item.id))
      .map((item) => ({ id: item.id, title: item.title }));
    if (targets.length === 0) {
      return;
    }
    const removedIds = (await removeConversations(targets)) ?? [];
    const rest = selectedIds.filter((id) => !removedIds.includes(id));
    setSelectedIds(rest);
    // 全部删完就自动退出多选，避免停留在一个空的选择状态里。
    if (rest.length === 0) {
      setSelectMode(false);
    }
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
      <aside className="app-rail flex h-full min-h-0 w-full flex-col items-center border-r border-ink-line/70 py-4">
        <Link
          to="/"
          onClick={onNavigate}
          aria-label="个人知识库首页"
          data-tip="个人知识库"
          className="rail-tip flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-white shadow-[0_10px_24px_-14px_rgb(var(--accent)/0.85)] ring-1 ring-inset ring-white/25"
        >
          <BrandGlyph className="h-[1.125rem] w-[1.125rem]" />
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
            <PanelLeftOpen
              className="h-[18px] w-[18px]"
              strokeWidth={1.7}
              aria-hidden="true"
            />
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
          <Search className="h-[18px] w-[18px]" strokeWidth={1.7} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onNewConversation}
          aria-label="新建对话"
          data-tip="新建对话"
          className="mt-2 flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-white shadow-[0_10px_24px_-16px_rgb(var(--accent)/0.9)] transition duration-200 ease-out hover:bg-accent-dark"
        >
          <Plus className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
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
              className={`rail-tip ${RAIL_BUTTON} ${
                active ? "bg-accent/10 text-accent ring-1 ring-inset ring-accent/20" : ""
              }`}
            >
              <Icon {...navIconProps} />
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
              <X className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
            </button>
          ) : null}
          <ThemeToggleRail />
          <span
            aria-hidden="true"
            data-tip="本地单用户模式"
            className="rail-tip mt-2 h-1.5 w-1.5 rounded-full bg-jade shadow-[0_0_8px_rgb(var(--jade)/0.9)]"
          />
        </div>
      </aside>
    );
  }

  return (
    <aside className="app-rail flex h-full min-h-0 w-full flex-col border-r border-ink-line/70">
      {/* 区块一：品牌与折叠 */}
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
              className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-mute transition hover:bg-paper-deep hover:text-ink"
            >
              <PanelLeftClose className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
            </button>
          ) : null}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭导航"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-mute transition hover:bg-paper-deep hover:text-ink"
            >
              <X className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* 区块二：快捷入口与全局搜索 */}
      <SidebarSearch
        inputRef={searchInputRef}
        autoFocus={searchFocusRequested}
        onNavigate={onNavigate}
      />

      <div className="shrink-0 px-3 pt-2">
        <button
          type="button"
          onClick={onNewConversation}
          data-elastic
          className="group flex w-full items-center gap-2 rounded-xl bg-accent px-3 py-2 text-ui-sm font-semibold text-white shadow-[0_14px_28px_-18px_rgb(var(--accent)/0.95)] transition duration-200 ease-out hover:bg-accent-dark hover:shadow-[0_16px_32px_-16px_rgb(var(--accent)/0.9)]"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-md bg-white/15 text-white transition group-hover:bg-white/25">
            <Plus className="h-3 w-3" strokeWidth={2.4} aria-hidden="true" />
          </span>
          <span>新建对话</span>
          <span className="ml-auto font-mono text-ui-2xs font-medium text-white/70">
            NEW
          </span>
        </button>
      </div>

      {/* 区块三：主导航 */}
      <nav
        aria-label="主导航"
        className="mx-3 mt-4 flex shrink-0 flex-col gap-0.5 rounded-2xl border border-ink-line/70 bg-paper-card/55 p-1.5 backdrop-blur-sm"
      >
        {navItems.map(({ to, label, active, Icon }) => (
          <Link
            key={to}
            to={to}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={`${NAV_BASE} ${
              active
                ? "bg-accent/10 text-accent ring-1 ring-inset ring-accent/20"
                : "text-ink-soft hover:bg-paper-deep hover:text-ink"
            }`}
          >
            {active ? <ActiveRail /> : null}
            <Icon {...navIconProps} />
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {active ? (
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
            ) : null}
          </Link>
        ))}
      </nav>

      {/* 区块四：分组会话树 */}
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
                  className="-my-1 rounded-md px-1.5 py-1 text-xs font-semibold text-accent transition hover:bg-accent/10"
                >
                  完成
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-ui-xs font-semibold uppercase tracking-[0.14em] text-ink-mute">
                最近
              </h2>
              <div className="flex items-center gap-1.5">
                {conversationCount > 0 && (
                  <span className="rounded-md border border-ink-line/80 bg-paper-sunken/70 px-1.5 py-0.5 font-mono text-ui-2xs tabular-nums text-ink-mute">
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
                    <ListChecks
                      className="h-4 w-4"
                      strokeWidth={1.7}
                      aria-hidden="true"
                    />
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
                    current?.target.id === target.id ? null : { target, anchor },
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

      {/* 底部状态栏：本地状态 + 主题切换 */}
      <div className="shrink-0 border-t border-ink-line/70 px-3 py-2">
        {selectMode ? (
          <button
            type="button"
            onClick={() => void runBatchDelete()}
            disabled={selectedIds.length === 0}
            className="btn-danger w-full disabled:bg-paper-deep disabled:text-ink-mute disabled:shadow-none"
          >
            移到回收站{selectedIds.length > 0 ? `（${selectedIds.length}）` : ""}
          </button>
        ) : (
          <p className="flex items-center gap-2 px-1 text-xs leading-5 text-ink-mute">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-jade shadow-[0_0_8px_rgb(var(--jade)/0.9)]"
            />
            本地单用户模式 · 资料仅存本机
          </p>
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
          onDelete={() => handleRowDelete(menuTarget.target)}
        />
      ) : null}

      <RenameDialog
        target={renameTarget}
        onClose={() => setRenameTarget(null)}
        onSaved={handleRenameSaved}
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
          <ChevronDown
            aria-hidden="true"
            strokeWidth={1.8}
            className={`h-3 w-3 shrink-0 text-ink-mute transition-transform duration-200 ${
              collapsed ? "-rotate-90" : ""
            }`}
          />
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
            <Layers className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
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
                      className={`flex cursor-pointer items-center gap-2 rounded-lg py-2 pl-3 pr-3 transition duration-200 ease-out ${
                        checked ? "bg-accent/10" : "hover:bg-paper-deep"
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
                      active
                        ? "bg-accent/10 ring-1 ring-inset ring-accent/15"
                        : "hover:bg-paper-deep"
                    }`}
                  >
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-r-full bg-accent shadow-glow"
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
                    <MoreHorizontal
                      className="h-4 w-4"
                      strokeWidth={1.9}
                      aria-hidden="true"
                    />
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
