import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { vendorKey } from "@agent-hud/hud/model";
import { HUDArtwork } from "@agent-hud/hud/HUDArtwork";
import type {
  ConstellaHudAgent,
  ConstellaHudData,
  ConstellaQuotaWindow,
} from "@agent-hud/hud/constella-hud-data";
import { useFormat } from "@agent-hud/ui/format-context";
import { forecast, locale, quotaPercentLabel } from "@agent-hud/ui/format";
// The HUD package does not export this formatter.
import { formatQuotaFullValue } from "@agent-hud/hud/constella-value-format";

import { StatisticsWindow } from "../StatisticsWindow";
import type { SettingsPaneProps } from "../settings/SettingsPrimitives";
import { UsagePrices } from "./UsagePrices";

export type UsageTarget = { id: string; name: string };

type UsageRow = Pick<ConstellaHudAgent, "status" | "windows"> & UsageTarget;

// The Constella HUD rolls Grok CLI's readings into Grok Bot.
function providerKey(id: string) {
  return id === "grok-cli" ? vendorKey("grok-bot") : vendorKey(id);
}

export function ConstellaUsage({
  snapshot,
  hud,
  prices,
  target,
  ...props
}: Omit<
  ComponentProps<typeof StatisticsWindow>,
  "overview" | "footer" | "coveredLiveQuotas"
> & {
  hud: ConstellaHudData | null;
  prices: SettingsPaneProps | null;
  target: UsageTarget | null;
}) {
  const usageRows = useMemo(() => {
    const rows: UsageRow[] = (hud?.agents ?? []).map((agent) => ({
      ...agent,
      windows: [...agent.windows],
    }));
    const byVendor = new Map(rows.map((row) => [providerKey(row.id), row]));
    for (const quota of snapshot?.quotas ?? []) {
      const key = providerKey(quota.vendor);
      let row = byVendor.get(key);
      if (!row) {
        const provider = snapshot?.providers.find(
          (item) => item.id === quota.vendor,
        );
        row = {
          id: quota.vendor,
          name: provider?.name ?? quota.vendor,
          status: "",
          windows: [],
        };
        rows.push(row);
        byVendor.set(key, row);
      }
      const existing = row.windows.findIndex(
        (window) => window.id === quota.id,
      );
      if (existing === -1) row.windows.push(quota);
      else if (
        row.windows[existing].status === "stale" &&
        quota.status !== "stale"
      )
        row.windows[existing] = quota;
    }
    return rows;
  }, [hud, snapshot]);
  const targetRow =
    target &&
    usageRows.find((row) => providerKey(row.id) === providerKey(target.id));
  const visibleUsageRows =
    target && !targetRow
      ? [...usageRows, { ...target, windows: [], status: "" }]
      : usageRows;
  const coveredLiveQuotas = useMemo(
    () =>
      new Set(
        usageRows.flatMap((row) =>
          row.windows
            .filter(
              (window) =>
                window.usedPercent != null && window.status !== "stale",
            )
            .map((window) => window.id),
        ),
      ),
    [usageRows],
  );

  return (
    <StatisticsWindow
      {...props}
      snapshot={snapshot}
      overview={
        <UsageOverview
          rows={visibleUsageRows}
          active={props.windowActive}
          light={props.theme === "light"}
          targetId={(targetRow ?? target)?.id ?? null}
          loading={!hud && !snapshot && !props.error}
        />
      }
      footer={<UsagePrices settings={prices} active={props.windowActive} />}
      coveredLiveQuotas={coveredLiveQuotas}
    />
  );
}

function UsageOverview({
  rows,
  active,
  light,
  targetId,
  loading,
}: {
  rows: UsageRow[];
  active: boolean;
  light: boolean;
  targetId: string | null;
  loading: boolean;
}) {
  const { language } = useFormat();
  const [now, setNow] = useState(Date.now);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const targetRow = useRef<HTMLLIElement>(null);
  const reachedTarget = useRef<string | null>(null);
  const hasTarget = rows.some((row) => row.id === targetId);

  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [active]);

  useEffect(() => {
    if (!targetId) reachedTarget.current = null;
    if (
      !active ||
      !targetId ||
      !hasTarget ||
      reachedTarget.current === targetId
    )
      return;
    reachedTarget.current = targetId;
    targetRow.current?.scrollIntoView({ block: "center", behavior: "instant" });
    setHighlighted(targetId);
  }, [active, hasTarget, targetId]);

  useEffect(() => {
    if (!highlighted) return;
    const timer = window.setTimeout(() => setHighlighted(null), 2400);
    return () => window.clearTimeout(timer);
  }, [highlighted]);

  return (
    <section className="constella-usage-overview" aria-label="各家额度总览">
      <h2>各家额度总览</h2>
      {rows.length ? (
        <ul className="constella-usage-providers">
          {rows.map(({ id, name, windows, status }) => (
            <li
              key={id}
              ref={targetId === id ? targetRow : undefined}
              className="constella-usage-provider"
              data-highlighted={highlighted === id || undefined}
            >
              <strong>
                <HUDArtwork source={id} size={18} light={light} />
                {name}
              </strong>
              {windows.length ? (
                <ul className="constella-usage-windows">
                  {windows.map((quota) => (
                    <QuotaWindow
                      key={quota.id}
                      quota={quota}
                      now={now}
                      language={language}
                    />
                  ))}
                </ul>
              ) : (
                <span
                  className="constella-usage-status"
                  data-error={
                    status && /失败|错误|无法|error|failed/i.test(status)
                      ? "true"
                      : undefined
                  }
                >
                  {status || (loading ? "正在读取额度…" : "暂无额度数据")}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p role="status">{loading ? "正在读取额度…" : "暂无额度数据"}</p>
      )}
    </section>
  );
}

function QuotaWindow({
  quota,
  now,
  language,
}: {
  quota: ConstellaQuotaWindow;
  now: number;
  language: ReturnType<typeof useFormat>["language"];
}) {
  const stale = quota.status === "stale";
  const resetAt = quota.resetAt ? Date.parse(quota.resetAt) : NaN;
  const seconds = (resetAt - now) / 1000;
  const reset = !Number.isFinite(seconds)
    ? "暂无重置时间"
    : seconds <= 0
      ? "即将重置"
      : `${forecast(seconds, language)}后重置`;
  const estimate = stale ? null : formatQuotaFullValue(quota, language);
  const pct =
    !stale && quota.usedPercent != null && Number.isFinite(quota.usedPercent)
      ? Math.max(0, Math.min(100, quota.usedPercent))
      : null;
  const tone = pct == null ? undefined : pct >= 70 ? "high" : "ok";
  return (
    <li>
      <div>
        <span title={quota.name}>
          {[quota.account, quota.group, quota.shortLabel || quota.name]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <strong data-tone={tone} data-stale={stale || undefined}>
          {stale
            ? "读数已过期"
            : quota.usedPercent == null
              ? "暂无读数"
              : `已用 ${quotaPercentLabel(quota.usedPercent, "consumed")}`}
        </strong>
      </div>
      {pct != null && (
        <div
          className="constella-usage-bar"
          data-tone={tone}
          aria-hidden="true"
        >
          <span style={{ width: `${pct}%` }} />
        </div>
      )}
      <span
        title={
          Number.isFinite(resetAt)
            ? new Date(resetAt).toLocaleString(locale(language))
            : undefined
        }
      >
        {reset}
      </span>
      {estimate && <span title={estimate.tooltip}>{estimate.text}</span>}
    </li>
  );
}
