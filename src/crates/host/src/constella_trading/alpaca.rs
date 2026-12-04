use std::{collections::BTreeMap, time::Duration};

use chrono::{Days, Utc};
use reqwest::{
    blocking::{Client, RequestBuilder},
    header::HeaderValue,
    Method, StatusCode,
};
use serde::{de::DeserializeOwned, Deserialize, Serialize};

use super::credentials::Credentials;

const PAPER: &str = "https://paper-api.alpaca.markets";
const DATA: &str = "https://data.alpaca.markets";

#[derive(Clone, Copy)]
enum PaperEndpoint {
    Account,
    Positions,
    Orders,
    History,
}

impl PaperEndpoint {
    fn url(self) -> reqwest::Url {
        let path = match self {
            Self::Account => "/v2/account",
            Self::Positions => "/v2/positions",
            Self::Orders => "/v2/orders",
            Self::History => "/v2/account/portfolio/history",
        };
        reqwest::Url::parse(&format!("{PAPER}{path}")).expect("valid paper endpoint")
    }
}

pub(super) struct Alpaca {
    client: Client,
    key: HeaderValue,
    secret: HeaderValue,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct Account {
    pub(super) equity: String,
    cash: String,
    buying_power: String,
    last_equity: String,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct Position {
    pub(super) symbol: String,
    pub(super) qty: String,
    pub(super) market_value: String,
    avg_entry_price: String,
    current_price: String,
    unrealized_pl: String,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct Order {
    id: String,
    symbol: Option<String>,
    side: Option<String>,
    status: String,
    submitted_at: String,
    filled_at: Option<String>,
    filled_qty: String,
    filled_avg_price: Option<String>,
}

#[derive(Deserialize, Serialize)]
struct Bar {
    t: String,
    o: f64,
    h: f64,
    l: f64,
    c: f64,
    v: u64,
}

#[derive(Deserialize)]
struct BarsPage {
    bars: Option<BTreeMap<String, Vec<Bar>>>,
    next_page_token: Option<String>,
}

#[derive(Deserialize)]
struct LatestTrade {
    trade: TradePrice,
}

#[derive(Deserialize)]
struct TradePrice {
    p: f64,
}

#[derive(Deserialize, Serialize)]
struct History {
    timestamp: Vec<i64>,
    equity: Vec<Option<f64>>,
}

#[derive(Serialize)]
pub(crate) struct Snapshot {
    account: Account,
    positions: Vec<Position>,
    orders: Vec<Order>,
    bars: BTreeMap<String, Vec<Bar>>,
    history: History,
}

impl Alpaca {
    pub(super) fn new(credentials: &Credentials) -> Result<Self, &'static str> {
        let credential = |value: &str| -> Result<HeaderValue, &'static str> {
            let mut header = HeaderValue::from_str(value).map_err(|_| "API Key 格式无效。")?;
            header.set_sensitive(true);
            Ok(header)
        };
        let client = Client::builder()
            .timeout(Duration::from_secs(10))
            .redirect(reqwest::redirect::Policy::none())
            .retry(reqwest::retry::never())
            .build()
            .map_err(|_| "无法初始化 Alpaca 网络连接。")?;
        Ok(Self {
            client,
            key: credential(&credentials.key_id)?,
            secret: credential(&credentials.secret)?,
        })
    }

    fn request(
        &self,
        method: Method,
        mut url: reqwest::Url,
        query: &[(&str, &str)],
    ) -> RequestBuilder {
        if !query.is_empty() {
            url.query_pairs_mut().extend_pairs(query);
        }
        self.client
            .request(method, url)
            .header("APCA-API-KEY-ID", self.key.clone())
            .header("APCA-API-SECRET-KEY", self.secret.clone())
    }

    fn paper(
        &self,
        method: Method,
        endpoint: PaperEndpoint,
        query: &[(&str, &str)],
    ) -> RequestBuilder {
        self.request(method, endpoint.url(), query)
    }

    fn get<T: DeserializeOwned>(request: RequestBuilder) -> Result<T, String> {
        let response = request.send().map_err(|_| "无法连接 Alpaca 或请求超时。")?;
        if !response.status().is_success() {
            return Err(Self::http_error(response.status()));
        }
        response
            .json()
            .map_err(|_| "Alpaca 返回的数据格式无效。".into())
    }

    fn http_error(status: StatusCode) -> String {
        match status {
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => {
                "Alpaca 拒绝访问，请检查模拟盘 API Key 与权限。".into()
            }
            StatusCode::TOO_MANY_REQUESTS => "Alpaca 请求过于频繁，请稍后再试。".into(),
            _ => format!("Alpaca 请求失败（HTTP {}）。", status.as_u16()),
        }
    }

    pub(super) fn account(&self) -> Result<Account, String> {
        Self::get(self.paper(Method::GET, PaperEndpoint::Account, &[]))
    }

    pub(super) fn positions(&self) -> Result<Vec<Position>, String> {
        Self::get(self.paper(Method::GET, PaperEndpoint::Positions, &[]))
    }

    pub(super) fn has_open_order(&self, symbol: &str, buy: bool) -> Result<bool, String> {
        let mut query = vec![("status", "open"), ("limit", "1")];
        // Pending orders make the total exposure estimate uncertain for buys.
        if !buy {
            query.push(("symbols", symbol));
        }
        let orders: Vec<Order> = Self::get(self.paper(Method::GET, PaperEndpoint::Orders, &query))?;
        Ok(!orders.is_empty())
    }

    fn filled_orders(&self) -> Result<Vec<Order>, String> {
        let mut filled = Vec::new();
        let mut until = None::<String>;
        while filled.len() < 50 {
            let mut query = vec![
                ("status", "closed"),
                ("limit", "500"),
                ("direction", "desc"),
            ];
            if let Some(cursor) = &until {
                query.push(("until", cursor));
            }
            let page: Vec<Order> =
                Self::get(self.paper(Method::GET, PaperEndpoint::Orders, &query))?;
            let exhausted = page.len() < 500;
            let next = page.last().map(|order| order.submitted_at.clone());
            filled.extend(page.into_iter().filter(|order| order.status == "filled"));
            if exhausted {
                break;
            }
            if next == until {
                return Err("Alpaca 成交订单分页未继续。".into());
            }
            until = next;
        }
        filled.truncate(50);
        Ok(filled)
    }

    fn bars(&self, symbols: &[String]) -> Result<BTreeMap<String, Vec<Bar>>, String> {
        let start = (Utc::now().date_naive() - Days::new(105)).to_string();
        let symbols = symbols.join(",");
        let mut bars = BTreeMap::<String, Vec<Bar>>::new();
        let mut page_token = None::<String>;
        loop {
            let mut query = vec![
                ("symbols", symbols.as_str()),
                ("start", start.as_str()),
                ("timeframe", "1Day"),
                ("feed", "iex"),
                ("limit", "10000"),
                ("adjustment", "split"),
            ];
            if let Some(token) = &page_token {
                query.push(("page_token", token));
            }
            let url = reqwest::Url::parse(&format!("{DATA}/v2/stocks/bars"))
                .expect("valid bars endpoint");
            let page: BarsPage = Self::get(self.request(Method::GET, url, &query))?;
            for (symbol, mut items) in page.bars.unwrap_or_default() {
                bars.entry(symbol).or_default().append(&mut items);
            }
            if page.next_page_token.is_none() {
                break;
            }
            if page.next_page_token == page_token {
                return Err("Alpaca 行情分页未继续。".into());
            }
            page_token = page.next_page_token;
        }
        for items in bars.values_mut() {
            items.sort_by(|a, b| a.t.cmp(&b.t));
            if items.len() > 60 {
                items.drain(..items.len() - 60);
            }
        }
        Ok(bars)
    }

    pub(super) fn snapshot(&self, symbols: &[String]) -> Result<Snapshot, String> {
        Ok(Snapshot {
            account: self.account()?,
            positions: self.positions()?,
            orders: self.filled_orders()?,
            bars: self.bars(symbols)?,
            history: Self::get(self.paper(
                Method::GET,
                PaperEndpoint::History,
                &[("period", "3M"), ("timeframe", "1D")],
            ))?,
        })
    }

    pub(super) fn latest_price(&self, symbol: &str) -> Result<f64, String> {
        let data: LatestTrade = Self::get(
            self.request(
                Method::GET,
                reqwest::Url::parse(&format!("{DATA}/v2/stocks/{symbol}/trades/latest"))
                    .map_err(|_| "股票代码格式无效。")?,
                &[("feed", "iex")],
            ),
        )?;
        Ok(data.trade.p)
    }

    pub(super) fn place(&self, symbol: &str, side: &str, qty: u32) -> Result<Order, String> {
        let uncertain = "无法确认下单结果，请先在 Alpaca 模拟盘查看订单状态，再决定是否重试。";
        let response = self
            .paper(Method::POST, PaperEndpoint::Orders, &[])
            .json(&serde_json::json!({
                "symbol": symbol, "side": side, "qty": qty.to_string(),
                "type": "market", "time_in_force": "day"
            }))
            .send()
            .map_err(|_| uncertain)?;
        if response.status().is_success() {
            response.json().map_err(|_| uncertain.into())
        } else if response.status().is_client_error()
            && response.status() != StatusCode::REQUEST_TIMEOUT
        {
            Err(Self::http_error(response.status()))
        } else {
            Err(uncertain.into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_trading_request_uses_paper_origin() {
        let credentials = Credentials {
            key_id: "paper-test".into(),
            secret: "test".into(),
        };
        let api = Alpaca::new(&credentials).unwrap();
        for (method, endpoint) in [
            (Method::GET, PaperEndpoint::Account),
            (Method::GET, PaperEndpoint::Positions),
            (Method::GET, PaperEndpoint::Orders),
            (Method::GET, PaperEndpoint::History),
            (Method::POST, PaperEndpoint::Orders),
        ] {
            let request = api.paper(method, endpoint, &[]).build().unwrap();
            assert!(request
                .url()
                .as_str()
                .starts_with("https://paper-api.alpaca.markets/"));
            assert_eq!(request.url().host_str(), Some("paper-api.alpaca.markets"));
        }
    }

    #[test]
    fn parses_account_position_order_bars_and_trade() {
        let account: Account = serde_json::from_str(r#"{"equity":"100100.50","cash":"90000","buying_power":"180000","last_equity":"100000"}"#).unwrap();
        assert_eq!(account.equity, "100100.50");
        let position: Position = serde_json::from_str(r#"{"symbol":"AAPL","qty":"2.5","market_value":"500","avg_entry_price":"190","current_price":"200","unrealized_pl":"25"}"#).unwrap();
        assert_eq!(position.qty, "2.5");
        let order: Order = serde_json::from_str(r#"{"id":"123","symbol":"AAPL","side":"buy","status":"filled","submitted_at":"2026-12-01T14:30:00Z","filled_at":"2026-12-01T14:30:01Z","filled_qty":"3","filled_avg_price":"200.50"}"#).unwrap();
        assert_eq!(order.filled_avg_price.as_deref(), Some("200.50"));
        let bars: BarsPage = serde_json::from_str(r#"{"bars":{"AAPL":[{"t":"2026-12-01T05:00:00Z","o":198,"h":201,"l":197,"c":200,"v":1200}]},"next_page_token":null}"#).unwrap();
        assert_eq!(bars.bars.unwrap()["AAPL"][0].c, 200.0);
        let trade: LatestTrade =
            serde_json::from_str(r#"{"symbol":"AAPL","trade":{"p":200.5,"s":100}}"#).unwrap();
        assert_eq!(trade.trade.p, 200.5);
        let history: History = serde_json::from_str(
            r#"{"timestamp":[1796126400,1796212800],"equity":[null,100100.5]}"#,
        )
        .unwrap();
        assert_eq!(history.equity[1], Some(100_100.5));
    }
}
