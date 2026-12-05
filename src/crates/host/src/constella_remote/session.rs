use super::{
    chat::{self, Outgoing},
    frame::{Fragments, Frame},
    network::{self, Config, Socket},
    Connection, Credentials, Remote,
};
use ring::rand::{SecureRandom, SystemRandom};
use std::{
    io::ErrorKind,
    sync::{
        mpsc::{self, Receiver, SyncSender},
        Arc,
    },
    time::{Duration, Instant},
};
use tungstenite::{Error, Message};

const DISCONNECTED: &str = "飞书长连接已断开。";
const NO_PONG: &str = "飞书长连接心跳超时。";

pub(super) fn run(
    remote: Arc<Remote>,
    generation: u64,
    credentials: Credentials,
    outbox: Receiver<Outgoing>,
) {
    let policy = agent_hud_runtime::net_proxy::current();
    let client = match network::client(&policy) {
        Ok(client) => client,
        Err(error) => {
            remote.update_connection(generation, Connection::Error, Some(error));
            return;
        }
    };
    let (inbox, events) = mpsc::sync_channel(64);
    let worker = Arc::clone(&remote);
    if std::thread::Builder::new()
        .spawn(move || chat::receive(worker, generation, events))
        .is_err()
    {
        remote.update_connection(
            generation,
            Connection::Error,
            Some("无法启动飞书消息处理。"),
        );
        return;
    }

    let mut config = Config::default();
    let credentials = Arc::new(credentials);
    let sender = Arc::clone(&remote);
    let send_credentials = Arc::clone(&credentials);
    let send_client = client.clone();
    if std::thread::Builder::new()
        .spawn(move || network::deliver(sender, generation, send_client, send_credentials, outbox))
        .is_err()
    {
        remote.update_connection(
            generation,
            Connection::Error,
            Some("无法启动飞书消息发送。"),
        );
        return;
    }
    let mut failures = 0u32;
    let mut retry = None;
    while remote.current(generation) {
        if let Some(reason) = retry {
            remote.update_connection(generation, Connection::Error, Some(reason));
            if config.reconnect_count >= 0 && failures >= config.reconnect_count as u32 {
                return;
            }
            let delay = retry_delay(config, failures);
            if !wait(&remote, generation, delay) {
                return;
            }
            failures = failures.saturating_add(1);
        }
        remote.update_connection(generation, Connection::Connecting, None);
        retry = Some(
            match network::connect(&client, &credentials, &mut config, &policy, || {
                remote.current(generation)
            }) {
                Ok((socket, service)) => {
                    if !remote.current(generation) {
                        return;
                    }
                    remote.update_connection(generation, Connection::Connected, None);
                    let started = Instant::now();
                    let error = Connected {
                        remote: &remote,
                        generation,
                        inbox: &inbox,
                        config: &mut config,
                    }
                    .listen(socket, service);
                    if started.elapsed() >= ping_interval(config) {
                        failures = 0;
                    }
                    match error {
                        Ok(()) => return,
                        Err(error) => error,
                    }
                }
                Err(error) => error,
            },
        );
    }
}

fn retry_delay(config: Config, failures: u32) -> Duration {
    let base = config.reconnect_interval.clamp(1, 3600);
    let seconds = if failures == 0 {
        let mut bytes = [0; 4];
        let _ = SystemRandom::new().fill(&mut bytes);
        u64::from(u32::from_ne_bytes(bytes)) % (config.reconnect_nonce.min(3600) + 1)
    } else {
        base.saturating_mul(1 << (failures - 1).min(3)).min(3600)
    };
    Duration::from_secs(seconds)
}

fn wait(remote: &Remote, generation: u64, delay: Duration) -> bool {
    let until = Instant::now() + delay;
    while remote.current(generation) {
        let remaining = until.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return true;
        }
        std::thread::sleep(remaining.min(Duration::from_millis(250)));
    }
    false
}

fn ping_interval(config: Config) -> Duration {
    Duration::from_secs(config.ping_interval.clamp(1, 3600))
}

struct Connected<'a> {
    remote: &'a Remote,
    generation: u64,
    inbox: &'a SyncSender<chat::Incoming>,
    config: &'a mut Config,
}

impl Connected<'_> {
    fn listen(&mut self, mut socket: Socket, service: i32) -> Result<(), &'static str> {
        let mut fragments = Fragments::default();
        let mut next_ping = Instant::now();
        let mut pending_pong = None;
        while self.remote.current(self.generation) {
            let now = Instant::now();
            if pending_pong.is_some_and(|deadline| now >= deadline) {
                return Err(NO_PONG);
            }
            if now >= next_ping {
                write(&mut socket, &Frame::ping(service))?;
                let interval = ping_interval(*self.config);
                next_ping = now + interval;
                pending_pong.get_or_insert(now + interval * 2 + Duration::from_secs(5));
            }
            match socket.read() {
                Ok(Message::Binary(bytes)) => {
                    let Some(frame) = Frame::decode(&bytes) else {
                        continue;
                    };
                    match (frame.method, frame.header("type")) {
                        (0, Some("pong")) => {
                            pending_pong = None;
                            if let Ok(config) = serde_json::from_slice(&frame.payload) {
                                *self.config = config;
                                next_ping = Instant::now() + ping_interval(config);
                            }
                        }
                        (1, Some("event")) => {
                            let Some(mut frame) = fragments.add(frame) else {
                                continue;
                            };
                            let payload =
                                std::mem::replace(&mut frame.payload, br#"{"code":200}"#.to_vec());
                            if let Some(event) = chat::Incoming::parse(&payload) {
                                self.inbox
                                    .try_send(event)
                                    .map_err(|_| "飞书消息处理繁忙，正在重新连接。")?;
                            }
                            write(&mut socket, &frame)?;
                        }
                        _ => {}
                    }
                }
                Ok(Message::Close(_)) => return Err(DISCONNECTED),
                Ok(Message::Ping(_)) => socket.flush().map_err(|_| DISCONNECTED)?,
                Ok(_) => {}
                Err(Error::Io(error))
                    if matches!(
                        error.kind(),
                        ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted
                    ) => {}
                Err(_) => return Err(DISCONNECTED),
            }
        }
        let _ = socket.close(None);
        Ok(())
    }
}

fn write(socket: &mut Socket, frame: &Frame) -> Result<(), &'static str> {
    socket
        .send(Message::Binary(frame.encode().into()))
        .map_err(|_| DISCONNECTED)
}
