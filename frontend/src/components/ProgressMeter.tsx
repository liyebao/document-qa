/** 带推动小人的进度条：文件入库与资料集重建共用。 */

interface Props {
  /** 0–100；超出范围会自动夹紧。 */
  value: number;
  stage: string | null;
  label: string;
  className?: string;
  showRunner?: boolean;
}

export function ProgressMeter({
  value,
  stage,
  label,
  className = "",
  showRunner = true,
}: Props) {
  const progress = Math.max(0, Math.min(100, value));
  const stageText = stage || "处理中";

  return (
    <div className={`relative w-full ${className}`}>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
        aria-valuetext={`${progress}% ${stageText}`}
        aria-label={label}
        className="h-1.5 rounded-full bg-paper-deep"
      >
        <div
          className="h-full rounded-full bg-accent shadow-glow transition-[width] duration-[2200ms] ease-linear"
          style={{ width: `${progress}%` }}
        />
      </div>
      {showRunner && progress > 0 && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-5 z-10 -translate-x-[85%] text-accent transition-[left] duration-[2200ms] ease-linear"
          style={{ left: `${progress}%` }}
        >
          <svg
            viewBox="0 0 20 22"
            className="h-6 w-6 drop-shadow-[0_1px_2px_rgb(var(--ink)/0.35)]"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <g className="progress-runner-body">
              <circle cx="10" cy="3.4" r="2.1" fill="currentColor" stroke="none" />
              <path d="M10 6.2v5.8" />
              <path className="progress-runner-arm" d="m10 8.4 5.2-1.4" />
              <path d="M10 8.4 5.2 9.8" />
              <path
                className="progress-runner-leg progress-runner-leg-a"
                d="m10 12-3.6 6.8"
              />
              <path
                className="progress-runner-leg progress-runner-leg-b"
                d="m10 12 3.6 6.8"
              />
            </g>
          </svg>
        </span>
      )}
      <div className="mt-1.5 flex items-center justify-between gap-3 text-ui-xs leading-4">
        <span className="truncate text-ink-mute">{stageText}</span>
        <span className="shrink-0 font-mono font-semibold tabular-nums text-ink-soft">
          {progress}%
        </span>
      </div>
    </div>
  );
}
