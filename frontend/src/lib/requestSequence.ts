/** 页面异步请求的轻量序号守卫：新请求或离开页面后，旧响应不再提交。 */
export function createRequestSequence() {
  let current = 0;

  return {
    begin(): number {
      current += 1;
      return current;
    },
    isCurrent(request: number): boolean {
      return request === current;
    },
    invalidate(): void {
      current += 1;
    },
  };
}
