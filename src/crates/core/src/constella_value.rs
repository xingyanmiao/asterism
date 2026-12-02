//! Local quota valuation using the same ledger and price catalog as Statistics.
use super::*;
use crate::database::quota_link::QuotaLink;

fn window_start(row: &Value, now: i64) -> Option<i64> {
    let reset = metering::date_ms(row["resetAt"].as_str()?)?;
    let seconds = row["windowDurationSeconds"].as_f64()?;
    if reset <= now || seconds <= 0.0 || seconds > 31.0 * 86_400.0 {
        return None;
    }
    let start = reset.checked_sub((seconds * 1000.0).round() as i64)?;
    (start <= now).then_some(start)
}

fn estimate(used: Option<f64>, spent: Option<f64>, limit: Option<f64>) -> Value {
    let used = used.filter(|used| (5.0..=100.0).contains(used));
    let (full, quality) = match (limit, spent, used) {
        (Some(limit), _, _) => (Some(limit), Some("direct")),
        (_, Some(spent), Some(used)) => (
            Some(spent / (used / 100.0)),
            Some(if used <= 20.0 { "rough" } else { "estimated" }),
        ),
        _ => (None, None),
    };
    json!({"spentUSD":spent,"fullValueUSD":full,"estimateQuality":quality})
}

impl AgentHudCore {
    /// Enrich Constella's opt-in readings without enabling the account service
    /// or publishing account identities in its snapshot.
    pub fn constella_values(&mut self, agents: &mut [Value], now: i64) {
        self.ensure_usage_projection();
        let _ = self.prepare_meters();
        let accounts: Vec<_> = agents
            .iter()
            .flat_map(
                |agent| match agent["accounts"].as_array().filter(|rows| !rows.is_empty()) {
                    Some(rows) => rows.clone(),
                    None => vec![json!({"provider":agent["id"]})],
                },
            )
            .collect();
        let references: Vec<_> = accounts.iter().collect();
        let plan_value = self.plan_value_for(&references, &[], now, |_, _| true).ok();

        let earliest = agents
            .iter()
            .filter_map(|agent| agent["quotas"].as_array())
            .flatten()
            .filter(|row| QuotaLink::of(row).is_some() && row["vendor"] != "cursor")
            .filter_map(|row| window_start(row, now))
            .min();
        let events = earliest.and_then(|from| {
            let paths = self
                .usage_projection
                .as_ref()?
                .selected
                .iter()
                .map(|path| path.to_string_lossy().into_owned())
                .collect::<Vec<_>>();
            metering::query_events_between(self.database.as_ref()?, &paths, from, now + 1).ok()
        });
        let pending = self.pending_meter_bounds();
        let stored_issue = self.storage_issue.is_some();

        for agent in agents {
            let id = agent["id"].as_str().unwrap_or_default().to_owned();
            let mut values = plan_value
                .iter()
                .filter_map(|result| result["accounts"].as_array())
                .flatten()
                .filter(|row| row["provider"] == id);
            let plan = values.next();
            let shared = values.next().is_some();
            agent["planValue"] = json!({
                "apiValueUSD": plan.and_then(|row| row["value"]["amounts"]["USD"].as_f64()),
                "monthlyUSD": (!shared).then(|| plan.and_then(|row| row["plan"]["monthlyUSD"].as_f64())).flatten(),
                "ratio": plan.and_then(|row| row["ratio"].as_f64()),
                "partial": plan.is_some_and(|row| row["partial"] == true),
            });
            agent.as_object_mut().unwrap().remove("accounts");

            for row in agent["quotas"].as_array_mut().into_iter().flatten() {
                let direct = row["directLimitUSD"].as_f64();
                let spent = row["directSpendUSD"].as_f64().or_else(|| {
                    if !matches!(id.as_str(), "claude" | "codex" | "antigravity")
                        || shared
                        || stored_issue
                    {
                        return None;
                    }
                    let start = window_start(row, now)?;
                    let link = QuotaLink::of(row)?;
                    let sources = link.sources()?;
                    if sources.iter().any(|source| {
                        pending
                            .get(source)
                            .is_some_and(|latest| latest.is_none_or(|at| at >= start))
                    }) {
                        return None;
                    }

                    let mut pico = None;
                    for call in events.as_ref()?.iter().filter(|call| {
                        call.at >= start
                            && call.usage.total() > 0
                            && sources.contains(&call.source.as_str())
                    }) {
                        if !call.model.contains('#')
                            && (call.model.is_empty()
                                || call.model.eq_ignore_ascii_case("unknown")
                                || call.model.starts_with("Antigravity model "))
                        {
                            return None;
                        }
                        if link.matches(&call.source, &call.model) {
                            let price = pricing::cost_at(
                                &call.source,
                                &call.model,
                                &metering::price_tokens(call.usage),
                                true,
                                self.price_regions.region(&call.source, &call.model),
                                Some(call.at),
                            )
                            .filter(|cost| cost.currency == "USD")?
                            .amount_pico;
                            pico = Some(pico.unwrap_or(0) + price);
                        }
                    }
                    pico.map(|pico| pico as f64 / 1e12)
                });
                let value = estimate(row["usedPercent"].as_f64(), spent, direct);
                let object = row.as_object_mut().unwrap();
                for key in [
                    "consumerSource",
                    "modelFamilies",
                    "accountId",
                    "directSpendUSD",
                    "directLimitUSD",
                ] {
                    object.remove(key);
                }
                object.extend(value.as_object().unwrap().clone());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extrapolates_only_at_five_percent_or_more() {
        let below = estimate(Some(4.99), Some(2.0), None);
        assert_eq!(below["spentUSD"], 2.0);
        assert!(below["fullValueUSD"].is_null());
        assert!(below["estimateQuality"].is_null());
        for (used, full, quality) in [
            (5.0, 40.0, "rough"),
            (20.0, 10.0, "rough"),
            (25.0, 8.0, "estimated"),
        ] {
            let value = estimate(Some(used), Some(2.0), None);
            assert_eq!(value["fullValueUSD"], full);
            assert_eq!(value["estimateQuality"], quality);
        }
    }

    #[test]
    fn missing_local_usage_leaves_the_estimate_empty() {
        let value = estimate(Some(50.0), None, None);
        assert!(value.as_object().unwrap().values().all(Value::is_null));
    }

    #[test]
    fn uses_a_reported_dollar_limit_even_below_five_percent() {
        let value = estimate(Some(1.0), Some(0.2), Some(20.0));
        assert_eq!(
            value,
            json!({"spentUSD":0.2,"fullValueUSD":20.0,"estimateQuality":"direct"})
        );
    }
}
