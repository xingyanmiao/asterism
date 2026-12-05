import { MetricText } from "./SkinPreviews";

function HatchPattern({ id, fill }: { id: string; fill: string }) {
  return (
    <pattern
      id={id}
      width="6"
      height="6"
      patternUnits="userSpaceOnUse"
      patternTransform="rotate(-42)"
    >
      <rect width="6" height="6" fill={fill} />
      <line
        x1="0"
        y1="3"
        x2="6"
        y2="3"
        stroke="#fffdf8"
        strokeWidth="1.2"
        strokeOpacity="0.32"
      />
    </pattern>
  );
}

export function CrayonPreview({ uid }: { uid: string }) {
  const strokeId = `${uid}-crayon-stroke`;
  const smudgeId = `${uid}-crayon-smudge`;
  const hatchGreenId = `${uid}-crayon-green`;
  const hatchRedId = `${uid}-crayon-red`;
  return (
    <svg viewBox="0 0 220 124" aria-hidden="true">
      <defs>
        <filter id={strokeId} x="-15%" y="-15%" width="130%" height="130%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.065"
            numOctaves="2"
            seed="11"
            result="n"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="n"
            scale="1.25"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
        <filter id={smudgeId} x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.06"
            numOctaves="3"
            seed="17"
            result="g"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="g"
            scale="3.2"
            xChannelSelector="R"
            yChannelSelector="G"
            result="r"
          />
          <feGaussianBlur in="r" stdDeviation="1.6" />
        </filter>
        <HatchPattern id={hatchGreenId} fill="#3a9a4f" />
        <HatchPattern id={hatchRedId} fill="#d9412b" />
      </defs>

      <rect width="220" height="124" fill="#f7f3ea" />

      <g filter={`url(#${smudgeId})`} opacity="0.52">
        <ellipse cx="92" cy="18" rx="34" ry="11" fill="#3a9a4f" />
        <ellipse cx="128" cy="18" rx="32" ry="11" fill="#d9412b" />
      </g>

      <path
        d="M62 0 H158 Q154 2 152 7 V14 Q152 21 144 21 H76 Q68 21 68 14 V7 Q66 2 62 0 Z"
        fill="#fffdf8"
        stroke="#1f1f1f"
        strokeWidth="1.7"
        filter={`url(#${strokeId})`}
      />
      <circle
        cx="84"
        cy="11"
        r="3.4"
        fill="#d9412b"
        fillOpacity="0.24"
        stroke="#d9412b"
        strokeWidth="1.4"
      />
      <path
        d="M97 7.6 L101 14.4 L93 14.4 Z"
        fill="#3a9a4f"
        fillOpacity="0.24"
        stroke="#3a9a4f"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
      <path
        d="M107 13 C109 8, 113 8, 113 11.5 C113 14, 116 14, 118 8.5"
        fill="none"
        stroke="#1f1f1f"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <MetricText x={141} y={14} fill="#1f1f1f" bold value="42%" />

      <rect
        x="194"
        y="36"
        width="26"
        height="54"
        rx="8"
        fill="#fffdf8"
        stroke="#1f1f1f"
        strokeWidth="1.65"
        filter={`url(#${strokeId})`}
      />
      <circle
        cx="207"
        cy="51"
        r="4.8"
        fill="none"
        stroke="#3a9a4f"
        strokeWidth="1.7"
        filter={`url(#${strokeId})`}
      />
      <circle
        cx="207"
        cy="73"
        r="4.8"
        fill="none"
        stroke="#d9412b"
        strokeWidth="1.7"
        filter={`url(#${strokeId})`}
      />

      <g transform="translate(174, 44)" filter={`url(#${strokeId})`}>
        <rect
          x="0"
          y="0"
          width="16"
          height="12"
          rx="2.5"
          fill="#fffdf8"
          stroke="#1f1f1f"
          strokeWidth="1.3"
        />
        <path
          d="M1.5 2 L8 7.2 L14.5 2"
          fill="none"
          stroke="#1f1f1f"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </g>

      <rect
        x="48"
        y="46"
        width="118"
        height="54"
        rx="11"
        fill="#fffdf8"
        stroke="#1f1f1f"
        strokeWidth="1.7"
        filter={`url(#${strokeId})`}
      />
      <rect
        x="60"
        y="60"
        width="64"
        height="5.5"
        rx="2.75"
        fill="rgba(31,31,31,0.1)"
      />
      <rect
        x="60"
        y="60"
        width="40"
        height="5.5"
        rx="2.75"
        fill={`url(#${hatchGreenId})`}
      />
      <MetricText x={154} y={65.5} fill="#2c7c3e" bold value="42%" />
      <rect
        x="60"
        y="76"
        width="64"
        height="5.5"
        rx="2.75"
        fill="rgba(31,31,31,0.1)"
      />
      <rect
        x="60"
        y="76"
        width="52"
        height="5.5"
        rx="2.75"
        fill={`url(#${hatchRedId})`}
      />
      <MetricText x={154} y={81.5} fill="#b83220" bold value="84%" />
    </svg>
  );
}
