use super::{history, minimal_environment, Job, Task};
use crate::constella_chat::attachment_files::clip_message;
use crate::constella_chat::projects::Projects;
use crate::constella_profile::{prompt_context, Remember, REMEMBER_INSTRUCTION};
use serde::Deserialize;
use std::{
    fs,
    io::{BufReader, Read},
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::Command,
};

// Pin the workspace policy for this invocation even when user defaults differ.
const WORKSPACE_POLICY: &str = "sandbox_workspace_write={network_access=false,writable_roots=[],exclude_tmpdir_env_var=true,exclude_slash_tmp=true}";

pub(super) const FAILED: &str = "Codex 未返回可用的交付。";

fn executable(home: &Path, discovered: &Path) -> Option<PathBuf> {
    let path = discovered.canonicalize().ok()?;
    let official_bundle = [
        PathBuf::from("/Applications"),
        home.canonicalize().ok()?.join("Applications"),
    ]
    .iter()
    .any(|root| {
        ["ChatGPT.app", "Codex.app"].iter().any(|name| {
            let resources = root.join(name).join("Contents/Resources");
            path == resources.join("codex-cli/bin/codex")
                || (*name == "Codex.app" && path == resources.join("codex"))
        })
    });
    let homebrew = [
        "/opt/homebrew/Cellar/codex",
        "/usr/local/Cellar/codex",
        "/opt/homebrew/Caskroom/codex",
        "/usr/local/Caskroom/codex",
    ]
    .iter()
    .any(|root| path.starts_with(root));
    let npm = [
        "/opt/homebrew/lib/node_modules/@openai/codex",
        "/usr/local/lib/node_modules/@openai/codex",
    ]
    .iter()
    .any(|root| path.starts_with(root));
    let metadata = path.metadata().ok()?;
    ((official_bundle || homebrew || npm)
        && metadata.is_file()
        && metadata.permissions().mode() & 0o111 != 0)
        .then_some(path)
}

fn cli(
    binary: &Path,
    home: &Path,
    files: &Path,
    model: Option<&str>,
    effort: Option<&str>,
    fast: bool,
) -> Command {
    let mut command = Command::new(binary);
    command.arg("exec").arg("-C").arg(files).args([
        "-s",
        "workspace-write",
        "--skip-git-repo-check",
        "--ephemeral",
        "--json",
        "-c",
        WORKSPACE_POLICY,
    ]);
    if let Some(model) = model {
        command.args(["-m", model]);
    }
    if let Some(effort) = effort {
        command
            .arg("-c")
            .arg(format!("model_reasoning_effort={effort}"));
    }
    command.args([
        "-c",
        if fast {
            "service_tier=fast"
        } else {
            "service_tier=default"
        },
    ]);
    command.arg("-").current_dir(files);
    minimal_environment(&mut command, home);
    command
}

pub(super) fn command(
    home: &Path,
    job: &Job,
    model: Option<&str>,
    effort: Option<&str>,
    fast: bool,
) -> Result<Command, String> {
    let binary = crate::constella_agents::codex_path()
        .and_then(|path| executable(home, &path))
        .ok_or("未找到位于官方安装目录的 Codex CLI。")?;
    // Chat stays quick: unless the user picked an effort, direct talk thinks less.
    let effort = effort.or((job.event.rule == super::super::rules::Rule::Direct).then_some("low"));
    let models = crate::constella_agents::models::codex_models(home).unwrap_or_default();
    let selected = crate::constella_agents::models::selected_codex_model(&models, model);
    let levels = selected.and_then(|model| model.supported_levels.as_deref());
    let effort = effort.and_then(|level| supported_effort(level, levels));
    let fast = fast && selected.and_then(|model| model.supports_fast) != Some(false);
    Ok(cli(
        &binary,
        home,
        &workspace(home, job)?,
        model,
        effort,
        fast,
    ))
}

