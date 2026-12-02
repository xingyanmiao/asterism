use super::{FAILED, OUTPUT_LIMIT};
use serde::Deserialize;

#[derive(Deserialize)]
struct Output {
    result: Option<String>,
    #[serde(default)]
    is_error: bool,
    #[serde(default)]
    usage: Usage,
    total_cost_usd: Option<f64>,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Usage {
    input_tokens: u64,
    output_tokens: u64,
    cache_creation_input_tokens: u64,
    cache_read_input_tokens: u64,
}

impl Usage {
    fn total(&self) -> u64 {
        self.input_tokens
            .saturating_add(self.output_tokens)
            .saturating_add(self.cache_creation_input_tokens)
            .saturating_add(self.cache_read_input_tokens)
    }
}

pub(super) fn parse(
    stdout: &[u8],
    success: bool,
) -> Result<(String, u64, Option<f64>), &'static str> {
    if stdout.len() as u64 > OUTPUT_LIMIT {
        return Err(FAILED);
    }
    let output: Output = serde_json::from_slice(stdout).map_err(|_| FAILED)?;
    let body = output
        .result
        .filter(|result| !result.trim().is_empty())
        .ok_or(FAILED)?;
    if output.is_error || !success || body.contains('\0') || body.len() > 64 * 1024 {
        return Err(FAILED);
    }
    Ok((body, output.usage.total(), output.total_cost_usd))
}

pub(super) fn circuit_reason(stdout: &[u8], stderr: &[u8]) -> Option<&'static str> {
    let stdout = String::from_utf8_lossy(stdout).to_lowercase();
    let stderr = String::from_utf8_lossy(stderr).to_lowercase();
    let contains = |needles: &[&str]| {
        needles
            .iter()
            .any(|s| stdout.contains(s) || stderr.contains(s))
    };
    if contains(&[
        "not logged in",
        "please run /login",
        "authentication_error",
        "oauth token has expired",
        "login expired",
        "unauthorized",
        "invalid authentication",
        "未登录",
        "登录过期",
        "登录已过期",
    ]) {
        Some("Claude 未登录或登录已过期，已关闭真实叫醒。请在 Claude 官方 CLI 中重新登录后再打开。")
    } else if contains(&[
        "usage limit",
        "rate_limit_error",
        "rate limit",
        "credit balance is too low",
        "out of credits",
        "hit your limit",
        "usage quota",
        "quota exceeded",
        "额度用尽",
        "额度已用完",
    ]) {
        Some("Claude 的额度已到上限，已关闭真实叫醒。额度恢复后可手动打开。")
    } else {
        None
    }
}
