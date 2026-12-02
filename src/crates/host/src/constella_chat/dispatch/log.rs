use super::{state, Event, Ledger};
use std::{
    collections::BTreeSet,
    fs,
    io::{self, BufRead, BufReader, Write},
    path::{Path, PathBuf},
};

pub(super) fn log_path(home: &Path, group: &str) -> Result<PathBuf, String> {
    if !state::available_id(group, []) {
        return Err(state::STATE_ERROR.into());
    }
    let mut path = home.to_owned();
    for component in ["星汇", group, "log"] {
        path.push(component);
        match fs::symlink_metadata(&path) {
            Ok(metadata) if metadata.is_dir() => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            _ => return Err(state::STATE_ERROR.into()),
        }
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
