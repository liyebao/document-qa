/** 索引重建的跨页面通知：资料集页发起后，布局层的提醒组件继续跟踪。 */

export interface ReindexFinishedDetail {
  collectionId: string;
  collectionName: string;
  status: "succeeded" | "failed";
  chunkCount: number | null;
  indexVersion: number;
  error: string | null;
}

export interface ReindexStartedDetail {
  collectionId: string;
  collectionName: string;
}

const STARTED_EVENT = "kb:reindex-started";

export function notifyReindexStarted(detail: ReindexStartedDetail): void {
  window.dispatchEvent(
    new CustomEvent<ReindexStartedDetail>(STARTED_EVENT, { detail }),
  );
}

export function subscribeReindexStarted(
  handler: (detail: ReindexStartedDetail) => void,
): () => void {
  const listener = (event: Event) => {
    handler((event as CustomEvent<ReindexStartedDetail>).detail);
  };
  window.addEventListener(STARTED_EVENT, listener);
  return () => window.removeEventListener(STARTED_EVENT, listener);
}
