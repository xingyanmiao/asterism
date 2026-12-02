// Bottom "套餐价值" summary card inside the click-opened Constella detail panel.
import { useFormat } from "@agent-hud/ui/format-context";
import type { ConstellaPlanValue } from "../constella-hud-data";
import { formatPlanValue } from "../constella-value-format";
import { useGround } from "../ground";
import { hudPalette } from "../tokens";

export function ConstellaPlanValueCard({
  planValue,
  light,
}: {
  planValue: ConstellaPlanValue | null | undefined;
  light: boolean;
}) {
  const { language } = useFormat();
  const ground = useGround(light);
  const colors = hudPalette(ground);
  const copy = formatPlanValue(planValue, language);

  if (!copy) return null;

  return (
    <section
      className="hud-constella-plan-value"
      style={{
        display: "grid",
        gap: 4,
        padding: "10px 12px",
        borderRadius: 12,
        background: colors.card,
        boxShadow: `inset 0 0 0 1px ${colors.divider}`,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <strong style={{ fontSize: 12, fontWeight: 600, color: colors.text }}>
          {copy.title}
        </strong>
        {copy.note && (
          <span
            style={{
              fontSize: 10,
              color: colors.tertiary,
              padding: "1px 6px",
              borderRadius: 999,
              background: colors.track,
            }}
          >
            {copy.note}
          </span>
        )}
      </div>
      <div
        style={{
          fontSize: 11,
          lineHeight: 1.45,
          color: colors.secondary,
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {copy.text}
      </div>
    </section>
  );
}
