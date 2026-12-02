/* Auto-hide for a Simple HUD, a section of its own: whether it steps back
 * against its edge while nothing needs it, what it leaves there, and, when
 * that is a bar, the bar's length, thickness and colour. The glow round the
 * bar is the Glow section's. */
import type { HUDConfig, RestStyle } from "@agent-hud/hud/model";
import { useFormat } from "@agent-hud/ui/format-context";
import { Row, Section } from "../SettingsPrimitives";
import { Segments, ToggleRow } from "../SettingsControls";
import { displayControls, type DisplayProps } from "./controls";

/** The automatic swatch: light on a dark HUD, dark on a light one. */
const AUTOMATIC = "linear-gradient(135deg, #f2f2f7 50%, #1c1c1e 50%)";

/** What each choice leaves at the edge, in a sentence. */
function restSubtitle(
  style: RestStyle,
  t: DisplayProps["t"],
  zh: boolean,
): string {
  switch (style) {
    case "bar":
      return t(
        "Only a bar stays, in the colour below, with the glow round it.",
      );
    case "hidden":
      return t("Nothing stays on screen.");
    default:
      return zh
        ? "贴在屏幕边上，平时只留图标，鼠标移上展开数字。"
        : "Only the logos stay at the screen edge; hover to expand numbers.";
  }
}

/** The bar's colours: automatic, then system colours that no usage level
 * wears (yellow and red mean a limit is near). */
function barColours(t: DisplayProps["t"]): [string, string][] {
  return [
    ["auto", t("Automatic")],
    ["#ffffff", t("White")],
    ["#8e8e93", t("Graphite")],
    ["#0a84ff", t("Blue")],
    ["#bf5af2", t("Purple")],
    ["#ff375f", t("Pink")],
    ["#30d158", t("Green")],
  ];
}

/** Side-notch / auto-hide, for a Simple HUD only. */
export function AutoHideSection({ config, update, t }: DisplayProps) {
  const { language } = useFormat();
  if (config.mode !== "simple") return null;
  const zh = language.startsWith("zh");
  return (
    <Section title={zh ? "侧刘海" : "Side notch"}>
      <RestRows config={config} update={update} t={t} zh={zh} />
    </Section>
  );
}

function RestRows({ config, update, t, zh }: DisplayProps & { zh: boolean }) {
  const { slider, pt } = displayControls({ config, update, t });
  // `dock`, saved by an earlier build, leaves the logos once Auto-hide is on.
  const style: RestStyle =
    config.restStyle === "dock" ? "logos" : config.restStyle;
  return (
    <>
      <ToggleRow
        title={
          zh
            ? "侧刘海：平时只显示图标，悬停展开"
            : "Side notch: icons only until hovered"
        }
        subtitle={
          zh
            ? "开启后贴边收起为图标窄条，鼠标移上展开数字；关闭后数字常驻。"
            : "Fold to an icons-only edge strip at rest and expand on hover. Turn off to keep numbers visible."
        }
        checked={config.autoHide}
        change={(autoHide) =>
          update(
            autoHide && config.restStyle === "dock"
              ? { autoHide, restStyle: "logos" }
              : { autoHide },
          )
        }
      />
      {config.autoHide && (
        <Row title={t("At the edge")} subtitle={restSubtitle(style, t, zh)}>
          <Segments
            label={t("At the edge")}
            value={style}
            options={[
              ["logos", zh ? "仅图标" : t("Logos")],
              ["bar", t("Bar")],
              ["hidden", t("Nothing")],
            ]}
            change={(value) =>
              update({ restStyle: value as HUDConfig["restStyle"] })
            }
          />
        </Row>
      )}
      {config.autoHide && style === "bar" && (
        <>
          {slider("restBarLength", t("Length"), 24, 240, 4, pt)}
          {slider("restBarThickness", t("Thickness"), 0, 10, 1, pt)}
          <Row title={t("Colour")}>
            <div
              role="radiogroup"
              aria-label={t("Colour")}
              className="settings-swatches"
            >
              {barColours(t).map(([value, name]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={config.restBarColor === value}
                  aria-label={name}
                  title={name}
                  className="settings-swatch"
                  style={{ background: value === "auto" ? AUTOMATIC : value }}
                  onClick={() => update({ restBarColor: value })}
                />
              ))}
            </div>
          </Row>
        </>
      )}
    </>
  );
}
