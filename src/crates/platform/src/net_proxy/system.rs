use super::Inputs;

#[cfg(target_os = "macos")]
pub(super) fn read() -> Inputs {
    std::process::Command::new("/usr/sbin/scutil")
        .arg("--proxy")
        .env_clear()
        .output()
        .ok()
        .filter(|output| output.status.success())
        .map(|output| parse(&String::from_utf8_lossy(&output.stdout)))
        .unwrap_or_default()
}

#[cfg(not(target_os = "macos"))]
pub(super) fn read() -> Inputs {
    Inputs::default()
}

#[cfg(any(target_os = "macos", test))]
pub(super) fn parse(text: &str) -> Inputs {
    let fields = text.lines().filter_map(|line| line.split_once(" : "));
    let field = |key: &str| {
        fields
            .clone()
            .find_map(|(name, value)| (name.trim() == key).then(|| value.trim()))
    };
    let proxy = |kind: &str, scheme: &str| {
        if field(&format!("{kind}Enable")) != Some("1") {
            return None;
        }
        let host = field(&format!("{kind}Proxy"))?;
        let port: u16 = field(&format!("{kind}Port"))?.parse().ok()?;
        let host = if host.parse::<std::net::Ipv6Addr>().is_ok() {
            format!("[{host}]")
        } else {
            host.to_owned()
        };
        if port == 0 {
            return None;
        }
        super::validate(&format!("{scheme}://{host}:{port}"))
    };
    let exceptions = text
        .lines()
        .skip_while(|line| line.trim() != "ExceptionsList : <array> {")
        .skip(1)
        .take_while(|line| line.trim() != "}")
        .filter_map(|line| {
            let (index, value) = line.split_once(" : ")?;
            index.trim().parse::<usize>().ok()?;
            let value = value.trim();
            (!value.is_empty() && !value.contains(',')).then(|| value.to_owned())
        })
        .collect();
    Inputs {
        http: proxy("HTTP", "http"),
        // macOS HTTPSProxy describes the proxy used for HTTPS destinations.
        https: proxy("HTTPS", "http"),
        all: proxy("SOCKS", "socks5"),
        exceptions,
        exclude_simple: field("ExcludeSimpleHostnames") == Some("1"),
    }
}
