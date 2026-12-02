use super::{attachment_files as files, attachment_thumbnail, mutate, projects::Projects, state};
use crate::{constella_main, AppState};
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{
    collections::HashMap,
    fs::File,
    io,
    os::unix::fs::MetadataExt,
    path::{Path, PathBuf},
    process::Command,
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};
use tauri::{Manager, WebviewWindow};

const OLD_GROUP: &str = "这个旧群还没有群文件夹，暂不支持发附件。";
const NO_FOLDER: &str = "群文件夹不可用，暂不支持附件。";
const COPY_ERROR: &str = "无法读取所选文件，请重新选择。";

fn authorize(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == constella_main::LABEL && window.state::<AppState>().constella {
        Ok(())
    } else {
        Err("附件仅在星汇主窗口中可用。".into())
    }
}

fn project(group: &str, writing: bool) -> Result<(PathBuf, PathBuf), String> {
    let registry: state::State = state::read(&mutate::state_path()?)?;
    let entry = registry.groups.get(group).ok_or(OLD_GROUP)?;
    if writing && (entry.archived || entry.creating) {
        return Err("此群目前不能发送附件。".into());
    }
    let home = agent_hud_runtime::home_directory()?
        .canonicalize()
        .map_err(|_| NO_FOLDER)?;
    let paths = Projects::for_group(&home, group).map_err(|_| NO_FOLDER)?;
    let folder = paths.root().map_err(|_| NO_FOLDER)?.to_owned();
    Ok((home, folder))
}

struct DroppedFile {
    expiry: Instant,
    device: u64,
    inode: u64,
}
static DROPS: LazyLock<Mutex<HashMap<PathBuf, DroppedFile>>> = LazyLock::new(Mutex::default);

pub(crate) fn allow_drop(paths: &[PathBuf]) {
    let now = Instant::now();
    let mut drops = DROPS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    drops.retain(|_, file| file.expiry > now);
    if drops.len() >= 256 {
        drops.clear();
    }
    for path in paths.iter().take(files::MAX_ATTACHMENTS) {
        if let Ok(metadata) = files::source(path).and_then(|file| file.metadata()) {
            drops.insert(
                path.clone(),
                DroppedFile {
                    expiry: now + Duration::from_secs(3600),
                    device: metadata.dev(),
                    inode: metadata.ino(),
                },
            );
        }
    }
}

fn dropped_file(path: &Path) -> Result<File, String> {
    let drops = DROPS.lock().map_err(|_| COPY_ERROR)?;
    let grant = drops
        .get(path)
        .filter(|grant| grant.expiry > Instant::now())
        .ok_or("无法读取拖入的文件，请重新拖入普通文件。")?;
    let file = files::source(path).map_err(|_| COPY_ERROR)?;
    let metadata = file.metadata().map_err(|_| COPY_ERROR)?;
    if (metadata.dev(), metadata.ino()) != (grant.device, grant.inode) {
        return Err("拖入的文件已被替换，请重新拖入。".into());
    }
    Ok(file)
}

fn root(group: &str, writing: bool) -> Result<(File, PathBuf), String> {
    let (home, folder) = project(group, writing)?;
    let parts: &[_] = if folder == home.join("星汇").join(group) {
        &["星汇", group]
    } else {
        &["星汇", "群聊", group]
    };
    let handle = files::directory(&home, parts).map_err(|_| NO_FOLDER)?;
    Ok((handle, folder))
}

fn copy(group: &str, path: &Path) -> Result<String, String> {
    let (root, _) = root(group, true)?;
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or(COPY_ERROR)?;
    let source = dropped_file(path)?;
    let size = source.metadata().map_err(|_| COPY_ERROR)?.len();
    files::store(root, &date(), name, size, source)
}

fn upload(group: &str, name: &str, bytes: &[u8]) -> Result<String, String> {
    let (root, _) = root(group, true)?;
    files::store(root, &date(), name, bytes.len() as u64, bytes)
}

fn date() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

