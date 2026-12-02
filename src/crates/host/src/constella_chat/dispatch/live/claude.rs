use super::{Activity, RUNTIME};
use crate::constella_chat::{
    data::{split_summary, Row},
    dispatch::{
        config, log,
        rules::{Decision, Event, LiveOutcome},
        ACCESS,
    },
    get, mutate,
    projects::Projects,
    state,
};
use std::{
    io::Write,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::{Child, Command},
    thread,
    time::Duration,
};

mod output;
mod process;
use output::{circuit_reason, parse};
pub(super) use process::Run;
use process::{capture, spawn, wait};

const SANDBOX: &str = r#"
(version 1)
(allow default)
(allow network*)
(deny file-write*)
(allow file-write*
  (subpath (param "GROUP"))
  (subpath (param "CLAUDE_CONFIG"))
  (literal (param "CLAUDE_JSON"))
  (subpath (param "CLAUDE_SHARE"))
  (subpath (param "CLAUDE_STATE"))
  (subpath (param "USER_CACHES"))
  (subpath "/private/tmp")
  (subpath "/private/var/folders"))
(deny file-write*
  (literal (string-append (param "GROUP") "/group.json"))
  (literal (string-append (param "GROUP") "/群规则.md"))
  (subpath (string-append (param "GROUP") "/log")))
"#;

const TIMEOUT: Duration = Duration::from_secs(300);
const OUTPUT_LIMIT: u64 = 1024 * 1024;
const CANCELLED: &str = "已全部暂停，Claude 的本次回复已取消。";
const TIMED_OUT: &str = "Claude 超过 5 分钟未回复，已结束进程。";
const FAILED: &str = "Claude 未返回可用的回复。";

pub(in crate::constella_chat::dispatch) struct Job {
    pub(in crate::constella_chat::dispatch) group: String,
    pub(in crate::constella_chat::dispatch) name: String,
    pub(in crate::constella_chat::dispatch) trigger: String,
    pub(in crate::constella_chat::dispatch) sender: String,
    pub(in crate::constella_chat::dispatch) event: Event,
}

fn executable(home: &Path, discovered: &Path) -> Option<PathBuf> {
    let path = discovered.canonicalize().ok()?;
    let versions = home
        .canonicalize()
        .ok()?
        .join(".local/share/claude/versions");
    let metadata = path.metadata().ok()?;
    (path.starts_with(versions) && metadata.is_file() && metadata.permissions().mode() & 0o111 != 0)
        .then_some(path)
}

fn cli_args<'a>(model: Option<&'a str>, effort: Option<&'a str>) -> Vec<&'a str> {
    let mut args = vec![
        "-p",
        "--tools",
        "",
        "--strict-mcp-config",
        "--setting-sources",
        "",
        "--no-session-persistence",
        "--output-format",
        "json",
    ];
    if let Some(model) = model {
        args.extend(["--model", model]);
    }
    if let Some(effort) = effort {
        args.extend(["--effort", effort]);
    }
    args
}

fn prompt(home: &Path, job: &Job) -> Result<String, String> {
    use std::fmt::Write as _;
    let output = get(home, &[&job.name, "messages", "--limit", "20"])?;
    let rows: Vec<Row> = output
        .lines()
        .filter(|line| !line.trim().is_empty())
        .map(serde_json::from_str)
        .collect::<Result<_, _>>()
        .map_err(|_| "无法读取本群最近的消息。")?;
    let mut prompt = format!(
        "你是 Claude，星汇群「{}」的成员和默认主管。\n\
         操作者叫星衍。回复星衍时直接对星衍说话，用“你”；提到星衍时写“星衍”，不要用他或她。\n\
         本阶段你只能回复文字，其他成员还没开放真实叫醒。\n\
         回复要简短自然，像在群里聊天。只输出回复正文，暂不拆分工。\n\n\
         最近 20 条消息（按时间顺序）：\n",
        job.name
    );
    for row in rows.into_iter().take(20) {
        let body: String = split_summary(&row.body).0.chars().take(500).collect();
        let _ = writeln!(
            prompt,
            "{}：{}",
            super::super::rules::agent_name(&row.from),
            body
        );
    }
    let trigger: String = job.trigger.chars().take(500).collect();
    let _ = write!(
        prompt,
        "\n本次触发消息：\n{}：{}",
        super::super::rules::agent_name(&job.sender),
        trigger
    );
    Ok(prompt)
}

