use super::{get, DateTime, Path, Row, Utc, LIMIT};
use std::collections::BTreeSet;

pub(super) fn rows_since(
    home: &Path,
    group: &str,
    since: DateTime<Utc>,
) -> Result<Vec<(DateTime<Utc>, Row)>, String> {
    let mut before = None::<String>;
    let mut pages = Vec::new();
    let mut anchors = BTreeSet::new();
    loop {
        let mut args = vec![group, "messages", "--limit", "200"];
        if let Some(id) = &before {
            args.extend(["--before-id", id]);
        }
        let output = get(home, &args)?;
        let mut count = 0;
        let mut page = Vec::new();
        for line in output.lines().filter(|line| !line.trim().is_empty()) {
            let row: Row = serde_json::from_str(line).map_err(|_| super::super::READ_ERROR)?;
            let at = DateTime::parse_from_rfc3339(&row.at)
                .map_err(|_| super::super::READ_ERROR)?
                .to_utc();
            if count == 0 {
                before = Some(row.id.clone());
            }
            count += 1;
            if at > since {
                page.push((at, row));
            }
        }
        let empty = page.is_empty();
        pages.push(page);
        if empty || count < LIMIT {
            return Ok(pages.into_iter().rev().flatten().collect());
        }
        if !anchors.insert(before.clone()) {
            return Err(super::super::READ_ERROR.into());
        }
    }
}
