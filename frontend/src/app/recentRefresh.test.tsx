/** 单元测试：会话变更后的列表刷新。 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationListItem } from "../api/types";
import { notifyConversationsChanged, useRecentConversations } from "./recent";

const api = vi.hoisted(() => ({
  listCollections: vi.fn(),
  listRecentConversations: vi.fn(),
}));

vi.mock("../api/collections", () => ({
  listCollections: () => api.listCollections(),
}));
vi.mock("../api/conversations", () => ({
  listRecentConversations: () => api.listRecentConversations(),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function recent(title: string): ConversationListItem[] {
  return [
    {
      id: "conversation-1",
      collection_id: "collection-1",
      collection_name: "资料集",
      title,
      created_at: "2026-11-20T10:00:00Z",
      updated_at: "2026-11-20T10:00:00Z",
    },
  ];
}

let container: HTMLDivElement;
let root: Root;

function Harness() {
  const { items, loading } = useRecentConversations("/");
  return <div>{loading ? "加载中" : items.map((item) => item.title).join(",")}</div>;
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  api.listCollections.mockReset().mockResolvedValue([]);
  api.listRecentConversations.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("useRecentConversations refresh", () => {
  it("在途刷新收到变更通知后，结束时会自动补刷一次", async () => {
    const first = deferred<ConversationListItem[]>();
    const second = deferred<ConversationListItem[]>();
    api.listRecentConversations
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    act(() => root.render(<Harness />));

    act(() => notifyConversationsChanged());
    expect(api.listRecentConversations).toHaveBeenCalledTimes(1);
    await act(async () => {
      first.resolve(recent("旧标题"));
      await first.promise;
    });
    await settle();
    expect(api.listRecentConversations).toHaveBeenCalledTimes(2);

    await act(async () => {
      second.resolve(recent("新标题"));
      await second.promise;
    });
    await settle();
    expect(container.textContent).toBe("新标题");
  });
});
