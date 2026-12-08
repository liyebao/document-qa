import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    // 这些测试共享 React DOM 与全局 mock；Vitest 4 并行 worker 在 jsdom
    // 环境里会互相踩踏，表现为“failed to find the runner”。串行跑更稳。
    fileParallelism: false,
  },
});
