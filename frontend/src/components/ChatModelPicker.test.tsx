/** 单元测试：对话模型选择。 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ModelProviderConfig,
  ModelProviderSettings,
  ProviderInfo,
} from "../api/types";
import { ChatModelPicker } from "./ChatModelPicker";

const api = vi.hoisted(() => ({
  fetchProviderSettings: vi.fn(),
  setProviderRole: vi.fn(),
}));

vi.mock("../api/settings", () => ({
  fetchProviderSettings: api.fetchProviderSettings,
  setProviderRole: api.setProviderRole,
}));

const providers: ProviderInfo[] = [
  {
    key: "cloud",
    label: "云端服务",
    embedding_models: [],
    chat_models: ["fast-chat", "deep-chat"],
    rerank_models: [],
    requires_api_key: true,
  },
];

function config(id: string, model: string, isDefault: boolean): ModelProviderConfig {
  return {
    id,
    provider_key: "cloud",
    embedding_model: "",
    chat_model: model,
    rerank_model: "",
    status: "ok",
    key_masked: "sk-***",
    last_tested_at: null,
    updated_at: "2026-12-01T08:00:00Z",
    is_embedding_default: false,
    is_chat_default: isDefault,
  };
}

function settings(effectiveChatId: string): ModelProviderSettings {
  const active = effectiveChatId === "config-fast" ? "fast-chat" : "deep-chat";
  return {
    providers,
    configs: [
      config("config-fast", "fast-chat", active === "fast-chat"),
      config("config-deep", "deep-chat", active === "deep-chat"),
    ],
    preferred_embedding_provider: null,
    preferred_chat_provider: "cloud",
    effective_embedding: null,
    effective_chat: {
      config_id: effectiveChatId,
      provider_key: "cloud",
      provider_label: "云端服务",
      model: active,
    },
    effective_rerank: null,
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  api.fetchProviderSettings.mockReset();
  api.setProviderRole.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

async function renderPicker() {
  await act(async () => {
    root.render(
      <MemoryRouter>
        <ChatModelPicker />
      </MemoryRouter>,
    );
  });
  await settle();
}

describe("ChatModelPicker", () => {
  it("shows the current model and switches the chat role", async () => {
    api.fetchProviderSettings.mockResolvedValue(settings("config-fast"));
    api.setProviderRole.mockResolvedValue(settings("config-deep"));
    await renderPicker();

    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="menu"]',
    );
    expect(trigger?.getAttribute("aria-label")).toBe("回答模型：fast-chat");

    act(() => trigger?.click());
    const options = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
    );
    expect(options).toHaveLength(2);
    expect(options[0]?.getAttribute("aria-checked")).toBe("true");

    await act(async () => {
      options[1]?.click();
      await Promise.resolve();
    });
    await settle();

    expect(api.setProviderRole).toHaveBeenCalledWith("config-deep", "chat");
    expect(trigger?.getAttribute("aria-label")).toBe("回答模型：deep-chat");
    expect(container.querySelector('[role="menu"]')).toBeNull();
  });

  it("closes with Escape and returns focus to the trigger", async () => {
    api.fetchProviderSettings.mockResolvedValue(settings("config-fast"));
    await renderPicker();

    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="menu"]',
    );
    act(() => trigger?.click());
    expect(container.querySelector('[role="menu"]')).not.toBeNull();

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });

    expect(container.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