fn supported_effort(level: &str, supported: Option<&[String]>) -> Option<&'static str> {
    const LEVELS: [&str; 6] = ["low", "medium", "high", "xhigh", "max", "ultra"];
    let index = LEVELS.iter().position(|&value| value == level)?;
    LEVELS[..=index].iter().copied().rev().find(|&value| {
        supported.map_or(value != "ultra", |levels| {
            levels.iter().any(|level| level == value)
        })
    })
}

pub(super) fn workspace(home: &Path, job: &Job) -> Result<PathBuf, String> {
    let files = Projects::for_group(home, &job.group)
        .and_then(|projects| Ok(projects.root()?.canonicalize()?.join("files")))
        .map_err(|_| "无法读取本群 files 目录。")?;
    if !fs::symlink_metadata(&files).is_ok_and(|info| info.is_dir()) {
        return Err("本群 files 须为普通目录。".into());
    }
    Ok(files)
}

pub(super) fn prompt(home: &Path, job: &Job, share_group_memory: bool) -> Result<String, String> {
    let agent = super::super::rules::agent_name(job.agent());
    let mut prompt = if job.event.rule == super::super::rules::Rule::Direct {
        format!(
            "你是 {agent}，星汇群「{}」的成员。操作者直接找你。你可以只聊天，也可以在当前目录干活。\n\
             问候、闲聊和简单问题直接回复，不要打开文件、不要运行任何工具；只有消息明确要你处理文件、附件或动手干活时才去做。\n\
             reply 要短：1–3 句话说清你做了什么、结论是什么。详细内容写进 files/ 里的文件，reply 里只附文件，不要贴长清单。主管会汇总，不要替别人回答。\n\
             最后一条消息只输出 JSON：{{\"reply\":\"对操作者说的话，直接用‘你’称呼\",\"done\":[完成的步骤序号],\"line\":\"可选的一句话摘要\"}}。\n\
             步骤从 1 开始：1. 读消息，2. 处理，3. 回复。只报告确实完成的步骤。\n",
            job.name,
        )
    } else {
        format!(
        "你是 {agent}，星汇群「{}」的成员。Claude（主管）派给你下面的任务。只在当前目录工作。\n\
         做完以后最后一条消息只输出 JSON：{{\"done\":[完成的步骤序号],\"result\":\"给 Claude 的结果说明（≤300 字）\",\"line\":\"群里一句话（≤30 字），口语化，只说你做了什么\"}}。\n\
         详细内容写进 files/ 里的文件，Claude 会向星衍汇总，你不用直接向星衍长篇解释。\n\
         步骤序号从 1 开始，只报告确实完成的步骤。\n",
        job.name,
        )
    };
    prompt.push_str(
        "独占一行的 ⟦附件：files/…⟧ 指向群文件夹内的文件；当前目录就是 files/，读取时去掉前缀 files/。只有本条消息需要时才打开附件，聊天记录里旧的附件不要主动去看。\n\
         要交给星衍的文件放在 files/ 下，并在 result（直接回复时为 reply）末尾每个文件单独标一行，例如 ⟦附件：files/报告.pdf⟧。\n",
    );
    prompt.push_str("JSON 前后不要写任何别的字，也不要用 ``` 代码块包起来。\n");
    prompt.push_str(REMEMBER_INSTRUCTION);
    let context = prompt_context(home, &job.group, false);
    let context = if share_group_memory {
        context.as_str()
    } else {
        // Profile data lines are prefixed and cannot forge a section heading.
        context
            .split("\n--- 【群聊记忆】开始 ---")
            .next()
            .unwrap_or_default()
    };
    prompt.push_str(context);
    prompt.push_str(&history(home, job, 10, true)?);
    Ok(prompt)
}

#[derive(Deserialize)]
pub(super) struct Delivery {
    pub(super) done: Vec<u8>,
    pub(super) result: String,
    pub(super) line: Option<String>,
    #[serde(default)]
    pub(super) remember: Remember,
}

