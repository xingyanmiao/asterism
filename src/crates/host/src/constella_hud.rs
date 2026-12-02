//! Read-only HUD data. Keep remote/CLI reads outside the collector's backend lock.
use crate::{constella_settings::account_readers, service::Service};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::Path,
    sync::{Mutex, PoisonError},
    time::{Duration, Instant},
};
use tauri::{Manager, WebviewWindow};

type Readings = Mutex<Option<HashMap<&'static str, (Instant, Value)>>>;
static ACCOUNT_CACHE: Readings = Mutex::new(None);
static CLI_CACHE: Readings = Mutex::new(None);

pub(crate) fn invalidate_accounts() {
    *ACCOUNT_CACHE.lock().unwrap_or_else(PoisonError::into_inner) = None;
}

fn cached(cache: &Readings, id: &'static str, read: impl FnOnce() -> Value) -> Value {
    let mut cache = cache.lock().unwrap_or_else(PoisonError::into_inner);
    let entries = cache.get_or_insert_with(HashMap::new);
    if let Some((at, reading)) = entries.get(id) {
        if at.elapsed() < Duration::from_secs(120) {
            return reading.clone();
        }
    }
    let reading = read();
    entries.insert(id, (Instant::now(), reading.clone()));
    reading
}

fn account(home: &Path, id: &'static str) -> Value {
    let _guard = account_readers::ACCESS
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    let settings = account_readers::current();
    settings
        .read_if_enabled(id, || {
            cached(&ACCOUNT_CACHE, id, || {
                if id == "claude" {
                    agent_hud_runtime::constella_accounts::read_claude_desktop(home.to_owned())
                } else {
                    agent_hud_runtime::constella_accounts::read(
                        home.to_owned(),
                        id,
                        settings.enabled("cursor"),
                    )
                }
            })
        })
        .unwrap_or_else(|| json!({"status":"已关闭额度读取"}))
}

#[tauri::command]
pub(crate) async fn constella_hud_data(window: WebviewWindow) -> Result<Value, String> {
    if !window.state::<crate::AppState>().constella
        || !(window.label().starts_with("hud-") || window.label() == crate::constella_main::LABEL)
    {
        return Err("额度数据仅在星汇窗口中可用。".into());
    }
    tauri::async_runtime::spawn_blocking(move || read_data(&window))
        .await
        .map_err(|_| "暂时无法读取 HUD 数据。".to_owned())?
}

fn read_data(window: &WebviewWindow) -> Result<Value, String> {
    let home = agent_hud_runtime::home_directory()?;
    let mut agents = Vec::new();
    for &id in agent_hud_runtime::CONSTELLA_HUD_SOURCES {
        if id == "grok-cli" {
            continue;
        }
        let installed = agent_hud_runtime::constella_installed(&home, id)
            || (id == "grok-bot" && agent_hud_runtime::constella_installed(&home, "grok-cli"));
        if !installed {
            continue;
        }
        let mut reading = match id {
            "claude" => {
                let mut reading = account(&home, id);
                let local = cached(&CLI_CACHE, id, || {
                    agent_hud_runtime::constella_accounts::read(home.clone(), id, false)
                });
                if local["quotas"]
                    .as_array()
                    .is_some_and(|rows| !rows.is_empty())
                    && !reading["quotas"]
                        .as_array()
                        .is_some_and(|rows| !rows.is_empty())
                {
                    local
                } else {
                    let mut accounts = reading["accounts"].as_array().cloned().unwrap_or_default();
                    for row in local["accounts"].as_array().into_iter().flatten() {
                        match accounts
                            .iter_mut()
                            .find(|account| account["id"] == row["id"])
                        {
                            None => accounts.push(row.clone()),
                            Some(account) if account["plan"].is_null() => {
                                account["plan"] = row["plan"].clone()
                            }
                            _ => {}
                        }
                    }
                    reading["accounts"] = json!(accounts);
                    reading
                }
            }
            "cursor" | "grok-bot" | "deepseek" => account(&home, id),
            "antigravity" | "opencode" => {
                cached(&CLI_CACHE, id, || read_cli(id, usage_command(id, &home)))
            }
            _ => cached(&CLI_CACHE, id, || {
                agent_hud_runtime::constella_accounts::read(home.clone(), id, false)
            }),
        };
        reading["id"] = json!(id);
        agents.push(reading);
    }

    let service = window.state::<Service>();
    let mut backend = service
        .backend
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    let now = chrono::Utc::now().timestamp_millis();
    let sources = agent_hud_runtime::CONSTELLA_HUD_SOURCES;
    let mut buckets = |minutes: i64, count: i64| {
        let width = minutes * 60_000;
        let start = now.div_euclid(width) * width - (count - 1) * width;
        backend.runtime.local_query("usage_buckets", json!({
            "from":start, "to":now.max(start + 1), "bucketMinutes":minutes, "providers":sources,
        })).unwrap_or(Value::Null)
    };
    let hourly = buckets(60, 24);
    let daily = buckets(1440, 14);
    backend.runtime.constella_values(&mut agents, now);
    Ok(json!({"agents":agents,"hourly":hourly,"daily":daily,"generatedAt":now}))
}

#[cfg(target_os = "macos")]
fn usage_command(id: &str, home: &Path) -> Option<std::process::Command> {
    crate::constella_chat::dispatch::hud_usage_command(id, home).ok()
}

#[cfg(not(target_os = "macos"))]
fn usage_command(_: &str, _: &Path) -> Option<std::process::Command> {
    None
}

