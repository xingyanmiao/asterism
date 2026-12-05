mod activity;

use super::{
    claude, codex, external,
    handoff::{allowed, deliver, reply},
    process, RUN, RUNTIME,
};
use crate::constella_chat::dispatch::{
    config, log,
    rules::{agent_name, Decision, Event, LiveOutcome, Rule},
    ACCESS,
};
use std::{
    io::Write as _,
    path::Path,
    process::{Child, Command},
    thread,
    time::Duration,
};

pub(in crate::constella_chat::dispatch) struct Job {
    pub(in crate::constella_chat::dispatch) group: String,
    pub(in crate::constella_chat::dispatch) name: String,
    pub(in crate::constella_chat::dispatch) members: Vec<String>,
    pub(in crate::constella_chat::dispatch) trigger: String,
    pub(in crate::constella_chat::dispatch) sender: String,
    pub(in crate::constella_chat::dispatch) event: Event,
    pub(in crate::constella_chat::dispatch) started_at: Option<i64>,
}

pub(super) fn percent(done: u8, total: u8) -> u8 {
    ((u16::from(done) * 100 + u16::from(total) / 2) / u16::from(total.max(1))) as u8
}

pub(super) fn minimal_environment(command: &mut Command, home: &Path) {
    set_environment(command, home, &agent_hud_runtime::net_proxy::current());
}

fn set_environment(
    command: &mut Command,
    home: &Path,
    proxy: &agent_hud_runtime::net_proxy::Resolved,
) {
    command
        .env_clear()
        .env("HOME", home)
        .env("PATH", "/usr/bin:/bin")
        .env("USER", std::env::var_os("USER").unwrap_or_default())
        .env("LANG", "en_US.UTF-8");
    proxy.apply_environment(command);
}

pub(in crate::constella_chat::dispatch) fn busy(concurrent: u32) -> bool {
    RUN.lock().unwrap().busy(concurrent)
}

pub(in crate::constella_chat::dispatch) fn draining() -> bool {
    RUN.lock().unwrap().cancelled
}

pub(in crate::constella_chat::dispatch) fn agent_busy(agent: &str) -> bool {
    RUN.lock().unwrap().agent_busy(agent)
}

pub(in crate::constella_chat::dispatch) fn launch(
    home: &Path,
    directory: &Path,
    mut job: Job,
) -> Result<(), String> {
    let agent = agent_name(job.agent()).to_owned();
    let mut start = || -> Result<_, String> {
        let settings = config::read(&directory.join("dispatch.json"))?.settings;
        let agents = crate::constella_settings::dispatch_options(directory)?;
        let (model, effort, _, fast) = agents.fields(&job.group, job.agent());
        let model = model
            .as_deref()
            .map(str::trim)
            .filter(|model| !model.is_empty());
        if model.is_some_and(|value| value.starts_with('-') || value.chars().any(char::is_control))
        {
            return Err("模型名称无效，请检查成员页的 Agent 设置。".into());
        }
        let (mut command, prompt) = match job.agent() {
            "codex" => (
                codex::command(home, &job, model, effort, fast)?,
                codex::prompt(home, &job, true)?,
            ),
            "claude-code" => (
                claude::command(home, &job, model, effort, settings.claude_read_files)?,
                claude::prompt(home, &job, &settings, |id| agents.fields(&job.group, id).2)?,
            ),
            agent => {
                let share = agent != "opencode" || settings.opencode.share_group_memory;
                let prompt = codex::prompt(home, &job, share)?;
                let command = external::command(home, &job, model, &settings, &prompt)?;
                (command, prompt)
            }
        };
        let mut run = RUN.lock().unwrap();
        let mut runtime = RUNTIME.lock().unwrap();
        if run.closing
            || runtime.circuit.contains_key(job.agent())
            || settings.paused
            || !settings.can_wake(job.agent())
        {
            return Err("真实叫醒当前无法启动。".into());
        }
        let child = run
            .start(job.agent(), settings.concurrent, &mut command)
            .map_err(|_| "无法启动 Agent 写入沙箱。")?;
        job.started_at = Some(chrono::Utc::now().timestamp_millis());
        runtime.activities.insert(
            job.agent().into(),
            (job.event.at, job.activity("working", None)),
        );
        Ok((child, prompt))
    };
    let (child, prompt) = match start() {
        Ok(process) => process,
        Err(error) => {
            let run = RUN.lock().unwrap();
            let mut runtime = RUNTIME.lock().unwrap();
            if !run.agent_busy(job.agent()) && !run.closing {
                runtime.activities.insert(
                    job.agent().into(),
                    (job.event.at, job.activity("error", Some(error.clone()))),
                );
            }
            job.event.outcome = Some(LiveOutcome::Error);
            job.event.summary = format!("{agent} 启动失败：{error}");
            return log::replace(home, &job.group, &job.event);
        }
    };
    job.event.decision = Decision::Woke;
    job.event.outcome = Some(LiveOutcome::Running);
    job.event.summary = format!("已叫醒 {agent}。");
    let (group, event) = (job.group.clone(), job.event.clone());
    let home = home.to_owned();
    let directory = directory.to_owned();
    let saved = log::replace(&home, &group, &event);
    thread::spawn(move || finish(&home, &directory, job, child, prompt));
    saved
}

