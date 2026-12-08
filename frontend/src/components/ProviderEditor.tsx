/** 服务商配置编辑表单。 */

import { useEffect, useRef, useState } from "react";
import { errorMessage } from "../api/client";
import {
  fetchProviderModels,
  fetchProviderSettings,
  saveProvider,
  testProvider,
  type SaveProviderPayload,
} from "../api/settings";
import type {
  ModelProviderConfig,
  ModelProviderSettings,
  ProviderInfo,
} from "../api/types";
import { buildModelOptions, countUnlistedModels } from "../lib/modelOptions";
import { NOTICE_AUTO_CLOSE_MS } from "../lib/notice";
import { readProviderDrafts, writeProviderDraft } from "../lib/providerDraft";
import { Select, type SelectOption } from "./Select";

export const CUSTOM_MODEL = "__custom__";

function resolveModel(choice: string, custom: string): string {
  return choice === CUSTOM_MODEL ? custom.trim() : choice;
}

function initialCustom(value: string, options: string[]): string {
  return value && !options.includes(value) ? value : "";
}

function initialChoice(value: string | undefined, options: string[]): string {
  if (!value) {
    return options[0] ?? "";
  }
  return options.includes(value) ? value : CUSTOM_MODEL;
}

function buildForm(settings: ModelProviderSettings, key: string) {
  const provider: ProviderInfo | undefined = settings.providers.find(
    (item) => item.key === key,
  );
  const config: ModelProviderConfig | undefined = settings.configs.find(
    (item) => item.provider_key === key,
  );
  const embeddingOptions = provider?.embedding_models ?? [];
  const chatOptions = provider?.chat_models ?? [];
  const embeddingValue = config?.embedding_model ?? embeddingOptions[0] ?? "";
  const chatValue = config?.chat_model ?? chatOptions[0] ?? "";
  if (provider?.is_custom) {
    return {
      embeddingChoice: embeddingValue ? CUSTOM_MODEL : "",
      embeddingCustom: embeddingValue,
      chatChoice: chatValue ? CUSTOM_MODEL : "",
      chatCustom: chatValue,
      rerankChoice: config?.rerank_model ?? "",
    };
  }
  return {
    embeddingChoice: initialChoice(embeddingValue, embeddingOptions),
    embeddingCustom: initialCustom(embeddingValue, embeddingOptions),
    chatChoice: initialChoice(chatValue, chatOptions),
    chatCustom: initialCustom(chatValue, chatOptions),
    rerankChoice: config?.rerank_model ?? "",
  };
}

/**
 * "测试连接"实际会先落库再测试，因此需要提前让用户知道：
 * 只要填了新 Key 或改了模型选择，按钮文案就应显示"保存并测试"。
 */
function needsSave(
  payload: SaveProviderPayload,
  existing: ModelProviderConfig | undefined,
): boolean {
  return (
    Boolean(payload.api_key) ||
    (payload.embedding_model ?? "") !== (existing?.embedding_model ?? "") ||
    (payload.chat_model ?? "") !== (existing?.chat_model ?? "") ||
    (payload.rerank_model ?? "") !== (existing?.rerank_model ?? "")
  );
}

interface Props {
  settings: ModelProviderSettings;
  onChanged: (settings: ModelProviderSettings) => void;
}

