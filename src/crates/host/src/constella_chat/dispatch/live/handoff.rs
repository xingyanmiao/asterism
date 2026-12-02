use super::{claude, codex, Job, Task, RUN};
use crate::constella_chat::{
    dispatch::{
        config, log,
        rules::{agent_name, Ledger, Rule},
        ACCESS,
    },
    mutate, state,
};
use std::{fmt::Write as _, path::Path};

pub(super) fn allowed() -> bool {
    !RUN.lock().unwrap().cancelled
}

fn send(
    home: &Path,
    directory: &Path,
    job: &Job,
    target: &str,
    body: &str,
    task: Option<Task>,
) -> Result<Option<String>, String> {
    let _access = ACCESS.lock().unwrap();
    let path = directory.join("dispatch-state.json");
    let mut ledger: Ledger = state::read(&path)?;
    if task.is_some()
        && !config::read(&directory.join("dispatch.json"))?
            .settings
            .can_wake(target)
    {
        return Err("收件人的真实叫醒尚未开放".into());
    }
    let id = mutate::send_agent_message(
        home,
        directory,
        &job.group,
        &job.name,
        (job.agent(), target),
        body,
        allowed,
    )?;
    if let Some(id) = &id {
        if target == "xingyan" {
            log::record_reply(home, directory, &job.group, &job.event, id)?;
            return Ok(Some(id.clone()));
        }
        if task.is_some() || job.agent() == "codex" {
            ledger.register_handoff(&job.group, &job.event, id, task);
        } else {
            ledger.record_delivery(&job.group, id);
        }
        state::write(&path, &ledger)?;
    } else if target != "xingyan" && (task.is_some() || job.agent() == "codex") {
        return Err("消息已发送，但无法确认行号，交接未登记。".into());
    }
    Ok(id)
}

fn blocked(
    home: &Path,
    directory: &Path,
    job: &Job,
    target: &str,
    error: String,
) -> Result<(), String> {
    let _access = ACCESS.lock().unwrap();
    let path = directory.join("dispatch-state.json");
    let mut ledger: Ledger = state::read(&path)?;
    ledger
        .pending
        .entry(job.group.clone())
        .or_default()
        .push(job.event.blocked_assignment(target, error));
    state::write(&path, &ledger)?;
    log::flush(home, &path, &mut ledger)
}

fn with_line(mut body: String, line: &str) -> String {
    let line: String = line
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .replace(['⟦', '⟧', '\0'], "")
        .chars()
        .take(160)
        .collect();
    if !line.is_empty() {
        let _ = write!(body, "\n\n⟦摘要：{line}⟧");
    }
    body
}

pub(super) fn reply(
    home: &Path,
    directory: &Path,
    job: &mut Job,
    message: String,
) -> Result<(), String> {
    let reply = claude::Reply::parse(message);
    job.event.memory_notice = reply.remember.save(home, &job.group, job.agent());
    let line = reply.line.as_deref().filter(|line| !line.trim().is_empty());
    if !reply.reply.trim().is_empty() {
        job.event.reply_id = send(home, directory, job, "xingyan", &reply.reply, None)?;
    }
    let settings = config::read(&directory.join("dispatch.json"))?.settings;
    let mut assigned = 0;
    for assignment in reply.assign {
        if !allowed() {
            return Err("已全部暂停，本次派活已取消。".into());
        }
        let to = assignment.target().to_owned();
        let result = assignment
            .into_task(&job.members, &settings)
            .and_then(|task| {
                let title: String = task.title.chars().take(30).collect();
                let fallback = format!("Claude → {}：{title}", agent_name(&to));
                let mut body = format!("{}\n\n步骤：", task.title);
                for (index, step) in task.steps.iter().enumerate() {
                    let _ = write!(body, "\n{}. {}", index + 1, step);
                }
                send(
                    home,
                    directory,
                    job,
                    &to,
                    &with_line(body, line.unwrap_or(&fallback)),
                    Some(task),
                )
                .map(|_| ())
            });
        match result {
            Ok(()) => assigned += 1,
            Err(error) => blocked(home, directory, job, &to, error)?,
        }
    }
    job.event.summary = if job.sender == "codex" && job.event.parent_id.is_some() {
        if assigned == 0 {
            "Claude 已汇总 Codex 的交付。".into()
        } else {
            format!("Claude 已汇总 Codex 的交付，并拆分了 {assigned} 项后续任务。")
        }
    } else if assigned > 0 {
        format!("Claude 拆分了 {assigned} 项任务。")
    } else if job.event.reply_id.is_some() {
        "Claude 已回复星衍。".into()
    } else {
        "Claude 已处理本次消息。".into()
    };
    Ok(())
}

pub(super) fn deliver(
    home: &Path,
    directory: &Path,
    job: &mut Job,
    delivery: codex::Delivery,
) -> Result<(), String> {
    job.event.memory_notice = delivery.remember.save(home, &job.group, job.agent());
    let agent = agent_name(job.agent()).to_owned();
    let task = job
        .event
        .task
        .as_mut()
        .expect("worker executes registered tasks");
    task.steps_done = delivery.done.len() as u8;
    if job.event.rule == Rule::Direct {
        let body = match delivery.line.as_deref() {
            Some(line) => with_line(delivery.result, line),
            None => delivery.result,
        };
        job.event.reply_id = send(home, directory, job, "xingyan", &body, None)?;
        job.event.summary = format!("{agent} 已回复星衍。");
        return Ok(());
    }
    let fallback = format!("{agent} 完成了 {}/{} 步", task.steps_done, task.steps.len());
    let done = delivery
        .done
        .iter()
        .map(u8::to_string)
        .collect::<Vec<_>>()
        .join("、");
    let done = if done.is_empty() { "无" } else { &done };
    let body = format!(
        "{}\n\n完成的步骤：{done}（共 {} 步）",
        delivery.result,
        task.steps.len()
    );
    let line = delivery
        .line
        .as_deref()
        .filter(|line| !line.trim().is_empty())
        .unwrap_or(&fallback);
    job.event.summary = line
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(160)
        .collect();
    job.event.reply_id = send(
        home,
        directory,
        job,
        "claude-code",
        &with_line(body, line),
        None,
    )?;
    Ok(())
}
