use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    sync::Mutex,
    time::{Duration, Instant},
};

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Model {
    id: String,
    label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) supported_levels: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) supports_fast: Option<bool>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub(crate) is_default: bool,
}

impl Model {
    fn new(id: &str, label: &str) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            supported_levels: None,
            supports_fast: None,
            is_default: false,
        }
    }
}

type Cache = Mutex<Option<(Instant, Vec<Model>)>>;
static CACHE: [Cache; 5] = [const { Mutex::new(None) }; 5];
const TTL: Duration = Duration::from_secs(6 * 60 * 60);

pub(super) fn list(agent: &str, refresh: bool) -> Result<Vec<Model>, String> {
    let index = match agent {
        "claude-code" => 0,
        "codex" => 1,
        "cursor" => 2,
        "antigravity" => 3,
        "opencode" => 4,
        _ => return Err("未知的 Agent。".into()),
    };
    let mut cached = CACHE[index].lock().map_err(|_| "暂时无法读取可用模型。")?;
    if !refresh {
        if let Some((_, models)) = cached.as_ref().filter(|(at, _)| at.elapsed() < TTL) {
            return Ok(models.clone());
        }
    }
    *cached = None;
    let mut models = if agent == "claude-code" {
        [
            ("opus", "Opus（自动用最新）"),
            ("sonnet", "Sonnet（自动用最新）"),
            ("haiku", "Haiku（自动用最新）"),
            ("claude-opus-5-5", "Opus 5.5"),
            ("claude-sonnet-5-5", "Sonnet 5.5"),
            ("claude-haiku-5-5", "Haiku 5.5"),
        ]
        .map(|(id, label)| Model::new(id, label))
        .to_vec()
    } else {
        query(agent)?
    };
    let mut seen = HashSet::new();
    models.retain(|model| seen.insert(model.id.clone()));
    if models.is_empty() {
        return Err("未读取到可用模型。".into());
    }
    *cached = Some((Instant::now(), models.clone()));
    Ok(models)
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn parse_codex(bytes: &[u8], configured_model: Option<&str>) -> Result<Vec<Model>, String> {
    #[derive(Deserialize)]
    struct CacheFile {
        models: Vec<Entry>,
    }
    #[derive(Deserialize)]
    struct Entry {
        visibility: Option<String>,
        slug: Option<String>,
        display_name: Option<String>,
        priority: Option<u32>,
        supported_reasoning_levels: Option<Vec<ReasoningLevel>>,
        service_tiers: Option<Vec<ServiceTier>>,
    }
    #[derive(Deserialize)]
    struct ReasoningLevel {
        effort: String,
    }
    #[derive(Deserialize)]
    struct ServiceTier {
        id: String,
    }
    let cache: CacheFile = serde_json::from_slice(bytes).map_err(|_| "Codex 模型缓存格式无效。")?;
    let default = configured_model.or_else(|| {
        cache
            .models
            .iter()
            .filter(|entry| entry.visibility.as_deref() == Some("list") && entry.priority.is_some())
            .min_by_key(|entry| entry.priority)
            .and_then(|entry| entry.slug.as_deref())
    });
    Ok(cache
        .models
        .iter()
        .filter_map(|entry| {
            if entry.visibility.as_deref() != Some("list") {
                return None;
            }
            let id = entry.slug.as_deref()?;
            let label = entry.display_name.as_deref()?;
            if id.is_empty() || label.is_empty() {
                return None;
            }
            let mut model = Model::new(id, label);
            model.supported_levels = entry
                .supported_reasoning_levels
                .as_ref()
                .map(|levels| levels.iter().map(|level| level.effort.clone()).collect());
            model.supports_fast = entry
                .service_tiers
                .as_ref()
                .map(|tiers| tiers.iter().any(|tier| tier.id == "priority"));
            model.is_default = default == Some(id);
            Some(model)
        })
        .collect())
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn parse_cli(agent: &str, output: &str) -> Vec<Model> {
    let output = if agent == "cursor" {
        std::borrow::Cow::Owned(output.replace(
            ['\u{200b}', '\u{200c}', '\u{200d}', '\u{2060}', '\u{feff}'],
            "",
        ))
    } else {
        std::borrow::Cow::Borrowed(output)
    };
    output
        .lines()
        .filter_map(|line| {
            let line = line.trim();
            let (id, label) = match agent {
                "cursor" => {
                    let (id, label) = line.split_once(" - ")?;
                    let label = label.trim();
                    let label = label
                        .strip_suffix(')')
                        .and_then(|text| text.rsplit_once(" ("))
                        .filter(|(_, flags)| {
                            flags
                                .split(',')
                                .all(|flag| matches!(flag.trim(), "current" | "default"))
                        })
                        .map_or(label, |(name, _)| name.trim_end());
                    (id, label)
                }
                "antigravity" => line.split_once('\t')?,
                "opencode" => (line, line),
                _ => return None,
            };
            let id = id.trim();
            let label = label.trim();
            if id.is_empty() || id.chars().any(char::is_whitespace) || label.is_empty() {
                return None;
            }
            Some(Model::new(id, label))
        })
        .collect()
}

#[cfg(not(target_os = "macos"))]
fn query(_: &str) -> Result<Vec<Model>, String> {
    Err("当前平台暂不支持读取本机模型列表。".into())
}

#[cfg(target_os = "macos")]
fn query(agent: &str) -> Result<Vec<Model>, String> {
    let home = agent_hud_runtime::home_directory()?;
    if agent == "codex" {
        return codex_models(&home);
    }

    let command = crate::constella_chat::dispatch::model_command(agent, &home)?;
    let output = run_cli(command)?;
    let output = std::str::from_utf8(&output).map_err(|_| "模型列表不是有效的 UTF-8。")?;
    Ok(parse_cli(agent, output))
}

#[cfg(target_os = "macos")]
pub(crate) fn codex_models(home: &std::path::Path) -> Result<Vec<Model>, String> {
    let directory = home.join(".codex");
    let path = directory.join("models_cache.json");
    // Only read the named cache and reject links to other files.
    let metadata = std::fs::symlink_metadata(&path).map_err(|_| "无法读取 Codex 模型缓存。")?;
    if !metadata.is_file()
        || std::fs::symlink_metadata(&directory).map_or(true, |metadata| !metadata.is_dir())
    {
        return Err("无法读取 Codex 模型缓存。".into());
    }
    let bytes = std::fs::read(path).map_err(|_| "无法读取 Codex 模型缓存。")?;
    let config_path = directory.join("config.toml");
    let config = std::fs::symlink_metadata(&config_path)
        .ok()
        .filter(|metadata| metadata.is_file())
        .and_then(|_| std::fs::read_to_string(config_path).ok())
        .and_then(|content| toml::from_str::<toml::Table>(&content).ok());
    let configured_model = config
        .as_ref()
        .and_then(|table| table.get("model"))
        .and_then(toml::Value::as_str);
    parse_codex(&bytes, configured_model)
}

#[cfg(target_os = "macos")]
pub(crate) fn selected_codex_model<'a>(models: &'a [Model], id: Option<&str>) -> Option<&'a Model> {
    models.iter().find(|model| match id {
        Some(id) => model.id == id,
        None => model.is_default,
    })
}

