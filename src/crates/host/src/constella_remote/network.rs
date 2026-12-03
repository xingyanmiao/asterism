use super::{chat::Outgoing, Credentials, Remote};
use reqwest::blocking::{Client, RequestBuilder};
use rustls_platform_verifier::BuilderVerifierExt;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    io::Read,
    net::{TcpStream, ToSocketAddrs},
    sync::{mpsc::Receiver, Arc},
    time::{Duration, Instant},
};
use tungstenite::{protocol::WebSocketConfig, WebSocket};
use url::Url;

const TIMEOUT: Duration = Duration::from_secs(10);
const API_ERROR: &str = "无法访问飞书接口，请检查网络和应用权限。";
const WS_ERROR: &str = "无法建立飞书长连接，请检查网络和事件订阅设置。";
pub(super) const TOKEN_ERROR: &str = "无法取得飞书访问令牌，请检查机器人凭据。";
const SEND_ERROR: &str = "无法发送飞书消息，请检查机器人的发消息权限。";

#[derive(Clone, Copy, Deserialize)]
#[serde(default, rename_all = "PascalCase")]
pub(super) struct Config {
    pub ping_interval: u64,
    pub reconnect_count: i32,
    pub reconnect_interval: u64,
    pub reconnect_nonce: u64,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            ping_interval: 120,
            reconnect_count: -1,
            reconnect_interval: 120,
            reconnect_nonce: 30,
        }
    }
}

#[derive(Deserialize)]
struct Endpoint {
    #[serde(rename = "URL")]
    url: String,
    #[serde(rename = "ClientConfig")]
    config: Option<Config>,
}

pub(super) fn client() -> Result<Client, &'static str> {
    Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(TIMEOUT)
        .build()
        .map_err(|_| API_ERROR)
}

fn request(request: RequestBuilder) -> Result<Value, &'static str> {
    let response = request.send().map_err(|_| API_ERROR)?;
    if !response.status().is_success() {
        return Err(API_ERROR);
    }
    let mut body = Vec::new();
    response
        .take(64 * 1024 + 1)
        .read_to_end(&mut body)
        .map_err(|_| API_ERROR)?;
    if body.len() > 64 * 1024 {
        return Err(API_ERROR);
    }
    serde_json::from_slice(&body).map_err(|_| API_ERROR)
}

pub(super) type Socket = WebSocket<rustls::StreamOwned<rustls::ClientConnection, TcpStream>>;

pub(super) fn connect(
    client: &Client,
    credentials: &Credentials,
    config: &mut Config,
    active: impl Fn() -> bool,
) -> Result<(Socket, i32), &'static str> {
    if !active() {
        return Err(WS_ERROR);
    }
    let value = request(
        client
            .post(format!("{}/callback/ws/endpoint", credentials.host()))
            .header("locale", "zh")
            .json(&json!({"AppID": credentials.app_id, "AppSecret": credentials.app_secret})),
    )?;
    match value["code"].as_i64() {
        Some(0) => {}
        Some(403 | 514) => return Err("飞书拒绝连接，请检查机器人凭据及长连接订阅。"),
        Some(1_000_040_350) => return Err("飞书机器人的长连接数量已达上限。"),
        _ => return Err("飞书暂时无法提供长连接地址。"),
    }
    let endpoint: Endpoint = serde_json::from_value(value["data"].clone()).map_err(|_| WS_ERROR)?;
    if let Some(new) = endpoint.config {
        *config = new;
    }
    let url = Url::parse(&endpoint.url).map_err(|_| WS_ERROR)?;
    if url.scheme() != "wss"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
    {
        return Err(WS_ERROR);
    }
    let host = url.host_str().ok_or(WS_ERROR)?;
    if !feishu_host(host) {
        return Err(WS_ERROR);
    }
    let port = url.port_or_known_default().ok_or(WS_ERROR)?;
    let service = url
        .query_pairs()
        .find(|(key, _)| key == "service_id")
        .map_or(Ok(0), |(_, value)| value.parse().map_err(|_| WS_ERROR))?;
    if !active() {
        return Err(WS_ERROR);
    }
    let addresses = (host.trim_matches(['[', ']']), port)
        .to_socket_addrs()
        .map_err(|_| WS_ERROR)?;
    let deadline = Instant::now() + TIMEOUT;
    let tcp = addresses
        .filter_map(|address| {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return None;
            }
            TcpStream::connect_timeout(&address, remaining.min(Duration::from_secs(3))).ok()
        })
        .next()
        .ok_or(WS_ERROR)?;
    tcp.set_read_timeout(Some(TIMEOUT)).map_err(|_| WS_ERROR)?;
    tcp.set_write_timeout(Some(TIMEOUT)).map_err(|_| WS_ERROR)?;

    let tls = rustls::ClientConfig::builder_with_provider(Arc::new(
        rustls::crypto::ring::default_provider(),
    ))
    .with_safe_default_protocol_versions()
    .map_err(|_| WS_ERROR)?
    .with_platform_verifier()
    .map_err(|_| WS_ERROR)?
    .with_no_client_auth();
    let server_name =
        rustls::pki_types::ServerName::try_from(host.trim_matches(['[', ']']).to_owned())
            .map_err(|_| WS_ERROR)?;
    let tls = rustls::ClientConnection::new(Arc::new(tls), server_name).map_err(|_| WS_ERROR)?;
    let stream = rustls::StreamOwned::new(tls, tcp);
    if !active() {
        return Err(WS_ERROR);
    }
    let ws_config = WebSocketConfig::default()
        .max_message_size(Some(super::frame::MAX_PAYLOAD + 16 * 1024))
        .max_frame_size(Some(super::frame::MAX_PAYLOAD + 16 * 1024));
    // The client handshake on an existing stream does not follow redirects.
    let (socket, _) =
        tungstenite::client::client_with_config(url.as_str(), stream, Some(ws_config))
            .map_err(|_| WS_ERROR)?;
    socket
        .get_ref()
        .sock
        .set_read_timeout(Some(Duration::from_millis(250)))
        .map_err(|_| WS_ERROR)?;
    Ok((socket, service))
}

