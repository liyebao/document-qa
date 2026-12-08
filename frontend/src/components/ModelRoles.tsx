/** 模型角色（检索、回答）配置展示。 */

import { ArrowUpRight } from "lucide-react";
import type { EffectiveModel, ModelProviderSettings } from "../api/types";
import { Select } from "./Select";

interface RoleOption {
  id: string;
  label: string;
}

interface RoleSlotProps {
  label: string;
  eyebrow: string;
  index: string;
  role: "embedding" | "chat";
  effective: EffectiveModel | null;
  options: RoleOption[];
  busy: boolean;
  onRoleChange: (role: "embedding" | "chat", configId: string) => void;
}

/** 一个角色槽位：左检索、右回答，当前绑定的服务商与模型直接由下方选择框呈现。 */
function RoleSlot({
  label,
  eyebrow,
  index,
  role,
  effective,
  options,
  busy,
  onRoleChange,
}: RoleSlotProps) {
  return (
    <article className="glass-card flex flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow text-accent">{eyebrow}</p>
          <h3 className="mt-2 font-display text-lg font-semibold tracking-[-0.02em] text-ink">
            {label}模型
          </h3>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <span className="lab-badge" aria-hidden="true">
            {index}
          </span>
          {effective ? (
            <span className="inline-flex items-center gap-1.5 text-ui-2xs font-medium text-jade">
              <span
                className="h-1.5 w-1.5 rounded-full bg-jade shadow-[0_0_0_3px_rgb(var(--jade)/0.16)]"
                aria-hidden="true"
              />
              已接入
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-ui-2xs font-medium text-ochre">
              <span
                className="h-1.5 w-1.5 rounded-full border border-ochre bg-ochre/25"
                aria-hidden="true"
              />
              待绑定
            </span>
          )}
        </div>
      </div>

      {!effective && (
        <div className="mt-4 rounded-xl border border-dashed border-ochre/45 bg-ochre-wash/70 px-3 py-3">
          <p className="text-ui-sm font-semibold text-ochre">未配置</p>
          <p className="mt-1 text-ui-2xs leading-relaxed text-ink-soft">
            还没有绑定服务商，先在下方完成连接配置，再回到这里选择模型。
          </p>
          <a
            href="#provider-config"
            className="link-quiet mt-2 inline-flex items-center gap-1 text-ui-2xs"
          >
            去绑定
            <ArrowUpRight
              className="h-3 w-3"
              strokeWidth={1.7}
              aria-hidden="true"
            />
          </a>
        </div>
      )}

      {options.length > 0 && (
        <div className="mt-3">
          <Select
            value={effective?.config_id ?? ""}
            onChange={(value) => onRoleChange(role, value)}
            disabled={busy}
            ariaLabel={`更换${label}`}
            placeholder="选择模型"
            options={[
              ...(!effective
                ? [{ value: "", label: "选择模型", description: "从已配置的模型中选择" }]
                : []),
              ...options.map((option) => ({
                value: option.id,
                label: option.label,
                description: "切换后立即用于新的检索或回答",
              })),
            ]}
          />
        </div>
      )}
    </article>
  );
}

interface Props {
  settings: ModelProviderSettings;
  busy: boolean;
  onRoleChange: (role: "embedding" | "chat", configId: string) => void;
}

export function ModelRoles({ settings, busy, onRoleChange }: Props) {
  const providerLabel = (key: string) =>
    settings.providers.find((item) => item.key === key)?.label ?? key;
  const embeddingOptions = settings.configs
    .filter((item) => item.embedding_model)
    .map((item) => ({
      id: item.id,
      label: `${providerLabel(item.provider_key)} · ${item.embedding_model}`,
    }));
  const chatOptions = settings.configs
    .filter((item) => item.chat_model)
    .map((item) => ({
      id: item.id,
      label: `${providerLabel(item.provider_key)} · ${item.chat_model}`,
    }));

  return (
    <section className="mt-6">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-ink">
            当前使用
          </h2>
          <p className="mt-1 text-ui-2xs text-ink-mute">检索和回答可以分别使用不同模型</p>
        </div>
        <span className="lab-badge">
          {settings.effective_rerank
            ? `重排：${settings.effective_rerank.model}`
            : "重排未启用"}
        </span>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <RoleSlot
          label="检索"
          eyebrow="Retrieval pipeline"
          index="01"
          role="embedding"
          effective={settings.effective_embedding}
          options={embeddingOptions}
          busy={busy}
          onRoleChange={onRoleChange}
        />
        <RoleSlot
          label="回答"
          eyebrow="Answer pipeline"
          index="02"
          role="chat"
          effective={settings.effective_chat}
          options={chatOptions}
          busy={busy}
          onRoleChange={onRoleChange}
        />
      </div>

      {(!settings.effective_embedding || !settings.effective_chat) && (
        <p className="mt-3 rounded-xl border border-ochre/30 bg-ochre-wash px-4 py-3 text-ui-sm leading-relaxed text-ochre">
          {!settings.effective_embedding && "缺少检索模型，无法处理文件和提问。"}
          {!settings.effective_chat && "缺少回答模型，无法生成回答。"}
          请在下方配置一个服务商。
        </p>
      )}
    </section>
  );
}
