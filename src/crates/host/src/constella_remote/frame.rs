use std::{
    collections::HashMap,
    time::{Duration, Instant},
};

pub(super) const MAX_PAYLOAD: usize = 1024 * 1024;

#[derive(Debug, Default, PartialEq)]
pub(super) struct Frame {
    seq_id: u64,
    log_id: u64,
    pub service: i32,
    pub method: i32,
    pub headers: Vec<(String, String)>,
    encoding: String,
    payload_type: String,
    pub payload: Vec<u8>,
    log_id_new: String,
}

impl Frame {
    pub fn ping(service: i32) -> Self {
        Self {
            service,
            headers: vec![("type".into(), "ping".into())],
            ..Self::default()
        }
    }

    pub fn header(&self, key: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(name, _)| name == key)
            .map(|(_, value)| value.as_str())
    }

    pub fn decode(mut data: &[u8]) -> Option<Self> {
        let mut frame = Self::default();
        while !data.is_empty() {
            let (field, wire) = tag(&mut data)?;
            match (field, wire) {
                (1, 0) => frame.seq_id = varint(&mut data)?,
                (2, 0) => frame.log_id = varint(&mut data)?,
                (3, 0) => frame.service = varint(&mut data)? as i32,
                (4, 0) => frame.method = varint(&mut data)? as i32,
                (5, 2) => frame.headers.push(header(bytes(&mut data)?)?),
                (6, 2) => frame.encoding = string(&mut data)?,
                (7, 2) => frame.payload_type = string(&mut data)?,
                (8, 2) => frame.payload = bytes(&mut data)?.to_vec(),
                (9, 2) => frame.log_id_new = string(&mut data)?,
                (1..=9, _) => return None,
                _ => skip(&mut data, wire)?,
            }
        }
        Some(frame)
    }

    pub fn encode(&self) -> Vec<u8> {
        let mut out = Vec::new();
        // The official proto declares the first four fields as required.
        for (field, value) in [
            self.seq_id,
            self.log_id,
            self.service as u64,
            self.method as u64,
        ]
        .into_iter()
        .enumerate()
        {
            put_varint(&mut out, ((field as u64) + 1) << 3);
            put_varint(&mut out, value);
        }
        for (key, value) in &self.headers {
            let mut header = Vec::new();
            put_bytes(&mut header, 1, key.as_bytes());
            put_bytes(&mut header, 2, value.as_bytes());
            put_bytes(&mut out, 5, &header);
        }
        for (field, value) in [
            (6, self.encoding.as_bytes()),
            (7, self.payload_type.as_bytes()),
            (8, &self.payload),
            (9, self.log_id_new.as_bytes()),
        ] {
            if !value.is_empty() {
                put_bytes(&mut out, field, value);
            }
        }
        out
    }
}

fn header(mut data: &[u8]) -> Option<(String, String)> {
    let (mut key, mut value) = (None, None);
    while !data.is_empty() {
        match tag(&mut data)? {
            (1, 2) => key = Some(string(&mut data)?),
            (2, 2) => value = Some(string(&mut data)?),
            (1 | 2, _) => return None,
            (_, wire) => skip(&mut data, wire)?,
        }
    }
    Some((key?, value?))
}

fn tag(data: &mut &[u8]) -> Option<(u64, u64)> {
    let tag = varint(data)?;
    let field = tag >> 3;
    (field > 0 && field < (1 << 29)).then_some((field, tag & 7))
}

fn varint(data: &mut &[u8]) -> Option<u64> {
    let mut value = 0;
    for shift in (0..64).step_by(7) {
        let (&byte, rest) = data.split_first()?;
        *data = rest;
        if shift == 63 && byte > 1 {
            return None;
        }
        value |= u64::from(byte & 127) << shift;
        if byte < 128 {
            return Some(value);
        }
    }
    None
}

fn bytes<'a>(data: &mut &'a [u8]) -> Option<&'a [u8]> {
    let len = usize::try_from(varint(data)?).ok()?;
    let (value, rest) = data.split_at_checked(len)?;
    *data = rest;
    Some(value)
}

