/* 经典 / 蜡笔两张迷你 HUD 预览图（供设置 → HUD 显示顶部 SkinSection 使用）。 */
export const FONT = "-apple-system, BlinkMacSystemFont, sans-serif";

export function MetricText({
  x,
  y,
  fill,
  bold,
  value,
}: {
  x: number;
  y: number;
  fill: string;
  bold?: boolean;
  value: string;
}) {
  return (
    <text
      x={x}
      y={y}
      textAnchor="end"
      fontSize="8.5"
      fontWeight={bold ? 700 : 600}
      fill={fill}
      fontFamily={FONT}
    >
      {value}
    </text>
  );
}

export function ClassicPreview({ uid }: { uid: string }) {
  const bgId = `${uid}-classic-bg`;
  const glowId = `${uid}-classic-glow`;
  return (
    <svg viewBox="0 0 220 124" aria-hidden="true">
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#1b2234" />
          <stop offset="55%" stopColor="#222a3d" />
          <stop offset="100%" stopColor="#151924" />
        </linearGradient>
        <radialGradient id={glowId} cx="50%" cy="18%" r="48%">
          <stop offset="0%" stopColor="#3ddc84" stopOpacity="0.48" />
          <stop offset="55%" stopColor="#3ddc84" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#3ddc84" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="220" height="124" fill={`url(#${bgId})`} />
      <ellipse cx="110" cy="18" rx="64" ry="20" fill={`url(#${glowId})`} />
      <path
        d="M62 0 H158 Q154 2 152 7 V14 Q152 21 144 21 H76 Q68 21 68 14 V7 Q66 2 62 0 Z"
        fill="#0b0b0e"
        stroke="rgba(255,255,255,0.14)"
        strokeWidth="0.9"
      />
      <circle cx="88" cy="11" r="3.4" fill="#3ddc84" />
      <rect
        x="96"
        y="9"
        width="26"
        height="4"
        rx="2"
        fill="rgba(255,255,255,0.18)"
      />
      <rect x="96" y="9" width="16" height="4" rx="2" fill="#3ddc84" />
      <MetricText x={138} y={14} fill="#f5f5f7" value="42%" />

      <rect
        x="194"
        y="36"
        width="26"
        height="54"
        rx="8"
        fill="rgba(16,16,20,0.92)"
        stroke="rgba(255,255,255,0.14)"
        strokeWidth="0.9"
      />
      <circle
        cx="207"
        cy="51"
        r="5"
        fill="none"
        stroke="#3ddc84"
        strokeWidth="1.6"
      />
      <circle
        cx="207"
        cy="73"
        r="5"
        fill="none"
        stroke="#ffd23f"
        strokeWidth="1.6"
      />

      <rect
        x="48"
        y="46"
        width="124"
        height="54"
        rx="11"
        fill="rgba(18,18,22,0.88)"
        stroke="rgba(255,255,255,0.12)"
        strokeWidth="0.9"
      />
      <rect
        x="60"
        y="60"
        width="68"
        height="5"
        rx="2.5"
        fill="rgba(255,255,255,0.12)"
      />
      <rect x="60" y="60" width="42" height="5" rx="2.5" fill="#3ddc84" />
      <MetricText x={160} y={65.5} fill="#3ddc84" value="42%" />
      <rect
        x="60"
        y="76"
        width="68"
        height="5"
        rx="2.5"
        fill="rgba(255,255,255,0.12)"
      />
      <rect x="60" y="76" width="54" height="5" rx="2.5" fill="#ff453a" />
      <MetricText x={160} y={81.5} fill="#ff453a" value="84%" />
    </svg>
  );
}
