/** 精密实验室进度条：文件入库与资料集重建共用。 */

interface Props {
  /** 0–100；超出范围会自动夹紧。 */
  value: number;
  stage: string | null;
  label: string;
  className?: string;
  /** 保留兼容属性，新版精密进度条不再渲染奔跑小人。 */
  showRunner?: boolean;
}

export function ProgressMeter({ value, stage, label, className = "" }: Props) {
  const progress = Math.max(0, Math.min(100, value));
  const stageText = stage || "处理中";
  const isComplete = progress >= 100;
  const isActive = progress > 0 && progress < 100;
  const isQueued = progress === 0;

  return (
    <div className={`w-full ${className}`}>
      <div className="mb-1.5 flex items-center justify-between gap-3 text-ui-xs leading-4">
        <span className="flex min-w-0 items-center gap-1.5 text-ink-soft">
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              isComplete
                ? "bg-jade shadow-[0_0_8px_rgb(var(--jade)/0.7)]"
                : isActive
                  ? "animate-pulse bg-accent shadow-[0_0_8px_rgb(var(--accent)/0.85)]"
                  : "animate-pulse bg-ochre/85"
            }`}
          />
          <span className="truncate font-medium">{stageText}</span>
        </span>
        <span className="shrink-0 rounded bg-paper-sunken/80 px-1.5 py-0.5 font-mono text-[0.6875rem] font-semibold tabular-nums text-ink">
          {progress}%
        </span>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
        aria-valuetext={`${progress}% ${stageText}`}
        aria-label={label}
        className="relative h-2.5 w-full overflow-hidden rounded-full border border-ink-line/80 bg-paper-sunken shadow-inner"
      >
        {isQueued ? (
          <div
            aria-hidden="true"
            className="progress-shimmer absolute inset-0 opacity-45"
          />
        ) : (
          <div
            className={`relative h-full rounded-full transition-[width] duration-700 ease-out ${
              isComplete
                ? "bg-gradient-to-r from-jade to-jade/85 shadow-[0_0_12px_-2px_rgb(var(--jade)/0.65)]"
                : "bg-gradient-to-r from-accent via-accent to-accent-dark shadow-[0_0_14px_-2px_rgb(var(--accent)/0.75)]"
            }`}
            style={{ width: `${progress}%` }}
          >
            {isActive ? (
              <>
                <span aria-hidden="true" className="progress-shimmer absolute inset-0" />
                <span
                  aria-hidden="true"
                  className="absolute right-0 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-white/90 shadow-[0_0_8px_2px_rgb(255_255_255/0.75)]"
                />
              </>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
