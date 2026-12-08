/** 对话模型选择器。 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { errorMessage } from "../api/client";
import { fetchProviderSettings, setProviderRole } from "../api/settings";
import type { ModelProviderSettings } from "../api/types";

interface ChatOption {
  configId: string;
  model: string;
  providerLabel: string;
  active: boolean;
}

function buildChatOptions(settings: ModelProviderSettings): ChatOption[] {
  const providerLabels = new Map(
    settings.providers.map((provider) => [provider.key, provider.label]),
  );
  return settings.configs
    .filter((config) => Boolean(config.chat_model))
    .map((config) => ({
      configId: config.id,
      model: config.chat_model,
      providerLabel: providerLabels.get(config.provider_key) ?? config.provider_key,
      active: settings.effective_chat?.config_id === config.id,
    }));
}

function CheckIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-4 w-4 shrink-0 text-accent"
    >
      <path d="m5 12 4 4L19 6" />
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
      className={`h-3 w-3 shrink-0 transition-transform duration-150 ${
        open ? "rotate-180" : ""
      }`}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/** 输入框内的回答模型切换器；选择后写入全局偏好，从下一条提问开始生效。 */
export function ChatModelPicker() {
  const [settings, setSettings] = useState<ModelProviderSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    async function load() {
      try {
        const data = await fetchProviderSettings();
        if (mountedRef.current) {
          setSettings(data);
          setError(null);
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(errorMessage(err));
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    const selected = menuRef.current?.querySelector<HTMLButtonElement>(
      '[role="menuitemradio"][aria-checked="true"]',
    );
    selected?.focus();

    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const selectModel = useCallback(async (option: ChatOption) => {
    setOpen(false);
    if (option.active) {
      return;
    }
    setSwitchingId(option.configId);
    setError(null);
    try {
      const next = await setProviderRole(option.configId, "chat");
      if (mountedRef.current) {
        setSettings(next);
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(errorMessage(err));
        setOpen(true);
      }
    } finally {
      if (mountedRef.current) {
        setSwitchingId(null);
      }
    }
  }, []);

  const handleMenuKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
      return;
    }
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ??
        [],
    );
    if (items.length === 0) {
      return;
    }
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const delta = event.key === "ArrowDown" ? 1 : -1;
    const next = (index + delta + items.length) % items.length;
    event.preventDefault();
    items[next]?.focus();
  }, []);

  const options = settings ? buildChatOptions(settings) : [];
  const current = settings?.effective_chat ?? null;

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={current ? `回答模型：${current.model}` : "选择回答模型"}
        title={current ? `${current.provider_label} · ${current.model}` : "选择回答模型"}
        className={`inline-flex h-8 max-w-[16rem] items-center gap-1.5 rounded-full border px-2 text-xs font-medium transition duration-200 ease-out ${
          open
            ? "border-accent/25 bg-accent/10 text-accent"
            : "border-ink-line/70 bg-paper-card/60 text-ink-soft hover:border-accent/30 hover:text-ink"
        }`}
      >
        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-jade" />
        <span className="truncate">
          {current?.model ?? (loading ? "读取模型…" : "选择回答模型")}
        </span>
        {current ? (
          <span className="hidden max-w-[5rem] truncate text-ui-2xs text-ink-mute sm:inline">
            {current.provider_label}
          </span>
        ) : null}
        <ChevronIcon open={open} />
      </button>

      {open ? (
        <div className="absolute bottom-full left-0 z-30 mb-2 w-[min(19rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-ink-line/80 bg-paper-card/95 p-1.5 shadow-glass backdrop-blur-xl">
          <div className="flex items-start justify-between gap-3 border-b border-ink-line px-3 py-2">
            <div>
              <p className="text-sm font-semibold text-ink">回答模型</p>
              <p className="mt-0.5 text-ui-xs text-ink-mute">
                切换后从下一条提问开始生效
              </p>
            </div>
            <Link
              to="/settings/models"
              onClick={() => setOpen(false)}
              className="shrink-0 text-xs font-medium text-accent transition hover:text-accent-dark"
            >
              模型管理 ↗
            </Link>
          </div>

          {error ? (
            <p
              role="alert"
              className="mx-3 mt-3 rounded-lg bg-vermilion-wash px-3 py-2 text-xs leading-5 text-vermilion"
            >
              {error}
            </p>
          ) : null}

          <div
            ref={menuRef}
            role="menu"
            aria-label="选择回答模型"
            onKeyDown={handleMenuKeyDown}
            className="max-h-60 overflow-y-auto p-1"
          >
            {loading ? (
              <p className="px-3 py-5 text-center text-sm text-ink-mute">正在读取模型…</p>
            ) : options.length === 0 ? (
              <div className="px-3 py-5 text-center">
                <p className="text-sm font-medium text-ink">还没有可用的回答模型</p>
                <Link
                  to="/settings/models"
                  onClick={() => setOpen(false)}
                  className="link-quiet mt-2 inline-block text-sm"
                >
                  去模型设置添加
                </Link>
              </div>
            ) : (
              options.map((option) => (
                <button
                  key={option.configId}
                  type="button"
                  role="menuitemradio"
                  aria-checked={option.active}
                  disabled={switchingId !== null}
                  onClick={() => void selectModel(option)}
                  className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition ${
                    option.active
                      ? "bg-accent-wash"
                      : "hover:bg-paper disabled:cursor-not-allowed disabled:opacity-60"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                      option.active
                        ? "bg-paper-card text-accent"
                        : "bg-paper-deep text-ink-soft"
                    }`}
                  >
                    {option.providerLabel.slice(0, 1)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">
                      {option.model}
                    </span>
                    <span className="mt-0.5 block truncate text-ui-xs text-ink-mute">
                      {option.providerLabel}
                    </span>
                  </span>
                  {switchingId === option.configId ? (
                    <span className="shrink-0 text-ui-xs text-ink-mute">切换中…</span>
                  ) : option.active ? (
                    <CheckIcon />
                  ) : null}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
