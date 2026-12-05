//! Shared outbound proxy policy for Asterism HTTP requests and CLI launches.
mod system;

use reqwest::{blocking::ClientBuilder, Proxy, Url};
use serde::{Deserialize, Serialize};
use std::{net::IpAddr, process::Command, sync::OnceLock};

const VARIABLES: [&str; 4] = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY"];
const LOCAL: &str = "localhost,.localhost,.local,.lan,127.0.0.1,0.0.0.0/8,127.0.0.0/8,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,169.254.0.0/16,100.64.0.0/10,::,::1,fc00::/7,fe80::/10";

#[derive(Default, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
pub struct Settings {
    pub enabled: bool,
    pub address: String,
}

pub fn validate(address: &str) -> Option<Url> {
    let (scheme, authority) = address.split_once("://")?;
    let authority = authority.strip_suffix('/').unwrap_or(authority);
    if !matches!(scheme, "http" | "https" | "socks5")
        || authority.is_empty()
        || authority.contains(['@', '/', '?', '#', '\\'])
        || address.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return None;
    }
    let url = Url::parse(address).ok()?;
    url.host()?;
    // SOCKS URLs have no implicit port.
    (url.port_or_known_default()? != 0).then_some(url)
}

#[derive(Clone, Default)]
pub struct Inputs {
    pub http: Option<Url>,
    pub https: Option<Url>,
    pub all: Option<Url>,
    pub exceptions: Vec<String>,
    pub exclude_simple: bool,
}

impl Inputs {
    fn has_proxy(&self) -> bool {
        self.http.is_some() || self.https.is_some() || self.all.is_some()
    }

    fn from_environment(read: impl Fn(&str) -> Option<String>) -> Self {
        let get = |name: &str| {
            [name.to_ascii_lowercase(), name.to_owned()]
                .iter()
                .filter_map(|key| read(key))
                .find(|value| !value.trim().is_empty())
        };
        let proxy = |name| {
            let value = get(name)?;
            if value.contains("://") {
                validate(&value)
            } else {
                validate(&format!("http://{value}"))
            }
        };
        Self {
            http: proxy(VARIABLES[0]),
            https: proxy(VARIABLES[1]),
            all: proxy(VARIABLES[2]),
            exceptions: get(VARIABLES[3])
                .unwrap_or_default()
                .split(',')
                .map(str::trim)
                .filter(|entry| !entry.is_empty())
                .map(str::to_owned)
                .collect(),
            exclude_simple: false,
        }
    }
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Custom,
    System,
    Environment,
    Direct,
}

pub struct Resolved {
    source: Source,
    inputs: Inputs,
}

pub fn resolve(settings: &Settings, system: Inputs, environment: Inputs) -> Resolved {
    let (source, inputs) = match settings
        .enabled
        .then(|| validate(&settings.address))
        .flatten()
    {
        Some(url) => (
            Source::Custom,
            Inputs {
                all: Some(url),
                ..Inputs::default()
            },
        ),
        None if system.has_proxy() => (Source::System, system),
        None if environment.has_proxy() => (Source::Environment, environment),
        None => (Source::Direct, Inputs::default()),
    };
    Resolved { source, inputs }
}

pub const SETTINGS_FILE: &str = "network.json";

