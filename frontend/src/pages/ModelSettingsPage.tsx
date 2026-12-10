/** 设置页：模型服务商与角色配置。 */

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { errorMessage } from "../api/client";
import {
  deleteProvider,
  fetchProviderSettings,
  setProviderRole,
  testProvider,
} from "../api/settings";
import type { ModelProviderSettings } from "../api/types";
import { ModelRoles } from "../components/ModelRoles";
import { ProviderEditor } from "../components/ProviderEditor";
import { clearProviderDraft } from "../lib/providerDraft";
import { SavedConfigList } from "../components/SavedConfigList";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { showToast } from "../lib/toast";
import { NOTICE_AUTO_CLOSE_MS } from "../lib/notice";

/** 模型设置：只管理检索与回答所用的服务商，不再混入外观和称呼。 */
export function ModelSettingsPage() {
  const [settings, setSettings] = useState<ModelProviderSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 删除服务商配置会清掉加密 Key，属于不可逆操作：Modal 拦截。
  const [deleteAsk, setDeleteAsk] = useState<{
    configId: string;
    providerLabel: string;
  } | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const refresh = useCallback(async () => {
    const data = await fetchProviderSettings();
    setSettings(data);
    return data;
  }, []);

  useEffect(() => {
    async function load() {
      try {
        await refresh();
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [refresh]);

  // 成功提示自动消失；错误必须保留，避免用户还没读完服务商返回的原因就消失。
  useEffect(() => {
    if (!notice) {
      return;
    }
    const timer = window.setTimeout(() => {
      setNotice(null);
    }, NOTICE_AUTO_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function handleRoleChange(role: "embedding" | "chat", configId: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const data = await setProviderRole(configId, role);
      setSettings(data);
      setNotice(
        role === "embedding"
          ? "已切换检索模型；使用旧索引的资料集需要重建索引后才能继续提问。"
          : "已切换回答模型。",
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleTest(configId: string) {
    setTestingId(configId);
    setError(null);
    setNotice(null);
    try {
      const result = await testProvider(configId);
      await refresh();
      if (result.ok) {
        setNotice(result.message);
      } else {
        setError(result.message);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setTestingId(null);
    }
  }

  async function handleDelete(configId: string, providerLabel: string) {
    // 删除配置会一并清掉加密保存的 Key，不可恢复，交给确认弹窗拦截。
    // 上一次操作留下的错误与这次删除无关，先清掉再开弹窗。
    setError(null);
    setDeleteAsk({ configId, providerLabel });
  }

  async function runDelete() {
    if (!deleteAsk) {
      return;
    }
    const { configId, providerLabel } = deleteAsk;
    const providerKey = settings?.configs.find(
      (item) => item.id === configId,
    )?.provider_key;
    setDeletePending(true);
    try {
      await deleteProvider(configId);
      // 配置没了，本地草稿也要跟着清，否则表单会回显已删除的输入。
      if (providerKey) {
        clearProviderDraft(providerKey);
      }
      await refresh();
      setDeleteAsk(null);
      showToast({
        tone: "success",
        message: `已删除 ${providerLabel} 的本地配置`,
        description: "如需继续使用，请在服务商处重新生成 Key 后填写。",
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDeletePending(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl animate-rise">
      <header className="relative overflow-hidden border-b border-ink-line pb-7 pt-2">
        <div
          className="absolute -right-16 -top-24 size-64 rounded-full border border-accent/10 shadow-[0_0_0_48px_rgb(var(--accent)/0.025)]"
          aria-hidden="true"
        />
        <p className="eyebrow text-accent">Model services</p>
        <h1 className="display-title mt-4 text-4xl sm:text-5xl">模型设置</h1>
        <p className="mt-4 max-w-2xl text-ui-sm leading-7 text-ink-soft">
          配置检索和回答模型。资料入库时片段会发送给所选检索服务；提问时问题与检索片段会发送给所选回答服务。
        </p>
      </header>

      {settings && (error || notice) ? (
        // 页面较长，测试结果吸附在顶部，避免用户滚到下方操作后还要往上翻。
        <div className="sticky top-2 z-20 mt-4">
          <div
            role={error ? "alert" : "status"}
            className={`relative overflow-hidden rounded-xl border px-4 py-3 text-ui-sm leading-relaxed shadow-card backdrop-blur-md ${
              error
                ? "border-vermilion/20 bg-vermilion-wash/95 text-vermilion"
                : "border-jade/20 bg-jade-wash/95 text-jade"
            }`}
          >
            {error ?? notice}
            <span
              aria-hidden="true"
              className={`animate-shrink absolute inset-x-0 bottom-0 h-0.5 origin-left motion-reduce:hidden ${
                error ? "bg-vermilion/40" : "bg-jade/40"
              }`}
              style={{ animationDuration: `${NOTICE_AUTO_CLOSE_MS}ms` }}
            />
          </div>
        </div>
      ) : null}

      {loading ? (
        <p className="mt-8 animate-pulse text-ui-sm text-ink-mute">正在读取模型配置…</p>
      ) : !settings ? (
        <p
          role="alert"
          className="mt-8 rounded-xl border border-vermilion/20 bg-vermilion-wash px-4 py-3 text-ui-sm leading-relaxed text-vermilion"
        >
          {error ?? "模型配置读取失败，请刷新重试"}
        </p>
      ) : (
        <>
          <div className="mt-8">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <div className="flex items-baseline gap-3">
                <h2 className="font-display text-xl font-semibold tracking-[-0.02em] text-ink">
                  模型服务
                </h2>
                <span className="eyebrow">Pipeline</span>
              </div>
              <span className="text-ui-2xs text-ink-mute">检索与回答分别取用</span>
            </div>
            <div className="rule mt-3" />
          </div>

          <ModelRoles
            settings={settings}
            busy={busy}
            onRoleChange={(role, configId) => void handleRoleChange(role, configId)}
          />

          <ProviderEditor settings={settings} onChanged={setSettings} />

          <SavedConfigList
            settings={settings}
            testingId={testingId}
            onTest={(id) => void handleTest(id)}
            onDelete={(id, label) => void handleDelete(id, label)}
          />

          <div className="mt-6 flex items-start gap-2 rounded-xl border border-dashed border-ink-line bg-paper-card/60 px-4 py-3">
            <ShieldCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-jade"
              strokeWidth={1.7}
              aria-hidden="true"
            />
            <p className="text-ui-2xs leading-relaxed text-ink-mute">
              资料入库时片段会发送给所选检索服务；提问时问题与检索片段会发送给所选回答服务。
            </p>
          </div>
        </>
      )}

      <ConfirmDialog
        open={deleteAsk !== null}
        title={`删除 ${deleteAsk?.providerLabel ?? ""} 的本地配置？`}
        description="加密保存的 API Key 会一并删除且无法找回；如需继续使用，请在服务商处重新生成 Key 后填写。"
        confirmLabel="删除这份配置"
        pendingLabel="删除中…"
        pending={deletePending}
        error={error}
        onConfirm={() => void runDelete()}
        onClose={() => setDeleteAsk(null)}
      />
    </div>
  );
}
