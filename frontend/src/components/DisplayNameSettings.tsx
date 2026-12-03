/** 显示名设置表单。 */

import { type FormEvent, useEffect, useState } from "react";
import { errorMessage } from "../api/client";
import { fetchUserPreferences, saveUserPreferences } from "../api/settings";

export function DisplayNameSettings() {
  const [displayName, setDisplayName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const preferences = await fetchUserPreferences();
        setDisplayName(preferences.display_name ?? "");
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextName = displayName.trim();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const preferences = await saveUserPreferences(nextName || null);
      setDisplayName(preferences.display_name ?? "");
      setNotice(nextName ? `已保存，以后会称呼你为「${nextName}」。` : "已清除称呼。");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="surface mt-4 p-5 sm:p-6" aria-labelledby="display-name-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="display-name-heading" className="text-base font-semibold text-ink sm:text-lg">
            称呼
          </h2>
          <p className="mt-1 max-w-xl text-sm leading-6 text-ink-soft">
            长期记住你希望被怎么称呼，并在所有资料库的对话中使用。也可以直接在聊天中说“叫我……”修改。
          </p>
        </div>
      </div>

      <form className="mt-5" onSubmit={handleSubmit}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor="display-name" className="text-sm font-medium text-ink">
              你的称呼
            </label>
            <input
              id="display-name"
              name="display-name"
              type="text"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              maxLength={20}
              autoComplete="off"
              placeholder="例如：示例称呼"
              disabled={loading || saving}
              aria-describedby="display-name-hint"
              className="field mt-2"
            />
          </div>
          <button type="submit" disabled={loading || saving} className="btn-accent shrink-0 disabled:opacity-50">
            {saving ? "保存中…" : "保存称呼"}
          </button>
        </div>
        <p id="display-name-hint" className="mt-2 text-xs leading-5 text-ink-mute">
          最多 20 个字符；留空并保存可清除。
        </p>
      </form>

      {error ? (
        <p role="alert" className="mt-4 rounded-xl border border-vermilion/20 bg-vermilion-wash px-4 py-3 text-sm text-vermilion">
          {error}
        </p>
      ) : notice ? (
        <p role="status" className="mt-4 rounded-xl border border-jade/20 bg-jade-wash px-4 py-3 text-sm text-jade">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
