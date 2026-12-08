/** 常驻提醒条：需要一直看得见、不自动消失的说明与错误。 */

import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";

export type AlertTone = "info" | "success" | "warning" | "danger";

const TONE: Record<AlertTone, { icon: typeof Info; box: string; iconClass: string }> = {
  info: {
    icon: Info,
    box: "border-accent/25 bg-accent/5",
    iconClass: "text-accent",
  },
  success: {
    icon: CheckCircle2,
    box: "border-jade/25 bg-jade-wash",
    iconClass: "text-jade",
  },
  warning: {
    icon: AlertTriangle,
    box: "border-ochre/30 bg-ochre-wash",
    iconClass: "text-ochre",
  },
  danger: {
    icon: XCircle,
    box: "border-vermilion/30 bg-vermilion-wash",
    iconClass: "text-vermilion",
  },
};

interface AlertProps {
  tone?: AlertTone;
  title?: string;
  children?: ReactNode;
  /** 右侧操作，例如「重试」「去设置」。 */
  action?: ReactNode;
  className?: string;
}

/** 与 Toast 的分工：这里的内容常驻，直到条件解除。 */
export function Alert({
  tone = "info",
  title,
  children,
  action,
  className = "",
}: AlertProps) {
  const config = TONE[tone];
  const Icon = config.icon;
  return (
    <div
      role={tone === "danger" || tone === "warning" ? "alert" : "status"}
      className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-sm leading-6 ${config.box} ${className}`}
    >
      <Icon
        aria-hidden="true"
        strokeWidth={1.8}
        className={`mt-0.5 h-4 w-4 shrink-0 ${config.iconClass}`}
      />
      <div className="min-w-0 flex-1">
        {title ? <p className={`font-semibold ${config.iconClass}`}>{title}</p> : null}
        {children ? (
          <div className={title ? "mt-0.5 text-ink-soft" : "text-ink-soft"}>
            {children}
          </div>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