impl Delivery {
    pub(super) fn parse(message: &str, task: &Task) -> Result<Self, &'static str> {
        let mut delivery: Self =
            serde_json::from_str(super::reply_json::json_object(message)).map_err(|_| FAILED)?;
        if delivery.result.trim().is_empty() || delivery.result.contains('\0') {
            return Err(FAILED);
        }
        delivery.result = clip_message(delivery.result.trim(), 300);
        delivery.filter_steps(task);
        Ok(delivery)
    }

    pub(super) fn parse_reply(message: &str, task: &Task) -> Result<Self, &'static str> {
        #[derive(Deserialize)]
        struct Reply {
            reply: String,
            done: Vec<u8>,
            line: Option<String>,
            #[serde(default)]
            remember: Remember,
        }

        let mut delivery =
            match serde_json::from_str::<Reply>(super::reply_json::json_object(message)) {
                Ok(reply) => Self {
                    result: reply.reply,
                    done: reply.done,
                    line: reply.line,
                    remember: reply.remember,
                },
                Err(_) => Self {
                    result: message.to_owned(),
                    done: vec![1, 3],
                    line: None,
                    remember: Remember::default(),
                },
            };
        if delivery.result.trim().is_empty() || delivery.result.contains('\0') {
            return Err(FAILED);
        }
        delivery.filter_steps(task);
        Ok(delivery)
    }

    fn filter_steps(&mut self, task: &Task) {
        self.done
            .retain(|&step| step > 0 && usize::from(step) <= task.steps.len());
        self.done.sort_unstable();
        self.done.dedup();
    }
}

#[derive(Deserialize)]
struct Event {
    #[serde(rename = "type")]
    kind: String,
    item: Option<Item>,
    #[serde(default)]
    usage: Usage,
    message: Option<String>,
    error: Option<Error>,
}

#[derive(Deserialize)]
struct Item {
    #[serde(rename = "type")]
    kind: String,
    text: Option<String>,
}

#[derive(Deserialize)]
struct Error {
    message: String,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Usage {
    input_tokens: u64,
    output_tokens: u64,
}

#[derive(Default)]
pub(super) struct Output {
    pub(super) message: String,
    pub(super) tokens: u64,
    pub(super) command_events: u64,
    pub(super) errors: String,
    failed: bool,
}

impl Output {
    pub(super) fn read(stdout: impl Read) -> Result<Self, &'static str> {
        let mut output = Self::default();
        let events =
            serde_json::Deserializer::from_reader(BufReader::new(stdout)).into_iter::<Event>();
        for event in events {
            let event = event.map_err(|_| FAILED)?;
            match (event.kind.as_str(), event.item) {
                ("item.completed", Some(item)) if item.kind == "agent_message" => {
                    output.message = item.text.unwrap_or_default();
                }
                (kind, Some(item))
                    if kind.starts_with("item.") && item.kind == "command_execution" =>
                {
                    output.command_events = output.command_events.saturating_add(1);
                }
                ("turn.completed", _) => {
                    // cached_input_tokens is a subset of input_tokens.
                    output.tokens = output
                        .tokens
                        .saturating_add(event.usage.input_tokens)
                        .saturating_add(event.usage.output_tokens);
                }
                ("turn.failed" | "error", _) => {
                    output.failed |= event.kind == "turn.failed";
                    if let Some(message) = event
                        .message
                        .or_else(|| event.error.map(|error| error.message))
                    {
                        if output.errors.len() < 8192 {
                            output.errors.extend(message.chars().take(2048));
                            output.errors.push('\n');
                        }
                    }
                }
                _ => {}
            }
        }
        Ok(output)
    }

