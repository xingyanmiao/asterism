//! Opt-in readers called by Constella. Only presentation facts leave this scope.
use super::*;
use agents::account::{QuotaReading, Unread};

// Reuse the desktop reader's pacing without writing its memo to disk.
pub(super) static CLAUDE_MEMO: Mutex<Option<Vec<u8>>> = Mutex::new(None);

pub(super) fn official_url(reader: &str, url: &str) -> bool {
    let dashboard = url.starts_with("https://api2.cursor.sh/aiserver.v1.DashboardService/");
    match reader {
        "claude" => matches!(
            url,
            "https://api.anthropic.com/api/oauth/usage"
                | "https://api.anthropic.com/api/oauth/profile"
        ),
        "cursor" => dashboard || url == "https://cursor.com/api/usage-summary",
        "grok-bot" => dashboard,
        "deepseek" => matches!(
            url,
            "https://api.deepseek.com/user/balance"
                | "https://platform.deepseek.com/api/v0/users/get_user_summary"
        ),
        _ => false,
    }
}

pub fn read(home: PathBuf, reader: &'static str, cursor_consent: bool) -> Value {
    present(query(home, reader, cursor_consent))
}

pub fn read_claude_desktop(home: PathBuf) -> Value {
    present(query(home, "claude-desktop", false))
}

fn present(result: Result<AccountReading, Unread>) -> Value {
    match result {
        Err(Unread::SignedOut(_)) => json!({"status":"未登录"}),
        Err(_) => json!({"status":"读取失败"}),
        Ok(reading) => {
            // Keep plan names and opaque account IDs internal to the HUD command.
            let accounts: Vec<_> = reading
                .account
                .iter()
                .chain(&reading.additional_accounts)
                .map(|row| json!({"id":row["id"],"provider":row["provider"],"plan":row["plan"]}))
                .collect();
            let reader = reading.provider;
            let quotas: Vec<_> = reading
                .quotas
                .iter()
                .map(|row| {
                    json!({
                        "id":row["id"], "vendor":row["vendor"], "name":row["name"],
                        "shortLabel":row["shortLabel"].as_str().unwrap_or_default(),
                        "status":row["status"].as_str()
                            .filter(|status| matches!(*status, "normal" | "warning" | "critical"))
                            .unwrap_or("stale"),
                        "allModels":row["allModels"].as_bool().unwrap_or(false),
                        "observedAt":row["observedAt"],
                        "usedPercent":row["usedPercent"], "resetAt":row["resetAt"],
                        "windowDurationSeconds":row["windowDurationSeconds"], "account":null,
                        "consumerSource":row["consumerSource"], "modelFamilies":row["modelFamilies"],
                        "accountId":row["accountId"], "directSpendUSD":row["directSpendUSD"],
                        "directLimitUSD":row["directLimitUSD"],
                    })
                })
                .collect();
            let balances: Vec<_> = reading.billing.iter().filter_map(|row| {
                Some(json!({"currency":row["currency"].as_str()?, "amount":row["amount"].as_f64()?}))
            }).collect();
            let daily: BTreeMap<i64, u64> =
                reading
                    .session_records
                    .iter()
                    .fold(BTreeMap::new(), |mut days, row| {
                        if let (Some(at), Some(tokens)) =
                            (row["at"].as_i64(), row["input"].as_u64())
                        {
                            let total = days.entry(at).or_default();
                            *total = total.saturating_add(tokens);
                        }
                        days
                    });
            let daily: Vec<_> = daily
                .into_iter()
                .map(|(at, tokens)| json!({"at":at,"tokens":tokens}))
                .collect();
            let status = if !quotas.is_empty() || !balances.is_empty() {
                "已安装"
            } else if reading.account.is_some()
                || !daily.is_empty()
                || matches!(reader, "claude" | "codex")
            {
                "暂无额度数据"
            } else {
                "未登录"
            };
            json!({"status":status,"quotas":quotas,"balances":balances,"daily":daily,"accounts":accounts})
        }
    }
}

fn query(
    home: PathBuf,
    reader: &'static str,
    cursor_consent: bool,
) -> Result<AccountReading, Unread> {
    let http = crate::net_proxy::current()
        .http(Client::builder())
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| Unread::from("Account HTTP client could not start".to_owned()))?;
    let mut names = vec![
        "APPDATA",
        "LOCALAPPDATA",
        "XDG_DATA_HOME",
        "XDG_CONFIG_HOME",
    ];
    match reader {
        "claude" | "claude-desktop" => names.push("CLAUDE_CONFIG_DIR"),
        "codex" => names.push("CODEX_HOME"),
        "deepseek" => names.extend(["DSH_HOME", "DEEPSEEK_API_KEY", "DEEPSEEK_BASE_URL"]),
        _ => {}
    }
    let context = AccountContext {
        constella_reader: Some(if reader == "claude-desktop" {
            "claude"
        } else {
            reader
        }),
        home,
        // Only Codex's app-server runs here; it needs a working folder.
        data_dir: std::env::temp_dir().join("constella-accounts"),
        env: names
            .into_iter()
            .filter_map(|name| Some((name.into(), std::env::var(name).ok()?)))
            .collect(),
        account_homes: Default::default(),
        http,
        children: Default::default(),
        cancelled: Default::default(),
        copilot_consent: Default::default(),
        relay_consent: Default::default(),
        quota_levels: Arc::new(Mutex::new(HashMap::from([
            (
                "cursor".into(),
                if cursor_consent {
                    QuotaReading::Full
                } else {
                    QuotaReading::Off
                },
            ),
            ("grok-bot".into(), QuotaReading::Off),
            (
                "claude".into(),
                if reader == "claude-desktop" {
                    QuotaReading::Full
                } else {
                    QuotaReading::Off
                },
            ),
        ]))),
        routes: Default::default(),
        trial_web: None,
        occasion: Default::default(),
    };
    match reader {
        "claude" => Ok(agents::claude::account::read_local_usage(&context)),
        "claude-desktop" => agents::claude::account::read_desktop_usage(&context)
            .unwrap_or_else(|| Err(Unread::SignedOut("Claude Desktop".into()))),
        "codex" => Ok(agents::codex::account::read_live_usage(&context)),
        "cursor" => agents::cursor::account::read(&context),
        "grok-bot" => agents::grok::account::read(&context),
        "deepseek" => agents::deepseek::account::read_harness(&context),
        _ => Ok(AccountReading::empty(reader)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_credentials_are_scoped_to_the_two_anthropic_oauth_endpoints() {
        for endpoint in ["usage", "profile"] {
            assert!(official_url(
                "claude",
                &format!("https://api.anthropic.com/api/oauth/{endpoint}")
            ));
        }
        for url in [
            "http://api.anthropic.com/api/oauth/usage",
            "https://api.anthropic.com.other.test/api/oauth/usage",
            "https://api.anthropic.com/api/oauth/token",
            "https://cursor.com/api/usage-summary",
        ] {
            assert!(!official_url("claude", url));
        }
    }
}