fn image_url(file: File, mime: &str, full: bool) -> Option<String> {
    let bytes = files::read_image(file).ok()?;
    if !full {
        if let Some(thumbnail) = attachment_thumbnail::png(&bytes) {
            return Some(format!(
                "data:image/png;base64,{}",
                STANDARD.encode(thumbnail)
            ));
        }
        // Keep draft and message preview traffic small even for formats
        // ImageIO cannot thumbnail (for example, some SVGs).
        if bytes.len() > 256 * 1024 {
            return None;
        }
    }
    Some(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

fn preview(path: &Path) -> Result<Preview, String> {
    let file = dropped_file(path)?;
    let size = file.metadata().map_err(|_| COPY_ERROR)?.len();
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or(COPY_ERROR)?;
    let mime = files::file_image_type(&file, &files::safe_name(name));
    let image_url = mime.and_then(|mime| image_url(file, mime, false));
    Ok(Preview {
        size,
        image_url,
        image: mime.is_some(),
    })
}

fn inspect(group: &str, path: &str, image: bool, full: bool) -> Attachment {
    if files::relative_parts(path).is_none() {
        return Attachment::Unsafe;
    }
    let Ok((root, _)) = root(group, false) else {
        return Attachment::Missing;
    };
    match files::resolve(root, path) {
        Ok(file) => {
            let Ok(metadata) = file.metadata() else {
                return Attachment::Missing;
            };
            let mime = files::file_image_type(&file, path);
            let image_url = if image {
                mime.and_then(|mime| image_url(file, mime, full))
            } else {
                None
            };
            Attachment::File {
                size: metadata.len(),
                image_url,
                image: mime.is_some(),
            }
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => Attachment::Missing,
        Err(_) => Attachment::Unsafe,
    }
}

fn reveal(group: &str, path: &str) -> Result<(), String> {
    let (root, folder) = root(group, false)?;
    let file = files::resolve(root, path).map_err(|_| "文件不见了或附件路径不可用。")?;
    let mut actual = [0i8; libc::MAXPATHLEN as usize];
    // Ask macOS for the path of the already verified file descriptor.
    use std::{
        ffi::CStr,
        os::{fd::AsRawFd, unix::ffi::OsStrExt},
    };
    let expected = folder.canonicalize().map_err(|_| NO_FOLDER)?.join(path);
    if unsafe { libc::fcntl(file.as_raw_fd(), libc::F_GETPATH, actual.as_mut_ptr()) } == -1 {
        return Err("文件已移动，请刷新后再试。".into());
    }
    let actual = Path::new(std::ffi::OsStr::from_bytes(
        unsafe { CStr::from_ptr(actual.as_ptr()) }.to_bytes(),
    ));
    if !actual.starts_with(&folder)
        || (actual != expected && expected.canonicalize().as_deref().ok() != Some(actual))
    {
        return Err("文件已移动，请刷新后再试。".into());
    }
    let status = Command::new("/usr/bin/open").arg("-R").arg(actual).status();
    if status.is_ok_and(|status| status.success()) {
        Ok(())
    } else {
        Err("访达无法定位此文件。".into())
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Preview {
    size: u64,
    image_url: Option<String>,
    image: bool,
}

#[derive(serde::Serialize)]
#[serde(
    tag = "status",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum Attachment {
    File {
        size: u64,
        image_url: Option<String>,
        image: bool,
    },
    Missing,
    Unsafe,
}

async fn blocking<T: Send + 'static>(
    run: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(run)
        .await
        .map_err(|_| "附件操作未完成。")?
}

#[tauri::command]
pub(crate) async fn constella_attachment_copy(
    window: WebviewWindow,
    group: String,
    path: PathBuf,
) -> Result<String, String> {
    authorize(&window)?;
    blocking(move || copy(&group, &path)).await
}

#[tauri::command]
pub(crate) async fn constella_attachment_upload(
    window: WebviewWindow,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    authorize(&window)?;
    use tauri::ipc::InvokeBody;
    let header = |key| {
        request
            .headers()
            .get(key)
            .and_then(|value| value.to_str().ok())
            .ok_or_else(|| "附件信息不完整。".to_owned())
    };
    let group = header("x-constella-group")?.to_owned();
    let name: String =
        serde_json::from_str(header("x-constella-name")?).map_err(|_| "附件名无效。")?;
    let bytes = match request.body() {
        InvokeBody::Raw(bytes) if bytes.len() <= files::FILE_MAX as usize => bytes.clone(),
        InvokeBody::Json(value)
            if value
                .as_array()
                .is_some_and(|values| values.len() <= files::FILE_MAX as usize) =>
        {
            value
                .as_array()
                .unwrap()
                .iter()
                .map(|value| {
                    value
                        .as_u64()
                        .and_then(|byte| u8::try_from(byte).ok())
                        .ok_or(COPY_ERROR)
                })
                .collect::<Result<Vec<_>, _>>()?
        }
        _ => return Err("文件不能超过 50 MB。".into()),
    };
    blocking(move || upload(&group, &name, &bytes)).await
}

#[tauri::command]
pub(crate) async fn constella_attachment_preview(
    window: WebviewWindow,
    path: PathBuf,
) -> Result<Preview, String> {
    authorize(&window)?;
    blocking(move || preview(&path)).await
}

#[tauri::command]
pub(crate) async fn constella_attachment_inspect(
    window: WebviewWindow,
    group: String,
    path: String,
    image: bool,
    full: bool,
) -> Result<Attachment, String> {
    authorize(&window)?;
    blocking(move || Ok(inspect(&group, &path, image, full))).await
}

#[tauri::command]
pub(crate) async fn constella_attachment_reveal(
    window: WebviewWindow,
    group: String,
    path: String,
) -> Result<(), String> {
    authorize(&window)?;
    blocking(move || reveal(&group, &path)).await
}
