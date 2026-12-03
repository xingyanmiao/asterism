mod chat;
pub(crate) mod commands;
mod credentials;
use credentials::Credentials;
mod frame;
mod network;
mod session;

use chrono::{DateTime, Utc};
use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::PathBuf,
    sync::{mpsc::SyncSender, Arc, Mutex},
    time::Instant,
};
use tauri::{AppHandle, Emitter, Manager};

const STORAGE_ERROR: &str = "无法读取或保存飞书远程设置。";

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
struct Settings {
    enabled: bool,
    paired_open_id: Option<String>,
    paired_name: Option<String>,
    target_group_id: Option<String>,
    /// The bot lives on Lark (open.larksuite.com) rather than Feishu.
    lark: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Paired {
    open_id: String,
    name: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Pairing {
    code: String,
    expires_at: DateTime<Utc>,
    #[serde(skip)]
    deadline: Instant,
}

impl Pairing {
    fn new() -> Result<Self, String> {
        let random = SystemRandom::new();
        let mut bytes = [0; 4];
        let limit = u32::MAX - u32::MAX % 1_000_000;
        let number = loop {
            random.fill(&mut bytes).map_err(|_| "无法生成配对码。")?;
            let number = u32::from_ne_bytes(bytes);
            if number < limit {
                break number % 1_000_000;
            }
        };
        Ok(Self {
            code: format!("{number:06}"),
            expires_at: Utc::now() + chrono::Duration::minutes(10),
            deadline: Instant::now() + std::time::Duration::from_secs(600),
        })
    }

    fn valid(&self) -> bool {
        Instant::now() < self.deadline
    }
}

#[derive(Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Connection {
    Off,
    Connecting,
    Connected,
    Error,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RemoteStatus {
    enabled: bool,
    has_credentials: bool,
    app_id: Option<String>,
    connection: Connection,
    error: Option<&'static str>,
    paired: Option<Paired>,
    pairing: Option<Pairing>,
    target_group_id: Option<String>,
    platform: &'static str,
}

struct State {
    settings: Settings,
    app_id: Option<String>,
    connection: Connection,
    error: Option<&'static str>,
    pairing: Option<Pairing>,
    delivery_error: Option<&'static str>,
    generation: u64,
    recipient_revision: u64,
    subscribed_at: DateTime<Utc>,
    outbox: Option<SyncSender<chat::Outgoing>>,
    replies: BTreeMap<(String, String), DateTime<Utc>>,
    approvals: BTreeSet<String>,
}

impl State {
    fn status(&self) -> RemoteStatus {
        RemoteStatus {
            enabled: self.settings.enabled,
            has_credentials: self.app_id.is_some(),
            app_id: self.app_id.clone(),
            connection: self.connection,
            error: self.error.or(self.delivery_error),
            paired: self.settings.paired_open_id.as_ref().map(|id| Paired {
                open_id: id.clone(),
                name: self.settings.paired_name.clone(),
            }),
            pairing: self
                .pairing
                .as_ref()
                .filter(|pairing| pairing.valid())
                .cloned(),
            target_group_id: self.settings.target_group_id.clone(),
            platform: if self.settings.lark { "lark" } else { "feishu" },
        }
    }

    fn reset_recipient(&mut self) {
        self.recipient_revision += 1;
        self.replies.clear();
        // Legacy agmsg stores expose whole-second timestamps.
        let now = Utc::now();
        self.subscribed_at = DateTime::from_timestamp(now.timestamp(), 0).unwrap_or(now);
    }
}

struct Remote {
    app: AppHandle,
    path: Option<PathBuf>,
    state: Mutex<State>,
    changes: Mutex<()>,
}

impl Remote {
    fn publish(&self, state: &State) -> RemoteStatus {
        let status = state.status();
        let _ = self.app.emit_to(
            crate::constella_main::LABEL,
            "constella-remote:status",
            &status,
        );
        status
    }

    fn persist(&self, state: &mut State, settings: Settings) -> Result<(), String> {
        let path = self.path.as_ref().ok_or(STORAGE_ERROR)?;
        crate::constella_chat::state::write_atomic(path, 0o600, |file| {
            serde_json::to_writer(file, &settings).map_err(std::io::Error::other)
        })
        .map_err(|_| STORAGE_ERROR)?;
        state.settings = settings;
        Ok(())
    }

    fn update_connection(
        &self,
        generation: u64,
        connection: Connection,
        error: Option<&'static str>,
    ) {
        let mut state = self.state.lock().unwrap();
        if state.generation == generation
            && (state.connection != connection || state.error != error)
        {
            state.connection = connection;
            state.error = error;
            self.publish(&state);
        }
    }

    fn delivery_error(&self, generation: u64, error: Option<&'static str>) {
        let mut state = self.state.lock().unwrap();
        if state.generation == generation && state.delivery_error != error {
            state.delivery_error = error;
            self.publish(&state);
        }
    }

    fn token_refreshed(&self, generation: u64) {
        let mut state = self.state.lock().unwrap();
        if state.generation == generation && state.delivery_error == Some(network::TOKEN_ERROR) {
            state.delivery_error = None;
            self.publish(&state);
        }
    }

    fn current(&self, generation: u64) -> bool {
        self.state.lock().unwrap().generation == generation
    }

    fn restart(
        self: &Arc<Self>,
        credentials: Result<Option<Credentials>, &'static str>,
    ) -> RemoteStatus {
        let mut state = self.state.lock().unwrap();
        state.generation += 1;
        state.outbox = None;
        state.delivery_error = None;
        state.app_id = credentials
            .as_ref()
            .ok()
            .and_then(|c| c.as_ref())
            .map(|c| c.app_id.clone());
        state.error = credentials.as_ref().err().copied();
        state.connection = Connection::Off;
        if state.settings.enabled {
            match credentials {
                Ok(Some(mut credentials)) => {
                    credentials.lark = state.settings.lark;
                    let (outbox, receiver) = std::sync::mpsc::sync_channel(128);
                    state.outbox = Some(outbox);
                    state.connection = Connection::Connecting;
                    let remote = Arc::clone(self);
                    let generation = state.generation;
                    match std::thread::Builder::new()
                        .spawn(move || session::run(remote, generation, credentials, receiver))
                    {
                        Ok(_) => {}
                        Err(_) => {
                            state.outbox = None;
                            state.connection = Connection::Error;
                            state.error = Some("无法启动飞书连接。");
                        }
                    }
                }
                Ok(None) => {
                    state.connection = Connection::Error;
                    state.error = Some("请先保存飞书机器人凭据。");
                }
                Err(_) => state.connection = Connection::Error,
            }
        }
        self.publish(&state)
    }
}

pub(crate) fn start(app: &AppHandle) {
    let path = agent_hud_runtime::home_directory()
        .ok()
        .map(|home| home.join("Library/Application Support/Constella/remote.json"));
    let settings =
        path.as_deref()
            .ok_or(STORAGE_ERROR)
            .and_then(|path| match std::fs::read(path) {
                Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| STORAGE_ERROR),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                    Ok(Settings::default())
                }
                Err(_) => Err(STORAGE_ERROR),
            });
    let remote = Arc::new(Remote {
        app: app.clone(),
        path,
        state: Mutex::new(State {
            error: settings.as_ref().err().copied(),
            settings: settings.unwrap_or_default(),
            app_id: None,
            connection: Connection::Off,
            pairing: None,
            delivery_error: None,
            generation: 0,
            recipient_revision: 0,
            subscribed_at: Utc::now(),
            outbox: None,
            replies: BTreeMap::new(),
            approvals: BTreeSet::new(),
        }),
        changes: Mutex::new(()),
    });
    app.manage(Arc::clone(&remote));
    std::thread::spawn(move || {
        let _changes = remote.changes.lock().unwrap();
        let should_load = {
            let state = remote.state.lock().unwrap();
            state.generation == 0 && state.error.is_none()
        };
        if should_load {
            remote.restart(Credentials::load());
        }
    });
}

pub(crate) fn shutdown(app: &AppHandle) {
    if let Some(remote) = app.try_state::<Arc<Remote>>() {
        let mut state = remote.state.lock().unwrap();
        state.generation += 1;
        state.outbox = None;
        state.delivery_error = None;
    }
}

pub(crate) use chat::{observe_approvals, observe_replies};
