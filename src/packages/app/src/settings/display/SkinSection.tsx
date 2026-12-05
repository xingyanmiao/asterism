/* 设置 → HUD 显示顶部的「风格」切换（经典 / 蜡笔），带两张迷你预览图，
 * 切换后通过 update({ skin }) 立即同步到所有 HUD 窗口，无需重启。 */
import { useId, type ReactNode } from "react";
import { resolveHUDSkin, type HUDSkin } from "@agent-hud/hud/model";
import { useFormat } from "@agent-hud/ui/format-context";
import { Section } from "../SettingsPrimitives";
import type { DisplayProps } from "./controls";
import { ClassicPreview } from "./SkinPreviews";
import { CrayonPreview } from "./CrayonSkinPreview";
import "./skin-section.css";

export function SkinSection({ config, update }: DisplayProps) {
  const { language } = useFormat();
  const zh = language.startsWith("zh");
  const uid = useId().replaceAll(":", "");
  const activeSkin = resolveHUDSkin(config.skin);

  const options: {
    id: HUDSkin;
    title: string;
    desc: string;
    preview: ReactNode;
  }[] = [
    {
      id: "classic",
      title: zh ? "经典" : "Classic",
      desc: zh ? "原有暗色质感与柔和光晕" : "Original look and ambient glow",
      preview: <ClassicPreview uid={uid} />,
    },
    {
      id: "crayon",
      title: zh ? "蜡笔" : "Crayon",
      desc: zh
        ? "暖白画纸、手绘描边与蜡笔晕染"
        : "Warm paper, hand-drawn strokes and soft smudge",
      preview: <CrayonPreview uid={uid} />,
    },
  ];

  return (
    <Section
      anchor="hud-skin"
      title={zh ? "风格" : "Style"}
      footer={
        zh
          ? "切换后 HUD 立即换皮，无需重启；经典风格保留原有外观与行为。"
          : "Switches the HUD immediately without restarting. Classic keeps the original look and behavior."
      }
    >
      <div
        className="settings-skin-grid"
        role="radiogroup"
        aria-label={zh ? "HUD 风格" : "HUD style"}
      >
        {options.map((option) => {
          const selected = activeSkin === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              className="settings-skin-option"
              onClick={() => {
                if (!selected) update({ skin: option.id });
              }}
            >
              <div className="settings-skin-stage">{option.preview}</div>
              <div className="settings-skin-meta">
                <span className="settings-skin-text">
                  <span className="settings-skin-title">{option.title}</span>
                  <span className="settings-skin-desc">{option.desc}</span>
                </span>
                <span className="settings-skin-radio" aria-hidden="true">
                  <span className="settings-skin-radio-dot" />
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </Section>
  );
}
