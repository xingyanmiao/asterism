import { useState } from "react";
import { PricesPane } from "../settings/PricesPane";
import type { SettingsPaneProps } from "../settings/SettingsPrimitives";
import { ViewErrorBoundary } from "../ViewErrorBoundary";

export function UsagePrices({
  settings,
  active,
}: {
  settings: SettingsPaneProps | null;
  active: boolean;
}) {
  const [loaded, setLoaded] = useState(false);
  return (
    <details
      className="constella-usage-prices"
      data-guide={active ? "valuation-prices" : undefined}
      onToggle={(event) => {
        if (event.currentTarget.open) setLoaded(true);
      }}
    >
      <summary>估值单价</summary>
      <p>这些是官方 API 标价，只用来估算花费，不影响实际计费</p>
      {loaded && (
        <ViewErrorBoundary>
          {settings ? <PricesPane {...settings} /> : <p>暂无单价数据</p>}
        </ViewErrorBoundary>
      )}
    </details>
  );
}
