use std::{
    fs,
    path::{Path, PathBuf},
};

pub(super) const FAILED: &str = "agmsg 未能完成操作，请检查本地安装与存储权限。";
pub(super) const SANDBOX_ERROR: &str =
    "无法启动 agmsg 写入沙箱，或系统 Bash 的临时文件被沙箱拒绝。请查看星汇的本机写入要求。";
pub(super) const UNCERTAIN: &str =
    "无法确认是否已写入，请先查看群聊记录。为避免重复，这批不会重发给该成员。";

pub(super) struct Agmsg {
    home: PathBuf,
    scripts: PathBuf,
    pub(super) teams: PathBuf,
    pub(super) run: PathBuf,
    db: PathBuf,
}

#[derive(Debug, PartialEq, Eq)]
pub(super) enum Outcome {
    Success,
    Failed,
    SandboxUnavailable,
    Uncertain,
}

impl Agmsg {
    pub(super) fn open(home: &Path) -> Result<Self, String> {
        let skill = home.join(".agents/skills/agmsg");
        let managed = home.join(".agmsg/agmsg");
        let resolve = |name: &str| -> Result<PathBuf, String> {
            let path = skill.join(name).canonicalize().map_err(|_| FAILED)?;
            for trusted in [managed.join(name), skill.join(name)] {
                if trusted == path {
                    return Ok(path);
                }
            }
            Err(FAILED.into())
        };
        Ok(Self {
            home: home.into(),
            scripts: skill.join("scripts"),
            teams: resolve("teams")?,
            run: resolve("run")?,
            db: resolve("db")?,
        })
    }

    pub(super) fn check_local_store(&self, team: &str) -> Result<(), String> {
        let remote = self.db.join("remote-sync");
        let mut encoded = String::new();
        for byte in team.bytes() {
            if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
                encoded.push(char::from(byte));
            } else {
                use std::fmt::Write;
                let _ = write!(encoded, "%{byte:02X}");
            }
        }
        // Prevent writes that a separately running sync engine would forward.
        // Any binding configuration for this team is treated as live.
        match fs::symlink_metadata(remote.join(format!("{encoded}.json"))) {
            Ok(_) => Err("此群已接入 agmsg 同步，本阶段只能本机发送。".into()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(_) => Err(FAILED.into()),
        }
    }

    pub(super) fn check_builtin_hook(&self, kind: &str, hook: &str) -> Result<(), String> {
        let trusted = match fs::read_to_string(self.db.join("trusted-plugins")) {
            Ok(data) => data,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => String::new(),
            Err(_) => return Err(FAILED.into()),
        };
        let type_driver = format!("types/{kind}");
        let external = trusted
            .lines()
            .filter_map(|line| line.split_once('\t'))
            .any(|(driver, _)| {
                driver == type_driver
                    || matches!(
                        driver,
                        "storage/sqlite" | "partition/shared" | "partition/per-team"
                    )
            });
        let hook = self.scripts.join("drivers/types").join(kind).join(hook);
        let builtin_hook = match fs::symlink_metadata(hook) {
            Ok(_) => true,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => false,
            Err(_) => return Err(FAILED.into()),
        };
        if external || builtin_hook {
            return Err("当前 agmsg 驱动包含星汇无法确认安全的钩子。".into());
        }
        Ok(())
    }

    #[cfg(target_os = "macos")]
    pub(super) fn run(&self, script: &str, args: &[&str], body: Option<&str>) -> Outcome {
        use std::{
            io::{Read, Write},
            os::unix::process::CommandExt,
            process::{Command, Stdio},
            thread,
            time::{Duration, Instant},
        };
        let Ok(db) = serde_json::to_string(&self.db) else {
            return Outcome::Failed;
        };
        let Ok(teams) = serde_json::to_string(&self.teams) else {
            return Outcome::Failed;
        };
        let mut profile = format!(
            "(version 1) (allow default) (deny network*) (deny file-write*) \
             (allow file-write* (literal \"/dev/null\") (subpath \"/private/tmp\") (subpath {db}))"
        );
        // /bin/bash 3.2 writes here-documents under /private/tmp whatever TMPDIR
        // says, so that one folder stays writable (same as the read sandbox).
        if body.is_none() {
            profile.push_str(&format!(" (allow file-write* (subpath {teams}))"));
        }
        // Probe a here-document with the same Bash and profile before the
        // agmsg entry point can make a partial write. Script and arguments
        // follow the fixed command as separate argv entries.
        const RUN_SCRIPT: &str = r#"
if ! { : <<'CONSTELLA_PROBE'
agmsg
CONSTELLA_PROBE
}; then
    exit 78
fi
exec /bin/bash "$@"
"#;
        let started = Instant::now();
        let Ok(mut child) = Command::new("/usr/bin/sandbox-exec")
            .args([
                "-p",
                &profile,
                "/bin/bash",
                "-c",
                RUN_SCRIPT,
                "constella-agmsg",
            ])
            .arg(self.scripts.join(script))
            .args(args)
            .env_clear()
            .env("HOME", &self.home)
            .env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin")
            .env("TMPDIR", &self.db)
            .env("AGMSG_STORAGE_PATH", &self.db)
            .env("AGMSG_STORAGE_DRIVER", "sqlite")
            .env("AGMSG_SELF_NAME", "off")
            .env("AGMSG_SELF_RENAME", "off")
            .env("AGMSG_RESOLVE_PROJECT", "0")
            .current_dir(&self.home)
            .process_group(0)
            .stdin(if body.is_some() {
                Stdio::piped()
            } else {
                Stdio::null()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
        else {
            return Outcome::Failed;
        };
        if let Some((mut stdin, body)) = child.stdin.take().zip(body) {
            let body = body.as_bytes().to_vec();
            thread::spawn(move || {
                let _ = stdin.write_all(&body);
            });
        }
        let stdout = child.stdout.take().expect("piped stdout");
        let reader = thread::spawn(move || {
            let mut text = String::new();
            let _ = stdout.take(8192).read_to_string(&mut text);
            text
        });
        loop {
            match child.try_wait() {
                Ok(Some(status)) => {
                    let text = reader.join().unwrap_or_default();
                    let send_receipt = body.is_some()
                        && text
                            .lines()
                            .any(|line| line == format!("Sent to {} in team {}", args[2], args[0]));
                    return if matches!(status.code(), Some(71 | 78)) && !send_receipt {
                        Outcome::SandboxUnavailable
                    } else if status.success() || send_receipt {
                        Outcome::Success
                    } else if status.code().is_none() && body.is_some() {
                        Outcome::Uncertain
                    } else {
                        Outcome::Failed
                    };
                }
                Ok(None) if started.elapsed() < Duration::from_secs(15) => {
                    thread::sleep(Duration::from_millis(25))
                }
                _ => {
                    // SAFETY: the unreaped child is the leader of the process group
                    // created above. Only that group's processes are signalled.
                    unsafe {
                        libc::kill(-(child.id() as i32), libc::SIGKILL);
                    }
                    let _ = child.wait();
                    return Outcome::Uncertain;
                }
            }
        }
    }

    #[cfg(not(target_os = "macos"))]
    pub(super) fn run(&self, _script: &str, _args: &[&str], _body: Option<&str>) -> Outcome {
        Outcome::Failed
    }
}
