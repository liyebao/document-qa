/** 单元测试：显示名设置。 */

import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchUserPreferences, saveUserPreferences } from "../api/settings";
import { DisplayNameSettings } from "./DisplayNameSettings";

vi.mock("../api/settings", () => ({
  fetchUserPreferences: vi.fn(),
  saveUserPreferences: vi.fn(),
}));

describe("DisplayNameSettings", () => {
  beforeEach(() => {
    vi.mocked(fetchUserPreferences).mockResolvedValue({ display_name: "测试用户甲" });
    vi.mocked(saveUserPreferences).mockResolvedValue({ display_name: "测试用户乙" });
  });

  it("loads, edits and clears the long-term display name", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(<DisplayNameSettings />);
      });
      const input = container.querySelector("input");
      expect(input?.value).toBe("测试用户甲");

      await act(async () => {
        if (!input) throw new Error("missing display name input");
        const setter = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )?.set;
        setter?.call(input, "测试用户乙");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => {
        container
          .querySelector("form")
          ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      expect(saveUserPreferences).toHaveBeenCalledWith("测试用户乙");
      expect(container.textContent).toContain("已保存");

      await act(async () => {
        if (!input) throw new Error("missing display name input");
        const setter = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )?.set;
        setter?.call(input, "");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => {
        container
          .querySelector("form")
          ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      expect(saveUserPreferences).toHaveBeenLastCalledWith(null);
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  });
});