fn command(home: &Path, directory: &Path, job: &Job) -> Result<Command, String> {
    let binary = crate::constella_agents::claude_path()
        .and_then(|path| executable(home, &path))
        .ok_or("未找到位于官方安装目录的 Claude CLI。")?;
    let project = Projects::for_group(home, &job.group)
        .and_then(|projects| projects.root().and_then(Path::canonicalize))
        .map_err(|_| state::STATE_ERROR)?;
    let (model, effort) = crate::constella_settings::claude_options(directory, &job.group)?;
    let model = model
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    if model.is_some_and(|value| value.starts_with('-') || value.chars().any(char::is_control)) {
        return Err("Claude 模型名称无效，请检查拓展页的 Agent 设置。".into());
    }
    let mut command = Command::new("/usr/bin/sandbox-exec");
    command.args(["-p", SANDBOX]);
    for (key, path) in [
        ("GROUP", project.clone()),
        ("CLAUDE_CONFIG", home.join(".claude")),
        ("CLAUDE_JSON", home.join(".claude.json")),
        ("CLAUDE_SHARE", home.join(".local/share/claude")),
        ("CLAUDE_STATE", home.join(".local/state/claude")),
        ("USER_CACHES", home.join("Library/Caches")),
    ] {
        let mut parameter = std::ffi::OsString::from(format!("{key}="));
        parameter.push(path);
        command.arg("-D").arg(parameter);
    }
    command
        .arg(binary)
        .args(cli_args(model, effort))
        .current_dir(project)
        .env_clear()
        .env("HOME", home)
        .env("PATH", "/usr/bin:/bin")
        .env("USER", std::env::var_os("USER").unwrap_or_default())
        .env("LANG", "en_US.UTF-8");
    Ok(command)
}

pub(in crate::constella_chat::dispatch) fn busy() -> bool {
    RUNTIME.lock().unwrap().run.busy
}

pub(in crate::constella_chat::dispatch) fn launch(
    home: &Path,
    directory: &Path,
    mut job: Job,
) -> Result<(), String> {
    let start = || -> Result<_, String> {
        let mut command = command(home, directory, &job)?;
        let prompt = prompt(home, &job)?;
        let mut runtime = RUNTIME.lock().unwrap();
        if runtime.run.closing || runtime.circuit.is_some() || runtime.run.busy {
            return Err("Claude 当前无法启动。".into());
        }
        let child = spawn(&mut command).map_err(|_| "无法启动 Claude 写入沙箱。")?;
        runtime.run.busy = true;
        runtime.run.cancelled = false;
        runtime.run.pid = Some(child.id());
        runtime.activity = Some(activity(&job, "working", "读消息", 1, 50, None));
        Ok((child, prompt))
    };
    let (child, prompt) = match start() {
        Ok(process) => process,
        Err(error) => {
            let mut runtime = RUNTIME.lock().unwrap();
            if !runtime.run.busy && !runtime.run.closing {
                runtime.activity =
                    Some(activity(&job, "error", "读消息", 0, 0, Some(error.clone())));
            }
            job.event.summary = format!("Claude 启动失败：{error}");
            return log::replace(home, &job.group, &job.event);
        }
    };
    job.event.decision = Decision::Woke;
    job.event.outcome = Some(LiveOutcome::Running);
    job.event.summary = "已叫醒 Claude，正在读消息。".into();
    let (group, event) = (job.group.clone(), job.event.clone());
    let work_home = home.to_owned();
    let work_directory = directory.to_owned();
    thread::spawn(move || finish(&work_home, &work_directory, job, child, prompt));
    log::replace(home, &group, &event)
}

fn activity(
    job: &Job,
    status: &'static str,
    step: &'static str,
    steps_done: u8,
    percent: u8,
    error: Option<String>,
) -> Activity {
    Activity {
        group: job.group.clone(),
        task_title: job.trigger.chars().take(20).collect(),
        status,
        step,
        steps_done,
        percent,
        error,
    }
}

