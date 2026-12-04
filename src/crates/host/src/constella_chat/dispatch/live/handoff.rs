use super::{claude, codex, Job, Task, RUN};
use crate::constella_chat::{
    dispatch::{
        config, log,
        rules::{agent_name, Ledger, Queued, Rule},
        ACCESS,
    },
    mutate, state,
};
use std::{fmt::Write as _, path::Path, sync::Mutex};

/// Members a `"to": "any"` task may go to. OpenCode runs a free model that
/// may keep what it reads, so it only gets work named for it.
const POOL: [&str; 3] = ["codex", "cursor", "antigravity"];

/// One drain at a time, so two never hand the same free member a task.
static DRAIN: Mutex<()> = Mutex::new(());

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
        // Every member's delivery wakes the supervisor, not only Codex's:
        // otherwise Cursor's and Gemini's results were never summarized.
        if task.is_some() || target == "claude-code" {
            let to = task.is_some().then_some(target);
            ledger.register_assignment(&job.group, &job.event, id, task, to);
        } else {
            ledger.record_delivery(&job.group, id);
        }
        state::write(&path, &ledger)?;
    } else if target != "xingyan" && (task.is_some() || target == "claude-code") {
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
    let mut queued = Vec::new();
    for assignment in reply.assign {
        if !allowed() {
            return Err("已全部暂停，本次派活已取消。".into());
        }
        let to = assignment.target().to_owned();
        let result = assignment
            .into_task(&job.members, &settings)
            .and_then(|task| {
                if to == "any" {
                    queued.push(Queued {
                        event: job.event.clone(),
                        name: job.name.clone(),
                        members: job.members.clone(),
                        task,
                        line: line.map(str::to_owned),
                    });
                    return Ok(());
                }
                let body = task_body(&task, line, &to);
                send(home, directory, job, &to, &body, Some(task)).map(|_| ())
            });
        match result {
            Ok(()) => assigned += 1,
            Err(error) => blocked(home, directory, job, &to, error)?,
        }
    }
    if !queued.is_empty() {
        {
            let _access = ACCESS.lock().unwrap();
            let path = directory.join("dispatch-state.json");
            let mut ledger: Ledger = state::read(&path)?;
            ledger
                .queue
                .entry(job.group.clone())
                .or_default()
                .extend(queued);
            state::write(&path, &ledger)?;
        }
        drain(home, directory)?;
    }
    let member = job.sender != "xingyan" && job.sender != "claude-code";
    job.event.summary = if member && job.event.parent_id.is_some() {
        let name = agent_name(&job.sender);
        if assigned == 0 {
            format!("Claude 已汇总 {name} 的交付。")
        } else {
            format!("Claude 已汇总 {name} 的交付，并拆分了 {assigned} 项后续任务。")
        }
    } else if assigned > 0 {
        match waiting(directory, &job.group) {
            0 => format!("Claude 拆分了 {assigned} 项任务。"),
            left => format!("Claude 拆分了 {assigned} 项任务，{left} 项在排队。"),
        }
    } else if job.event.reply_id.is_some() {
        "Claude 已回复星衍。".into()
    } else {
        "Claude 已处理本次消息。".into()
    };
    Ok(())
}

fn task_body(task: &Task, line: Option<&str>, to: &str) -> String {
    let title: String = task.title.chars().take(30).collect();
    let fallback = format!("Claude → {}：{title}", agent_name(to));
    let mut body = format!("{}\n\n步骤：", task.title);
    for (index, step) in task.steps.iter().enumerate() {
        let _ = write!(body, "\n{}. {}", index + 1, step);
    }
    with_line(body, line.unwrap_or(&fallback))
}

/// Tasks of `group` still waiting for a free member.
pub(super) fn waiting(directory: &Path, group: &str) -> usize {
    let _access = ACCESS.lock().unwrap();
    state::read::<Ledger>(&directory.join("dispatch-state.json"))
        .map(|ledger| ledger.queue.get(group).map_or(0, Vec::len))
        .unwrap_or_default()
}

/// Hands queued tasks to free members, oldest task first, the member with
/// the fewest wakes this hour first. A member is free when it is not
/// running and has no task sent to it that it has not picked up. Called
/// after the supervisor queues work and on every poll, so whoever finishes
/// first takes the next task.
pub(in crate::constella_chat::dispatch) fn drain(
    home: &Path,
    directory: &Path,
) -> Result<(), String> {
    let _drain = DRAIN.lock().unwrap();
    loop {
        if !allowed() {
            return Ok(());
        }
        let picked = {
            let _access = ACCESS.lock().unwrap();
            let settings = config::read(&directory.join("dispatch.json"))?.settings;
            if settings.paused {
                return Ok(());
            }
            let path = directory.join("dispatch-state.json");
            let mut ledger: Ledger = state::read(&path)?;
            let now = chrono::Utc::now();
            let run = RUN.lock().unwrap();
            let mut picked = None;
            'groups: for (group, items) in &ledger.queue {
                let Some(item) = items.first() else { continue };
                let free = POOL
                    .iter()
                    .filter(|agent| {
                        item.members.iter().any(|member| member == *agent)
                            && settings.can_wake(agent)
                            && !run.agent_busy(agent)
                            && !ledger.awaits(agent)
                            && !ledger.at_limit(&settings, group, agent, now)
                    })
                    .min_by_key(|agent| ledger.recent_wakes(agent, now));
                if let Some(agent) = free {
                    picked = Some((group.clone(), (*agent).to_owned()));
                    break 'groups;
                }
            }
            drop(run);
            let Some((group, agent)) = picked else {
                return Ok(());
            };
            let items = ledger.queue.get_mut(&group).expect("picked group");
            let item = items.remove(0);
            if items.is_empty() {
                ledger.queue.remove(&group);
            }
            state::write(&path, &ledger)?;
            (group, agent, item)
        };
        let (group, agent, item) = picked;
        let mut event = item.event;
        event.target = Some("claude-code".into());
        let job = Job {
            group,
            name: item.name,
            members: item.members,
            trigger: String::new(),
            sender: "claude-code".into(),
            event,
        };
        let body = task_body(&item.task, item.line.as_deref(), &agent);
        if let Err(error) = send(home, directory, &job, &agent, &body, Some(item.task)) {
            blocked(home, directory, &job, &agent, error)?;
        }
    }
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
