use std::{
    fs, io,
    path::{Path, PathBuf},
};

pub(super) const BOUND: &str = "正连着一个终端窗口，发过去会把它叫醒；这一阶段先不发。";
pub(super) const IN_USE: &str =
    "有程序正开在这个群的文件夹里，发过去可能会叫醒它；这一阶段先不发。";
pub(super) const UNKNOWN: &str = "暂时无法确认群成员的终端状态，这一阶段先不发。";

fn encode(name: &str) -> String {
    let mut encoded = String::new();
    for byte in name.bytes() {
        if byte.is_ascii_alphanumeric() || b"._-".contains(&byte) {
            encoded.push(char::from(byte));
        } else {
            use std::fmt::Write;
            let _ = write!(encoded, "%{byte:02X}");
        }
    }
    encoded
}

// Check both the roster's ID key and the legacy name key. The queue channels
// read the name-keyed role-session record even for ID-bearing teams.
pub(super) fn check(
    run: &Path,
    team: &str,
    recipient: &str,
    id_key: Option<(&str, &str)>,
    project: &Path,
    processes: impl FnOnce() -> io::Result<Vec<PathBuf>>,
) -> Result<(), &'static str> {
    if !run.is_dir() {
        return Err(UNKNOWN);
    }
    let legacy = format!("{}__{}", encode(team), encode(recipient));
    let id_key = id_key.map(|(team_id, member_id)| format!("{team_id}__{member_id}"));
    for key in std::iter::once(&legacy).chain(id_key.iter()) {
        for record in [
            format!("spawn.{key}"),
            format!("role-session.{key}"),
            format!("ready.{key}"),
            format!("actas.{key}.session"),
        ] {
            match fs::symlink_metadata(run.join(record)) {
                Ok(_) => return Err(BOUND),
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(_) => return Err(UNKNOWN),
            }
        }
    }
    let project = project.canonicalize().map_err(|_| UNKNOWN)?;
    let cwds = processes().map_err(|_| UNKNOWN)?;
    for cwd in cwds {
        match cwd.canonicalize() {
            Ok(cwd) if cwd.starts_with(&project) => return Err(IN_USE),
            Ok(_) => {}
            // A process may exit or its directory may be inaccessible.
            Err(_) => {}
        }
    }
    Ok(())
}

#[cfg(target_os = "macos")]
pub(super) fn process_cwds() -> io::Result<Vec<PathBuf>> {
    use std::{
        ffi::{CStr, OsStr},
        mem::{size_of, MaybeUninit},
        os::unix::ffi::OsStrExt,
        ptr,
    };

    // libproc.h
    const PROC_ALL_PIDS: u32 = 1;
    // SAFETY: libproc accepts a null buffer to report the required byte count.
    let required = unsafe { libc::proc_listpids(PROC_ALL_PIDS, 0, ptr::null_mut(), 0) };
    if required <= 0 {
        return Err(io::Error::other("PID enumeration failed"));
    }
    let mut pids = vec![0i32; required as usize / size_of::<i32>() + 256];
    let capacity = i32::try_from(pids.len() * size_of::<i32>()).map_err(io::Error::other)?;
    // SAFETY: the buffer is initialized and capacity is its size in bytes.
    let bytes =
        unsafe { libc::proc_listpids(PROC_ALL_PIDS, 0, pids.as_mut_ptr().cast(), capacity) };
    if bytes <= 0 || bytes >= capacity || bytes as usize % size_of::<i32>() != 0 {
        return Err(io::Error::other("PID enumeration incomplete"));
    }
    let mut cwds = Vec::new();
    for &pid in &pids[..bytes as usize / size_of::<i32>()] {
        if pid <= 0 {
            continue;
        }
        let mut info = MaybeUninit::<libc::proc_vnodepathinfo>::zeroed();
        let size = size_of::<libc::proc_vnodepathinfo>() as i32;
        // SAFETY: libproc receives the buffer and size for PROC_PIDVNODEPATHINFO.
        let read = unsafe {
            libc::proc_pidinfo(
                pid,
                libc::PROC_PIDVNODEPATHINFO,
                0,
                info.as_mut_ptr().cast(),
                size,
            )
        };
        if read != size {
            continue;
        }
        // SAFETY: the buffer was zeroed and libproc returned the full structure.
        let info = unsafe { info.assume_init() };
        let bytes = info
            .pvi_cdir
            .vip_path
            .as_flattened()
            .iter()
            .map(|&byte| byte as u8)
            .collect::<Vec<_>>();
        if let Ok(path) = CStr::from_bytes_until_nul(&bytes) {
            if !path.to_bytes().is_empty() {
                cwds.push(PathBuf::from(OsStr::from_bytes(path.to_bytes())));
            }
        }
    }
    Ok(cwds)
}

#[cfg(not(target_os = "macos"))]
pub(super) fn process_cwds() -> io::Result<Vec<PathBuf>> {
    Err(io::Error::other("libproc is unavailable"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn placement_and_process_gates() {
        let temp = tempfile::tempdir().unwrap();
        let run = temp.path().join("run");
        let project = temp.path().join("group");
        let child = project.join("files");
        fs::create_dir(&run).unwrap();
        fs::create_dir_all(&child).unwrap();
        for cwd in [&project, &child] {
            assert_eq!(
                check(&run, "群", "codex", None, &project, || Ok(vec![
                    cwd.clone()
                ])),
                Err(IN_USE)
            );
        }
        assert_eq!(
            check(&run, "群", "codex", None, &project, || Ok(vec![temp
                .path()
                .into()])),
            Ok(())
        );
        assert_eq!(
            check(&run, "群", "codex", None, &project, || Err(
                io::Error::other("failed")
            )),
            Err(UNKNOWN)
        );
        #[cfg(unix)]
        {
            let alias = temp.path().join("alias");
            std::os::unix::fs::symlink(&child, &alias).unwrap();
            assert_eq!(
                check(&run, "群", "codex", None, &project, || Ok(vec![alias])),
                Err(IN_USE)
            );
        }
        fs::write(run.join("role-session.%E7%BE%A4__claude-code"), "").unwrap();
        fs::write(run.join("spawn.%E7%BE%A4__codex"), "").unwrap();
        fs::write(run.join("spawn.team-id__member-id"), "").unwrap();
        assert_eq!(
            check(
                &run,
                "群",
                "cursor",
                Some(("team-id", "member-id")),
                &project,
                || panic!("bound")
            ),
            Err(BOUND)
        );
        for recipient in ["codex", "claude-code"] {
            assert_eq!(
                check(&run, "群", recipient, None, &project, || panic!("bound")),
                Err(BOUND)
            );
        }
    }
}
