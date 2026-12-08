/** 粘贴文本与导入链接的入库入口。 */

import { FormEvent, useState } from "react";
import { Link as LinkIcon, Type, X } from "lucide-react";

interface Props {
  busy: boolean;
  onCreateText: (title: string, content: string) => Promise<void>;
  onImportUrl: (url: string) => Promise<void>;
}

type Mode = "text" | "url";

export function SourceImport({ busy, onCreateText, onImportUrl }: Props) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [url, setUrl] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      if (mode === "text") {
        await onCreateText(title.trim(), content.trim());
        setTitle("");
        setContent("");
      } else if (mode === "url") {
        await onImportUrl(url.trim());
        setUrl("");
      }
    } catch {
      // 错误信息由父组件展示，保留输入便于直接重试。
    }
  }

  function toggle(next: Mode) {
    setMode((current) => (current === next ? null : next));
  }

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-ink-mute">还可以添加</span>
        <div className="inline-flex items-center gap-1 rounded-xl border border-ink-line/70 bg-paper-sunken/70 p-1">
          <button
            type="button"
            onClick={() => toggle("text")}
            aria-pressed={mode === "text"}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition duration-200 ease-out ${
              mode === "text"
                ? "bg-paper-card text-accent shadow-sm ring-1 ring-inset ring-accent/20"
                : "text-ink-mute hover:bg-paper-card/60 hover:text-ink"
            }`}
          >
            <Type strokeWidth={1.7} aria-hidden="true" className="h-3 w-3" />
            粘贴文本
          </button>
          <button
            type="button"
            onClick={() => toggle("url")}
            aria-pressed={mode === "url"}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition duration-200 ease-out ${
              mode === "url"
                ? "bg-paper-card text-accent shadow-sm ring-1 ring-inset ring-accent/20"
                : "text-ink-mute hover:bg-paper-card/60 hover:text-ink"
            }`}
          >
            <LinkIcon strokeWidth={1.7} aria-hidden="true" className="h-3 w-3" />
            导入链接
          </button>
        </div>
      </div>

      {mode && (
        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="mt-3 space-y-3 rounded-xl border border-ink-line/70 bg-paper-card/70 p-4 shadow-card backdrop-blur-md"
        >
          {mode === "text" ? (
            <>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="标题，例如：项目会议纪要"
                maxLength={200}
                required
                className="field"
              />
              <textarea
                value={content}
                onChange={(event) => setContent(event.target.value)}
                placeholder="粘贴需要入库的文本，空行分段"
                rows={5}
                maxLength={200000}
                required
                className="field resize-y leading-6"
              />
            </>
          ) : (
            <input
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://example.com/article"
              maxLength={2048}
              required
              className="field"
            />
          )}

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={busy}
              className="btn-primary min-h-10 gap-1.5 px-3 text-xs"
            >
              {busy ? "处理中…" : mode === "text" ? "文本入库" : "抓取并入库"}
            </button>
            <button
              type="button"
              onClick={() => setMode(null)}
              className="row-action gap-1.5"
            >
              <X strokeWidth={1.7} aria-hidden="true" className="h-3 w-3" />
              取消
            </button>
          </div>

          {mode === "url" && (
            <p className="text-xs leading-5 text-ink-mute">
              仅抓取公开网页正文，内网地址和需要登录的页面会被拒绝。
            </p>
          )}
        </form>
      )}
    </div>
  );
}