pub fn settings() -> Settings {
    crate::NativePlatform::new()
        .ok()
        .and_then(|platform| std::fs::read(platform.data_dir().join(SETTINGS_FILE)).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

static ENVIRONMENT: OnceLock<Inputs> = OnceLock::new();

pub fn capture_environment() {
    ENVIRONMENT.get_or_init(|| Inputs::from_environment(|name| std::env::var(name).ok()));
}

pub fn current() -> Resolved {
    capture_environment();
    let environment = ENVIRONMENT.get().expect("proxy environment initialized");
    resolve(&settings(), system::read(), environment.clone())
}

impl Resolved {
    pub fn source(&self) -> Source {
        self.source
    }

    pub fn addresses(&self) -> Vec<String> {
        let mut addresses = Vec::new();
        for proxy in [&self.inputs.https, &self.inputs.http, &self.inputs.all]
            .into_iter()
            .flatten()
        {
            if let (Some(host), Some(port)) = (proxy.host_str(), proxy.port_or_known_default()) {
                let address = format!("{host}:{port}");
                if !addresses.contains(&address) {
                    addresses.push(address);
                }
            }
        }
        addresses
    }

    fn exclusions(&self) -> String {
        std::iter::once(LOCAL)
            .chain(self.inputs.exceptions.iter().map(|entry| {
                if entry.starts_with("*.") {
                    &entry[1..]
                } else {
                    entry
                }
            }))
            .collect::<Vec<_>>()
            .join(",")
    }

    fn proxy_for(&self, url: &Url, bypass: &str) -> Option<Url> {
        let host = url.host_str()?.trim_end_matches('.');
        // Local names have no public suffix. A literal IPv6 host contains
        // brackets, so let the address ranges in NO_PROXY handle it.
        let port = url.port_or_known_default();
        if (self.inputs.exclude_simple && !host.contains(['.', ':']))
            || bypass.split(',').any(|entry| excluded(host, port, entry))
        {
            return None;
        }
        match url.scheme() {
            "http" => self.inputs.http.as_ref(),
            "https" | "wss" => self.inputs.https.as_ref(),
            _ => None,
        }
        .or(self.inputs.all.as_ref())
        .cloned()
    }

    pub fn proxy_url(&self, url: &Url) -> Option<Url> {
        self.proxy_for(url, &self.exclusions())
    }

    pub fn http(&self, builder: ClientBuilder) -> ClientBuilder {
        let builder = builder.no_proxy();
        if !self.inputs.has_proxy() {
            return builder;
        }
        let policy = Self {
            source: self.source,
            inputs: self.inputs.clone(),
        };
        let bypass = self.exclusions();
        builder.proxy(Proxy::custom(move |url| policy.proxy_for(url, &bypass)))
    }

    pub fn apply_environment(&self, command: &mut Command) {
        let exclusions = self.exclusions();
        let pairs = [
            self.inputs
                .http
                .as_ref()
                .or(self.inputs.all.as_ref())
                .map(Url::as_str),
            self.inputs
                .https
                .as_ref()
                .or(self.inputs.all.as_ref())
                .map(Url::as_str),
            self.inputs.all.as_ref().map(Url::as_str),
            Some(exclusions.as_str()),
        ];
        for (name, value) in VARIABLES.into_iter().zip(pairs) {
            let value = value.unwrap_or_default();
            command
                .env(name, value)
                .env(name.to_ascii_lowercase(), value);
        }
    }
}

fn excluded(host: &str, port: Option<u16>, entry: &str) -> bool {
    if entry == "*" {
        return true;
    }
    let (entry, required_port) = match entry.rsplit_once(':') {
        Some((name, value)) if !name.contains(':') || name.ends_with(']') => {
            (name, value.parse::<u16>().ok())
        }
        _ => (entry, None),
    };
    if required_port.is_some() && required_port != port {
        return false;
    }
    let host = host.trim_matches(['[', ']']);
    let entry = entry.trim_matches(['[', ']']).trim_end_matches('.');
    if let Ok(ip) = host.parse::<IpAddr>() {
        return entry
            .parse::<ipnet::IpNet>()
            .is_ok_and(|range| range.contains(&ip) || range.contains(&ip.to_canonical()))
            || entry.parse::<IpAddr>().is_ok_and(|expected| expected == ip);
    }
    let entry = entry.trim_start_matches('.').to_ascii_lowercase();
    !entry.is_empty()
        && (host == entry
            || host
                .strip_suffix(&entry)
                .is_some_and(|prefix| prefix.ends_with('.')))
}

#[cfg(test)]
mod tests;
