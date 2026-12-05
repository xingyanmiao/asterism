use super::{
    data::{split_summary, Row},
    get, mutate, state,
};
use chrono::{DateTime, Duration, Local, Utc};
use serde::Serialize;
use std::{
    collections::BTreeMap,
    path::Path,
    sync::{Mutex, OnceLock},
};
use tauri::{Manager, WebviewWindow};

pub(crate) mod config;
pub(super) mod live;
#[cfg(target_os = "macos")]
pub(crate) use live::{hud_usage_command, model_command};
mod flights;
mod log;
mod rows;
mod rules;
use rows::rows_since;

use log::{flush, log_path, read_log};

use rules::{Candidate, Event, Ledger, Round};

static ACCESS: Mutex<()> = Mutex::new(());
static SESSION_START: OnceLock<DateTime<Utc>> = OnceLock::new();
static POLL_ERROR: Mutex<Option<String>> = Mutex::new(None);
const POLL_SECONDS: u64 = 3;
const LIMIT: usize = 200;

fn check_window(window: &WebviewWindow) -> Result<(), String> {
    if window.label() != crate::constella_main::LABEL
        || !window.state::<crate::AppState>().constella
    {
        return Err("派活演练仅在星汇主窗口中可用。".into());
    }
    Ok(())
}

#[derive(Serialize)]
pub(crate) struct Overview {
    events: Vec<Event>,
    notice: Option<String>,
}

#[tauri::command]
pub(crate) async fn constella_rehearsal(
    window: WebviewWindow,
    group: String,
) -> Result<Overview, String> {
    check_window(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let home = agent_hud_runtime::home_directory()?;
        let chat: state::State = state::read(&mutate::state_path()?)?;
        let mut events = if chat.groups.contains_key(&group) {
            read_log(&log_path(&home, &group)?)?
        } else {
            Vec::new()
        };
        if let Some(started) = SESSION_START.get() {
            for event in &mut events {
                if event.at < *started && event.outcome == Some(rules::LiveOutcome::Running) {
                    event.outcome = Some(rules::LiveOutcome::Error);
                    event.summary = "App 已退出，本次叫醒已中断。".into();
                }
            }
        }
        let notice = POLL_ERROR.lock().map_err(|_| state::STATE_ERROR)?.clone();
        Ok(Overview { events, notice })
    })
    .await
    .map_err(|_| state::STATE_ERROR)?
}

struct PollClock {
    baseline: DateTime<Utc>,
    cursors: BTreeMap<String, DateTime<Utc>>,
    sleep_sample: u128,
    flights: flights::RecentFlights,
}

impl PollClock {
    fn new(baseline: DateTime<Utc>, sleep_sample: u128) -> Self {
        Self {
            baseline,
            cursors: BTreeMap::new(),
            sleep_sample,
            flights: flights::RecentFlights::default(),
        }
    }

    fn resumed(&mut self, now: DateTime<Utc>, sample: u128) -> bool {
        if !sleep_gap(self.sleep_sample, sample) {
            return false;
        }
        *self = Self::new(now, sample);
        true
    }

    fn advance(&mut self, next: BTreeMap<String, DateTime<Utc>>) {
        self.flights.prune(&next);
        self.cursors = next;
    }

    fn since(&self, id: &str) -> DateTime<Utc> {
        self.cursors.get(id).copied().unwrap_or(self.baseline)
    }
}

#[cfg(target_os = "macos")]
pub(crate) use rules::agent_name;

#[cfg(target_os = "macos")]
pub(crate) fn working(group: &str) -> Vec<String> {
    live::view()
        .0
        .iter()
        .filter(|activity| activity.group == group && activity.status == "working")
        .map(|activity| rules::agent_name(&activity.agent).to_owned())
        .collect()
}

pub(crate) fn shutdown() {
    live::shutdown();
}

pub(crate) fn start(app: tauri::AppHandle) {
    let started = Utc::now();
    let _ = SESSION_START.set(started);
    let mut clock = PollClock::new(started, sleep_offset());
    std::thread::spawn(move || loop {
        clock.resumed(Utc::now(), sleep_offset());
        let result = poll(&app, &mut clock);
        if let Ok(mut error) = POLL_ERROR.lock() {
            *error = result.err();
        }
        std::thread::sleep(std::time::Duration::from_secs(POLL_SECONDS));
    });
}