    pub(super) fn delivery(
        &self,
        task: &Task,
        success: bool,
        direct: bool,
    ) -> Result<Delivery, &'static str> {
        if self.failed || !success {
            return Err(FAILED);
        }
        if direct {
            Delivery::parse_reply(&self.message, task)
        } else {
            Delivery::parse(&self.message, task)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn direct_delivery_parses_reply_and_preserves_plain_text() {
        let task = Task {
            title: "你好".into(),
            steps: ["读消息", "处理", "回复"].map(str::to_owned).into(),
            steps_done: 0,
        };
        let reply = Delivery::parse_reply(
            r#"{"reply":"你好","done":[3,1,3,9],"line":"聊了几句"}"#,
            &task,
        )
        .unwrap();
        assert_eq!(reply.result, "你好");
        assert_eq!(reply.done, [1, 3]);
        assert_eq!(reply.line.as_deref(), Some("聊了几句"));
        let plain = "你好！\n我在。";
        let reply = Delivery::parse_reply(plain, &task).unwrap();
        assert_eq!(reply.result, plain);
        assert!(reply.line.is_none());
    }

    #[test]
    fn reports_attachment_markers_after_the_result_text_limit() {
        let marker = "⟦附件：files/报告.pdf⟧";
        let body = format!("{}\n{marker}", "字".repeat(350));
        assert_eq!(
            clip_message(&body, 300),
            format!("{}\n{marker}", "字".repeat(300))
        );
        assert_eq!(clip_message(marker, 300), marker);
    }

    #[test]
    fn constella_codex_bad_remember_preserves_both_delivery_types() {
        let task = Task {
            title: "任务".into(),
            steps: vec!["读".into()],
            steps_done: 0,
        };
        let assigned =
            Delivery::parse(r#"{"result":"完成","done":[1],"remember":null}"#, &task).unwrap();
        let direct =
            Delivery::parse_reply(r#"{"reply":"完成","done":[1],"remember":[false]}"#, &task)
                .unwrap();
        for delivery in [assigned, direct] {
            assert_eq!(delivery.result, "完成");
            assert_eq!(delivery.done, [1]);
            assert!(delivery
                .remember
                .save(Path::new("/unused"), "g", "codex")
                .is_some());
        }
    }

    #[test]
    fn fake_codex_receives_stdin_in_files_and_returns_a_delivery() {
        use super::super::process::{self, Run};
        use std::{io::Write as _, sync::Mutex, time::Duration};

        let temp = tempfile::tempdir().unwrap();
        let files = temp.path().canonicalize().unwrap().join("files");
        fs::create_dir(&files).unwrap();
        let binary = temp.path().join("fake-codex");
        fs::write(&binary, br#"#!/bin/sh
set -eu
test "$PWD" = "$3"
test "$1" = exec
test "$2" = -C
test "$4" = -s
test "$5" = workspace-write
IFS= read -r line
test "$line" = "test prompt"
printf '%s\n' '{"type":"item.completed","item":{"type":"agent_message","text":"{\"done\":[1,2],\"result\":\"finished\"}"}}'
printf '%s\n' '{"type":"turn.completed","usage":{"input_tokens":4,"output_tokens":5}}'
"#).unwrap();
        fs::set_permissions(&binary, fs::Permissions::from_mode(0o700)).unwrap();
        let run = Mutex::new(Run::new());
        let mut child = run
            .lock()
            .unwrap()
            .start(
                "codex",
                1,
                &mut cli(&binary, temp.path(), &files, None, None, false),
            )
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(b"test prompt\n")
            .unwrap();
        let stdout = process::capture(child.stdout.take().unwrap());
        let status = process::wait("codex", &mut child, Duration::from_secs(2), &run).unwrap();
        assert!(status.success());
        let output = Output::read(stdout.join().unwrap().as_slice()).unwrap();
        let task = Task {
            title: "test".into(),
            steps: vec!["a".into(), "b".into()],
            steps_done: 0,
        };
        let delivery = output.delivery(&task, status.success(), false).unwrap();
        assert_eq!(delivery.done, [1, 2]);
        assert_eq!(delivery.result, "finished");
        assert_eq!(output.tokens, 9);
    }

    #[test]
    fn codex_effort_falls_back_only_to_supported_lower_levels() {
        let levels = ["high".to_owned(), "xhigh".to_owned(), "ultra".to_owned()];
        assert_eq!(supported_effort("ultra", Some(&levels)), Some("ultra"));
        assert_eq!(supported_effort("max", Some(&levels)), Some("xhigh"));
        assert_eq!(supported_effort("low", Some(&levels)), None);
        assert_eq!(supported_effort("ultra", None), Some("max"));
        assert_eq!(supported_effort("max", None), Some("max"));
    }

    #[test]
    fn fast_off_overrides_the_cli_default_tier() {
        let command = cli(
            Path::new("codex"),
            Path::new("/home"),
            Path::new("/files"),
            None,
            None,
            false,
        );
        assert!(command.get_args().any(|arg| arg == "service_tier=default"));
        assert!(!command.get_args().any(|arg| arg == "service_tier=fast"));
    }

    #[test]
    fn command_uses_only_expected_arguments_and_environment() {
        let files = Path::new("/group/files");
        let command = cli(
            Path::new("/fake/codex"),
            Path::new("/fake/home"),
            files,
            Some("model"),
            Some("max"),
            true,
        );
        assert_eq!(command.get_program(), "/fake/codex");
        assert_eq!(command.get_current_dir(), Some(files));
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            [
                "exec",
                "-C",
                "/group/files",
                "-s",
                "workspace-write",
                "--skip-git-repo-check",
                "--ephemeral",
                "--json",
                "-c",
                WORKSPACE_POLICY,
                "-m",
                "model",
                "-c",
                "model_reasoning_effort=max",
                "-c",
                "service_tier=fast",
                "-",
            ]
        );
        let mut names: Vec<_> = command
            .get_envs()
            .map(|(name, _)| name.to_str().unwrap())
            .collect();
        names.sort_unstable();
        assert_eq!(
            names,
            [
                "ALL_PROXY",
                "HOME",
                "HTTPS_PROXY",
                "HTTP_PROXY",
                "LANG",
                "NO_PROXY",
                "PATH",
                "USER",
                "all_proxy",
                "http_proxy",
                "https_proxy",
                "no_proxy"
            ]
        );
    }

    #[test]
    fn jsonl_keeps_last_message_sums_usage_and_discards_command_content() {
        let output = Output::read(
            br#"
{"type":"item.completed","item":{"type":"agent_message","text":"first"}}
{"type":"item.started","item":{"type":"command_execution","command":"secret"}}
{"type":"item.completed","item":{"type":"command_execution","aggregated_output":"secret"}}
{"type":"turn.completed","usage":{"input_tokens":10,"cached_input_tokens":8,"output_tokens":2}}
{"type":"item.completed","item":{"type":"agent_message","text":"last"}}
{"type":"turn.completed","usage":{"input_tokens":5,"output_tokens":2}}
"#
            .as_slice(),
        )
        .unwrap();
        assert_eq!(
            (
                output.message.as_str(),
                output.tokens,
                output.command_events
            ),
            ("last", 19, 2)
        );
        assert!(output.errors.is_empty());
        assert!(Output::read(b"{invalid jsonl}".as_slice()).is_err());
        let task = Task {
            title: "test".into(),
            steps: vec!["a".into(), "b".into(), "c".into()],
            steps_done: 0,
        };
        assert!(output.delivery(&task, true, false).is_err());
        let delivery = Delivery::parse(
            r#"{"done":[1,1,3,0,4],"result":"partial","line":"done"}"#,
            &task,
        )
        .unwrap();
        assert_eq!(delivery.done, [1, 3]);
        assert_eq!(super::super::percent(delivery.done.len() as u8, 3), 67);
    }
}
