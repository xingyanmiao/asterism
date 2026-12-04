use super::{claude, codex, Job, Task, RUN};
use crate::constella_chat::{
    dispatch::{
        config, log,
        rules::{agent_name, Ledger, Queued, Rule},
        ACCESS,
    },
    mutate, state,
};
use std::{fmt::Write as _, path::Path};

/// Members a `"to": "any"` task may go to. OpenCode runs a free model that
/// may keep what it reads, so it only gets work named for it.
const POOL: [&str; 3] = ["codex", "cursor", "antigravity"];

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
    let settings = config::read(&directory.join("dispatch.json"))?.settings;
    if settings.paused {
        return Err("已全部暂停，本次发送已取消。".into());
    }
    if task.is_some() && !settings.can_wake(target) {
        return Err("收件人的真实叫醒尚未开放".into());
    }
    let id = post(home, directory, job, target, body, task, &mut ledger)?;
    if id.is_some() && target != "xingyan" {
        state::write(&path, &ledger)?;
    }
    Ok(id)
}

// The caller holds dispatch ACCESS through posting and saving the ledger.
fn post(
    home: &Path,
    directory: &Path,
    job: &Job,
    target: &str,
    body: &str,
    task: Option<Task>,
    ledger: &mut Ledger,
) -> Result<Option<String>, String> {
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
            ledger.register_assignment(&job.group, &job.event, id, task, Some(target));
        } else {
            ledger.record_delivery(&job.group, id);
        }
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
            if !allowed()
                || config::read(&directory.join("dispatch.json"))?
                    .settings
                    .paused
            {
                return Err("已全部暂停，本次派活已取消。".into());
            }
            let path = directory.join("dispatch-state.json");
            let mut ledger: Ledger = state::read(&path)?;
            ledger
                .queue
                .entry(job.group.clone())
                .or_default()
                .extend(queued);
            state::write(&path, &ledger)?;
        }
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
    loop {
        // Claim and post under the same lock used by poll and the pause command.
        let access = ACCESS.lock().unwrap();
        let settings = config::read(&directory.join("dispatch.json"))?.settings;
        if settings.paused {
            return Ok(());
        }
        let path = directory.join("dispatch-state.json");
        let mut ledger: Ledger = state::read(&path)?;
        if ledger.queue.is_empty() {
            return Ok(());
        }
        let chat: state::State = state::read(&directory.join("chat.json"))?;
        let active = |group: &str| {
            chat.groups
                .get(group)
                .is_some_and(state::Managed::dispatchable)
        };
        let reserved = ledger.unread_tasks(active).count();
        let now = chrono::Local::now();
        let run = RUN.lock().unwrap();
        if run.cancelled {
            return Ok(());
        }
        let picked = ledger
            .queue
            .iter()
            .filter(|(group, _)| active(group))
            .filter_map(|(group, items)| {
                let item = items.first()?;
                let current = &chat.groups[group].group;
                if let Some(reason) = ledger.chain_limit(&settings, group, &item.event) {
                    return Some((group.clone(), current.clone(), Err(reason), item.event.at));
                }
                if ledger.chain_reserved(&settings, group, &item.event) {
                    return None;
                }
                let agent = POOL
                    .into_iter()
                    .filter(|agent| {
                        current.members.iter().any(|member| member == agent)
                            && settings.can_wake(agent)
                            && !run.agent_busy(agent)
                            && !ledger.awaits(agent, active)
                            && !ledger.at_limit(
                                &settings,
                                group,
                                agent,
                                now.to_utc(),
                                now.date_naive(),
                                reserved,
                            )
                    })
                    .min_by_key(|agent| ledger.recent_wakes(agent, now.to_utc()))?;
                Some((group.clone(), current.clone(), Ok(agent), item.event.at))
            })
            .min_by_key(|(_, _, _, at)| *at);
        drop(run);
        let Some((group, current, agent, _)) = picked else {
            return Ok(());
        };
        let items = ledger.queue.get_mut(&group).expect("picked group");
        let item = items.remove(0);
        if items.is_empty() {
            ledger.queue.remove(&group);
        }
        // Persist removal before the external send to avoid repeating a send
        // whose receipt could be lost if the app exits.
        state::write(&path, &ledger)?;
        let mut event = item.event;
        event.target = Some("claude-code".into());
        let job = Job {
            group,
            name: current.name,
            members: current.members,
            trigger: String::new(),
            sender: "claude-code".into(),
            event,
        };
        let (target, result) = match agent {
            Ok(agent) => {
                let body = task_body(&item.task, item.line.as_deref(), agent);
                let result = post(
                    home,
                    directory,
                    &job,
                    agent,
                    &body,
                    Some(item.task),
                    &mut ledger,
                );
                if result.is_ok() {
                    state::write(&path, &ledger)?;
                }
                (agent, result.map(|_| ()))
            }
            Err(reason) => ("any", Err(reason)),
        };
        drop(access);
        if let Err(error) = result {
            blocked(home, directory, &job, target, error)?;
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
