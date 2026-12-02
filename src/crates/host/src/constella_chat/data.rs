use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
pub(super) struct Team {
    pub name: String,
}

#[derive(Deserialize)]
pub(super) struct Seat {
    pub name: String,
    #[serde(default)]
    types: Vec<Option<String>>,
}

#[derive(Deserialize)]
pub(crate) struct Row {
    pub(crate) id: String,
    pub(crate) from: String,
    pub(crate) to: String,
    pub(crate) body: String,
    pub(super) at: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Member {
    id: String,
    name: String,
    kind: &'static str,
    is_me: bool,
}

impl Member {
    pub(super) fn from_seat(seat: Seat, managed: bool) -> Self {
        let kind = seat
            .types
            .iter()
            .flatten()
            .find_map(|kind| match kind.as_str() {
                "claude" | "claude-code" => Some("claude"),
                "codex" => Some("codex"),
                "gemini" | "gemini-cli" | "antigravity" => Some("gemini"),
                "cursor" | "cursor-ide" => Some("cursor"),
                "opencode" => Some("opencode"),
                _ => None,
            });
        Self::new(seat.name, kind.unwrap_or("other"), managed)
    }

    fn new(id: String, kind: &'static str, managed: bool) -> Self {
        let is_me = if managed {
            id == "xingyan"
        } else {
            matches!(id.as_str(), "human" | "星衍")
        };
        Self {
            name: if is_me { "星衍".into() } else { id.clone() },
            id,
            kind: if is_me { "human" } else { kind },
            is_me,
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Message {
    id: String,
    group_id: String,
    from: String,
    to: Vec<String>,
    body: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    summary: Option<String>,
    sent_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    via: Option<super::state::Via>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FlowNode {
    id: String,
    message_id: String,
    actor: String,
    targets: Vec<String>,
    text: String,
    state: &'static str,
    at: String,
}

pub(super) fn parse_jsonl<T: serde::de::DeserializeOwned>(output: &str) -> Result<Vec<T>, String> {
    let mut rows = Vec::new();
    let mut invalid = false;
    for line in output.lines().filter(|line| !line.trim().is_empty()) {
        match serde_json::from_str(line) {
            Ok(row) => rows.push(row),
            Err(_) => invalid = true,
        }
    }
    if rows.is_empty() && invalid {
        Err("群聊数据暂时无法读取，星汇会自动重试。".into())
    } else {
        Ok(rows)
    }
}

pub(crate) fn split_summary(body: &str) -> (&str, Option<&str>) {
    let trimmed = body.trim_end();
    let (rest, last) = trimmed.rsplit_once('\n').unwrap_or(("", trimmed));
    match last
        .strip_prefix("⟦摘要：")
        .and_then(|line| line.strip_suffix('⟧'))
    {
        Some(summary) if !summary.trim().is_empty() => (rest.trim_end(), Some(summary.trim())),
        _ => (body, None),
    }
}

impl Message {
    pub(super) fn from_row(team: &str, row: Row) -> Self {
        let (body, summary) = split_summary(&row.body);
        Self {
            id: row.id,
            group_id: team.into(),
            from: row.from,
            to: if matches!(row.to.as_str(), "" | "all" | "*") {
                Vec::new()
            } else {
                vec![row.to]
            },
            body: body.into(),
            summary: summary.map(str::to_owned),
            sent_at: row.at,
            via: None,
        }
    }

    pub(super) fn set_batch_id(&mut self, token: &str) {
        self.id = format!("batch-{token}");
    }

    pub(super) fn set_via(&mut self, via: Option<super::state::Via>) {
        self.via = via;
    }

    pub(super) fn merge_recipients(&mut self, other: Message) {
        self.to.extend(other.to);
        self.to.sort();
        self.to.dedup();
    }

    pub(super) fn preview(&self) -> (&str, String) {
        let text = self.preview_body();
        (&self.sent_at, text.chars().take(100).collect())
    }

    fn preview_body(&self) -> &str {
        let human = |id: &str| matches!(id, "xingyan" | "human" | "星衍");
        self.summary.as_deref().unwrap_or_else(|| {
            if human(&self.from) || self.to.iter().any(|id| human(id)) {
                &self.body
            } else {
                "成员在群里交流"
            }
        })
    }

    pub(super) fn flow_node(&self) -> FlowNode {
        FlowNode {
            id: self.id.clone(),
            message_id: self.id.clone(),
            actor: self.from.clone(),
            targets: self.to.clone(),
            text: self.summary.clone().unwrap_or_default(),
            state: "done",
            at: self.sent_at.clone(),
        }
    }

    pub(super) fn add_historical_members(&self, people: &mut Vec<Member>, managed: bool) {
        for id in std::iter::once(&self.from).chain(&self.to) {
            if !people.iter().any(|member| member.id == *id) {
                people.push(Member::new(id.clone(), "other", managed));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn summary_requires_a_standalone_final_line() {
        assert_eq!(
            split_summary("正文\r\n⟦摘要： 完成 ⟧\r\n"),
            ("正文", Some("完成"))
        );
        assert_eq!(split_summary("⟦摘要：完成⟧"), ("", Some("完成")));
        for body in ["正文⟦摘要：完成⟧", "⟦摘要：完成⟧\n正文", "正文\n⟦摘要：⟧"]
        {
            assert_eq!(split_summary(body), (body, None));
        }
    }

    #[test]
    fn antigravity_seat_uses_the_gemini_member_kind() {
        let member = Member::from_seat(
            Seat {
                name: "antigravity".into(),
                types: vec![Some("antigravity".into())],
            },
            true,
        );
        assert_eq!(member.kind, "gemini");
    }

    #[test]
    fn historic_human_keeps_identity_and_displays_as_xingyan() {
        let member = Member::new("human".into(), "other", false);
        assert_eq!(
            (
                member.id.as_str(),
                member.name.as_str(),
                member.kind,
                member.is_me
            ),
            ("human", "星衍", "human", true)
        );
    }

    #[test]
    fn jsonl_skips_bad_lines_and_preserves_opaque_ids() {
        let jsonl = r#"
broken
{"id":42,"from":"human","to":"all","body":"正文","at":"2026-12-01T00:00:00Z"}
{"id":"9007199254740993","from":"human","to":"all","body":"正文\n⟦摘要：完成⟧","at":"2026-12-01T00:00:00Z"}
"#;
        let mut rows = parse_jsonl::<Row>(jsonl).unwrap();
        assert_eq!(rows.len(), 1);
        let message = Message::from_row("lab_1", rows.pop().unwrap());
        assert_eq!(message.id, "9007199254740993");
        assert_eq!(message.body, "正文");
        assert!(message.to.is_empty());
        assert_eq!(message.flow_node().text, "完成");
        assert_eq!(message.flow_node().state, "done");
        assert!(serde_json::to_value(message)
            .unwrap()
            .get("replyTo")
            .is_none());
        assert!(parse_jsonl::<Row>("broken").is_err());
        assert!(parse_jsonl::<Row>(" \n").unwrap().is_empty());
    }
}
