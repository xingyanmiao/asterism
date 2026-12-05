use super::{percent, Job};
use crate::constella_chat::dispatch::{live::Activity, rules::Rule};

impl Job {
    pub(in crate::constella_chat::dispatch) fn agent(&self) -> &str {
        self.event
            .target
            .as_deref()
            .expect("admitted wake has a target")
    }

    pub(super) fn activity(&self, status: &'static str, error: Option<String>) -> Activity {
        let (step, title, done, total) = match &self.event.task {
            Some(task) => (
                if self.event.rule == Rule::Direct {
                    if status == "working" {
                        "处理"
                    } else {
                        "回复"
                    }
                } else {
                    "执行任务"
                },
                task.title.as_str(),
                task.steps_done,
                task.steps.len() as u8,
            ),
            None if status == "done" => ("回复", self.trigger.as_str(), 2, 2),
            None => (
                "读消息",
                self.trigger.as_str(),
                u8::from(status == "working"),
                2,
            ),
        };
        Activity {
            agent: self.agent().into(),
            group: self.group.clone(),
            task_title: title.chars().take(20).collect(),
            status,
            step,
            steps_done: done,
            steps_total: total,
            percent: percent(done, total),
            started_at: self.started_at.filter(|_| status == "working"),
            error,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn activity_keeps_start_across_steps_and_clears_it_on_exit() {
        let event = serde_json::from_value(serde_json::json!({
            "at": "2026-12-02T00:00:00Z",
            "messageId": "message",
            "sender": "xingyan",
            "target": "codex",
            "rule": "direct",
            "decision": "woke",
            "chainId": "message",
            "depth": 0,
            "summary": "",
            "task": {"title": "检查", "steps": ["读", "复查"], "stepsDone": 0}
        }))
        .unwrap();
        let start = 1_796_169_601_000;
        let mut job = Job {
            group: "group".into(),
            name: "group".into(),
            members: vec!["codex".into()],
            trigger: "检查".into(),
            sender: "xingyan".into(),
            event,
            started_at: Some(start),
        };
        let first = job.activity("working", None);
        job.event.task.as_mut().unwrap().steps_done = 1;
        let second = job.activity("working", None);
        assert_ne!(first.steps_done, second.steps_done);
        assert_eq!(first.started_at, Some(start));
        assert_eq!(serde_json::to_value(second).unwrap()["startedAt"], start);
        for status in ["done", "partial", "error"] {
            assert_eq!(job.activity(status, None).started_at, None);
        }
    }
}
