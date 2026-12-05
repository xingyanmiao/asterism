import type { AgentProgress } from "../overview/types";
import { taskIcon } from "./task-display";
import "./thinking-icon.css";

export function ThinkingIcon({
  status,
  className,
  size = 16,
}: {
  status: AgentProgress["status"];
  className: string;
  size?: number;
}) {
  const icon = taskIcon(status);
  if (!icon) return null;
  return (
    <svg
      className={className}
      data-thinking-icon={status}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      role="img"
      aria-label={icon.label}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icon.path} />
    </svg>
  );
}
