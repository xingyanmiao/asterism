use serde::Serialize;
use std::sync::Mutex;

#[cfg(target_os = "macos")]
mod claude;
#[cfg(target_os = "macos")]
mod codex;
#[cfg(target_os = "macos")]
mod external;
#[cfg(target_os = "macos")]
pub(crate) use external::{hud_usage_command, model_command};
#[cfg(target_os = "macos")]
mod handoff;
#[cfg(target_os = "macos")]
mod history;
#[cfg(target_os = "macos")]
mod process;
#[cfg(target_os = "macos")]
mod reply_json;
#[cfg(target_os = "macos")]
mod worker;
#[cfg(target_os = "macos")]
use super::rules::Task;
#[cfg(target_os = "macos")]
pub(super) use handoff::drain;
#[cfg(not(target_os = "macos"))]
pub(super) fn drain(_: &std::path::Path, _: &std::path::Path) -> Result<(), String> {
    Ok(())
}
#[cfg(target_os = "macos")]
use history::history;
#[cfg(target_os = "macos")]
use worker::minimal_environment;
#[cfg(all(target_os = "macos", test))]
use worker::percent;
#[cfg(target_os = "macos")]
pub(super) use worker::{agent_busy, busy, draining, launch, Job};

#[cfg(target_os = "macos")]
const OUTPUT_LIMIT: u64 = 1024 * 1024;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Activity {
    pub(super) agent: String,
    pub(super) group: String,
    pub(super) task_title: String,
    pub(super) status: &'static str,
    pub(super) step: &'static str,
    pub(super) steps_done: u8,
    pub(super) steps_total: u8,
    pub(super) percent: u8,
    pub(super) started_at: Option<i64>,
    pub(super) error: Option<String>,
}

struct Runtime {
    activities: std::collections::BTreeMap<String, (chrono::DateTime<chrono::Utc>, Activity)>,
    circuit: std::collections::BTreeMap<String, String>,
}

static RUNTIME: Mutex<Runtime> = Mutex::new(Runtime {
    activities: std::collections::BTreeMap::new(),
    circuit: std::collections::BTreeMap::new(),
});

#[cfg(target_os = "macos")]
static RUN: Mutex<process::Run> = Mutex::new(process::Run::new());

pub(super) fn view() -> (Vec<Activity>, Option<String>) {
    let runtime = RUNTIME.lock().unwrap();
    (
        runtime
            .activities
            .values()
            .map(|(_, activity)| activity.clone())
            .collect(),
        runtime.circuit.values().next().cloned(),
    )
}

pub(super) fn clear_circuit(agent: &str) {
    RUNTIME.lock().unwrap().circuit.remove(agent);
}

pub(super) fn cancel() {
    #[cfg(target_os = "macos")]
    RUN.lock().unwrap().cancel();
}

pub(in crate::constella_chat) fn shutdown() {
    #[cfg(target_os = "macos")]
    {
        let mut run = RUN.lock().unwrap();
        run.closing = true;
        run.cancel();
    }
}

#[cfg(target_os = "macos")]
pub(in crate::constella_chat) fn owns_process(pid: libc::pid_t) -> bool {
    RUN.lock().unwrap().owns_process(pid)
}
