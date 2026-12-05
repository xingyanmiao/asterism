use super::*;

fn route(proxy: &Resolved, url: &str) -> Option<String> {
    proxy
        .proxy_for(&Url::parse(url).unwrap(), &proxy.exclusions())
        .map(|url| url.to_string())
}

const SYSTEM: &str = r#"
<dictionary> {
  ExceptionsList : <array> {
    0 : *.example.test
    1 : 198.51.100.0/24
  }
  ExcludeSimpleHostnames : 1
  HTTPEnable : 1
  HTTPPort : 8080
  HTTPProxy : proxy.test
  HTTPSEnable : 1
  HTTPSPort : 8081
  HTTPSProxy : proxy.test
  SOCKSEnable : 1
  SOCKSPort : 1080
  SOCKSProxy : ::1
}
"#;

#[test]
fn priority_and_per_scheme_selection() {
    let environment = Inputs::from_environment(|name| match name {
        "HTTPS_PROXY" => Some("https://env.test".into()),
        "ALL_PROXY" => Some("socks5://env.test:1080".into()),
        _ => None,
    });
    let mut settings = Settings {
        enabled: true,
        address: "http://127.0.0.1:7897".into(),
    };
    let url = "https://public.test/";
    let proxy = resolve(&settings, system::parse(SYSTEM), environment.clone());
    assert!(matches!(proxy.source(), Source::Custom));
    assert_eq!(route(&proxy, url).unwrap(), "http://127.0.0.1:7897/");

    settings.enabled = false;
    let proxy = resolve(&settings, system::parse(SYSTEM), environment.clone());
    assert!(matches!(proxy.source(), Source::System));
    assert_eq!(route(&proxy, url).unwrap(), "http://proxy.test:8081/");
    assert_eq!(
        route(&proxy, "http://public.test/").unwrap(),
        "http://proxy.test:8080/"
    );
    assert_eq!(
        system::parse(SYSTEM).all.unwrap().as_str(),
        "socks5://[::1]:1080"
    );

    let proxy = resolve(&settings, Inputs::default(), environment);
    assert!(matches!(proxy.source(), Source::Environment));
    assert_eq!(route(&proxy, url).unwrap(), "https://env.test/");
    assert_eq!(
        route(&proxy, "http://public.test/").unwrap(),
        "socks5://env.test:1080"
    );

    let proxy = resolve(&settings, Inputs::default(), Inputs::default());
    assert!(matches!(proxy.source(), Source::Direct));
    assert!(route(&proxy, url).is_none());
}

#[test]
fn bypasses_macos_exceptions_and_local_addresses() {
    let proxy = resolve(
        &Settings::default(),
        system::parse(SYSTEM),
        Inputs::default(),
    );
    for address in [
        "localhost.",
        "device",
        "service.local",
        "127.0.0.2",
        "10.0.0.2",
        "172.16.0.2",
        "192.168.1.4",
        "169.254.2.2",
        "[::1]",
        "[::ffff:c0a8:1]",
        "[fd00::1]",
        "dev.example.test",
        "198.51.100.3",
    ] {
        assert!(
            route(&proxy, &format!("https://{address}/")).is_none(),
            "{address}"
        );
    }
    assert!(route(&proxy, "https://otherexample.test/").is_some());
    assert!(proxy
        .exclusions()
        .contains(",.example.test,198.51.100.0/24"));
}

#[test]
fn validates_only_proxy_origins() {
    for valid in [
        "http://localhost:7897",
        "https://proxy.example.test",
        "socks5://[::1]:1080",
    ] {
        assert!(validate(valid).is_some(), "{valid}");
    }
    for invalid in [
        "",
        "localhost:7897",
        "http:///path",
        "http://proxy.test/path",
        "http://proxy.test?q=1",
        "http://proxy.test:0",
        "socks5://localhost",
        "http://proxy.test:65536",
        "ftp://proxy.test:1234",
        "https://user:example@proxy.test",
        "http://proxy host",
    ] {
        assert!(validate(invalid).is_none());
    }
}