#[derive(Default)]
struct Token(Option<(String, Instant)>);

impl Token {
    fn refresh(&mut self, client: &Client, credentials: &Credentials) -> Result<(), &'static str> {
        let now = Instant::now();
        let value = request(
            client
                .post(format!(
                    "{}/open-apis/auth/v3/tenant_access_token/internal",
                    credentials.host()
                ))
                .json(&json!({"app_id": credentials.app_id, "app_secret": credentials.app_secret})),
        )
        .map_err(|_| TOKEN_ERROR)?;
        if value["code"].as_i64() != Some(0) {
            return Err(TOKEN_ERROR);
        }
        let token = value["tenant_access_token"]
            .as_str()
            .filter(|token| !token.is_empty())
            .ok_or(TOKEN_ERROR)?;
        let ttl = value["expire"]
            .as_u64()
            .filter(|ttl| *ttl > 0)
            .ok_or(TOKEN_ERROR)?
            .min(86_400);
        self.0 = Some((
            token.into(),
            now + Duration::from_secs(ttl - (ttl / 10).clamp(0, 60)),
        ));
        Ok(())
    }

    fn refresh_if_due(
        &mut self,
        client: &Client,
        credentials: &Credentials,
    ) -> Result<(), &'static str> {
        if self.0.is_none()
            || self
                .0
                .as_ref()
                .is_some_and(|(_, until)| Instant::now() >= *until)
        {
            self.refresh(client, credentials)?;
        }
        Ok(())
    }

    fn send(
        &mut self,
        client: &Client,
        credentials: &Credentials,
        recipient: &str,
        text: &str,
        permitted: impl Fn() -> bool,
    ) -> Result<(), &'static str> {
        let body = json!({
            "receive_id": recipient, "msg_type": "text",
            "content": json!({"text": text}).to_string(),
            "uuid": uuid::Uuid::new_v4().to_string(),
        });
        for _ in 0..2 {
            if !permitted() {
                return Ok(());
            }
            self.refresh_if_due(client, credentials)?;
            if !permitted() {
                return Ok(());
            }
            let (token, _) = self.0.as_ref().ok_or(TOKEN_ERROR)?;
            let value = request(
                client
                    .post(format!(
                        "{}/open-apis/im/v1/messages?receive_id_type=open_id",
                        credentials.host()
                    ))
                    .bearer_auth(token)
                    .json(&body),
            )
            .map_err(|_| SEND_ERROR)?;
            match value["code"].as_i64() {
                Some(0) => return Ok(()),
                Some(99_991_663 | 99_991_668) => self.0 = None,
                _ => return Err(SEND_ERROR),
            }
        }
        Err(TOKEN_ERROR)
    }
}

pub(super) fn deliver(
    remote: Arc<Remote>,
    generation: u64,
    client: Client,
    credentials: Arc<Credentials>,
    outbox: Receiver<Outgoing>,
) {
    let mut token = Token::default();
    let mut retry_at = Instant::now();
    while remote.current(generation) {
        if let Ok(outgoing) = outbox.recv_timeout(Duration::from_millis(500)) {
            if outgoing.permitted(&remote, generation) {
                let result = token.send(
                    &client,
                    &credentials,
                    &outgoing.recipient,
                    &outgoing.text,
                    || outgoing.permitted(&remote, generation),
                );
                remote.delivery_error(generation, result.err());
            }
        }
        if remote.current(generation) && Instant::now() >= retry_at {
            match token.refresh_if_due(&client, &credentials) {
                Ok(()) => {
                    remote.token_refreshed(generation);
                    retry_at = Instant::now() + Duration::from_secs(1);
                }
                Err(error) => {
                    remote.delivery_error(generation, Some(error));
                    retry_at = Instant::now() + Duration::from_secs(15);
                }
            }
        }
    }
}

/// The long-connection address Feishu or Lark hands back must stay on their own domains.
fn feishu_host(host: &str) -> bool {
    let host = host.to_ascii_lowercase();
    [
        "feishu.cn",
        "feishucdn.com",
        "larksuite.com",
        "larksuitecdn.com",
        "larkoffice.com",
    ]
    .iter()
    .any(|domain| host == *domain || host.ends_with(&format!(".{domain}")))
}
