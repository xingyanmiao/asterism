import * as React from "react";

export interface RailIconProps extends React.SVGProps<SVGSVGElement> {
  /** 图标边长（px），默认 20 */
  size?: number;
  /** 描边线宽，默认 1.85（与 lucide 风格对齐） */
  strokeWidth?: number;
}

/** HUD / 刘海仪表图标（与 hud.svg 路径一致） */
export function HudIcon({
  size = 20,
  strokeWidth = 1.85,
  ...rest
}: RailIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <rect x="2.75" y="3.75" width="18.5" height="16.5" rx="3.75" />
      <path d="M8.75 3.75V5.25A1.5 1.5 0 0 0 10.25 6.75H13.75A1.5 1.5 0 0 0 15.25 5.25V3.75" />
      <path d="M7.25 16A4.75 4.75 0 0 1 16.75 16" />
      <path d="M12 16L14.3 13.5" />
    </svg>
  );
}

/** 群聊 · 三圆交汇图标（与 chat.svg 路径一致） */
export function ChatIcon({
  size = 20,
  strokeWidth = 1.85,
  ...rest
}: RailIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <circle cx="12" cy="9.3" r="5.15" />
      <circle cx="8.9" cy="14.65" r="5.15" />
      <circle cx="15.1" cy="14.65" r="5.15" />
    </svg>
  );
}

/** 拓展 · 拼图模块图标（与 extensions.svg 路径一致） */
export function ExtensionsIcon({
  size = 20,
  strokeWidth = 1.85,
  ...rest
}: RailIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <path d="M5.75 7.75H8.6A2.15 2.15 0 1 1 11.4 7.75H14.25A2 2 0 0 1 16.25 9.75V12.6A2.15 2.15 0 1 1 16.25 15.4V18.25A2 2 0 0 1 14.25 20.25H5.75A2 2 0 0 1 3.75 18.25V9.75A2 2 0 0 1 5.75 7.75Z" />
    </svg>
  );
}

/** 设置 · 六齿精密齿轮图标（与 settings.svg 路径一致） */
export function SettingsIcon({
  size = 20,
  strokeWidth = 1.85,
  ...rest
}: RailIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <path d="M10.44 3.14A9 9 0 0 1 13.56 3.14L14.1 5.53A6.8 6.8 0 0 1 16.55 6.95L18.89 6.21A9 9 0 0 1 20.46 8.92L18.65 10.59A6.8 6.8 0 0 1 18.65 13.41L20.46 15.08A9 9 0 0 1 18.89 17.79L16.55 17.05A6.8 6.8 0 0 1 14.1 18.47L13.56 20.86A9 9 0 0 1 10.44 20.86L9.9 18.47A6.8 6.8 0 0 1 7.45 17.05L5.11 17.79A9 9 0 0 1 3.54 15.08L5.35 13.41A6.8 6.8 0 0 1 5.35 10.59L3.54 8.92A9 9 0 0 1 5.11 6.21L7.45 6.95A6.8 6.8 0 0 1 9.9 5.53Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/** Candlesticks: the paper-trading dashboard, which opens in its own window. */
export function TradingIcon({
  size = 20,
  strokeWidth = 1.85,
  ...rest
}: RailIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <path d="M6 3.75V7.5M6 15.5V20.25" />
      <rect x="3.75" y="7.5" width="4.5" height="8" rx="1" />
      <path d="M12 6.75V10M12 16.5V19" />
      <rect x="9.75" y="10" width="4.5" height="6.5" rx="1" />
      <path d="M18 3.75V5.5M18 12.5V15.75" />
      <rect x="15.75" y="5.5" width="4.5" height="7" rx="1" />
    </svg>
  );
}
