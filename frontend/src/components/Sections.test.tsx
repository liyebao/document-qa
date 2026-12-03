/** 单元测试：资料集详情页的分区渲染。 */

import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type {
  CollectionSummary,
  DocumentItem,
  ModelProviderSettings,
} from "../api/types";
import { CollectionHeader } from "./CollectionHeader";
import { DocumentSection } from "./DocumentSection";
import { ModelRoles } from "./ModelRoles";
import { ProviderEditor } from "./ProviderEditor";
import { SavedConfigList } from "./SavedConfigList";

const COLLECTION: CollectionSummary = {
  id: "collection-1",
  name: "毕业设计调研",
  embedding_provider: "openai",
  embedding_model: "text-embedding-3-small",
  embedding_dimension: 1536,
  index_version: 2,
  reindex_status: "idle",
  reindex_started_at: null,
  reindex_finished_at: null,
  reindex_error: null,
  reindex_chunk_count: null,
  reindex_progress: 0,
  reindex_progress_stage: null,
  created_at: "2026-11-12T10:00:00Z",
  document_count: 2,
};

const DOCUMENT: DocumentItem = {
  id: "document-1",
  collection_id: "collection-1",
  filename: "项目风险报告.pdf",
  format: "pdf",
  checksum: "abc",
  version: 1,
  status: "ready",
  progress: 100,
  progress_stage: "已完成",
  reindex_status: null,
  reindex_progress: 0,
  reindex_progress_stage: null,
  reindex_error: null,
  failure_reason: null,
  source_type: "upload",
  source_url: null,
  fetched_at: null,
  is_enabled: true,
  is_current: true,
  created_at: "2026-11-12T10:00:00Z",
};

const SETTINGS: ModelProviderSettings = {
  providers: [
    {
      key: "openai",
      label: "OpenAI",
      embedding_models: ["text-embedding-3-small"],
      chat_models: ["gpt-4o-mini"],
      rerank_models: ["BAAI/bge-reranker-v2-m3"],
      requires_api_key: true,
    },
  ],
  configs: [
    {
      id: "config-1",
      provider_key: "openai",
      embedding_model: "text-embedding-3-small",
      chat_model: "gpt-4o-mini",
      rerank_model: "",
      status: "ok",
      key_masked: "sk-****abcd",
      last_tested_at: "2026-11-12T10:00:00Z",
      updated_at: "2026-11-12T10:00:00Z",
      is_embedding_default: true,
      is_chat_default: true,
    },
  ],
  preferred_embedding_provider: "openai",
  preferred_chat_provider: "openai",
  effective_embedding: {
    config_id: "config-1",
    provider_key: "openai",
    provider_label: "OpenAI",
    model: "text-embedding-3-small",
  },
  effective_chat: {
    config_id: "config-1",
    provider_key: "openai",
    provider_label: "OpenAI",
    model: "gpt-4o-mini",
  },
  effective_rerank: null,
};

const noop = () => undefined;
const noopAsync = async () => undefined;

describe("page sections", () => {
  it("renders collection header with index version", () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      act(() =>
        root.render(
          <MemoryRouter>
            <CollectionHeader
              collection={COLLECTION}
              documentCount={2}
              reindexing={false}
              onReindex={noop}
              onRename={noop}
            />
          </MemoryRouter>,
        ),
      );

      expect(container.textContent).toContain("返回资料集列表");
      expect(container.textContent).toContain("毕业设计调研");
      expect(container.textContent).toContain("索引 v2");
      expect(container.textContent).toContain("重建索引");
    } finally {
      act(() => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  });

  it("renders file list and upload control", () => {
    const html = renderToStaticMarkup(
      <DocumentSection
        documents={[DOCUMENT]}
        uploading={false}
        importing={false}
        reindexing={false}
        selectedIds={[]}
        onToggleSelect={noop}
        onToggleAll={noop}
        onClearSelection={noop}
        onReindexSelected={noop}
        onReindexOne={noop}
        onUpload={noop}
        onCreateText={noopAsync}
        onImportUrl={noopAsync}
        onReplace={noop}
        onToggle={noop}
        onRetry={noop}
        onDelete={noop}
      />,
    );

    expect(html).toContain("项目风险报告.pdf");
    expect(html).toContain("添加文件");
    expect(html).toContain("粘贴文本");
    expect(html).toContain("导入链接");
  });

  it("shows queued files as processing while reindexing", () => {
    const html = renderToStaticMarkup(
      <DocumentSection
        documents={[{ ...DOCUMENT, reindex_status: "queued" }]}
        uploading={false}
        importing={false}
        reindexing
        selectedIds={[]}
        onToggleSelect={noop}
        onToggleAll={noop}
        onClearSelection={noop}
        onReindexSelected={noop}
        onReindexOne={noop}
        onUpload={noop}
        onCreateText={noopAsync}
        onImportUrl={noopAsync}
        onReplace={noop}
        onToggle={noop}
        onRetry={noop}
        onDelete={noop}
      />,
    );

    expect(html).toContain("处理中");
    expect(html).not.toContain("可检索");
  });

  it("keeps files that are not part of the reindex out of the processing state", () => {
    const html = renderToStaticMarkup(
      <DocumentSection
        documents={[{ ...DOCUMENT, reindex_status: null }]}
        uploading={false}
        importing={false}
        reindexing
        selectedIds={[]}
        onToggleSelect={noop}
        onToggleAll={noop}
        onClearSelection={noop}
        onReindexSelected={noop}
        onReindexOne={noop}
        onUpload={noop}
        onCreateText={noopAsync}
        onImportUrl={noopAsync}
        onReplace={noop}
        onToggle={noop}
        onRetry={noop}
        onDelete={noop}
      />,
    );

    expect(html).toContain("可检索");
    expect(html).not.toContain("处理中");
  });

  it("renders provider editor and saved configuration", () => {
    const editor = renderToStaticMarkup(
      <ProviderEditor settings={SETTINGS} onChanged={noop} />,
    );
    const saved = renderToStaticMarkup(
      <SavedConfigList
        settings={SETTINGS}
        testingId={null}
        onTest={noop}
        onDelete={noop}
      />,
    );

    expect(editor).toContain("保存修改");
    expect(editor).toContain("更改模型");
    expect(editor).toContain("OpenAI");
    expect(saved).toContain("sk-****abcd");
    expect(saved).toContain("连接正常");
  });

  it("renders effective retrieval and chat models", () => {
    const html = renderToStaticMarkup(
      <ModelRoles settings={SETTINGS} busy={false} onRoleChange={noop} />,
    );

    expect(html).toContain("检索");
    expect(html).toContain("回答");
    expect(html).toContain("text-embedding-3-small");
    expect(html).toContain("gpt-4o-mini");
    expect(html).toContain("重排未启用");
  });
});
