/**
 * 服务商配置表单的本地草稿。
 *
 * 只保存服务商名称、地址与模型选择；API Key 属于机密，永远不写进浏览器存储
 * （见项目安全规则）。
 */

export const PROVIDER_DRAFT_KEY = "kb:draft:provider-config";

export interface ProviderDraft {
  customName: string;
  customBaseUrl: string;
  embeddingChoice: string;
  embeddingCustom: string;
  chatChoice: string;
  chatCustom: string;
  rerankChoice: string;
}

export type ProviderDraftMap = Record<string, ProviderDraft>;

export function readProviderDrafts(): ProviderDraftMap {
  try {
    const raw = window.localStorage.getItem(PROVIDER_DRAFT_KEY);
    return raw ? (JSON.parse(raw) as ProviderDraftMap) : {};
  } catch {
    return {};
  }
}

export function writeProviderDraft(key: string, draft: ProviderDraft | null): void {
  try {
    const all = readProviderDrafts();
    if (draft) {
      all[key] = draft;
    } else {
      delete all[key];
    }
    if (Object.keys(all).length === 0) {
      window.localStorage.removeItem(PROVIDER_DRAFT_KEY);
    } else {
      window.localStorage.setItem(PROVIDER_DRAFT_KEY, JSON.stringify(all));
    }
  } catch {
    // 存不下草稿只影响"关掉页面后恢复上次输入"，不影响保存配置。
  }
}

/** 配置被删除时连同它的本地草稿一起清掉，避免表单回显已经删掉的输入。 */
export function clearProviderDraft(providerKey: string): void {
  writeProviderDraft(providerKey, null);
}
