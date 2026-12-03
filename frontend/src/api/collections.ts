/** 资料集与会话的接口封装。 */

import { request } from "./client";
import type {
  CollectionOut,
  CollectionSummary,
  ConversationSummary,
} from "./types";

export function listCollections(): Promise<CollectionSummary[]> {
  return request<CollectionSummary[]>("/collections");
}

export function createCollection(name: string): Promise<CollectionOut> {
  return request<CollectionOut>("/collections", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

export function getCollection(id: string): Promise<CollectionOut> {
  return request<CollectionOut>(`/collections/${id}`);
}

export function renameCollection(id: string, name: string): Promise<CollectionOut> {
  return request<CollectionOut>(`/collections/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ name }),
  });
}

export function deleteCollection(id: string): Promise<void> {
  return request<void>(`/collections/${id}`, { method: "DELETE" });
}

export function reindexCollection(
  id: string,
  providerKey?: string,
  documentIds?: string[],
): Promise<CollectionOut> {
  // 后端只做校验与状态标记，立即返回 202；实际重建在后台继续。
  return request<CollectionOut>(`/collections/${id}/reindex`, {
    method: "POST",
    body: JSON.stringify({
      provider_key: providerKey ?? null,
      document_ids: documentIds?.length ? documentIds : null,
    }),
  });
}

/** 请求停止正在跑的重建；worker 在当前文件结束后收尾。 */
export function cancelReindex(id: string): Promise<CollectionOut> {
  return request<CollectionOut>(`/collections/${id}/reindex/cancel`, {
    method: "POST",
  });
}

export function listConversations(collectionId: string): Promise<ConversationSummary[]> {
  return request<ConversationSummary[]>(`/collections/${collectionId}/conversations`);
}

export function createConversation(
  collectionId: string,
  title?: string,
): Promise<ConversationSummary> {
  return request<ConversationSummary>(`/collections/${collectionId}/conversations`, {
    method: "POST",
    body: JSON.stringify({ title: title ?? null }),
  });
}