fn circuit(directory: &Path, agent: &str, stdout: &[u8], stderr: &[u8], error: &str) -> String {
    if let Some(reason) = claude::circuit_reason(agent_name(agent), stdout, stderr) {
        let _access = ACCESS.lock().unwrap();
        RUNTIME
            .lock()
            .unwrap()
            .circuit
            .insert(agent.into(), reason.clone());
        if config::disable_live(&directory.join("dispatch.json"), agent).is_err() {
            return format!("{reason} 无法保存开关状态。");
        }
        return reason;
    }
    error.into()
}

/// The last unusable output an agent gave, kept beside the app's settings
/// (not in the group) so a failure can be looked into. Overwritten each time.
fn keep_failure(directory: &Path, agent: &str, stdout: &[u8], stderr: &[u8]) {
    let tail = |bytes: &[u8]| {
        let text = String::from_utf8_lossy(bytes);
        let skip = text.chars().count().saturating_sub(4000);
        text.chars().skip(skip).collect::<String>()
    };
    let _ = std::fs::write(
        directory.join(format!("last-failure-{agent}.txt")),
        format!("stdout:\n{}\n\nstderr:\n{}\n", tail(stdout), tail(stderr)),
    );
}

fn finish(home: &Path, directory: &Path, mut job: Job, mut child: Child, prompt: String) {
    let mut stdin = child.stdin.take().expect("piped stdin");
    thread::spawn(move || {
        let _ = stdin.write_all(prompt.as_bytes());
    });
    let stdout = child.stdout.take().expect("piped stdout");
    let is_codex = job.agent() == "codex";
    let (captured_stdout, codex_stdout) = if is_codex {
        (
            None,
            Some(thread::spawn(move || codex::Output::read(stdout))),
        )
    } else {
        (Some(process::capture(stdout)), None)
    };
    let stderr = process::capture(child.stderr.take().expect("piped stderr"));
    let minutes = if job.agent() == "claude-code" { 5 } else { 15 };
    let result = (|| -> Result<(), String> {
        let status = process::wait(
            job.agent(),
            &mut child,
            Duration::from_secs(minutes * 60),
            &RUN,
        )
        .map_err(|failure| match failure {
            process::Interrupted::Cancelled => "本次叫醒已取消。".into(),
            process::Interrupted::TimedOut => format!("超过 {minutes} 分钟，已结束进程。"),
            process::Interrupted::Failed => "无法取得 Agent 退出状态。".into(),
        })?;
        let stderr = stderr.join().map_err(|_| "无法读取 Agent 错误输出。")?;
        if !allowed() {
            return Err("本次叫醒已取消。".into());
        }
        if let Some(stdout) = codex_stdout {
            let output = stdout
                .join()
                .map_err(|_| "无法读取 Codex 输出。")?
                .map_err(|error| circuit(directory, job.agent(), b"", &stderr, error))?;
            job.event.tokens = Some(output.tokens);
            job.event.command_event_count = Some(output.command_events);
            let delivery = output
                .delivery(
                    job.event.task.as_ref().expect("registered task"),
                    status.success(),
                    job.event.rule == Rule::Direct,
                )
                .map_err(|error| {
                    circuit(
                        directory,
                        job.agent(),
                        output.errors.as_bytes(),
                        &stderr,
                        error,
                    )
                })?;
            deliver(home, directory, &mut job, delivery)
        } else if let Some(stdout) = captured_stdout {
            let stdout = stdout.join().map_err(|_| "无法读取 Claude 输出。")?;
            if job.agent() == "claude-code" {
                let (body, tokens, cost) =
                    claude::parse(&stdout, status.success()).map_err(|error| {
                        keep_failure(directory, job.agent(), &stdout, &stderr);
                        circuit(directory, job.agent(), &stdout, &stderr, error)
                    })?;
                job.event.tokens = Some(tokens);
                job.event.cost_usd = cost;
                reply(home, directory, &mut job, body)
            } else {
                let body = external::parse(job.agent(), &stdout, status.success())
                    .map_err(|error| circuit(directory, job.agent(), &stdout, &stderr, error))?;
                let task = job.event.task.as_ref().expect("registered task");
                let delivery = if job.event.rule == Rule::Direct {
                    codex::Delivery::parse_reply(&body, task)
                } else {
                    codex::Delivery::parse(&body, task)
                }
                .map_err(|_| "Agent 回复不符合交付协议。")?;
                deliver(home, directory, &mut job, delivery)
            }
        } else {
            Err("无法读取 Agent 输出。".into())
        }
    })();

    let _access = ACCESS.lock().unwrap();
    let mut run = RUN.lock().unwrap();
    let mut runtime = RUNTIME.lock().unwrap();
    let succeeded = result.is_ok();
    let activity = if let Err(error) = result {
        job.event.outcome = Some(LiveOutcome::Error);
        job.event.summary = format!("{} 处理失败：{error}", agent_name(job.agent()));
        job.activity("error", Some(error))
    } else {
        job.event.outcome = Some(LiveOutcome::Done);
        let complete = job
            .event
            .task
            .as_ref()
            .is_none_or(|task| usize::from(task.steps_done) == task.steps.len());
        job.activity(if complete { "done" } else { "partial" }, None)
    };
    runtime
        .activities
        .insert(job.agent().into(), (job.event.at, activity));
    run.finish(job.agent());
    drop(runtime);
    drop(run);
    if let Err(error) = log::replace(home, &job.group, &job.event) {
        if let Ok(mut notice) = super::super::POLL_ERROR.lock() {
            *notice = Some(error);
        }
    }
    if succeeded {
        drop(_access);
        thread::sleep(Duration::from_secs(10));
        let mut runtime = RUNTIME.lock().unwrap();
        if runtime
            .activities
            .get(job.agent())
            .is_some_and(|(at, _)| *at == job.event.at)
        {
            runtime.activities.remove(job.agent());
        }
    }
}

