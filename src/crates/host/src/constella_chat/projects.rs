use super::state::{self, ManagedGroup, State};
use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::OnceLock,
};

static NOTICE: OnceLock<String> = OnceLock::new();

pub(super) fn notice() -> Option<String> {
    NOTICE.get().cloned()
}

pub(crate) fn migrate_at_startup() {
    let result = (|| {
        let home = agent_hud_runtime::home_directory()?;
        let state = state::read(&super::mutate::state_path()?)?;
        Ok::<_, String>(migrate(&home, &state).join("；"))
    })();
    let message = result.unwrap_or_else(|error| format!("无法检查旧群目录：{error}"));
    if !message.is_empty() {
        eprintln!("{message}");
        let _ = NOTICE.set(message);
    }
}

pub(crate) struct Projects {
    pub(super) old: PathBuf,
    pub(super) new: PathBuf,
}

fn entry(path: &Path) -> io::Result<Option<fs::Metadata>> {
    match fs::symlink_metadata(path) {
        Ok(info) => Ok(Some(info)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

fn directory(path: &Path) -> io::Result<bool> {
    match entry(path)? {
        Some(info) if info.is_dir() => Ok(true),
        Some(_) => Err(io::Error::other(format!("{} 不是普通目录", path.display()))),
        None => Ok(false),
    }
}

fn workspace_root(home: &Path) -> io::Result<PathBuf> {
    let root = home.join("星汇");
    directory(&root)?;
    Ok(root)
}

pub(super) fn new_root(home: &Path) -> io::Result<PathBuf> {
    let new = workspace_root(home)?.join("群聊");
    directory(&new)?;
    Ok(new)
}

impl Projects {
    pub(crate) fn for_group(home: &Path, id: &str) -> io::Result<Self> {
        if !state::available_id(id, []) {
            return Err(io::Error::other("群 ID 无效"));
        }
        let root = workspace_root(home)?;
        Ok(Self {
            old: root.join(id),
            new: root.join("群聊").join(id),
        })
    }

    pub(crate) fn root(&self) -> io::Result<&Path> {
        // Keep serving the original folder if migration was skipped or failed.
        if directory(&self.old)? {
            Ok(&self.old)
        } else {
            directory(self.new.parent().unwrap())?;
            directory(&self.new)?;
            Ok(&self.new)
        }
    }

    pub(super) fn gate_paths(&self) -> io::Result<[&Path; 2]> {
        directory(self.new.parent().unwrap())?;
        directory(&self.old)?;
        directory(&self.new)?;
        Ok([&self.old, &self.new])
    }

    pub(super) fn registration_matches(&self, registered: &Path, project: &Path, id: &str) -> bool {
        match registered.canonicalize() {
            Ok(path) if path == project => true,
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                // The installed agmsg appends registrations on --force. Recognize
                // the original exact path only after a verified group move.
                entry(&self.old).is_ok_and(|info| info.is_none())
                    && self.new.canonicalize().is_ok_and(|path| path == project)
                    && has_marker(project, id).unwrap_or(false)
                    && (registered == self.old
                        || self
                            .old
                            .parent()
                            .and_then(|parent| parent.canonicalize().ok())
                            .is_some_and(|parent| registered == parent.join(id)))
            }
            _ => false,
        }
    }
}

fn has_marker(folder: &Path, id: &str) -> io::Result<bool> {
    let path = folder.join("group.json");
    if !entry(&path)?.is_some_and(|info| info.is_file()) {
        return Ok(false);
    }
    let group: ManagedGroup = serde_json::from_slice(&fs::read(path)?)?;
    Ok(group.id == id)
}

fn migrate(home: &Path, state: &State) -> Vec<String> {
    state
        .groups
        .iter()
        .filter_map(|(id, managed)| {
            let move_group = || {
                if id != &managed.group.id {
                    return Err(io::Error::other("状态中的群 ID 不一致"));
                }
                let paths = Projects::for_group(home, id)?;
                if !directory(&paths.old)? {
                    return Ok(());
                }
                if !has_marker(&paths.old, id)? {
                    return Err(io::Error::other("缺少匹配的 group.json"));
                }
                directory(paths.new.parent().unwrap())?;
                if entry(&paths.new)?.is_some() {
                    return Err(io::Error::other("目标目录已存在"));
                }
                fs::create_dir_all(paths.new.parent().unwrap())?;
                rename_exclusive(&paths.old, &paths.new)
            };
            move_group()
                .err()
                .map(|error| format!("群 {id} 搬家未完成：{error}"))
        })
        .collect()
}

// An exclusive rename also protects an empty destination created between
// checking the path and moving the source.
#[cfg(target_os = "macos")]
fn rename_exclusive(from: &Path, to: &Path) -> io::Result<()> {
    use std::{ffi::CString, os::unix::ffi::OsStrExt};
    let from = CString::new(from.as_os_str().as_bytes())?;
    let to = CString::new(to.as_os_str().as_bytes())?;
    // SAFETY: both pointers are to live NUL-terminated paths.
    if unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_EXCL) } == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

#[cfg(not(target_os = "macos"))]
fn rename_exclusive(_from: &Path, _to: &Path) -> io::Result<()> {
    Err(io::Error::new(
        io::ErrorKind::Unsupported,
        "此平台暂不支持群目录搬家",
    ))
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;
    use crate::constella_chat::state::Managed;

    #[test]
    fn moves_only_owned_groups_without_overwriting_destinations() {
        let temp = tempfile::tempdir().unwrap();
        let home = temp.path();
        let mut state = State::default();
        for id in ["move", "conflict", "missing", "unknown", "mismatch"] {
            let paths = Projects::for_group(home, id).unwrap();
            fs::create_dir_all(paths.old.join("log")).unwrap();
            fs::write(paths.old.join("log/rehearsal.jsonl"), id).unwrap();
            let mut group = ManagedGroup {
                id: id.into(),
                name: id.into(),
                members: vec![],
                created_at: "2026-12-02T00:00:00Z".into(),
            };
            if id != "missing" {
                if id == "mismatch" {
                    group.id = "other".into();
                }
                state::write_group(&paths.old.join("group.json"), &group).unwrap();
                group.id = id.into();
            }
            if id != "unknown" {
                state.groups.insert(
                    id.into(),
                    Managed {
                        group,
                        archived: false,
                        creating: false,
                        pending_rename: None,
                        rename_confirmed: false,
                    },
                );
            }
            if id == "conflict" {
                fs::create_dir_all(&paths.new).unwrap();
            }
        }
        for id in ["代码", "方案"] {
            fs::create_dir(home.join("星汇").join(id)).unwrap();
        }

        let warnings = migrate(home, &state);
        assert_eq!(warnings.len(), 3);
        assert!(warnings.iter().any(|line| line.contains("目标目录已存在")));
        let moved = Projects::for_group(home, "move").unwrap();
        assert!(!moved.old.exists());
        assert_eq!(moved.root().unwrap(), moved.new);
        assert_eq!(
            fs::read_to_string(moved.new.join("log/rehearsal.jsonl")).unwrap(),
            "move"
        );
        assert!(moved.registration_matches(&moved.old, &moved.new.canonicalize().unwrap(), "move"));
        for id in ["conflict", "missing", "unknown", "mismatch", "代码", "方案"] {
            assert!(home.join("星汇").join(id).is_dir());
        }
        let conflict = Projects::for_group(home, "conflict").unwrap();
        assert_eq!(conflict.root().unwrap(), conflict.old);
        assert_eq!(fs::read_dir(&conflict.new).unwrap().count(), 0);
        assert_eq!(migrate(home, &state), warnings);
    }
}
