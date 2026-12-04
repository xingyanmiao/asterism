mod alpaca;
mod credentials;
mod limits;

use std::{path::PathBuf, sync::Mutex};

use serde::Serialize;

use self::{
    alpaca::{Alpaca, Order, Snapshot},
    credentials::Credentials,
    limits::{Limits, Mode, RiskError},
};

// Keep key changes, limit changes and the risk-check/order pair serial within the host.
static TRADING_STATE: Mutex<()> = Mutex::new(());

async fn blocking<T: Send + 'static>(
    task: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = TRADING_STATE.lock().map_err(|_| "模拟盘状态暂不可用。")?;
        task()
    })
    .await
    .map_err(|_| "模拟盘后台任务失败。")?
}

fn limits_path() -> Result<PathBuf, String> {
    Ok(agent_hud_runtime::local_tools_directory()
        .map_err(|_| "无法打开资金限额目录。")?
        .join("trading-limits.json"))
}

fn connected() -> Result<Alpaca, String> {
    let keys = Credentials::load()?.ok_or("请先连接 Alpaca 模拟盘。")?;
    Ok(Alpaca::new(&keys)?)
}

fn number(data: &str) -> Result<f64, String> {
    data.parse::<f64>()
        .ok()
        .filter(|value| value.is_finite())
        .ok_or_else(|| "Alpaca 返回的账户或持仓金额无效。".into())
}

fn stock_symbol(symbol: &str) -> Result<String, String> {
    let symbol = symbol.trim().to_ascii_uppercase();
    if symbol.is_empty()
        || symbol.len() > 16
        || !symbol.as_bytes()[0].is_ascii_alphabetic()
        || !symbol
            .bytes()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == b'.' || c == b'-')
    {
        return Err("股票代码格式无效。".into());
    }
    Ok(symbol)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Status {
    configured: bool,
    key_hint: Option<String>,
}

#[tauri::command]
pub(crate) async fn trading_status() -> Result<Status, String> {
    blocking(|| {
        let keys = Credentials::load()?;
        Ok(Status {
            configured: keys.is_some(),
            key_hint: keys.map(|keys| {
                let start = keys
                    .key_id
                    .char_indices()
                    .rev()
                    .nth(3)
                    .map_or(0, |(index, _)| index);
                keys.key_id[start..].to_owned()
            }),
        })
    })
    .await
}

#[tauri::command]
pub(crate) async fn trading_save_keys(key_id: String, secret: String) -> Result<(), String> {
    blocking(move || {
        let keys = Credentials {
            key_id: key_id.trim().to_owned(),
            secret: secret.trim().to_owned(),
        };
        if keys.key_id.is_empty() || keys.secret.is_empty() {
            return Err("请输入模拟盘 Key ID 和 Secret。".into());
        }
        Alpaca::new(&keys)?.account()?;
        Ok(keys.save()?)
    })
    .await
}

#[tauri::command]
pub(crate) async fn trading_clear_keys() -> Result<(), String> {
    blocking(|| Ok(Credentials::clear()?)).await
}

#[tauri::command]
pub(crate) async fn trading_snapshot(symbols: Option<Vec<String>>) -> Result<Snapshot, String> {
    let symbols = symbols.unwrap_or_else(|| ["AAPL", "MSFT", "SPY"].map(String::from).to_vec());
    if symbols.is_empty() || symbols.len() > 30 {
        return Err("请提供 1 至 30 个股票代码。".into());
    }
    let mut symbols = symbols
        .iter()
        .map(|symbol| stock_symbol(symbol))
        .collect::<Result<Vec<_>, _>>()?;
    symbols.sort_unstable();
    symbols.dedup();
    blocking(move || connected()?.snapshot(&symbols)).await
}

#[tauri::command]
pub(crate) async fn trading_limits() -> Result<Limits, String> {
    blocking(|| Ok(Limits::load(&limits_path()?)?)).await
}

#[tauri::command]
pub(crate) async fn trading_save_limits(limits: Limits) -> Result<Limits, String> {
    blocking(move || Ok(limits.save(&limits_path()?)?)).await
}

#[tauri::command]
pub(crate) async fn trading_place_order(
    symbol: String,
    side: String,
    qty: u32,
) -> Result<Order, String> {
    let symbol = stock_symbol(&symbol)?;
    let buy = match side.as_str() {
        "buy" => true,
        "sell" => false,
        _ => return Err("下单方向只能为买入或卖出。".into()),
    };
    if qty == 0 {
        return Err("下单股数必须是正整数。".into());
    }
    blocking(move || {
        let path = limits_path()?;
        let mut limits = Limits::load(&path)?;
        if limits.mode == Mode::Paused {
            return Err(RiskError::Paused.message().into());
        }
        let api = connected()?;
        let equity = number(&api.account()?.equity)?;
        if buy && limits.below_stop(equity) {
            limits.mode = Mode::Paused;
            limits.save(&path)?;
            return Err(RiskError::Stop.message().into());
        }
        if api.has_open_order(&symbol, buy)? {
            return Err("已有待成交订单。请等待买入限制解除或该标的订单结束后再下单。".into());
        }
        let price = api.latest_price(&symbol)?;
        let mut held = 0.0;
        let mut gross = 0.0;
        for position in api.positions()? {
            if position.symbol == symbol {
                held = number(&position.qty)?;
                gross += (held * price).abs();
            } else {
                gross += number(&position.market_value)?.abs();
            }
        }
        limits
            .check(buy, qty, price, held, gross, equity)
            .map_err(RiskError::message)?;
        api.place(&symbol, &side, qty)
    })
    .await
}
