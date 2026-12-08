/** 设置页：外观、显示名与运行信息。 */

import { MonitorSmartphone } from "lucide-react";
import { AppearanceSettings } from "../components/AppearanceSettings";
import { DisplayNameSettings } from "../components/DisplayNameSettings";
import { useAppPreferences } from "../lib/preferences";

/** 系统设置：只放浏览器本地偏好和用户称呼，不包含任何模型配置。 */
export function SystemSettingsPage() {
  const preferences = useAppPreferences();
  const themeLabel = preferences.theme === "dark" ? "深色" : "浅色";

  return (
    <div className="mx-auto w-full max-w-5xl animate-rise">
      <header className="relative overflow-hidden border-b border-ink-line pb-7 pt-2">
        <div
          className="absolute -right-16 -top-24 size-64 rounded-full border border-accent/10 shadow-[0_0_0_48px_rgb(var(--accent)/0.025)]"
          aria-hidden="true"
        />
        <p className="eyebrow text-accent">Workspace preferences</p>
        <h1 className="display-title mt-4 text-4xl sm:text-5xl">系统设置</h1>
        <p className="mt-4 max-w-2xl text-ui-sm leading-7 text-ink-soft">
          调整主题、字号和长期称呼。主题与字号只影响当前浏览器，称呼会保存到本机服务并在所有资料库的对话中生效。
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <span className="lab-badge">
            <MonitorSmartphone
              className="h-3 w-3 text-jade"
              strokeWidth={1.7}
              aria-hidden="true"
            />
            主题 · {themeLabel}
          </span>
          <span className="lab-badge">
            字号 · {Math.round(preferences.fontScale * 100)}%
          </span>
          <span className="eyebrow">仅当前浏览器</span>
        </div>
      </header>

      <AppearanceSettings preferences={preferences} />
      <DisplayNameSettings />
    </div>
  );
}
