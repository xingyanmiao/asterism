use super::Job;
use crate::constella_chat::{
    attachment_files::clip_message,
    data::{split_summary, Row},
    dispatch::rules::{agent_name, Rule},
    get,
};
use std::{fmt::Write as _, path::Path};

pub(super) fn history(
    home: &Path,
    job: &Job,
    limit: usize,
    include_attachments: bool,
) -> Result<String, String> {
    let output = get(
        home,
        &[&job.name, "messages", "--limit", &limit.to_string()],
    )?;
    let rows: Vec<Row> = output
        .lines()
        .filter(|line| !line.trim().is_empty())
        .map(serde_json::from_str)
        .collect::<Result<_, _>>()
        .map_err(|_| "无法读取本群最近的消息。")?;
    fn speaker(id: &str) -> &str {
        if id == "xingyan" {
            "操作者"
        } else {
            agent_name(id)
        }
    }
    let excerpt = |body: &str| {
        if include_attachments {
            clip_message(body, 500)
        } else {
            body.chars().take(500).collect()
        }
    };
    let mut text = format!("\n最近 {limit} 条消息（按时间顺序）：\n");
    for row in rows.into_iter().take(limit) {
        let body = excerpt(split_summary(&row.body).0);
        let _ = writeln!(text, "{}：{}", speaker(&row.from), body);
    }
    let trigger: String = if job.event.parent_id.is_some() || job.event.rule == Rule::Direct {
        job.trigger.clone()
    } else {
        excerpt(&job.trigger)
    };
    let _ = write!(
        text,
        "\n本次触发消息：\n{}：{}",
        speaker(&job.sender),
        trigger
    );
    Ok(text)
}