#[cfg(target_os = "macos")]
fn read_cli(id: &str, command: Option<std::process::Command>) -> Value {
    let fallback = if id == "opencode" {
        "已安装"
    } else {
        "读取失败"
    };
    let Some(command) = command else {
        return json!({"status":fallback});
    };
    let Ok(bytes) = crate::constella_agents::models::run_cli(command) else {
        return json!({"status":fallback});
    };
    let output = String::from_utf8_lossy(&bytes);
    if id == "opencode" {
        return json!({"status":"已安装","stats":parse_opencode(&output)});
    }
    let quotas = parse_agy(&output);
    if quotas.is_empty() {
        json!({"status":fallback})
    } else {
        json!({"status":"已安装","quotas":quotas})
    }
}

#[cfg(not(target_os = "macos"))]
fn read_cli(id: &str, _: Option<std::process::Command>) -> Value {
    json!({"status":if id == "opencode" {"已安装"} else {"读取失败"}})
}

#[cfg(any(target_os = "macos", test))]
fn parse_agy(output: &str) -> Vec<Value> {
    output
        .lines()
        .filter_map(|line| {
            let mut columns = line.split('\t').map(str::trim);
            let (group, group_key) = match columns.next()? {
                "Gemini Models" => ("Gemini Models", "gemini"),
                "Claude and GPT models" => ("Claude and GPT models", "claude-gpt"),
                _ => return None,
            };
            let families = if group_key == "gemini" {
                json!(["gemini"])
            } else {
                json!(["claude", "gpt"])
            };
            let (window, seconds) = match columns.next()? {
                "Weekly Limit Remaining" => ("weekly", 604800),
                "Five Hour Limit Remaining" => ("5h", 18000),
                _ => return None,
            };
            let remaining: f64 = columns.next()?.strip_suffix('%')?.parse().ok()?;
            if !(0.0..=100.0).contains(&remaining) {
                return None;
            }
            let reset = chrono::DateTime::parse_from_rfc3339(columns.next()?).ok()?;
            let reset = (reset.timestamp() > 0).then(|| reset.to_rfc3339());
            let used = 100.0 - remaining;
            let status = if used >= 90.0 {
                "critical"
            } else if used >= 70.0 {
                "warning"
            } else {
                "normal"
            };
            Some(json!({
                "id":format!("antigravity:{group_key}:{window}"),"vendor":"antigravity",
                "name":format!("{group} · {window}"),"group":group,
                "windowDurationSeconds":seconds,"usedPercent":used,"resetAt":reset,
                "status":status,"account":null,"source":"antigravity_cli",
                "consumerSource":"antigravity","modelFamilies":families,
                "shortLabel":window,"allModels":false,
            }))
        })
        .collect()
}

#[cfg(any(target_os = "macos", test))]
fn parse_opencode(output: &str) -> Option<Value> {
    let mut stats = serde_json::Map::new();
    for line in output.lines() {
        let line = line.trim_matches(|c: char| c.is_whitespace() || matches!(c, '│' | '|'));
        let working = line.replace(['│', '|', ':'], " ");
        let Some((label, value)) = working.trim().rsplit_once(char::is_whitespace) else {
            continue;
        };
        let field = match label.trim().to_ascii_lowercase().as_str() {
            "sessions" | "total sessions" => "sessions",
            "messages" | "total messages" => "messages",
            "tokens" | "total tokens" => "tokens",
            "input" | "input tokens" => "inputTokens",
            "output" | "output tokens" => "outputTokens",
            "cache read" | "cache reads" | "cache read tokens" => "cacheReadTokens",
            "cache write" | "cache writes" | "cache write tokens" => "cacheWriteTokens",
            _ => continue,
        };
        let number = value.replace(',', "");
        let (digits, multiplier) = match number.as_bytes().last() {
            Some(b'K' | b'k') => (&number[..number.len() - 1], 1_000.0),
            Some(b'M' | b'm') => (&number[..number.len() - 1], 1_000_000.0),
            Some(b'B' | b'b') => (&number[..number.len() - 1], 1_000_000_000.0),
            _ => (number.as_str(), 1.0),
        };
        if let Ok(number) = digits.parse::<f64>() {
            let result = number * multiplier;
            if (0.0..u64::MAX as f64).contains(&result) {
                stats.entry(field).or_insert(json!(result.round() as u64));
            }
        }
    }
    (!stats.is_empty()).then_some(Value::Object(stats))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_agy_groups_and_converts_remaining_to_used() {
        let rows = parse_agy(concat!(
            "Gemini Models\tWeekly Limit Remaining\t69%\t2026-12-08T06:05:47Z\n",
            "Gemini Models\tFive Hour Limit Remaining\t41%\t2026-12-02T17:22:20Z\n",
            "Claude and GPT models\tWeekly Limit Remaining\t59%\t2026-12-09T09:06:45Z\n",
            "Claude and GPT models\tFive Hour Limit Remaining\t100%\t1970-01-01T00:00:00Z\n",
            "Gemini Models\tWeekly Limit Remaining\t101%\t2026-12-08T06:05:47Z\n",
        ));
        assert_eq!(rows.len(), 4);
        assert_eq!(rows[0]["usedPercent"], 31.0);
        assert_eq!(rows[1]["windowDurationSeconds"], 18000);
        assert_eq!(rows[2]["group"], "Claude and GPT models");
        assert_eq!(rows[3]["resetAt"], Value::Null);
    }

    #[test]
    fn parses_stats_and_ignores_unknown_output() {
        assert_eq!(
            parse_opencode(
                "│ Sessions      │ 1,234 │\nTotal Messages   12\nInput Tokens   1.25M\n"
            ),
            Some(json!({"sessions":1234,"messages":12,"inputTokens":1250000}))
        );
        assert_eq!(parse_opencode("No data available"), None);
    }
}
