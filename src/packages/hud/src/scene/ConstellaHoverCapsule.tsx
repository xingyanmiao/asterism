// Layer 2 (Hover): sleek capsule beside the hovered AI row listing ALL quota windows.
// Never displays token usage. Supports single-line pill and grouped/multi-row capsules.
import { useFormat } from "@agent-hud/ui/format-context";
import type { Language, QuotaDisplay } from "@agent-hud/ui/format";
import type { ConstellaHudAgent } from "../constella-hud-data";
import {
  buildConstellaHoverContent,
  type ConstellaHoverGroup,
} from "../constella-hover-logic";
import { labelWidth } from "../geometry";
import { useGround, useMarkLevelText } from "../ground";
import type { HUDEdge } from "../model";
import { hudPalette } from "../tokens";

const MAX_ITEMS_PER_ROW = 3;

function splitRows(group: ConstellaHoverGroup): ConstellaHoverGroup[] {
  if (group.items.length <= MAX_ITEMS_PER_ROW) return [group];
  const rows: ConstellaHoverGroup[] = [];
  for (let i = 0; i < group.items.length; i += MAX_ITEMS_PER_ROW) {
    rows.push({
      id: `${group.id}-${i}`,
      title: i === 0 ? group.title : undefined,
      items: group.items.slice(i, i + MAX_ITEMS_PER_ROW),
    });
  }
  return rows;
}

/** Measure the hover capsule's exact width and height for single-row or grouped windows. */
export function constellaPeekSize(
  agent: ConstellaHudAgent,
  scale: number,
  language: Language,
  tuck: number,
  display?: QuotaDisplay,
  now = Date.now(),
): { width: number; height: number } {
  const content = buildConstellaHoverContent(agent, now, language, display);
  const font = Math.round(10 * scale);
  const gap = Math.round(5 * scale);
  const spacing = Math.round(12 * scale);
  const padX = Math.round(12 * scale);

  if (!content.groups.length) {
    const statusW = labelWidth(content.statusText ?? "暂无额度数据", font);
    return {
      width: Math.max(
        96,
        Math.min(420 + tuck, Math.ceil(statusW + padX * 2 + 8 + tuck)),
      ),
      height: Math.round(28 * scale),
    };
  }

  const rows = content.groups.flatMap(splitRows);
  const titleWidths = rows.map((row) =>
    row.title ? labelWidth(row.title, font) + Math.round(8 * scale) : 0,
  );
  const maxTitle = Math.max(0, ...titleWidths);
  const badgeW = content.statusText
    ? labelWidth(content.statusText, Math.round(9 * scale)) +
      Math.round(16 * scale)
    : 0;

  let widest = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const itemsW =
      row.items.reduce(
        (sum, item) =>
          sum +
          labelWidth(item.label, font) +
          gap +
          labelWidth(item.value, font) +
          2,
        0,
      ) +
      spacing * Math.max(0, row.items.length - 1);
    const rowW = maxTitle + itemsW + (i === 0 ? badgeW : 0);
    if (rowW > widest) widest = rowW;
  }

  const width = Math.max(
    112,
    Math.min(520 + tuck, Math.ceil(widest + padX * 2 + 8 + tuck)),
  );
  const height =
    rows.length <= 1
      ? Math.round(28 * scale)
      : Math.round((rows.length * 20 + 12) * scale);
  return { width, height };
}

export function ConstellaHoverCapsule({
  agent,
  scale,
  light = false,
  tuck = 0,
  edge = "top",
}: {
  agent: ConstellaHudAgent;
  scale: number;
  light?: boolean;
  tuck?: number;
  edge?: HUDEdge;
}) {
  const ground = useGround(light);
  const colors = hudPalette(ground);
  const levelColor = useMarkLevelText(light);
  const { quotaDisplay, language } = useFormat();
  const content = buildConstellaHoverContent(
    agent,
    Date.now(),
    language,
    quotaDisplay,
  );
  const font = Math.round(10 * scale);
  const gap = Math.round(5 * scale);
  const spacing = Math.round(12 * scale);
  const padX = Math.round(12 * scale);
  const rows = content.groups.flatMap(splitRows);
  const hasTitles = rows.some((row) => Boolean(row.title));

  const padStyle = {
    paddingLeft: edge === "left" ? padX + tuck : padX,
    paddingRight: edge === "right" ? padX + tuck : padX,
  };

  if (!rows.length) {
    return (
      <div
        className="hud-constella-hover-capsule"
        style={{
          ...padStyle,
          display: "flex",
          alignItems: "center",
          height: "100%",
          fontSize: font,
          color: colors.secondary,
          whiteSpace: "nowrap",
        }}
      >
        {content.statusText ?? "暂无额度数据"}
      </div>
    );
  }

  return (
    <div
      className="hud-constella-hover-capsule"
      style={{
        ...padStyle,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: Math.round(4 * scale),
        height: "100%",
        fontSize: font,
        whiteSpace: "nowrap",
      }}
    >
      {rows.map((row, rowIndex) => (
        <div
          key={row.id}
          style={{
            display: "flex",
            alignItems: "center",
            gap: spacing,
            lineHeight: 1.25,
          }}
        >
          {hasTitles && (
            <span
              style={{
                minWidth: Math.round(62 * scale),
                color: colors.secondary,
                fontWeight: 500,
              }}
            >
              {row.title ?? ""}
            </span>
          )}
          {rowIndex === 0 && content.statusText && (
            <span
              style={{
                padding: "1px 6px",
                borderRadius: 999,
                fontSize: Math.round(9 * scale),
                fontWeight: 600,
                background: colors.card,
                color: colors.okText,
              }}
            >
              {content.statusText}
            </span>
          )}
          {row.items.map((item) => (
            <span
              key={item.id}
              style={{
                display: "inline-flex",
                alignItems: "baseline",
                gap,
              }}
            >
              <span style={{ color: colors.secondary }}>{item.label}</span>
              <strong
                style={{
                  fontWeight: 600,
                  fontVariantNumeric: "tabular-nums",
                  color: item.missing
                    ? colors.tertiary
                    : levelColor(item.level),
                }}
              >
                {item.value}
              </strong>
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
