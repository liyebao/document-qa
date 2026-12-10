/**
 * 色板全部走 CSS 变量（:root 定义浅色、[data-theme="dark"] 定义深色），
 * 这样切换主题不需要在每个组件里写 dark: 变体；`rgb(... / <alpha-value>)`
 * 的写法让 `bg-accent/10` 这类透明度修饰符继续可用。
 *
 * @type {import('tailwindcss').Config}
 */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: {
          DEFAULT: "rgb(var(--paper) / <alpha-value>)",
          card: "rgb(var(--paper-card) / <alpha-value>)",
          deep: "rgb(var(--paper-deep) / <alpha-value>)",
          sunken: "rgb(var(--paper-sunken) / <alpha-value>)",
        },
        ink: {
          DEFAULT: "rgb(var(--ink) / <alpha-value>)",
          soft: "rgb(var(--ink-soft) / <alpha-value>)",
          mute: "rgb(var(--ink-mute) / <alpha-value>)",
          line: "rgb(var(--ink-line) / <alpha-value>)",
        },
        accent: {
          DEFAULT: "rgb(var(--accent) / <alpha-value>)",
          dark: "rgb(var(--accent-dark) / <alpha-value>)",
          wash: "rgb(var(--accent-wash) / <alpha-value>)",
        },
        bubble: {
          DEFAULT: "rgb(var(--bubble) / <alpha-value>)",
          text: "rgb(var(--bubble-text) / <alpha-value>)",
          border: "rgb(var(--bubble-border) / <alpha-value>)",
        },
        vermilion: {
          DEFAULT: "rgb(var(--vermilion) / <alpha-value>)",
          dark: "rgb(var(--vermilion-dark) / <alpha-value>)",
          wash: "rgb(var(--vermilion-wash) / <alpha-value>)",
        },
        jade: {
          DEFAULT: "rgb(var(--jade) / <alpha-value>)",
          wash: "rgb(var(--jade-wash) / <alpha-value>)",
        },
        ochre: {
          DEFAULT: "rgb(var(--ochre) / <alpha-value>)",
          wash: "rgb(var(--ochre-wash) / <alpha-value>)",
        },
      },
      /**
       * 字阶对齐 Material 3 的角色令牌（字号 / 行高 / 字距成对出现）。
       * 旧名 ui-* 保留，页面不用逐个改类名；原先的 10 / 11 / 13 / 15px
       * 都不在字阶上，分别落到 label-small、label-medium、body-medium、body-large。
       */
      fontSize: {
        "ui-2xs": ["0.6875rem", { lineHeight: "1rem", letterSpacing: "0.03125rem" }],
        "ui-xs": ["0.75rem", { lineHeight: "1rem", letterSpacing: "0.03125rem" }],
        "ui-sm": ["0.875rem", { lineHeight: "1.25rem", letterSpacing: "0.015625rem" }],
        "ui-base": ["1rem", { lineHeight: "1.5rem", letterSpacing: "0.03125rem" }],
        "title-sm": ["0.875rem", { lineHeight: "1.25rem", letterSpacing: "0.00625rem" }],
        "title-md": ["1rem", { lineHeight: "1.5rem", letterSpacing: "0.009375rem" }],
        "title-lg": ["1.375rem", { lineHeight: "1.75rem" }],
        "headline-sm": ["1.5rem", { lineHeight: "2rem" }],
        "headline-md": ["1.75rem", { lineHeight: "2.25rem" }],
        "headline-lg": ["2rem", { lineHeight: "2.5rem" }],
        "display-sm": ["2.25rem", { lineHeight: "2.75rem" }],
      },
      /**
       * 形状刻度对齐 Material 3：extra-small 4 / small 8 / medium 12 /
       * large 16 / extra-large 28。默认的 6px（md）与 24px（3xl）不在刻度上。
       */
      borderRadius: {
        sm: "0.25rem",
        DEFAULT: "0.25rem",
        md: "0.5rem",
        lg: "0.5rem",
        xl: "0.75rem",
        "2xl": "1rem",
        "3xl": "1.75rem",
      },
      fontFamily: {
        display: [
          '"Bahnschrift"',
          '"DIN Alternate"',
          '"Avenir Next"',
          '"Noto Sans SC"',
          '"PingFang SC"',
          '"Microsoft YaHei"',
          "sans-serif",
        ],
        serif: [
          '"Source Han Sans SC"',
          '"Noto Sans SC"',
          '"PingFang SC"',
          '"Microsoft YaHei"',
          "system-ui",
          "sans-serif",
        ],
        sans: [
          '"Source Han Sans SC"',
          '"Noto Sans SC"',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          "system-ui",
          "sans-serif",
        ],
        mono: [
          '"JetBrains Mono"',
          '"Cascadia Mono"',
          "Consolas",
          "ui-monospace",
          "monospace",
        ],
      },
      /**
       * 海拔对齐 Material 3 的双层阴影（key + ambient），1/2/3 级分别给卡片、
       * 浮层与悬停态。实际颜色走 CSS 变量，浅色更轻、深色更深。
       */
      boxShadow: {
        card: "var(--elev-1)",
        lift: "var(--elev-3)",
        glass: "var(--elev-2)",
        glow: "0 0 24px -6px rgb(var(--accent) / 0.35)",
      },
      keyframes: {
        rise: {
          "0%": { opacity: "0", transform: "translateY(12px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        fade: {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        blink: {
          "0%, 100%": { opacity: "0.25", transform: "translateY(0)" },
          "50%": { opacity: "1", transform: "translateY(-2px)" },
        },
        // 移动端抽屉从左侧滑入；位移很小，避免整屏横移带来的卡顿感。
        slideIn: {
          "0%": { opacity: "0", transform: "translateX(-14px)" },
          "100%": { opacity: "1", transform: "translateX(0)" },
        },
        // 自动消失提示条的剩余时间指示；实际时长由行内 animationDuration 控制。
        shrink: {
          "0%": { transform: "scaleX(1)" },
          "100%": { transform: "scaleX(0)" },
        },
      },
      animation: {
        rise: "rise 520ms cubic-bezier(0.22, 1, 0.36, 1) both",
        fade: "fade 380ms ease both",
        blink: "blink 1.2s ease-in-out infinite",
        "slide-in": "slideIn 240ms cubic-bezier(0.22, 1, 0.36, 1) both",
        shrink: "shrink 1s linear forwards",
      },
      transitionTimingFunction: {
        out: "cubic-bezier(0.22, 1, 0.36, 1)",
        standard: "var(--ease-standard)",
        emphasized: "var(--ease-emphasized)",
        "emphasized-in": "var(--ease-emphasized-decelerate)",
        "emphasized-out": "var(--ease-emphasized-accelerate)",
      },
      /**
       * 时长按 Material 3 的 short / medium / long 刻度映射到 CSS 变量，
       * 这样 `duration-200` 这类既有类名自动跟着令牌走，不用改组件。
       */
      transitionDuration: {
        150: "var(--dur-short-3)",
        200: "var(--dur-short-4)",
        300: "var(--dur-medium-2)",
        400: "var(--dur-medium-4)",
        500: "var(--dur-long-2)",
      },
    },
  },
  plugins: [],
};