export function ProviderEditor({ settings, onChanged }: Props) {
  const initialKey =
    settings.configs[0]?.provider_key ?? settings.providers[0]?.key ?? "";
  const [providerKey, setProviderKey] = useState(initialKey);
  const initialForm = buildForm(settings, initialKey);
  const initialConfig = settings.configs.find((item) => item.provider_key === initialKey);
  const [customName, setCustomName] = useState(initialConfig?.display_name ?? "");
  const [customBaseUrl, setCustomBaseUrl] = useState(initialConfig?.base_url ?? "");
  const [apiKey, setApiKey] = useState("");
  const [embeddingChoice, setEmbeddingChoice] = useState(initialForm.embeddingChoice);
  const [embeddingCustom, setEmbeddingCustom] = useState(initialForm.embeddingCustom);
  const [chatChoice, setChatChoice] = useState(initialForm.chatChoice);
  const [chatCustom, setChatCustom] = useState(initialForm.chatCustom);
  const [rerankChoice, setRerankChoice] = useState(initialForm.rerankChoice);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // null 表示"没有探测结果"（云端服务商，或本地服务连不上）——此时沿用静态推荐清单。
  const [localModels, setLocalModels] = useState<string[] | null>(null);
  const [localHint, setLocalHint] = useState("");
  // 草稿只保存非机密字段；首次渲染后再开始写，避免把初始值当成草稿覆盖掉。
  const draftReady = useRef(false);

  // 打开页面时恢复上次未保存的输入（不会被当成"新配置"自动提交）。
  useEffect(() => {
    const draft = readProviderDrafts()[initialKey];
    if (draft) {
      setCustomName(draft.customName);
      setCustomBaseUrl(draft.customBaseUrl);
      setEmbeddingChoice(draft.embeddingChoice);
      setEmbeddingCustom(draft.embeddingCustom);
      setChatChoice(draft.chatChoice);
      setChatCustom(draft.chatCustom);
      setRerankChoice(draft.rerankChoice);
    }
    draftReady.current = true;
    // 只在首次挂载时恢复；后续切换服务商由 loadProvider 处理。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!draftReady.current || !providerKey) {
      return;
    }
    const timer = window.setTimeout(() => {
      const baseline = buildForm(settings, providerKey);
      const config = settings.configs.find((item) => item.provider_key === providerKey);
      const untouched =
        customName === (config?.display_name ?? "") &&
        customBaseUrl === (config?.base_url ?? "") &&
        embeddingChoice === baseline.embeddingChoice &&
        embeddingCustom === baseline.embeddingCustom &&
        chatChoice === baseline.chatChoice &&
        chatCustom === baseline.chatCustom &&
        rerankChoice === baseline.rerankChoice;
      // 与已保存的配置一致说明没有未提交的改动，别把服务端值当草稿写回去；
      // 保存成功后 settings 刷新，这里也会顺手把旧草稿清掉。
      writeProviderDraft(
        providerKey,
        untouched
          ? null
          : {
              customName,
              customBaseUrl,
              embeddingChoice,
              embeddingCustom,
              chatChoice,
              chatCustom,
              rerankChoice,
            },
      );
    }, 400);
    return () => window.clearTimeout(timer);
  }, [
    settings,
    providerKey,
    customName,
    customBaseUrl,
    embeddingChoice,
    embeddingCustom,
    chatChoice,
    chatCustom,
    rerankChoice,
  ]);

  // 保存/测试结果自动消失，避免长期占住表单下方。
  useEffect(() => {
    if (!notice && !error) {
      return;
    }
    const timer = window.setTimeout(() => {
      setNotice(null);
      setError(null);
    }, NOTICE_AUTO_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [notice, error]);

  const provider = settings.providers.find((item) => item.key === providerKey);
  const existing = settings.configs.find((item) => item.provider_key === providerKey);
  // 自定义服务商的地址和模型由用户填写，不做本地模型探测。
  const needsLocalProbe = Boolean(
    provider && !provider.requires_api_key && !provider.is_custom,
  );

  useEffect(() => {
    if (!needsLocalProbe) {
      setLocalModels(null);
      setLocalHint("");
      return;
    }
    let cancelled = false;
    fetchProviderModels(providerKey)
      .then((result) => {
        if (cancelled) {
          return;
        }
        // 连不上本地服务时保持 null，不要显示成"一个模型都没有"。
        setLocalModels(result.reachable ? result.installed : null);
        setLocalHint(result.reachable ? "" : result.message);
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        setLocalModels(null);
        setLocalHint("无法读取本地模型列表，已回退到推荐清单");
      });
    return () => {
      cancelled = true;
    };
  }, [providerKey, needsLocalProbe]);

  const embeddingOptions = buildModelOptions(
    provider?.embedding_models ?? [],
    localModels,
  );
  const chatOptions = buildModelOptions(provider?.chat_models ?? [], localModels);
  const unlisted = countUnlistedModels(localModels, [
    provider?.embedding_models ?? [],
    provider?.chat_models ?? [],
  ]);

  function loadProvider(key: string) {
    const form = buildForm(settings, key);
    const config = settings.configs.find((item) => item.provider_key === key);
    setProviderKey(key);
    setEmbeddingChoice(form.embeddingChoice);
    setEmbeddingCustom(form.embeddingCustom);
    setChatChoice(form.chatChoice);
    setChatCustom(form.chatCustom);
    setRerankChoice(form.rerankChoice);
    setCustomName(config?.display_name ?? "");
    setCustomBaseUrl(config?.base_url ?? "");
    setApiKey("");
    setNotice(null);
    setError(null);
    // 切回某个服务商时，优先显示它上次未保存的草稿。
    const draft = readProviderDrafts()[key];
    if (draft) {
      setCustomName(draft.customName);
      setCustomBaseUrl(draft.customBaseUrl);
      setEmbeddingChoice(draft.embeddingChoice);
      setEmbeddingCustom(draft.embeddingCustom);
      setChatChoice(draft.chatChoice);
      setChatCustom(draft.chatCustom);
      setRerankChoice(draft.rerankChoice);
    }
  }

  function buildPayload(): SaveProviderPayload {
    const isCustom = Boolean(provider?.is_custom);
    const embeddingModel = isCustom
      ? embeddingCustom.trim()
      : provider?.embedding_models.length
        ? resolveModel(embeddingChoice, embeddingCustom)
        : "";
    const chatModel = isCustom ? chatCustom.trim() : resolveModel(chatChoice, chatCustom);
    return {
      provider_key: providerKey,
      ...(isCustom
        ? {
            display_name: customName.trim() || "自定义服务商",
            base_url: customBaseUrl.trim(),
          }
        : {}),
      ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
      ...(embeddingModel ? { embedding_model: embeddingModel } : {}),
      ...(chatModel ? { chat_model: chatModel } : {}),
      ...(rerankChoice
        ? { rerank_model: rerankChoice }
        : existing?.rerank_model
          ? { rerank_model: "" }
          : {}),
    };
  }

  async function handleSave() {
    if (!provider) {
      setError("请选择服务商");
      return;
    }
    const isCustom = Boolean(provider.is_custom);
    if (isCustom) {
      if (!customBaseUrl.trim()) {
        setError("请输入自定义服务商的 Base URL");
        return;
      }
      if (!chatCustom.trim()) {
        setError("请输入回答模型名");
        return;
      }
    }
    if (!isCustom && !existing && provider.requires_api_key && !apiKey.trim()) {
      setError("首次配置需要填写 API Key");
      return;
    }
    if (
      !isCustom &&
      provider.embedding_models.length > 0 &&
      embeddingChoice === CUSTOM_MODEL
    ) {
      if (!embeddingCustom.trim()) {
        setError("请输入自定义检索模型名");
        return;
      }
    }
    if (!isCustom && chatChoice === CUSTOM_MODEL && !chatCustom.trim()) {
      setError("请输入自定义回答模型名");
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await saveProvider(buildPayload());
      setApiKey("");
      // 已落库，清掉本地草稿，避免下次打开又看到旧输入。
      writeProviderDraft(providerKey, null);
      onChanged(await fetchProviderSettings());
      setNotice(
        existing ? "配置已更新，当前使用的模型没有改变" : "配置已保存，可以开始提问",
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleTest() {
    if (!provider) {
      return;
    }
    setTesting(true);
    setError(null);
    setNotice(null);
    const payload = buildPayload();
    // 下拉改了但没点保存时，测试的应是当前选择而不是数据库里的旧模型。
    const pendingSave = needsSave(payload, existing);
    let savedNow = false;
    try {
      let configId = existing?.id;
      if (!configId || pendingSave) {
        const saved = await saveProvider(payload);
        configId = saved.id;
        savedNow = true;
        writeProviderDraft(providerKey, null);
        onChanged(await fetchProviderSettings());
      }

      const result = await testProvider(configId as string);
      onChanged(await fetchProviderSettings());
      if (result.ok) {
        setNotice(
          savedNow ? `已按当前选择保存并测试通过。${result.message}` : result.message,
        );
      } else {
        // 测试可能失败，但配置已经在上面写库了，必须说清楚。
        setError(
          savedNow ? `配置已保存，但连接测试未通过：${result.message}` : result.message,
        );
      }
    } catch (err) {
      const detail = errorMessage(err);
      setError(savedNow ? `配置已保存，但测试请求失败：${detail}` : detail);
    } finally {
      setTesting(false);
    }
  }

  const embeddingModel = provider?.embedding_models.length
    ? resolveModel(embeddingChoice, embeddingCustom)
    : "";
  const chatModel = resolveModel(chatChoice, chatCustom);
  const modelSummary = [
    embeddingModel ? `检索 ${embeddingModel}` : null,
    chatModel ? `回答 ${chatModel}` : null,
    rerankChoice ? `重排 ${rerankChoice}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  // 按钮上提前暴露"会写库"，不用点下去才知道配置被改了。
  const pendingSave = needsSave(buildPayload(), existing);

  return (
    <section id="provider-config" className="surface mt-6 scroll-mt-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink-line px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <p className="eyebrow text-accent">Connection</p>
          <h2 className="mt-2 font-display text-lg font-semibold tracking-[-0.02em] text-ink">
            连接配置
          </h2>
        </div>
        <span className="lab-badge">{settings.configs.length} 个配置</span>
      </div>

      <div className="space-y-6 px-5 py-5 sm:px-6">
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="eyebrow">Provider &amp; credential</p>
            <span className="text-ui-2xs text-ink-mute">
              密钥仅保存在本机后端，界面只显示掩码
            </span>
          </div>
          <div className="rule mt-2" />
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="provider" className="text-sm font-medium text-ink-soft">
                服务商
              </label>
              <Select
                id="provider"
                value={providerKey}
                onChange={loadProvider}
                ariaLabel="服务商"
                options={settings.providers.map((item) => {
                  const configured = settings.configs.some(
                    (config) => config.provider_key === item.key,
                  );
                  return {
                    value: item.key,
                    label: item.label,
                    description: configured
                      ? "已配置，可继续修改"
                      : item.is_custom
                        ? "OpenAI 兼容，可留空 Key"
                        : item.requires_api_key
                          ? "需要 API Key"
                          : "本地服务，无需 Key",
                    badge: configured
                      ? "已配置"
                      : item.is_custom
                        ? "自定义"
                        : item.requires_api_key
                          ? undefined
                          : "免 Key",
                    badgeTone: configured ? "success" : "muted",
                  };
                })}
              />
            </div>

            <div>
              <label htmlFor="api-key" className="text-sm font-medium text-ink-soft">
                API Key
              </label>
              <input
                id="api-key"
                type="password"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={
                  existing
                    ? `已保存 ${existing.key_masked}，留空表示不修改`
                    : provider?.is_custom
                      ? "可留空；本地兼容服务通常不需要"
                      : provider?.requires_api_key === false
                        ? "本地服务可留空"
                        : "粘贴服务商提供的 API Key"
                }
                className="field mt-2"
              />
            </div>
          </div>
        </div>

        {provider?.is_custom && (
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="eyebrow">Custom endpoint</p>
              <span className="text-ui-2xs text-ink-mute">兼容 OpenAI 的 /v1 接口</span>
            </div>
            <div className="rule mt-2" />
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="custom-provider-name"
                  className="text-sm font-medium text-ink-soft"
                >
                  服务商名称
                </label>
                <input
                  id="custom-provider-name"
                  value={customName}
                  onChange={(event) => setCustomName(event.target.value)}
                  placeholder="自定义服务商"
                  className="field mt-2"
                />
              </div>
              <div>
                <label
                  htmlFor="custom-provider-url"
                  className="text-sm font-medium text-ink-soft"
                >
                  Base URL
                </label>
                <input
                  id="custom-provider-url"
                  value={customBaseUrl}
                  onChange={(event) => setCustomBaseUrl(event.target.value)}
                  placeholder="https://example.com/v1"
                  className="field mt-2 font-mono text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="custom-chat-model"
                  className="text-sm font-medium text-ink-soft"
                >
                  回答模型
                </label>
                <input
                  id="custom-chat-model"
                  value={chatCustom}
                  onChange={(event) => setChatCustom(event.target.value)}
                  placeholder="服务商提供的模型名"
                  className="field mt-2 font-mono text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="custom-embedding-model"
                  className="text-sm font-medium text-ink-soft"
                >
                  检索模型（可选）
                </label>
                <input
                  id="custom-embedding-model"
                  value={embeddingCustom}
                  onChange={(event) => setEmbeddingCustom(event.target.value)}
                  placeholder="不填则只用于回答"
                  className="field mt-2 font-mono text-xs"
                />
              </div>
            </div>
            <p className="mt-3 text-ui-2xs leading-relaxed text-ink-mute">
              需要兼容 OpenAI 的{" "}
              <code className="rounded bg-paper-deep px-1 py-0.5 font-mono text-ink-soft">
                /chat/completions
              </code>
              ；若填写检索模型，还会调用{" "}
              <code className="rounded bg-paper-deep px-1 py-0.5 font-mono text-ink-soft">
                /embeddings
              </code>
              。
            </p>
          </div>
        )}

        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="eyebrow">Models</p>
            {!provider?.is_custom && (
              <button
                type="button"
                onClick={() => setAdvancedOpen((current) => !current)}
                className="text-sm font-semibold text-accent underline decoration-accent/40 underline-offset-4 transition hover:text-accent-dark"
              >
                {advancedOpen ? "收起模型设置" : "更改模型"}
              </button>
            )}
          </div>
          <div className="rule mt-2" />
          <div className="mt-4 rounded-xl border border-ink-line/70 bg-paper-sunken/60 px-3 py-3">
            <p className="text-ui-2xs leading-relaxed text-ink-soft">
              保存后使用
              {modelSummary ? `：${modelSummary}` : "服务商推荐的默认模型"}
            </p>
          </div>
        </div>

        {advancedOpen && !provider?.is_custom && (
          <div className="space-y-4 rounded-xl border border-ink-line/80 bg-paper-sunken/50 p-4 sm:p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              {provider && provider.embedding_models.length > 0 ? (
                <div>
                  <label
                    htmlFor="embedding-model"
                    className="text-sm font-medium text-ink-soft"
                  >
                    检索模型
                  </label>
                  <Select
                    id="embedding-model"
                    value={embeddingChoice}
                    onChange={setEmbeddingChoice}
                    ariaLabel="检索模型"
                    options={[
                      ...embeddingOptions.map(
                        (item): SelectOption => ({
                          value: item.value,
                          label: item.value,
                          description: item.installed
                            ? "本地已安装，可直接使用"
                            : localModels
                              ? "尚未下载，需先执行 ollama pull"
                              : item.recommended
                                ? "服务商推荐模型"
                                : "可用于文档向量化",
                          badge: item.installed
                            ? "已安装"
                            : localModels
                              ? "未下载"
                              : item.recommended
                                ? "推荐"
                                : undefined,
                          badgeTone: item.installed
                            ? "success"
                            : item.recommended
                              ? "accent"
                              : "muted",
                        }),
                      ),
                      {
                        value: CUSTOM_MODEL,
                        label: "自定义模型…",
                        description: "手动输入其他模型名称",
                      },
                    ]}
                  />
                  {embeddingChoice === CUSTOM_MODEL && (
                    <input
                      value={embeddingCustom}
                      onChange={(event) => setEmbeddingCustom(event.target.value)}
                      placeholder="输入服务商支持的检索模型名"
                      className="field mt-2"
                    />
                  )}
                </div>
              ) : (
                <p className="text-ui-2xs leading-relaxed text-ink-mute">
                  该服务商不提供检索模型，只能用于回答；检索需要另配一个支持 Embedding
                  的服务商。
                </p>
              )}

              <div>
                <label htmlFor="chat-model" className="text-sm font-medium text-ink-soft">
                  回答模型
                </label>
                <Select
                  id="chat-model"
                  value={chatChoice}
                  onChange={setChatChoice}
                  ariaLabel="回答模型"
                  options={[
                    ...chatOptions.map(
                      (item): SelectOption => ({
                        value: item.value,
                        label: item.value,
                        description: item.installed
                          ? "本地已安装，可直接使用"
                          : localModels
                            ? "尚未下载，需先执行 ollama pull"
                            : item.recommended
                              ? "服务商推荐模型"
                              : "可用于生成最终回答",
                        badge: item.installed
                          ? "已安装"
                          : localModels
                            ? "未下载"
                            : item.recommended
                              ? "推荐"
                              : undefined,
                        badgeTone: item.installed
                          ? "success"
                          : item.recommended
                            ? "accent"
                            : "muted",
                      }),
                    ),
                    {
                      value: CUSTOM_MODEL,
                      label: "自定义模型…",
                      description: "手动输入其他模型名称",
                    },
                  ]}
                />
                {chatChoice === CUSTOM_MODEL && (
                  <input
                    value={chatCustom}
                    onChange={(event) => setChatCustom(event.target.value)}
                    placeholder="输入服务商支持的回答模型名"
                    className="field mt-2"
                  />
                )}
              </div>
            </div>

            {needsLocalProbe && (
              <p
                className={`text-ui-2xs leading-relaxed ${
                  localModels ? "text-ink-mute" : "text-ochre"
                }`}
              >
                {localModels
                  ? localModels.length > 0
                    ? `已检测到本地 ${localModels.length} 个模型；标「本地已安装」的可直接使用，「未下载」的需先 ollama pull。${unlisted > 0 ? `另有 ${unlisted} 个不在推荐列表，可手动输入模型名使用。` : ""}`
                    : "本地 Ollama 还没下载任何模型，请先执行 ollama pull bge-m3"
                  : localHint || "正在检测本地模型…"}
              </p>
            )}

            {provider && provider.rerank_models.length > 0 && (
              <div>
                <label
                  htmlFor="rerank-model"
                  className="text-sm font-medium text-ink-soft"
                >
                  重排模型（可选）
                </label>
                <Select
                  id="rerank-model"
                  value={rerankChoice}
                  onChange={setRerankChoice}
                  ariaLabel="重排模型"
                  options={[
                    {
                      value: "",
                      label: "不启用重排",
                      description: "使用默认混合检索排序",
                    },
                    ...provider.rerank_models.map((model) => ({
                      value: model,
                      label: model,
                      description: "对前 15 条候选重新排序",
                    })),
                  ]}
                />
                <p className="mt-1 text-ui-2xs leading-relaxed text-ink-mute">
                  启用后对前 15 条候选重新排序；调用失败会自动回退，不影响问答。
                </p>
              </div>
            )}
          </div>
        )}

        {notice && (
          <p
            role="status"
            className="rounded-xl border border-jade/20 bg-jade-wash px-4 py-3 text-sm text-jade"
          >
            {notice}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-xl border border-vermilion/20 bg-vermilion-wash px-4 py-3 text-sm text-vermilion"
          >
            {error}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-ink-line bg-paper-sunken/40 px-5 py-4 sm:px-6">
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={busy}
          className="btn-accent"
        >
          {busy ? "保存中…" : existing ? "保存修改" : "保存配置"}
        </button>
        {existing && (
          <button
            type="button"
            onClick={() => void handleTest()}
            disabled={testing}
            className="btn-ghost min-h-10 text-sm disabled:opacity-50"
          >
            {testing ? "测试中…" : pendingSave ? "保存并测试" : "测试连接"}
          </button>
        )}
        <span className="ml-auto text-xs text-ink-mute">
          测试与提问会消耗你的服务商额度
        </span>
      </div>
    </section>
  );
}
