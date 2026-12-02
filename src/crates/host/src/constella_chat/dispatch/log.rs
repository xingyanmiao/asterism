use super::{state, Event, Ledger};
use crate::constella_chat::projects::Projects;
use std::{
    collections::BTreeSet,
    fs,
    io::{self, BufRead, BufReader, Write},
    path::{Path, PathBuf},
};

pub(super) fn log_path(home: &Path, group: &str) -> Result<PathBuf, String> {
    let projects = Projects::for_group(home, group).map_err(|_| state::STATE_ERROR)?;
    let mut path = projects.root().map_err(|_| state::STATE_ERROR)?.join("log");
    match fs::symlink_metadata(&path) {
        Ok(metadata) if metadata.is_dir() => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        _ => return Err(state::STATE_ERROR.into()),
    }
    path.push("rehearsal.jsonl");
    match fs::symlink_metadata(&path) {
        Ok(metadata) if metadata.is_file() => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        _ => return Err(state::STATE_ERROR.into()),
    }
    Ok(path)
}

fn open_log(path: &Path) -> Result<Option<BufReader<fs::File>>, String> {
    match fs::File::open(path) {
        Ok(file) => Ok(Some(BufReader::new(file))),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(state::STATE_ERROR.into()),
    }
}

pub(super) fn read_log(path: &Path) -> Result<Vec<Event>, String> {
    let mut events = Vec::new();
    if let Some(reader) = open_log(path)? {
        for line in reader.lines() {
            let line = line.map_err(|_| state::STATE_ERROR)?;
            events.push(serde_json::from_str::<Event>(&line).map_err(|_| state::STATE_ERROR)?);
        }
    }
    Ok(events)
}

pub(super) fn flush(home: &Path, ledger_path: &Path, ledger: &mut Ledger) -> Result<(), String> {
    if ledger.pending.is_empty() {
        return Ok(());
    }
    for (group, pending) in &ledger.pending {
        let path = log_path(home, group)?;
        let existing = open_log(&path)?;
        // Replace atomically so neither the overview nor a restart sees a torn line.
        state::write_atomic(&path, 0o600, |file| {
            let mut remaining: BTreeSet<_> = pending
                .iter()
                .map(|event| event.message_id.as_str())
                .collect();
            if let Some(reader) = existing {
                for line in reader.lines() {
                    let line = line?;
                    let event: Event = serde_json::from_str(&line)?;
                    remaining.remove(event.message_id.as_str());
                    writeln!(file, "{line}")?;
                }
            }
            for event in pending
                .iter()
                .filter(|event| remaining.contains(event.message_id.as_str()))
            {
                serde_json::to_writer(&mut *file, event)?;
                file.write_all(b"\n")?;
            }
            Ok(())
        })?;
    }
    ledger.pending.clear();
    state::write(ledger_path, ledger)
}

#[cfg(target_os = "macos")]
pub(super) fn replace(home: &Path, group: &str, updated: &Event) -> Result<(), String> {
    let path = log_path(home, group)?;
    let reader = open_log(&path)?.ok_or(state::STATE_ERROR)?;
    state::write_atomic(&path, 0o600, |file| {
        for line in reader.lines() {
            let line = line?;
            let event: Event = serde_json::from_str(&line)?;
            if event.message_id == updated.message_id {
                serde_json::to_writer(&mut *file, updated)?;
                file.write_all(b"\n")?;
            } else {
                writeln!(file, "{line}")?;
            }
        }
        Ok(())
    })
}

#[cfg(target_os = "macos")]
pub(super) fn record_reply(
    home: &Path,
    directory: &Path,
    group: &str,
    wake: &Event,
    id: &str,
) -> Result<(), String> {
    use super::rules::{Candidate, Round};
    let path = directory.join("dispatch-state.json");
    let mut ledger: Ledger = state::read(&path)?;
    let settings = super::config::read(&directory.join("dispatch.json"))?.settings;
    let now = chrono::Local::now();
    let sender = wake.target.as_deref().ok_or(state::STATE_ERROR)?;
    let members = [sender.to_owned()];
    ledger.register_handoff(group, wake, id, None);
    let mut round = Round::new(
        &settings,
        &mut ledger,
        "claude-code",
        now.to_utc(),
        now.date_naive(),
    );
    if let Some(event) = round.evaluate(Candidate {
        group,
        members: &members,
        id,
        sender,
        recipient: "xingyan",
    }) {
        ledger.pending.entry(group.into()).or_default().push(event);
        state::write(&path, &ledger)?;
        flush(home, &path, &mut ledger)?;
    }
    Ok(())
}
