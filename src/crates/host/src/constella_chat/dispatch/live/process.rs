use super::OUTPUT_LIMIT;
use std::{
    io::Read,
    os::unix::process::CommandExt,
    process::{Child, Command, ExitStatus, Stdio},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

pub(in crate::constella_chat::dispatch::live) struct Run {
    pub(in crate::constella_chat::dispatch::live) closing: bool,
    pub(super) busy: bool,
    pub(super) cancelled: bool,
    pub(super) pid: Option<u32>,
}

impl Run {
    pub(in crate::constella_chat::dispatch::live) const fn new() -> Self {
        Self {
            closing: false,
            busy: false,
            cancelled: false,
            pid: None,
        }
    }

    pub(in crate::constella_chat::dispatch::live) fn cancel(&mut self) {
        self.cancelled = true;
        if let Some(pid) = self.pid {
            kill_group(pid);
        }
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
    child: &mut Child,
    timeout: Duration,
    run: &Mutex<Run>,
) -> Result<ExitStatus, Interrupted> {
    let started = Instant::now();
    let outcome = loop {
        {
            let mut run = run.lock().unwrap();
            let status = if run.cancelled {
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
                run.pid = None;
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
    fn manages_normal_exit_timeout_of_the_whole_group_and_cancellation() {
        let run = Mutex::new(Run::new());
        let mut child =
            spawn(Command::new("/bin/sh").args(["-c", "/bin/sleep 60 & echo ready; wait"]))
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
            wait(&mut child, Duration::from_millis(50), &run),
            Err(Interrupted::TimedOut)
        );
        assert!(child.try_wait().unwrap().is_some());
        // The sleeping descendant inherited stdout. EOF confirms it was killed too.
        let eof = done.recv_timeout(Duration::from_secs(2));
        if eof.is_err() {
            kill_group(pid);
        }
        assert_eq!(eof.unwrap(), "");

        let mut sleeper = spawn(Command::new("/bin/sleep").arg("60")).unwrap();
        {
            let mut run = run.lock().unwrap();
            run.pid = Some(sleeper.id());
            run.cancel();
        }
        assert_eq!(
            wait(&mut sleeper, Duration::from_secs(2), &run),
            Err(Interrupted::Cancelled)
        );
        run.lock().unwrap().cancelled = false;
        assert!(sleeper.try_wait().unwrap().is_some());

        let mut immediate = spawn(&mut Command::new("/usr/bin/true")).unwrap();
        assert!(wait(&mut immediate, Duration::from_secs(2), &run)
            .unwrap()
            .success());
    }
}