#[cfg(target_os = "macos")]
pub(crate) fn run_cli(mut command: std::process::Command) -> Result<Vec<u8>, String> {
    use std::{
        io::{ErrorKind, Read},
        os::{fd::AsRawFd, unix::process::CommandExt},
        process::Stdio,
    };

    const LIMIT: usize = 256 * 1024;
    const TIMEOUT: Duration = Duration::from_secs(30);
    const FAILED: &str = "读取模型列表失败，请检查本机 CLI 状态后重试。";

    let mut child = command
        .process_group(0)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "无法启动模型查询。")?;
    let mut stdout = child.stdout.take().expect("piped stdout");
    let deadline = Instant::now() + TIMEOUT;
    let result = (|| {
        // Poll the pipe and child together so neither can block the timeout.
        if unsafe { libc::fcntl(stdout.as_raw_fd(), libc::F_SETFL, libc::O_NONBLOCK) } == -1 {
            return Err(FAILED);
        }
        let mut bytes = Vec::new();
        let mut buffer = [0; 8192];
        let mut eof = false;
        while Instant::now() < deadline {
            if !eof {
                match stdout.read(&mut buffer) {
                    Ok(0) => eof = true,
                    Ok(size) => {
                        if bytes.len() + size > LIMIT {
                            return Err("模型列表输出超过 256 KB。");
                        }
                        bytes.extend_from_slice(&buffer[..size]);
                        continue;
                    }
                    Err(error)
                        if matches!(
                            error.kind(),
                            ErrorKind::WouldBlock | ErrorKind::Interrupted
                        ) => {}
                    Err(_) => return Err(FAILED),
                }
            }
            if let Some(status) = child.try_wait().map_err(|_| FAILED)? {
                if !status.success() {
                    return Err(FAILED);
                }
                if eof {
                    return Ok(bytes);
                }
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        Err("读取模型列表超时（30 秒）。")
    })();
    if result.is_err() {
        // End the process group in case a descendant is holding stdout open.
        unsafe { libc::kill(-(child.id() as libc::pid_t), libc::SIGKILL) };
        let _ = child.wait();
    }
    result.map_err(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cursor_removes_markers_and_zero_width_characters() {
        assert_eq!(
            parse_cli("cursor", "Available models\n\u{200b}auto - Auto (current, default)\nsonnet-4.6 - Sonnet 4.6 (Thinking)\n"),
            [Model::new("auto", "Auto"), Model::new("sonnet-4.6", "Sonnet 4.6 (Thinking)")],
        );
    }

    #[test]
    fn antigravity_uses_tab_separated_columns() {
        assert_eq!(
            parse_cli(
                "antigravity",
                "Available models:\ngemini-4-neon-high\tGemini 4 Neon High\n"
            ),
            [Model::new("gemini-4-neon-high", "Gemini 4 Neon High")],
        );
    }

    #[test]
    fn opencode_uses_ids_as_labels() {
        assert_eq!(
            parse_cli("opencode", "\nopencode/big-pickle\nopenai/gpt-5.2\n"),
            [
                Model::new("opencode/big-pickle", "opencode/big-pickle"),
                Model::new("openai/gpt-5.2", "openai/gpt-5.2")
            ],
        );
    }

    #[test]
    fn codex_exposes_model_effort_fast_and_default_metadata() {
        let bytes = br#"{"models":[
            {"slug":"deep","display_name":"Deep","visibility":"list","priority":1,
             "supported_reasoning_levels":[{"effort":"max"},{"effort":"ultra"}],
             "service_tiers":[{"id":"priority"}]},
            {"slug":"standard","display_name":"Standard","visibility":"list","priority":2,"service_tiers":[]}
        ]}"#;
        let catalog = parse_codex(bytes, None).unwrap();
        assert!(catalog[0].is_default);
        assert_eq!(
            catalog[0].supported_levels.as_deref().unwrap(),
            ["max", "ultra"]
        );
        assert_eq!(catalog[0].supports_fast, Some(true));
        assert_eq!(catalog[1].supports_fast, Some(false));
        assert!(parse_codex(bytes, Some("standard")).unwrap()[1].is_default);
    }

    #[test]
    fn codex_only_lists_visible_entries() {
        assert_eq!(
            parse_codex(br#"{"models":[{"visibility":"list","slug":"gpt-5.5","display_name":"GPT-5.5"},{"visibility":"hide","slug":"hidden"}]}"#, None).unwrap(),
            [Model::new("gpt-5.5", "GPT-5.5")],
        );
        assert!(parse_codex(b"{}", None).is_err());
    }
}
