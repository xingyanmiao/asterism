use serde::Serialize;
use std::sync::Mutex;

#[cfg(target_os = "macos")]
mod claude;
#[cfg(target_os = "macos")]
pub(super) use claude::{busy, launch, Job};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Activity {
    pub(super) group: String,
    pub(super) task_title: String,
    pub(super) status: &'static str,
    pub(super) step: &'static str,
    pub(super) steps_done: u8,
    pub(super) percent: u8,
    pub(super) error: Option<String>,
}

struct Runtime {
    activity: Option<Activity>,
    circuit: Option<&'static str>,
    #[cfg(target_os = "macos")]
    run: claude::Run,
}

static RUNTIME: Mutex<Runtime> = Mutex::new(Runtime {
    activity: None,
    circuit: None,
    #[cfg(target_os = "macos")]
    run: claude::Run::new(),
});

pub(super) fn view() -> (Option<Activity>, Option<&'static str>) {
    let runtime = RUNTIME.lock().unwrap();
    (runtime.activity.clone(), runtime.circuit)
}

pub(super) fn clear_circuit() {
    RUNTIME.lock().unwrap().circuit = None;
}

pub(super) fn cancel() {
    #[cfg(target_os = "macos")]
    RUNTIME.lock().unwrap().run.cancel();
}

pub(in crate::constella_chat) fn shutdown() {
    #[cfg(target_os = "macos")]
    {
        let mut runtime = RUNTIME.lock().unwrap();
        runtime.run.closing = true;
        runtime.run.cancel();
    }
}