#[cfg(target_os = "macos")]
fn sleep_offset() -> u128 {
    fn nanos(clock: libc::clockid_t) -> u128 {
        let mut stamp = libc::timespec {
            tv_sec: 0,
            tv_nsec: 0,
        };
        // Both clock IDs are provided by macOS. Only the monotonic clock accrues sleep.
        unsafe { libc::clock_gettime(clock, &mut stamp) };
        stamp.tv_sec as u128 * 1_000_000_000 + stamp.tv_nsec as u128
    }
    nanos(libc::CLOCK_MONOTONIC_RAW).saturating_sub(nanos(libc::CLOCK_UPTIME_RAW))
}

#[cfg(not(target_os = "macos"))]
fn sleep_offset() -> u128 {
    0
}

fn sleep_gap(before: u128, after: u128) -> bool {
    after.saturating_sub(before) > 50_000_000
}

fn poll(app: &tauri::AppHandle, clock: &mut PollClock) -> Result<(), String> {
    let home = agent_hud_runtime::home_directory()?;
    let directory = agent_hud_runtime::local_tools_directory()?;
    let config_path = directory.join("dispatch.json");
    if !config_path.try_exists().map_err(|_| state::STATE_ERROR)? {
        let _access = ACCESS.lock().map_err(|_| state::STATE_ERROR)?;
        config::read(&config_path)?;
    }
    let ledger_path = directory.join("dispatch-state.json");
    let snapshot = {
        let _access = ACCESS.lock().map_err(|_| state::STATE_ERROR)?;
        let mut ledger: Ledger = state::read(&ledger_path)?;
        flush(&home, &ledger_path, &mut ledger)?;
        ledger
    };
    let supervisor = crate::constella_settings::supervisor_id(&directory)?;

    // Wait for any UI send to finish recording its batch/row mapping.
    let chat_access = mutate::ACCESS.lock().map_err(|_| state::STATE_ERROR)?;
    let chat: state::State = state::read(&directory.join("chat.json"))?;
    let started = Utc::now();
    let mut next = BTreeMap::new();
    let mut messages = Vec::new();
    let mut notice = None;
    let mut missing = Vec::new();
    for (id, entry) in &chat.groups {
        if !entry.dispatchable() {
            next.insert(id.clone(), started);
            continue;
        }
        let since = clock.since(id);
        let mut unread = snapshot.unread_assignments(id);
        let scan_since = unread
            .values()
            .copied()
            .min()
            .map_or(since, |at| at.min(since));
        match rows_since(&home, &entry.group.name, scan_since) {
            Ok(mut rows) => {
                // Replay only registered older rows after a restart or sleep.
                rows.retain(|(at, row)| unread.remove(&row.id).is_some() || *at > since);
                missing.extend(unread.into_keys().map(|row| (id, row)));
                // The API exposes second-resolution timestamps on older stores.
                next.insert(id.clone(), since.max(started - Duration::seconds(1)));
                messages.extend(rows.into_iter().map(|(at, row)| (at, id, row)));
            }
            Err(error) => {
                next.insert(id.clone(), since);
                notice = Some(error);
            }
        }
    }
    drop(chat_access);
    if clock.resumed(Utc::now(), sleep_offset()) {
        return Ok(());
    }
    // A broadcast shares one dispatch address. An explicit selection routes each row separately.
    let mut deliveries = BTreeMap::new();
    for (token, batch) in &chat.batches {
        for (target, delivery) in &batch.recipients {
            if let state::Delivery::Sent(Some(id)) = delivery {
                deliveries.insert((&batch.group, id.as_str()), (token, batch, target));
            }
        }
    }
    messages.sort_by_key(|(at, _, _)| *at);
    #[cfg(target_os = "macos")]
    crate::constella_remote::observe_replies(app, &messages, |group, agent| {
        chat.groups[group]
            .group
            .members
            .iter()
            .any(|member| member == agent)
    });
    for (at, group, row) in &messages {
        if let Some(flight) =
            clock
                .flights
                .observe(*at, group, row, &chat.groups[*group].group.members)
        {
            crate::activity::publish(app, "hud:flight", &flight);
        }
    }
    let access = ACCESS.lock().map_err(|_| state::STATE_ERROR)?;
    let mut ledger: Ledger = state::read(&ledger_path)?;
    let removed = !missing.is_empty();
    for (group, row) in missing {
        ledger.forget_assignment(group, &row);
    }
    let config = config::read(&config_path)?;
    let now = Local::now();
    let mut round = Round::new(
        &config.settings,
        &mut ledger,
        supervisor,
        now.to_utc(),
        now.date_naive(),
    );
    #[cfg(target_os = "macos")]
    let mut jobs = Vec::<live::Job>::new();
    #[cfg(target_os = "macos")]
    let capacity = config.settings.concurrent.clamp(1, 4);
    let mut pending: BTreeMap<String, Vec<Event>> = BTreeMap::new();
    for (at, group, row) in messages {
        let (id, to, trigger_message_id) = match deliveries.get(&(group, row.id.as_str())) {
            Some((token, batch, target)) if row.from == "xingyan" => {
                let (id, recipient) = batch.dispatch_address(token, target);
                let trigger = batch.explicit_multiple.then(|| format!("batch-{token}"));
                (id, recipient, trigger)
            }
            _ => (row.id, row.to.as_str(), None),
        };
        let input = Candidate {
            group,
            members: &chat.groups[group].group.members,
            id: &id,
            sender: &row.from,
            recipient: to,
        };
        #[cfg(target_os = "macos")]
        let event = match round.evaluate_with_capacity(
            input,
            Some(|agent: &str| {
                jobs.len() as u32 >= capacity
                    || live::busy(capacity - jobs.len() as u32)
                    || live::draining()
                    || live::agent_busy(agent)
                    || jobs.iter().any(|job| job.agent() == agent)
            }),
        ) {
            Ok(event) => event,
            Err(()) => {
                // Retain the full timestamp bucket on stores with second resolution.
                if let Some(cursor) = next.get_mut(group) {
                    *cursor = (*cursor).min(at - Duration::nanoseconds(1));
                }
                continue;
            }
        };
        #[cfg(not(target_os = "macos"))]
        let event = {
            let _ = at;
            round.evaluate(input)
        };
        if let Some(mut event) = event {
            event.trigger_message_id = trigger_message_id;
            event.prepare_direct_task(&config.settings, split_summary(&row.body).0);
            if event.parent_id.is_some() {
                let (body, line) = split_summary(&row.body);
                event.line = line.map(str::to_owned);
                event.detail = Some(body.to_owned());
            }
            if event.is_trigger() {
                let (body, summary) = split_summary(&row.body);
                let title = summary.unwrap_or_else(|| {
                    body.trim()
                        .split(['\r', '\n', '。', '！', '？', '!', '?'])
                        .next()
                        .unwrap_or("")
                });
                if !title.is_empty() {
                    event.trigger_title = Some(title.to_owned());
                }
            }
            #[cfg(target_os = "macos")]
            if event.should_wake(&config.settings) {
                jobs.push(live::Job {
                    group: group.clone(),
                    name: chat.groups[group].group.name.clone(),
                    members: chat.groups[group].group.members.clone(),
                    trigger: split_summary(&row.body).0.to_owned(),
                    sender: row.from,
                    event: event.clone(),
                    started_at: None,
                });
            }
            pending.entry(group.clone()).or_default().push(event);
        }
    }
    if clock.resumed(Utc::now(), sleep_offset()) {
        return Ok(());
    }
    if removed || !pending.is_empty() {
        ledger.pending = pending;
        state::write(&ledger_path, &ledger)?;
    }
    flush(&home, &ledger_path, &mut ledger)?;
    #[cfg(target_os = "macos")]
    for job in jobs {
        if let Err(error) = live::launch(&home, &directory, job) {
            notice = Some(error);
        }
    }
    drop(access);
    if let Err(error) = live::drain(&home, &directory) {
        notice = Some(error);
    }
    clock.advance(next);
    notice.map_or(Ok(()), Err)
}

#[cfg(test)]
mod tests;
