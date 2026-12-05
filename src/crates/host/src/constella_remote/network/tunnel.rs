use super::{TIMEOUT, WS_ERROR};
use agent_hud_runtime::net_proxy::Resolved;
use rustls::{ClientConfig, ClientConnection, StreamOwned};
use rustls_platform_verifier::BuilderVerifierExt;
use std::{
    io::{self, Read, Write},
    net::{TcpStream, ToSocketAddrs},
    sync::Arc,
    time::{Duration, Instant},
};
use url::Url;

pub(in crate::constella_remote) enum Transport {
    Tcp(TcpStream),
    Tls(Box<StreamOwned<ClientConnection, TcpStream>>),
}

impl Transport {
    pub(super) fn tcp(&self) -> &TcpStream {
        match self {
            Self::Tcp(tcp) => tcp,
            Self::Tls(tls) => &tls.sock,
        }
    }
}

impl Read for Transport {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        match self {
            Self::Tcp(tcp) => tcp.read(buf),
            Self::Tls(tls) => tls.read(buf),
        }
    }
}

impl Write for Transport {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        match self {
            Self::Tcp(tcp) => tcp.write(buf),
            Self::Tls(tls) => tls.write(buf),
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        match self {
            Self::Tcp(tcp) => tcp.flush(),
            Self::Tls(tls) => tls.flush(),
        }
    }
}

pub(super) fn tls(host: &str) -> Result<ClientConnection, &'static str> {
    let config =
        ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
            .with_safe_default_protocol_versions()
            .map_err(|_| WS_ERROR)?
            .with_platform_verifier()
            .map_err(|_| WS_ERROR)?
            .with_no_client_auth();
    let name = rustls::pki_types::ServerName::try_from(host.trim_matches(['[', ']']).to_owned())
        .map_err(|_| WS_ERROR)?;
    ClientConnection::new(Arc::new(config), name).map_err(|_| WS_ERROR)
}

pub(super) fn connect(
    policy: &Resolved,
    url: &Url,
    host: &str,
    port: u16,
) -> Result<Transport, &'static str> {
    let proxy = policy.proxy_url(url);
    let (peer, peer_port) = if let Some(proxy) = proxy.as_ref() {
        (
            proxy.host_str().ok_or(WS_ERROR)?,
            proxy.port_or_known_default().ok_or(WS_ERROR)?,
        )
    } else {
        (host, port)
    };
    let addresses = (peer.trim_matches(['[', ']']), peer_port)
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

    let Some(proxy) = proxy.as_ref() else {
        return Ok(Transport::Tcp(tcp));
    };
    let mut stream = if proxy.scheme() == "https" {
        Transport::Tls(Box::new(StreamOwned::new(tls(peer)?, tcp)))
    } else {
        Transport::Tcp(tcp)
    };
    if proxy.scheme() == "socks5" {
        socks(&mut stream, host, port)
    } else {
        http(&mut stream, host, port)
    }
    .map_err(|_| WS_ERROR)?;
    Ok(stream)
}

fn rejected() -> io::Error {
    io::Error::other("proxy refused the tunnel")
}

fn http(stream: &mut (impl Read + Write), host: &str, port: u16) -> io::Result<()> {
    write!(
        stream,
        "CONNECT {host}:{port} HTTP/1.1\r\nHost: {host}:{port}\r\n\r\n"
    )?;
    stream.flush()?;
    // Read only through the end of the headers, leaving the tunneled stream intact.
    let mut headers = Vec::new();
    while headers.len() < 8192 && !headers.ends_with(b"\r\n\r\n") {
        let mut byte = [0];
        stream.read_exact(&mut byte)?;
        headers.push(byte[0]);
    }
    let status = headers.split(|byte| *byte == b' ').nth(1);
    if headers.starts_with(b"HTTP/1.") && headers.ends_with(b"\r\n\r\n") && status == Some(b"200") {
        Ok(())
    } else {
        Err(rejected())
    }
}

fn socks(stream: &mut (impl Read + Write), host: &str, port: u16) -> io::Result<()> {
    stream.write_all(&[5, 1, 0])?;
    stream.flush()?;
    let mut method = [0; 2];
    stream.read_exact(&mut method)?;
    if method != [5, 0] {
        return Err(rejected());
    }
    let length = u8::try_from(host.len()).map_err(|_| rejected())?;
    stream.write_all(&[5, 1, 0, 3, length])?;
    stream.write_all(host.as_bytes())?;
    stream.write_all(&port.to_be_bytes())?;
    stream.flush()?;
    let mut header = [0; 4];
    stream.read_exact(&mut header)?;
    let length = match header {
        [5, 0, 0, 1] => 4,
        [5, 0, 0, 4] => 16,
        [5, 0, 0, 3] => {
            let mut length = [0];
            stream.read_exact(&mut length)?;
            usize::from(length[0])
        }
        _ => return Err(rejected()),
    };
    stream.read_exact(&mut [0; 257][..length + 2])
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    struct Fake {
        response: Cursor<&'static [u8]>,
        sent: Vec<u8>,
    }

    impl Fake {
        fn new(response: &'static [u8]) -> Self {
            Self {
                response: Cursor::new(response),
                sent: Vec::new(),
            }
        }
    }

    impl Read for Fake {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            self.response.read(buf)
        }
    }

    impl Write for Fake {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            self.sent.write(buf)
        }

        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn connect_leaves_tunnel_bytes_and_rejects_redirects() {
        let mut proxy = Fake::new(b"HTTP/1.1 200 Connection established\r\n\r\ndata");
        http(&mut proxy, "service.test", 443).unwrap();
        assert_eq!(
            proxy.sent,
            b"CONNECT service.test:443 HTTP/1.1\r\nHost: service.test:443\r\n\r\n"
        );
        let mut rest = Vec::new();
        proxy.read_to_end(&mut rest).unwrap();
        assert_eq!(rest, b"data");
        let mut redirect =
            Fake::new(b"HTTP/1.1 302 Found\r\nLocation: https://other.test/\r\n\r\n");
        assert!(http(&mut redirect, "service.test", 443).is_err());
    }

    #[test]
    fn socks_requests_the_official_host_and_port() {
        let mut proxy = Fake::new(&[5, 0, 5, 0, 0, 1, 127, 0, 0, 1, 0, 0]);
        socks(&mut proxy, "example.test", 443).unwrap();
        assert_eq!(
            proxy.sent,
            b"\x05\x01\x00\x05\x01\x00\x03\x0cexample.test\x01\xbb"
        );
        assert!(socks(&mut Fake::new(&[5, 2]), "example.test", 443).is_err());
    }
}
