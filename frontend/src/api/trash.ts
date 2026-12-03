/** 回收站接口。 */

import { request } from "./client";

export type TrashKind = "collection" | "document" | "conversation";

export interface TrashItem {
  id: string;
  kind: TrashKind;
  name: string;
  detail: string;
  collection_id: string | null;
  collection_name: string | null;
  deleted_at: string;
}

export function listTrash(): Promise<{ items: TrashItem[] }> {
  return request<{ items: TrashItem[] }>("/trash");
}

export function restoreTrashItem(kind: TrashKind, id: string): Promise<void> {
  return request<void>(`/trash/${kind}/${id}/restore`, { method: "POST" });
}

export function purgeTrashItem(kind: TrashKind, id: string): Promise<void> {
  return request<void>(`/trash/${kind}/${id}`, { method: "DELETE" });
}