#[cfg(test)]
mod proxy_tests {
    use super::*;
    use agent_hud_runtime::net_proxy::{resolve, Settings};

    #[test]
    fn minimal_cli_environment_has_only_base_and_proxy_variables() {
        let proxy = resolve(
            &Settings {
                enabled: true,
                address: "http://127.0.0.1:7897".into(),
            },
            Default::default(),
            Default::default(),
        );
        let mut command = Command::new("/usr/bin/env");
        set_environment(&mut command, Path::new("/fixture"), &proxy);
        let output = command.output().unwrap();
        assert!(output.status.success());
        let output = String::from_utf8(output.stdout).unwrap();
        let vars: std::collections::BTreeMap<_, _> = output
            .lines()
            .map(|line| line.split_once('=').unwrap())
            .collect();
        assert_eq!(vars.len(), 12);
        for name in ["HOME", "PATH", "USER", "LANG"] {
            assert!(vars.contains_key(name));
        }
        for key in ["HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY"] {
            assert_eq!(vars[key], "http://127.0.0.1:7897/");
            assert_eq!(vars[key], vars[key.to_ascii_lowercase().as_str()]);
        }
        assert!(vars["NO_PROXY"].contains("127.0.0.0/8"));
        assert_eq!(vars["NO_PROXY"], vars["no_proxy"]);
    }
}
