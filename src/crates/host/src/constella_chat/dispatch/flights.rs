use super::{DateTime, Row, Utc};
use agent_hud_messaging::Flight;
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ChatFlight {
    #[serde(flatten)]
    flight: Flight,
    requires_agent_marks: bool,
}

/// Dispatch can reread a row when timestamps overlap or a wake is deferred.
#[derive(Default)]
pub(super) struct RecentFlights(BTreeMap<String, BTreeMap<String, DateTime<Utc>>>);

impl RecentFlights {
    pub(super) fn observe(
        &mut self,
        at: DateTime<Utc>,
        group: &str,
        row: &Row,
        members: &[String],
    ) -> Option<ChatFlight> {
        let flight = member_flight(group, &row.from, &row.to, members)?;
        let seen = self.0.entry(group.into()).or_default();
        if seen.contains_key(&row.id) {
            return None;
        }
        seen.insert(row.id.clone(), at);
        Some(ChatFlight {
            flight,
            requires_agent_marks: true,
        })
    }

    pub(super) fn prune(&mut self, cursors: &BTreeMap<String, DateTime<Utc>>) {
        self.0.retain(|group, seen| {
            let Some(cursor) = cursors.get(group) else {
                return false;
            };
            seen.retain(|_, at| *at > *cursor);
            !seen.is_empty()
        });
    }
}

fn source(member: &str) -> Option<&str> {
    match member {
        "claude-code" => Some("claude"),
        "codex" | "antigravity" | "cursor" | "opencode" => Some(member),
        _ => None,
    }
}

fn member_flight(group: &str, sender: &str, recipient: &str, members: &[String]) -> Option<Flight> {
    if sender == recipient
        || ![sender, recipient]
            .iter()
            .all(|id| members.iter().any(|m| m == id))
    {
        return None;
    }
    let from = source(sender)?;
    let to = source(recipient)?;
    let mut ends = [from, to];
    ends.sort_unstable();
    Some(Flight {
        lane: format!("constella:{group}|{}|{}", ends[0], ends[1]),
        from: from.into(),
        to: to.into(),
        from_left: from == ends[0],
        ..Flight::default()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_direct_group_messages_to_hud_sources() {
        let pairs = [
            ("claude-code", "claude"),
            ("codex", "codex"),
            ("antigravity", "antigravity"),
            ("cursor", "cursor"),
            ("opencode", "opencode"),
        ];
        let members = pairs.map(|(member, _)| member.to_owned());
        for (sender, from) in pairs.into_iter().skip(1) {
            let report = member_flight("group", sender, "claude-code", &members).unwrap();
            let reply = member_flight("group", "claude-code", sender, &members).unwrap();
            assert_eq!((report.from.as_str(), report.to.as_str()), (from, "claude"));
            assert_eq!((reply.from.as_str(), reply.to.as_str()), ("claude", from));
            assert_eq!(report.lane, reply.lane);
            assert_ne!(report.from_left, reply.from_left);
            assert!(!report.arrives && !report.falls && report.held.is_none());
        }
    }

    #[test]
    fn publishes_each_row_once_while_dispatch_can_reread_it() {
        let mut recent = RecentFlights::default();
        let at: DateTime<Utc> = "2026-12-02T11:30:00Z".parse().unwrap();
        let row = Row {
            id: "1".into(),
            from: "codex".into(),
            to: "claude-code".into(),
            body: String::new(),
            at: at.to_rfc3339(),
        };
        let members = ["claude-code", "codex"].map(str::to_owned);
        let flight = recent.observe(at, "group", &row, &members).unwrap();
        let payload = serde_json::to_value(flight).unwrap();
        assert_eq!(payload["from"], "codex");
        assert_eq!(payload["to"], "claude");
        assert_eq!(payload["requiresAgentMarks"], true);
        recent.prune(&BTreeMap::from([(
            "group".into(),
            at - chrono::Duration::seconds(1),
        )]));
        assert!(recent.observe(at, "group", &row, &members).is_none());
        assert!(recent.observe(at, "other-group", &row, &members).is_some());
        recent.prune(&BTreeMap::from([("group".into(), at)]));
        assert!(recent.0.is_empty());
    }

    #[test]
    fn skips_human_broadcast_unknown_and_nonmember_messages() {
        let members = ["claude-code", "codex", "xingyan", "unknown"].map(str::to_owned);
        for (sender, recipient) in [
            ("xingyan", "claude-code"),
            ("codex", "xingyan"),
            ("codex", "all"),
            ("codex", "*"),
            ("codex", ""),
            ("codex", "unknown"),
            ("unknown", "codex"),
            ("codex", "cursor"),
            ("cursor", "codex"),
            ("codex", "codex"),
        ] {
            assert!(member_flight("group", sender, recipient, &members).is_none());
        }
    }
}
