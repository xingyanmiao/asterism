use super::OUTPUT_LIMIT;
use std::{
    collections::BTreeMap,
    io::Read,
    os::unix::process::CommandExt,
    process::{Child, Command, ExitStatus, Stdio},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

pub(super) struct Run {
    pub(super) closing: bool,
    // The delivery gate also uses this flag. Keep it set until cancelled jobs drain.
    pub(super) cancelled: bool,
    workers: BTreeMap<String, Worker>,
}

struct Worker {
    pid: Option<u32>,
    cancelled: bool,
}

impl Run {
    pub(super) const fn new() -> Self {
        Self {
            closing: false,
            cancelled: false,
            workers: BTreeMap::new(),
        }
    }

    pub(super) fn busy(&self, concurrent: u32) -> bool {
        self.workers.len() >= concurrent.clamp(1, 4) as usize
    }

    pub(super) fn agent_busy(&self, agent: &str) -> bool {
        self.workers.contains_key(agent)
    }

    pub(super) fn start(
        &mut self,
        agent: &str,
        concurrent: u32,
        command: &mut Command,
    ) -> std::io::Result<Child> {
        if self.closing || self.cancelled || self.busy(concurrent) || self.agent_busy(agent) {
            return Err(std::io::ErrorKind::WouldBlock.into());
        }
        let child = spawn(command)?;
        self.workers.insert(
            agent.into(),
            Worker {
                pid: Some(child.id()),
                cancelled: false,
            },
        );
        Ok(child)
    }

    pub(super) fn finish(&mut self, agent: &str) {
        self.workers.remove(agent);
        if self.workers.is_empty() && !self.closing {
            self.cancelled = false;
        }
    }

    pub(super) fn cancel(&mut self) {
        self.cancelled = self.closing || !self.workers.is_empty();
        for worker in self.workers.values_mut() {
            worker.cancelled = true;
            if let Some(pid) = worker.pid {
                kill_group(pid);
            }
        }
    }

    pub(super) fn owns_process(&self, pid: libc::pid_t) -> bool {
        let group = unsafe { libc::getpgid(pid) };
        self.workers.values().any(|worker| {
            worker
                .pid
                .is_some_and(|leader| leader as libc::pid_t == group)
        })
    }
}

fn kill_group(pid: u32) {
    // The child is started as the leader of a new process group.
    unsafe {
        libc::kill(-(pid as libc::pid_t), libc::SIGKILL);
    }
}

pub(super) fn spawn(command: &mut Command) -> std::io::Result<Child> {
    command
        .process_group(0)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
}

fn exited(pid: u32) -> std::io::Result<bool> {
    // Keep the leader unreaped until after we have signalled its process group.
    // This keeps the PID reserved and lets us clean up any surviving children.
    let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
    let result = unsafe {
        libc::waitid(
            libc::P_PID,
            pid as libc::id_t,
            &mut info,
            libc::WEXITED | libc::WNOHANG | libc::WNOWAIT,
        )
    };
    if result == 0 {
        Ok(unsafe { info.si_pid() } != 0)
    } else {
        let error = std::io::Error::last_os_error();
        if error.kind() == std::io::ErrorKind::Interrupted {
            Ok(false)
        } else {
            Err(error)
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub(super) enum Interrupted {
    Cancelled,
    TimedOut,
    Failed,
}

pub(super) fn wait(
    agent: &str,
    child: &mut Child,
    timeout: Duration,
    run: &Mutex<Run>,
) -> Result<ExitStatus, Interrupted> {
    let started = Instant::now();
    let outcome = loop {
        {
            let mut run = run.lock().unwrap();
            let worker = run.workers.get_mut(agent).expect("registered worker");
            debug_assert_eq!(worker.pid, Some(child.id()));
            let status = if worker.cancelled {
                Some(Err(Interrupted::Cancelled))
            } else {
                match exited(child.id()) {
                    Ok(true) => Some(Ok(())),
                    Ok(false) if started.elapsed() < timeout => None,
                    Ok(false) => Some(Err(Interrupted::TimedOut)),
                    Err(_) => Some(Err(Interrupted::Failed)),
                }
            };
            if let Some(outcome) = status {
                kill_group(child.id());
                worker.pid = None;
                break outcome;
            }
        }
        thread::sleep(Duration::from_millis(25));
    };
    let status = child.wait().map_err(|_| Interrupted::Failed);
    outcome.and(status)
}

pub(super) fn capture(mut stream: impl Read + Send + 'static) -> thread::JoinHandle<Vec<u8>> {
    thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = (&mut stream).take(OUTPUT_LIMIT + 1).read_to_end(&mut bytes);
        let _ = std::io::copy(&mut stream, &mut std::io::sink());
        bytes
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::BufRead, sync::mpsc};

    #[test]
    fn timeout_kills_only_its_process_group_and_normal_exit_succeeds() {
        let run = Mutex::new(Run::new());
        let mut child = run
            .lock()
            .unwrap()
            .start(
                "codex",
                2,
                Command::new("/bin/sh").args(["-c", "/bin/sleep 60 & echo ready; wait"]),
            )
            .unwrap();
        let mut other = run
            .lock()
            .unwrap()
            .start("claude-code", 2, Command::new("/bin/sleep").arg("60"))
            .unwrap();
        let output = child.stdout.take().unwrap();
        let (ready, done) = mpsc::channel();
        thread::spawn(move || {
            let mut output = std::io::BufReader::new(output);
            let mut line = String::new();
            output.read_line(&mut line).unwrap();
            ready.send(line).unwrap();
            let mut rest = Vec::new();
            output.read_to_end(&mut rest).unwrap();
            let _ = ready.send(String::new());
        });
        assert_eq!(
            done.recv_timeout(Duration::from_secs(2)).unwrap(),
            "ready\n"
        );
        let pid = child.id();
        assert_eq!(
            wait("codex", &mut child, Duration::from_millis(50), &run),
            Err(Interrupted::TimedOut)
        );
        assert!(child.try_wait().unwrap().is_some());
        // The sleeping descendant inherited stdout. EOF confirms it was killed too.
        let eof = done.recv_timeout(Duration::from_secs(2));
        if eof.is_err() {
            kill_group(pid);
        }
        assert_eq!(eof.unwrap(), "");

        assert!(other.try_wait().unwrap().is_none());
        run.lock().unwrap().finish("codex");
        assert_eq!(
            wait("claude-code", &mut other, Duration::ZERO, &run),
            Err(Interrupted::TimedOut)
        );
        run.lock().unwrap().finish("claude-code");

        let mut immediate = run
            .lock()
            .unwrap()
            .start("codex", 2, &mut Command::new("/usr/bin/true"))
            .unwrap();
        assert!(wait("codex", &mut immediate, Duration::from_secs(2), &run)
            .unwrap()
            .success());
        run.lock().unwrap().finish("codex");
    }

    #[test]
    fn limits_parallel_workers_and_cancels_every_owned_group() {
        let run = Mutex::new(Run::new());
        let (mut first, mut second) = {
            let mut run = run.lock().unwrap();
            let mut command = Command::new("/bin/sleep");
            command.arg("60");
            let first = run.start("codex", 2, &mut command).unwrap();
            assert!(run.agent_busy("codex"));
            assert!(!run.busy(2));
            assert_eq!(
                run.start("codex", 2, &mut command).unwrap_err().kind(),
                std::io::ErrorKind::WouldBlock
            );
            let second = run.start("claude-code", 2, &mut command).unwrap();
            assert!(run.busy(2));
            assert_eq!(
                run.start("cursor", 2, &mut command).unwrap_err().kind(),
                std::io::ErrorKind::WouldBlock
            );
            assert!(run.owns_process(first.id() as libc::pid_t));
            assert!(run.owns_process(second.id() as libc::pid_t));
            assert!(!run.owns_process(std::process::id() as libc::pid_t));
            run.cancel();
            (first, second)
        };
        for (agent, child) in [("codex", &mut first), ("claude-code", &mut second)] {
            // Verify cancel itself killed each child before wait can signal it.
            use std::os::unix::process::ExitStatusExt;
            let pid = child.id();
            assert!(
                exited(pid).unwrap() || {
                    let deadline = Instant::now() + Duration::from_secs(2);
                    while !exited(pid).unwrap() && Instant::now() < deadline {
                        thread::sleep(Duration::from_millis(10));
                    }
                    exited(pid).unwrap()
                }
            );
            assert_eq!(
                wait(agent, child, Duration::from_secs(2), &run),
                Err(Interrupted::Cancelled)
            );
            assert_eq!(
                child.try_wait().unwrap().unwrap().signal(),
                Some(libc::SIGKILL)
            );
            let mut run = run.lock().unwrap();
            assert!(!run.owns_process(pid as libc::pid_t));
            run.finish(agent);
        }
        let run = run.lock().unwrap();
        assert!(!run.agent_busy("codex"));
        assert!(!run.agent_busy("claude-code"));
        assert!(!run.cancelled);
    }
}
