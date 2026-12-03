/** 单元测试：请求序号防串号。 */

import { describe, expect, it } from "vitest";
import { createRequestSequence } from "./requestSequence";

describe("createRequestSequence", () => {
  it("只允许最新一次请求提交结果", () => {
    const sequence = createRequestSequence();
    const oldRequest = sequence.begin();
    const currentRequest = sequence.begin();

    expect(sequence.isCurrent(oldRequest)).toBe(false);
    expect(sequence.isCurrent(currentRequest)).toBe(true);
  });

  it("离开页面时使在途请求失效", () => {
    const sequence = createRequestSequence();
    const request = sequence.begin();
    sequence.invalidate();

    expect(sequence.isCurrent(request)).toBe(false);
  });
});
