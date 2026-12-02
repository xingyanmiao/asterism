import * as React from "react";
import { clampPercent } from "./helpers";
import "./overview.css";

export type ProgressRingStatus =
  "working" | "done" | "error" | "idle" | "paused";

export interface ProgressRingProps {
  /** 进度 0–100 */
  percent: number;
  /** 状态：working 带微弱前进高光；done 绿色闭合；error 橙红色 */
  status?: ProgressRingStatus;
  /** 直径（px），默认 36 */
  size?: number;
  /** 环线宽（px），默认 3.5 */
  strokeWidth?: number;
  /** working 时的自定义强调色（默认随主题品牌色） */
  accentColor?: string;
  /** 圆环中心内容（传入则替代默认显示；传 null 则留空） */
  centerContent?: React.ReactNode;
  /** 未传 centerContent 时是否在圆环中心展示百分比或完成勾号 */
  showCenterValue?: boolean;
  /** 无障碍标签 */
  ariaLabel?: string;
  className?: string;
}

export function ProgressRing({
  percent,
  status,
  size = 36,
  strokeWidth = 3.5,
  accentColor,
  centerContent,
  showCenterValue = false,
  ariaLabel,
  className,
}: ProgressRingProps) {
  const uid = React.useId().replace(/:/g, "");
  const clamped = clampPercent(percent);
  const resolvedStatus: ProgressRingStatus =
    status ?? (clamped >= 100 ? "done" : clamped > 0 ? "working" : "idle");

  // done 状态下强制闭合为 100%，其余按传入百分比
  const effectivePercent = resolvedStatus === "done" ? 100 : clamped;

  const center = size / 2;
  const radius = Math.max(2, (size - strokeWidth) / 2);
  const circumference = 2 * Math.PI * radius;
  const filledLength = (effectivePercent / 100) * circumference;
  const dashOffset = circumference - filledLength;

  // 仅在 working 且有可见进度时展示前端微亮与高光流
  const isWorkingActive =
    resolvedStatus === "working" &&
    effectivePercent > 1 &&
    effectivePercent < 100;

  // 前端那一小段略亮、略白的高光弧（占已走弧段前端约 14%，有上下限）
  const tipLength = isWorkingActive
    ? Math.min(
        filledLength * 0.28,
        Math.max(strokeWidth * 1.4, circumference * 0.085),
      )
    : 0;
  const tipDashOffset = circumference - tipLength;
  // 把 tip 弧起点旋转到 (filledLength - tipLength) 处（主圆环已整体 -90deg 从 12 点钟起）
  const tipRotateDeg =
    isWorkingActive && circumference > 0
      ? ((filledLength - tipLength) / circumference) * 360
      : 0;

  // 沿已走弧段缓缓流动的极淡高光（通过 mask 裁切到已走弧段内）
  const shimmerLen = Math.max(strokeWidth * 2.4, circumference * 0.2);
  const shimmerGap = Math.max(circumference * 0.8, 1);
  const shimmerPeriod = shimmerLen + shimmerGap;

  const maskId = `constella-ring-mask-${uid}`;
  const glowId = `constella-ring-tip-${uid}`;

  const styleVars = {
    "--ring-size": `${size}px`,
    "--ring-shimmer-period": `${shimmerPeriod}`,
    ...(accentColor ? { "--ring-accent": accentColor } : {}),
  } as React.CSSProperties;

  const roundedPercent = Math.round(effectivePercent);
  const label =
    ariaLabel ??
    (resolvedStatus === "done"
      ? "已完成 100%"
      : resolvedStatus === "error"
        ? `出错，进度约 ${roundedPercent}%`
        : resolvedStatus === "idle"
          ? "空闲"
          : `进度约 ${roundedPercent}%`);

  const renderDefaultCenter = () => {
    if (!showCenterValue) return null;
    if (resolvedStatus === "done") {
      const iconSize = Math.max(10, Math.round(size * 0.38));
      return (
        <svg
          className="constella-ring__check"
          width={iconSize}
          height={iconSize}
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M3.5 8.5L6.5 11.5L12.5 5"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    }
    if (resolvedStatus === "error") {
      return <span className="constella-ring__value">!</span>;
    }
    if (resolvedStatus === "idle") {
      return <span className="constella-ring__value">—</span>;
    }
    return (
      <span className="constella-ring__value">
        {roundedPercent}
        <span className="constella-ring__pct">%</span>
      </span>
    );
  };

  const innerContent =
    centerContent !== undefined ? centerContent : renderDefaultCenter();

  return (
    <span
      className={["constella-ring", className ?? ""].filter(Boolean).join(" ")}
      data-status={resolvedStatus}
      style={styleVars}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={roundedPercent}
    >
      <svg
        className="constella-ring__svg"
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        aria-hidden="true"
      >
        <defs>
          {isWorkingActive ? (
            <mask id={maskId}>
              <g transform={`rotate(-90 ${center} ${center})`}>
                <circle
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth={strokeWidth + 0.6}
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="constella-ring__mask-arc"
                />
              </g>
            </mask>
          ) : null}
          {isWorkingActive ? (
            <filter id={glowId} x="-35%" y="-35%" width="170%" height="170%">
              <feGaussianBlur stdDeviation="0.9" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          ) : null}
        </defs>

        {/* 底轨 */}
        <circle
          className="constella-ring__track"
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
        />

        {resolvedStatus === "working" && effectivePercent === 0 && (
          <circle
            className="constella-ring__tip"
            cx={center}
            cy={center - radius}
            r={strokeWidth / 2}
            fill="currentColor"
            strokeWidth={0.5}
          />
        )}

        {/* 主进度弧段 */}
        {effectivePercent > 0 ? (
          <g transform={`rotate(-90 ${center} ${center})`}>
            <circle
              className="constella-ring__arc"
              cx={center}
              cy={center}
              r={radius}
              fill="none"
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          </g>
        ) : null}

        {/* working 前进感：极淡高光沿已走弧段流动 + 前端略亮略白 */}
        {isWorkingActive ? (
          <g mask={`url(#${maskId})`}>
            <g transform={`rotate(-90 ${center} ${center})`}>
              <circle
                className="constella-ring__shimmer"
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                strokeWidth={Math.max(1.2, strokeWidth * 0.72)}
                strokeLinecap="round"
                strokeDasharray={`${shimmerLen} ${shimmerGap}`}
              />
            </g>
            <g
              className="constella-ring__tip-group"
              style={{
                transform: `rotate(${tipRotateDeg - 90}deg)`,
                transformOrigin: `${center}px ${center}px`,
              }}
            >
              <circle
                className="constella-ring__tip"
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                strokeWidth={Math.max(1.2, strokeWidth * 0.85)}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={tipDashOffset}
                filter={`url(#${glowId})`}
              />
            </g>
          </g>
        ) : null}
      </svg>

      {innerContent !== null && innerContent !== undefined ? (
        <span className="constella-ring__center">{innerContent}</span>
      ) : null}
    </span>
  );
}
