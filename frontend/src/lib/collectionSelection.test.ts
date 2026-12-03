/** 单元测试：资料集多选逻辑。 */

import { describe, expect, it } from "vitest";
import { selectionForVisible } from "./collectionSelection";

interface Item {
  id: string;
}

const items: Item[] = [{ id: "a" }, { id: "b" }];
const idOf = (item: Item) => item.id;

describe("selectionForVisible", () => {
  it("筛选后只保留仍可见的选择", () => {
    expect(selectionForVisible(items, ["b", "hidden"], idOf)).toEqual({
      selectedIds: ["b"],
      allSelected: false,
    });
  });

  it("全选只判断可见子集", () => {
    expect(selectionForVisible(items, ["a", "b"], idOf)).toEqual({
      selectedIds: ["a", "b"],
      allSelected: true,
    });
  });

  it("空可见列表不算全选", () => {
    expect(selectionForVisible([], ["a"], idOf)).toEqual({
      selectedIds: [],
      allSelected: false,
    });
  });
});
