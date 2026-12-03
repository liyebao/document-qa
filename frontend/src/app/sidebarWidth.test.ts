/** 单元测试：侧边栏宽度持久化。 */

import { describe, expect, it } from "vitest";
import {
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  clampSidebarWidth,
  getSidebarMaxWidth,
} from "./sidebarWidth";

describe("sidebarWidth", () => {
  it("把宽度限制在侧边栏最小值和最大值之间", () => {
    expect(clampSidebarWidth(80, 1440)).toBe(MIN_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(900, 1440)).toBe(MAX_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(320, 1440)).toBe(320);
  });

  it("窗口较窄时为右侧主内容保留空间", () => {
    expect(getSidebarMaxWidth(768)).toBe(288);
    expect(clampSidebarWidth(400, 768)).toBe(288);
  });

  it("默认宽度始终落在当前窗口允许的范围内", () => {
    expect(clampSidebarWidth(DEFAULT_SIDEBAR_WIDTH, 1440)).toBe(DEFAULT_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(DEFAULT_SIDEBAR_WIDTH, 768)).toBe(DEFAULT_SIDEBAR_WIDTH);
  });
});
