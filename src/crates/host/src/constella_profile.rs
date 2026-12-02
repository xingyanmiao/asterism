use crate::{
    constella_chat::{projects::Projects, state::write_atomic},
    constella_main, AppState,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{Manager, WebviewWindow};

const NICKNAME_LIMIT: usize = 20;
const GLOBAL_LIMIT: usize = 8000;
const GROUP_LIMIT: usize = 8000;
const NOTE_LIMIT: usize = 200;
const NOTES_KEPT: usize = 50;
const AVATAR_LIMIT: usize = 1_000_000;
const STORAGE_ERROR: &str = "无法读写星汇资料或记忆，请检查文件格式和本机存储权限。";
const NO_GROUP_FOLDER: &str = "这个旧群还没有群文件夹，暂不支持群记忆。";

static ACCESS: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Gender {
    #[default]
    Unset,
    Male,
    Female,
    Other,
}

impl Gender {
    #[cfg(any(target_os = "macos", test))]
    fn prompt_fields(self) -> (Option<&'static str>, Option<&'static str>) {
        match self {
            Self::Unset => (None, None),
            Self::Male => (Some("男"), Some("他")),
            Self::Female => (Some("女"), Some("她")),
            Self::Other => (Some("其他"), None),
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Identity {
    nickname: String,
    gender: Gender,
    updated_at: String,
}

impl Default for Identity {
    fn default() -> Self {
        Self {
            nickname: "星衍".into(),
            gender: Gender::Unset,
            updated_at: String::new(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Profile {
    nickname: String,
    gender: Gender,
    avatar_data_url: Option<String>,
    global_memory: String,
}

#[derive(Deserialize, Serialize)]
struct MemoryNote {
    id: String,
    at: String,
    by: String,
    text: String,
}

#[derive(Serialize)]
pub(crate) struct GroupMemory {
    text: String,
    notes: Vec<MemoryNote>,
}

fn checked_path(path: &Path, directory: bool) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Ok(info) if (directory && info.is_dir()) || (!directory && info.is_file()) => Ok(true),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        _ => Err(STORAGE_ERROR.into()),
    }
}

fn personal_folder(home: &Path) -> Result<PathBuf, String> {
    let root = home.join("星汇");
    checked_path(&root, true)?;
    let folder = root.join("个人");
    checked_path(&folder, true)?;
    Ok(folder)
}

fn group_folder(home: &Path, id: &str) -> Result<PathBuf, String> {
    let paths = Projects::for_group(home, id).map_err(|error| error.to_string())?;
    let root = paths.root().map_err(|error| error.to_string())?;
    if !checked_path(root, true)? {
        return Err(NO_GROUP_FOLDER.into());
    }
    Ok(root.to_path_buf())
}

fn read_bytes(path: &Path) -> Result<Option<Vec<u8>>, String> {
    if checked_path(path, false)? {
        return fs::read(path).map(Some).map_err(|_| STORAGE_ERROR.into());
    }
    Ok(None)
}

fn read_text(path: &Path) -> Result<String, String> {
    String::from_utf8(read_bytes(path)?.unwrap_or_default()).map_err(|_| STORAGE_ERROR.into())
}

fn write_bytes(path: &Path, bytes: &[u8]) -> Result<(), String> {
    checked_path(path, false)?;
    write_atomic(path, 0o600, |file| file.write_all(bytes)).map_err(|_| STORAGE_ERROR.into())
}

fn check_text(text: &str, limit: usize, label: &str) -> Result<(), String> {
    if text.contains('\0') {
        return Err(format!("{label}不能包含空字符。"));
    }
    if text.chars().count() > limit {
        return Err(format!("{label}最多 {limit} 字。"));
    }
    Ok(())
}

fn nickname(text: &str) -> Result<&str, String> {
    let text = text.trim();
    check_text(text, NICKNAME_LIMIT, "昵称")?;
    if text.is_empty() || text.chars().any(char::is_control) {
        return Err("昵称不能为空或包含控制字符。".into());
    }
    Ok(text)
}

fn validate_png(bytes: &[u8]) -> Result<(), String> {
    if bytes.len() > AVATAR_LIMIT {
        return Err("头像不得超过 1 MB。".into());
    }
    if bytes.len() < 33 || !bytes.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR") {
        return Err("头像须为带有 IHDR 的 PNG 图片。".into());
    }
    for offset in [16, 20] {
        let size = u32::from_be_bytes(bytes[offset..offset + 4].try_into().unwrap());
        if !(64..=512).contains(&size) {
            return Err("头像的宽和高都须在 64 到 512 像素之间。".into());
        }
    }
    Ok(())
}

fn read_identity(folder: &Path) -> Result<Identity, String> {
    let Some(bytes) = read_bytes(&folder.join("资料.json"))? else {
        return Ok(Identity::default());
    };
    let mut value: Identity = serde_json::from_slice(&bytes).map_err(|_| STORAGE_ERROR)?;
    value.nickname = nickname(&value.nickname)?.into();
    Ok(value)
}

fn read_memory(path: &Path, limit: usize, label: &str) -> Result<String, String> {
    let text = read_text(path)?;
    check_text(&text, limit, label)?;
    Ok(text)
}

fn profile(folder: &Path) -> Result<Profile, String> {
    let identity = read_identity(folder)?;
    let avatar_data_url = read_bytes(&folder.join("头像.png"))?
        .map(|bytes| {
            validate_png(&bytes)?;
            Ok::<_, String>(format!("data:image/png;base64,{}", STANDARD.encode(bytes)))
        })
        .transpose()?;
    Ok(Profile {
        nickname: identity.nickname,
        gender: identity.gender,
        avatar_data_url,
        global_memory: read_memory(&folder.join("总记忆.md"), GLOBAL_LIMIT, "总记忆")?,
    })
}

fn notes_path(folder: &Path) -> Result<PathBuf, String> {
    let log = folder.join("log");
    checked_path(&log, true)?;
    Ok(log.join("memory.jsonl"))
}

fn read_notes(path: &Path) -> Result<Vec<MemoryNote>, String> {
    let text = read_text(path)?;
    let notes: Vec<MemoryNote> = text
        .lines()
        .map(serde_json::from_str)
        .collect::<Result<_, _>>()
        .map_err(|_| STORAGE_ERROR)?;
    for note in &notes {
        check_text(&note.id, usize::MAX, "笔记 ID")?;
        check_text(&note.by, usize::MAX, "笔记作者")?;
        check_text(&note.at, usize::MAX, "笔记时间")?;
        check_text(&note.text, NOTE_LIMIT, "笔记")?;
    }
    Ok(notes)
}

fn trim_notes(notes: &mut Vec<MemoryNote>) {
    notes.drain(..notes.len().saturating_sub(NOTES_KEPT));
}

fn write_notes(path: &Path, notes: &[MemoryNote]) -> Result<(), String> {
    checked_path(path, false)?;
    write_atomic(path, 0o600, |file| {
        for note in notes {
            serde_json::to_writer(&mut *file, note)?;
            file.write_all(b"\n")?;
        }
        Ok(())
    })
    .map_err(|_| STORAGE_ERROR.into())
}

fn read_group(folder: &Path) -> Result<GroupMemory, String> {
    let text = read_memory(&folder.join("群记忆.md"), GROUP_LIMIT, "群记忆")?;
    let mut notes = read_notes(&notes_path(folder)?)?;
    trim_notes(&mut notes);
    Ok(GroupMemory { text, notes })
}

fn delete_note(folder: &Path, id: &str) -> Result<(), String> {
    check_text(id, usize::MAX, "笔记 ID")?;
    let path = notes_path(folder)?;
    let mut notes = read_notes(&path)?;
    let before = notes.len();
    trim_notes(&mut notes);
    notes.retain(|note| note.id != id);
    if notes.len() != before {
        write_notes(&path, &notes)?;
    }
    Ok(())
}

async fn with_storage<T: Send + 'static>(
    window: WebviewWindow,
    operation: impl FnOnce(&Path) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    if window.label() != constella_main::LABEL || !window.state::<AppState>().constella {
        return Err("资料与记忆仅在星汇主窗口中可用。".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let home = agent_hud_runtime::home_directory()?;
        let _access = ACCESS.lock().map_err(|_| STORAGE_ERROR)?;
        operation(&home)
    })
    .await
    .map_err(|_| STORAGE_ERROR)?
}

#[tauri::command]
pub(crate) async fn constella_profile_get(window: WebviewWindow) -> Result<Profile, String> {
    with_storage(window, |home| profile(&personal_folder(home)?)).await
}

#[tauri::command]
pub(crate) async fn constella_profile_save(
    window: WebviewWindow,
    nickname: String,
    gender: Gender,
) -> Result<Profile, String> {
    with_storage(window, move |home| {
        let folder = personal_folder(home)?;
        let value = Identity {
            nickname: self::nickname(&nickname)?.into(),
            gender,
            updated_at: chrono::Utc::now().to_rfc3339(),
        };
        let bytes = serde_json::to_vec_pretty(&value).map_err(|_| STORAGE_ERROR)?;
        write_bytes(&folder.join("资料.json"), &bytes)?;
        profile(&folder)
    })
    .await
}

#[tauri::command]
pub(crate) async fn constella_profile_set_avatar(
    window: WebviewWindow,
    png_base64: Option<String>,
) -> Result<Profile, String> {
    with_storage(window, move |home| {
        let folder = personal_folder(home)?;
        let path = folder.join("头像.png");
        if let Some(encoded) = png_base64 {
            let bytes = STANDARD
                .decode(encoded)
                .map_err(|_| "头像的 Base64 编码无效。")?;
            validate_png(&bytes)?;
            write_bytes(&path, &bytes)?;
        } else if checked_path(&path, false)? {
            fs::remove_file(&path).map_err(|_| STORAGE_ERROR)?;
        }
        profile(&folder)
    })
    .await
}

#[tauri::command]
pub(crate) async fn constella_memory_save_global(
    window: WebviewWindow,
    text: String,
) -> Result<Profile, String> {
    with_storage(window, move |home| {
        check_text(&text, GLOBAL_LIMIT, "总记忆")?;
        let folder = personal_folder(home)?;
        write_bytes(&folder.join("总记忆.md"), text.as_bytes())?;
        profile(&folder)
    })
    .await
}

#[tauri::command]
pub(crate) async fn constella_group_memory_get(
    window: WebviewWindow,
    group_id: String,
) -> Result<GroupMemory, String> {
    with_storage(window, move |home| {
        read_group(&group_folder(home, &group_id)?)
    })
    .await
}

#[tauri::command]
pub(crate) async fn constella_group_memory_save(
    window: WebviewWindow,
    group_id: String,
    text: String,
) -> Result<GroupMemory, String> {
    with_storage(window, move |home| {
        check_text(&text, GROUP_LIMIT, "群记忆")?;
        let folder = group_folder(home, &group_id)?;
        write_bytes(&folder.join("群记忆.md"), text.as_bytes())?;
        read_group(&folder)
    })
    .await
}

#[tauri::command]
pub(crate) async fn constella_group_memory_delete_note(
    window: WebviewWindow,
    group_id: String,
    id: String,
) -> Result<GroupMemory, String> {
    with_storage(window, move |home| {
        let folder = group_folder(home, &group_id)?;
        delete_note(&folder, &id)?;
        read_group(&folder)
    })
    .await
}

#[cfg(any(target_os = "macos", test))]
mod dispatch;
#[cfg(any(target_os = "macos", test))]
pub(crate) use dispatch::*;
