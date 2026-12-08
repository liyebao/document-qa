/** 外观设置：主题与字号。 */

import { Check } from "lucide-react";
import {
  DEFAULT_FONT_SCALE,
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
  FONT_SCALE_STEP,
  type AppPreferences,
  type ThemeMode,
} from "../lib/preferences";

const THEME_OPTIONS: { value: ThemeMode; label: string; caption: string }[] = [
  { value: "light", label: "浅色", caption: "Paper ink" },
  { value: "dark", label: "深色", caption: "Deep space" },
];

/** 正文基准字号（text-sm = 0.875rem = 14px），用来把比例换算成实际像素展示。 */
const BASE_BODY_FONT_PX = 14;

/**
 * 主题缩略图：纯 CSS 画出的迷你界面（侧边栏条 + 内容块 + 一行 accent 高亮）。
 * 缩略图本身是「预览图」，色块固定写死以便两种主题下都稳定呈现；
 * 卡片外框、文字与选中态仍全部使用语义 token。
 */
function ThemePreview({ tone }: { tone: ThemeMode }) {
  const dark = tone === "dark";
  return (
    <span
      aria-hidden="true"
      className={`flex h-[4.75rem] gap-2 rounded-lg p-2 ring-1 ring-inset ${
        dark ? "bg-[#07090F] ring-white/10" : "bg-white ring-slate-200"
      }`}
    >
      <span
        className={`flex w-9 flex-col gap-1.5 rounded-md p-1.5 ${
          dark ? "bg-[#0F141E]" : "bg-slate-100"
        }`}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-[#4F46E5]" />
        <span
          className={`h-1 w-full rounded-full ${dark ? "bg-[#263041]" : "bg-slate-200"}`}
        />
        <span
          className={`h-1 w-full rounded-full ${dark ? "bg-[#263041]" : "bg-slate-200"}`}
        />
        <span
          className={`h-1 w-2/3 rounded-full ${dark ? "bg-[#263041]" : "bg-slate-200"}`}
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span
          className={`h-1.5 w-2/3 rounded-full ${dark ? "bg-[#334155]" : "bg-slate-300"}`}
        />
        <span
          className={`h-1 w-full rounded-full ${dark ? "bg-[#1E2735]" : "bg-slate-200"}`}
        />
        <span
          className={`h-1 w-5/6 rounded-full ${dark ? "bg-[#1E2735]" : "bg-slate-200"}`}
        />
        <span className="mt-auto h-1.5 w-2/5 rounded-full bg-[#4F46E5]" />
      </span>
    </span>
  );
}

interface Props {
  preferences: AppPreferences;
}

/** 设置页的「外观」卡片：主题切换 + 字号滑杆，改动即时生效并写入 localStorage。 */
export function AppearanceSettings({ preferences }: Props) {
  const { theme, fontScale, setTheme, setFontScale, resetAppearance } = preferences;
  const percent = Math.round(fontScale * 100);
  const isDefault = theme === "light" && fontScale === DEFAULT_FONT_SCALE;
  // 滑杆左侧已选中的部分用主题色填充，右侧用底色，比原生滑轨更容易看出当前比例。
  const fill = ((fontScale - FONT_SCALE_MIN) / (FONT_SCALE_MAX - FONT_SCALE_MIN)) * 100;
  // 默认 100% 在 85%–140% 区间里的真实位置（占比 0–100），刻度与刻度文字共用同一个值。
  const defaultPosition =
    ((DEFAULT_FONT_SCALE - FONT_SCALE_MIN) / (FONT_SCALE_MAX - FONT_SCALE_MIN)) * 100;

  return (
    <section className="surface mt-4 p-5 sm:p-6" aria-labelledby="appearance-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow text-accent">Appearance</p>
          <h2
            id="appearance-heading"
            className="mt-2 font-display text-lg font-semibold tracking-[-0.02em] text-ink"
          >
            外观
          </h2>
          <p className="mt-2 max-w-xl text-ui-sm leading-6 text-ink-soft">
            主题与字号只保存在当前浏览器。默认浅色模式、100% 字号。
          </p>
        </div>
        <button
          type="button"
          onClick={resetAppearance}
          disabled={isDefault}
          className="row-action shrink-0 disabled:cursor-not-allowed disabled:opacity-40"
        >
          恢复默认
        </button>
      </div>

      <div className="rule mt-4" />

      <div className="mt-5">
        <p id="theme-label" className="text-ui-sm font-medium text-ink">
          主题
        </p>
        <div
          role="group"
          aria-labelledby="theme-label"
          className="mt-3 grid max-w-xl gap-3 sm:grid-cols-2"
        >
          {THEME_OPTIONS.map((option) => {
            const active = theme === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={(event) =>
                  setTheme(option.value, {
                    x: event.clientX,
                    y: event.clientY,
                  })
                }
                aria-pressed={active}
                className={`relative flex flex-col rounded-xl border p-2 text-left transition duration-200 ease-out ${
                  active
                    ? "border-accent/50 bg-paper-card ring-2 ring-accent ring-offset-2 ring-offset-paper"
                    : "border-ink-line bg-paper-card/70 hover:-translate-y-0.5 hover:border-accent/35 hover:shadow-card"
                }`}
              >
                <ThemePreview tone={option.value} />
                <span className="mt-2 flex items-baseline justify-between gap-2 px-0.5">
                  <span
                    className={`text-ui-sm font-semibold ${
                      active ? "text-accent" : "text-ink"
                    }`}
                  >
                    {option.label}
                  </span>
                  <span className="eyebrow">{option.caption}</span>
                </span>
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute -right-2 -top-2 grid h-5 w-5 place-items-center rounded-full bg-accent text-white shadow-card ring-2 ring-paper-card"
                  >
                    <Check className="h-3 w-3" strokeWidth={2.4} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-ui-2xs leading-5 text-ink-mute">
          默认浅色模式；深色更适合夜间阅读。
        </p>
      </div>

      <div className="mt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <label htmlFor="font-scale" className="text-ui-sm font-medium text-ink">
            字号
          </label>
          <div className="flex items-baseline gap-3">
            {/* 把百分比换算成看得见的像素，避免「拖了滑杆但没感觉字变大」。 */}
            <span className="font-mono text-ui-2xs tabular-nums text-ink-mute">
              正文约 {Math.round(BASE_BODY_FONT_PX * fontScale)}px
            </span>
            <span className="font-mono text-ui-sm font-semibold tabular-nums text-accent">
              {percent}%
            </span>
          </div>
        </div>
        <div className="relative mt-3">
          <input
            id="font-scale"
            type="range"
            min={FONT_SCALE_MIN}
            max={FONT_SCALE_MAX}
            step={FONT_SCALE_STEP}
            value={fontScale}
            onChange={(event) => setFontScale(Number(event.target.value))}
            aria-describedby="font-scale-hint"
            className="range-slider"
            style={{
              backgroundImage: `linear-gradient(to right, rgb(var(--accent)) ${fill}%, rgb(var(--paper-deep)) ${fill}%)`,
            }}
          />
          {/* 默认值刻度：给「100%」一个视觉锚点，拖到 110% 时就不会误以为还在默认位置。 */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 h-1.5 w-0.5 -translate-x-1/2 rounded-full bg-paper-card"
            style={{ left: `${defaultPosition}%` }}
          />
        </div>
        {/*
          刻度必须按真实比例摆放：100% 落在 85%–140% 区间的 27.3% 处，
          用 justify-between 平均分配会让 110% 的滑块看起来正对「默认 100%」。
        */}
        <div
          id="font-scale-hint"
          className="relative mt-2 h-4 font-mono text-ui-2xs tabular-nums text-ink-mute"
        >
          {/* 视觉刻度按真实比例摆放，读屏用一句完整描述代替三个孤立数字。 */}
          <span className="sr-only">
            字号范围 {Math.round(FONT_SCALE_MIN * 100)}% 到{" "}
            {Math.round(FONT_SCALE_MAX * 100)}%，默认{" "}
            {Math.round(DEFAULT_FONT_SCALE * 100)}%，当前 {percent}%
          </span>
          <span aria-hidden="true" className="absolute left-0 top-0">
            {Math.round(FONT_SCALE_MIN * 100)}%
          </span>
          <span
            aria-hidden="true"
            className="absolute top-0 -translate-x-1/2 whitespace-nowrap"
            style={{ left: `${defaultPosition}%` }}
          >
            {Math.round(DEFAULT_FONT_SCALE * 100)}%
          </span>
          <span aria-hidden="true" className="absolute right-0 top-0">
            {Math.round(FONT_SCALE_MAX * 100)}%
          </span>
        </div>

        {/* 实时排版样本：全部用 rem 字号，跟着根字号一起缩放，不在这里换算像素。 */}
        <div className="mt-4 rounded-xl border border-dashed border-ink-line bg-paper-card/70 px-4 py-3">
          <p className="eyebrow">Type sample</p>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-display text-lg font-semibold tracking-[-0.02em] text-ink">
              Aa
            </span>
            <span className="text-ui-base text-ink">正文示例 123</span>
            <span className="text-ui-2xs text-ink-mute">次要说明 Aa 123</span>
          </div>
        </div>
      </div>

      <p className="mt-5 rounded-xl border border-dashed border-ink-line px-3 py-2 text-ui-sm leading-6 text-ink-soft">
        预览：把资料放进资料集，提问时用引用回到原文核对答案。
      </p>
    </section>
  );
}