fn finish(home: &Path, directory: &Path, mut job: Job, mut child: Child, prompt: String) {
    let mut stdin = child.stdin.take().expect("piped stdin");
    thread::spawn(move || {
        let _ = stdin.write_all(prompt.as_bytes());
    });
    let stdout = capture(child.stdout.take().expect("piped stdout"));
    let stderr = capture(child.stderr.take().expect("piped stderr"));
    let result = (|| -> Result<(), String> {
        let status = wait(&mut child, TIMEOUT)?;
        let stdout = stdout.join().map_err(|_| FAILED)?;
        let stderr = stderr.join().map_err(|_| FAILED)?;
        let (body, tokens, cost) = match parse(&stdout, status.success()) {
            Ok(reply) => reply,
            Err(error) => {
                if let Some(reason) = circuit_reason(&stdout, &stderr) {
                    let _access = ACCESS.lock().unwrap();
                    RUNTIME.lock().unwrap().circuit = Some(reason);
                    let path = directory.join("dispatch.json");
                    config::disable_claude(&path)
                        .map_err(|_| format!("{reason} 无法保存开关状态。"))?;
                    return Err(reason.into());
                }
                return Err(error.into());
            }
        };
        job.event.tokens = Some(tokens);
        job.event.cost_usd = cost;
        {
            let mut runtime = RUNTIME.lock().unwrap();
            if runtime.run.cancelled {
                return Err(CANCELLED.into());
            }
            runtime.activity = Some(activity(&job, "working", "回复", 1, 50, None));
        }
        job.event.reply_id =
            mutate::send_claude_reply(home, directory, &job.group, &job.name, &body, || {
                !RUNTIME.lock().unwrap().run.cancelled
            })?;
        Ok(())
    })();

    let _access = ACCESS.lock().unwrap();
    let mut runtime = RUNTIME.lock().unwrap();
    let succeeded = result.is_ok();
    if let Err(error) = result {
        job.event.outcome = Some(LiveOutcome::Error);
        job.event.summary = format!("Claude 回复失败：{error}");
        if let Some(activity) = &mut runtime.activity {
            activity.status = "error";
            activity.error = Some(error);
        }
    } else {
        job.event.outcome = Some(LiveOutcome::Done);
        job.event.summary = "Claude 已回复星衍。".into();
        runtime.activity = Some(activity(&job, "done", "回复", 2, 100, None));
    }
    runtime.run.busy = false;
    runtime.run.completion = Some(job.event.at);
    drop(runtime);
    let log_result = log::replace(home, &job.group, &job.event);
    let reply_result = job.event.reply_id.as_deref().map_or(Ok(()), |id| {
        log::record_reply(home, directory, &job.group, &job.event, id)
    });
    if let Err(error) = log_result.and(reply_result) {
        if let Ok(mut notice) = super::super::POLL_ERROR.lock() {
            *notice = Some(error);
        }
    }
    if succeeded {
        drop(_access);
        thread::sleep(Duration::from_secs(10));
        let mut runtime = RUNTIME.lock().unwrap();
        // A later run may already be active or have finished.
        if runtime.activity.as_ref().is_some_and(|activity| {
            activity.status == "done" && runtime.run.completion == Some(job.event.at)
        }) {
            runtime.activity = None;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, os::unix::fs::symlink};

    #[test]
    fn only_accepts_executable_files_resolving_inside_native_installation() {
        let home = tempfile::tempdir().unwrap();
        let home = home.path();
        let versions = home.join(".local/share/claude/versions");
        fs::create_dir_all(&versions).unwrap();
        let official = versions.join("2.1.31");
        fs::write(&official, b"fake CLI").unwrap();
        let alias = home.join("claude");
        symlink(&official, &alias).unwrap();
        assert_eq!(executable(home, &alias), None);
        fs::set_permissions(&official, fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(executable(home, &alias), official.canonicalize().ok());
        assert_eq!(executable(home, &versions), None);
        let outside = home.join(".local/share/claude/versions-other");
        fs::write(&outside, b"fake CLI").unwrap();
        fs::set_permissions(&outside, fs::Permissions::from_mode(0o700)).unwrap();
        let escape = versions.join("escape");
        symlink(&outside, &escape).unwrap();
        assert_eq!(executable(home, &outside), None);
        assert_eq!(executable(home, &escape), None);
    }

    #[test]
    fn cli_uses_empty_tools_and_only_the_expected_flags() {
        assert_eq!(
            cli_args(Some("sonnet"), Some("high")),
            [
                "-p",
                "--tools",
                "",
                "--strict-mcp-config",
                "--setting-sources",
                "",
                "--no-session-persistence",
                "--output-format",
                "json",
                "--model",
                "sonnet",
                "--effort",
                "high",
            ]
        );
        assert_eq!(cli_args(None, None).len(), 9);
    }

    #[test]
    fn reads_reply_and_counts_usage_without_counting_per_model_again() {
        assert_eq!(
            parse(
                br#"{
            "result":"hello", "is_error":false,
            "usage":{"input_tokens":3,"output_tokens":10,
                     "cache_creation_input_tokens":5,"cache_read_input_tokens":32},
            "modelUsage":{"sonnet":{"inputTokens":100}}, "total_cost_usd":0.012
        }"#,
                true
            ),
            Ok(("hello".into(), 50, Some(0.012)))
        );
        for payload in [
            br#"{"result":"error","is_error":true}"#.as_slice(),
            br#"{"usage":{}}"#,
            br#"{"result":" "}"#,
            b"garbage",
        ] {
            assert!(parse(payload, true).is_err());
        }
        assert!(parse(br#"{"result":"hello"}"#, false).is_err());
    }

    #[test]
    fn login_and_quota_errors_turn_off_the_persisted_live_switch() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("dispatch.json");
        for (stdout, stderr) in [
            (b"Please run /login".as_slice(), b"".as_slice()),
            (b"", b"OAuth token has expired"),
            (b"You've hit your limit", b""),
        ] {
            let mut settings = config::read(&path).unwrap().settings;
            settings.set_claude_live(true);
            state::write(&path, &settings).unwrap();
            assert!(circuit_reason(stdout, stderr).is_some());
            config::disable_claude(&path).unwrap();
            assert!(!config::read(&path)
                .unwrap()
                .settings
                .can_wake("claude-code"));
        }
        assert!(circuit_reason(b"", b"could not connect to server").is_none());
    }
}