fn string(data: &mut &[u8]) -> Option<String> {
    Some(std::str::from_utf8(bytes(data)?).ok()?.into())
}

fn skip(data: &mut &[u8], wire: u64) -> Option<()> {
    match wire {
        0 => {
            varint(data)?;
        }
        1 => *data = data.get(8..)?,
        2 => {
            bytes(data)?;
        }
        5 => *data = data.get(4..)?,
        _ => return None,
    }
    Some(())
}

fn put_varint(out: &mut Vec<u8>, mut value: u64) {
    while value >= 128 {
        out.push(value as u8 | 128);
        value >>= 7;
    }
    out.push(value as u8);
}

fn put_bytes(out: &mut Vec<u8>, field: u64, value: &[u8]) {
    put_varint(out, field << 3 | 2);
    put_varint(out, value.len() as u64);
    out.extend_from_slice(value);
}

#[derive(Default)]
pub(super) struct Fragments(HashMap<String, Pending>);

struct Pending {
    expires: Instant,
    parts: Vec<Option<Vec<u8>>>,
    bytes: usize,
}

impl Fragments {
    pub fn add(&mut self, mut frame: Frame) -> Option<Frame> {
        let sum = frame.header("sum").unwrap_or("1").parse::<usize>().ok()?;
        let seq = frame.header("seq").unwrap_or("0").parse::<usize>().ok()?;
        if sum == 0 || sum > 64 || seq >= sum || frame.payload.len() > MAX_PAYLOAD {
            return None;
        }
        if sum == 1 {
            return Some(frame);
        }
        let id = frame.header("message_id")?.to_owned();
        if id.is_empty() || id.len() > 256 {
            return None;
        }
        let now = Instant::now();
        self.0.retain(|_, pending| pending.expires > now);
        if self.0.len() >= 32 && !self.0.contains_key(&id) {
            return None;
        }
        let pending = self.0.entry(id.clone()).or_insert_with(|| Pending {
            expires: now + Duration::from_secs(5),
            parts: vec![None; sum],
            bytes: 0,
        });
        if pending.parts.len() != sum {
            return None;
        }
        if pending.parts[seq].is_none() {
            pending.bytes += frame.payload.len();
            if pending.bytes > MAX_PAYLOAD {
                self.0.remove(&id);
                return None;
            }
            pending.parts[seq] = Some(std::mem::take(&mut frame.payload));
        }
        if pending.parts.iter().any(Option::is_none) {
            return None;
        }
        frame.payload = self
            .0
            .remove(&id)?
            .parts
            .into_iter()
            .flatten()
            .flatten()
            .collect();
        Some(frame)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frame_round_trip_and_truncated_varint() {
        let frame = Frame {
            seq_id: u64::MAX,
            log_id: 32,
            service: -1,
            method: 1,
            headers: vec![("type".into(), "event".into()), ("sum".into(), "1".into())],
            encoding: "utf8".into(),
            payload_type: "json".into(),
            payload: vec![0, 255],
            log_id_new: "log".into(),
        };
        assert_eq!(Frame::decode(&frame.encode()), Some(frame));
        assert!(Frame::decode(&[8, 128]).is_none());
    }

    #[test]
    fn assembles_out_of_order_and_ignores_duplicate_parts() {
        let part = |seq: usize, text: &str| Frame {
            headers: vec![
                ("message_id".into(), "message".into()),
                ("sum".into(), "2".into()),
                ("seq".into(), seq.to_string()),
            ],
            payload: text.as_bytes().to_vec(),
            ..Frame::default()
        };
        let mut parts = Fragments::default();
        assert!(parts.add(part(2, "bad")).is_none());
        assert!(parts.add(part(1, "界")).is_none());
        assert!(parts.add(part(1, "duplicate")).is_none());
        assert_eq!(parts.add(part(0, "世")).unwrap().payload, "世界".as_bytes());
    }
}
