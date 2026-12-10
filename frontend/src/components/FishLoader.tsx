/** AI 检索与生成思考指示器：呼吸脉冲核 + 神经律动波形条。 */
export function FishLoader() {
  return (
    <span
      aria-hidden="true"
      className="lab-wave inline-flex h-6 shrink-0 items-center gap-2 rounded-full border border-accent/25 bg-accent/10 px-2.5 text-accent shadow-[0_0_16px_-6px_rgb(var(--accent)/0.55)]"
    >
      <span className="relative flex h-2 w-2 items-center justify-center">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-accent" />
      </span>
      <span className="inline-flex h-3.5 items-center gap-[3px]">
        <span className="lab-wave__bar" />
        <span className="lab-wave__bar" />
        <span className="lab-wave__bar" />
        <span className="lab-wave__bar" />
      </span>
    </span>
  );
}
