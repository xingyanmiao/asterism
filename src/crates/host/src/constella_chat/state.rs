use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::{self, Write},
    path::Path,
};

pub(super) const STATE_ERROR: &str = "暂时无法保存或读取星汇群聊状态，请检查本机存储权限。";

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ManagedGroup {
    pub id: String,
    pub name: String,
    pub members: Vec<String>,
    pub created_at: String,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Managed {
    #[serde(flatten)]
    pub group: ManagedGroup,
    #[serde(default)]
    pub archived: bool,
    #[serde(default)]
    pub pending_rename: Option<String>,
    #[serde(default)]
    pub rename_confirmed: bool,
    #[serde(default)]
    pub creating: bool,
}

impl Managed {
    pub(super) fn dispatchable(&self) -> bool {
        !self.archived && !self.creating && self.pending_rename.is_none()
    }
}

#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct State {
    pub groups: BTreeMap<String, Managed>,
    pub batches: BTreeMap<String, Batch>,
    #[serde(default)]
    pub last_send: i64,
}

impl State {
    pub fn set_archived(&mut self, id: &str, archived: bool) -> Option<()> {
        self.groups.get_mut(id)?.archived = archived;
        Some(())
    }
}

#[derive(Deserialize, Serialize)]
pub(super) struct Batch {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub via: Option<Via>,
    pub group: String,
    pub body_hash: String,
    pub recipient: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub explicit_multiple: bool,
    pub recipients: BTreeMap<String, Delivery>,
}

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(super) enum Via {
    Phone,
}

#[derive(Deserialize, Serialize)]
pub(super) enum Delivery {
    Pending(String),
    Sent(Option<String>),
    Uncertain,
}

pub(super) fn read<T: Default + DeserializeOwned>(path: &Path) -> Result<T, String> {
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| STATE_ERROR.into()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(T::default()),
        Err(_) => Err(STATE_ERROR.into()),
    }
}

pub(super) fn write(path: &Path, value: &impl Serialize) -> Result<(), String> {
    write_with_mode(path, value, 0o600)
}

pub(super) fn write_group(path: &Path, value: &ManagedGroup) -> Result<(), String> {
    write_with_mode(path, value, 0o444)
}

fn write_with_mode(path: &Path, value: &impl Serialize, mode: u32) -> Result<(), String> {
    write_atomic(path, mode, |file| {
        serde_json::to_writer_pretty(&mut *file, value)?;
        file.write_all(b"\n")
    })
}

pub(crate) fn write_atomic(
    path: &Path,
    mode: u32,
    contents: impl FnOnce(&mut fs::File) -> io::Result<()>,
) -> Result<(), String> {
    fn atomic(
        path: &Path,
        mode: u32,
        contents: impl FnOnce(&mut fs::File) -> io::Result<()>,
    ) -> io::Result<()> {
        #[cfg(unix)]
        use std::os::unix::fs::PermissionsExt;
        let parent = path
            .parent()
            .ok_or_else(|| io::Error::other("missing parent"))?;
        fs::create_dir_all(parent)?;
        let temporary = parent.join(format!(".constella-{}.tmp", uuid::Uuid::new_v4()));
        let mut options = fs::OpenOptions::new();
        options.create_new(true).write(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        #[cfg(not(unix))]
        let _ = mode;
        let mut file = options.open(&temporary)?;
        let result = (|| {
            contents(&mut file)?;
            #[cfg(unix)]
            file.set_permissions(fs::Permissions::from_mode(mode))?;
            file.sync_all()?;
            drop(file);
            fs::rename(&temporary, path)
        })();
        if result.is_err() {
            let _ = fs::remove_file(temporary);
        }
        result
    }
    atomic(path, mode, contents).map_err(|_| STATE_ERROR.into())
}

pub(super) fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && !matches!(name, "." | "..")
        && !name.starts_with('-')
        && !name.contains(['/', '\\'])
        && !name.bytes().any(|byte| byte.is_ascii_control())
}

pub(super) fn available_id<'a>(id: &str, existing: impl IntoIterator<Item = &'a str>) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id.as_bytes()[0].is_ascii_alphanumeric()
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"-_".contains(&byte))
        && !existing
            .into_iter()
            .any(|other| id.eq_ignore_ascii_case(other))
}

impl Batch {
    pub fn matches_recipients(&self, selected: &BTreeSet<String>) -> bool {
        if self.explicit_multiple {
            self.recipients.keys().eq(selected.iter())
        } else {
            self.recipient.iter().eq(selected.iter())
        }
    }

    pub fn dispatch_address<'a>(&'a self, token: &str, target: &'a str) -> (String, &'a str) {
        if self.explicit_multiple {
            (format!("batch-{token}-{target}"), target)
        } else {
            (
                format!("batch-{token}"),
                self.recipient.as_deref().unwrap_or("all"),
            )
        }
    }

    pub fn targets(&self, retry: bool) -> Vec<String> {
        if !retry {
            return Vec::new();
        }
        self.recipients
            .iter()
            .filter(|(_, state)| matches!(state, Delivery::Pending(_)))
            .map(|(name, _)| name.clone())
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_and_ids() {
        for name in ["群聊", "team's 1", "a.b"] {
            assert!(valid_name(name));
        }
        for name in ["", ".", "..", "-a", "a/b", "a\\b", "a\n", "a\x7f"] {
            assert!(!valid_name(name));
        }
        assert!(available_id("group-A_12", ["group-B_12"]));
        for id in ["group-a_12", "../x", "群聊", "_id", ""] {
            assert!(!available_id(id, ["GROUP-A_12"]));
        }
    }

    #[test]
    fn archive_round_trip_and_restore() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("state.json");
        let mut state = State::default();
        state.groups.insert(
            "a".into(),
            Managed {
                group: ManagedGroup {
                    id: "a".into(),
                    name: "群聊".into(),
                    members: vec![],
                    created_at: "now".into(),
                },
                archived: false,
                pending_rename: None,
                rename_confirmed: false,
                creating: false,
            },
        );
        assert_eq!(state.set_archived("legacy", true), None);
        state.set_archived("a", true).unwrap();
        write(&path, &state).unwrap();
        let mut saved: State = read(&path).unwrap();
        assert!(saved.groups["a"].archived);
        saved.set_archived("a", false).unwrap();
        write(&path, &saved).unwrap();
        let restored: State = read(&path).unwrap();
        assert!(!restored.groups["a"].archived);
        assert_eq!(restored.groups["a"].group.id, "a");
    }
}
