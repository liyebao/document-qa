/** 多选状态始终收缩到当前可见列表，批量操作不能误伤被筛掉的条目。 */
export function selectionForVisible<T>(
  visible: T[],
  selectedIds: string[],
  getId: (item: T) => string,
): { selectedIds: string[]; allSelected: boolean } {
  const visibleIds = new Set(visible.map(getId));
  const selected = selectedIds.filter((id) => visibleIds.has(id));
  return {
    selectedIds: selected,
    allSelected:
      visible.length > 0 && visible.every((item) => selected.includes(getId(item))),
  };
}
