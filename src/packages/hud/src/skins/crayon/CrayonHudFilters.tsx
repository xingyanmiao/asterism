/**
 * HUD 蜡笔皮肤专用 SVG 滤镜定义（仅在 skin === "crayon" 时挂载）。
 * 只作用于外框描边、刘海轮廓、额度环与蜡笔晕染层，绝不加在数字或正文文字上。
 * 不使用 display: none，确保 macOS WKWebView 正常解析滤镜。
 */
import "./crayon-hud.css";
import "./crayon-hud-panels.css";

export function CrayonHudFilters() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="0"
      height="0"
      style={{
        position: "fixed",
        width: 0,
        height: 0,
        overflow: "hidden",
        pointerEvents: "none",
        opacity: 0,
      }}
    >
      <defs>
        <filter
          id="hud-crayon-stroke"
          x="-16%"
          y="-16%"
          width="132%"
          height="132%"
          colorInterpolationFilters="sRGB"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.038"
            numOctaves="3"
            seed="7"
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale="1.65"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>

        <filter
          id="hud-crayon-stroke-sm"
          x="-22%"
          y="-22%"
          width="144%"
          height="144%"
          colorInterpolationFilters="sRGB"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.068"
            numOctaves="2"
            seed="13"
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale="1.1"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>

        <filter
          id="hud-crayon-smudge"
          x="-20%"
          y="-20%"
          width="140%"
          height="140%"
          colorInterpolationFilters="sRGB"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.048"
            numOctaves="3"
            seed="19"
            result="grain"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="grain"
            scale="4.2"
            xChannelSelector="R"
            yChannelSelector="G"
            result="rubbed"
          />
          <feGaussianBlur in="rubbed" stdDeviation="0.85" />
        </filter>
      </defs>
    </svg>
  );
}
