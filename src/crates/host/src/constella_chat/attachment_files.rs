use std::{
    ffi::CString,
    fs::{File, OpenOptions},
    io::{self, BufRead, BufReader, Read},
    os::{
        fd::{AsRawFd, FromRawFd},
        unix::fs::{FileExt, OpenOptionsExt},
    },
    path::Path,
};

const DIRECTORY: i32 = libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC;
const READ_FILE: i32 = libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC;
pub(super) const MAX_ATTACHMENTS: usize = 10;
const IMAGE_MAX: u64 = 20 * 1024 * 1024;
pub(super) const FILE_MAX: u64 = 50 * 1024 * 1024;

pub(super) fn image_type(name: &str) -> Option<&'static str> {
    match name.rsplit_once('.')?.1.to_ascii_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "bmp" => Some("image/bmp"),
        "avif" => Some("image/avif"),
        "heic" => Some("image/heic"),
        "heif" => Some("image/heif"),
        "tif" | "tiff" => Some("image/tiff"),
        "ico" => Some("image/x-icon"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    }
}

fn identified_image(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Some("image/jpeg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("image/gif")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("image/webp")
    } else if bytes.starts_with(b"BM")
        && matches!(
            bytes.get(14..18),
            Some(b"\x0c\0\0\0" | b"\x28\0\0\0" | b"\x6c\0\0\0" | b"\x7c\0\0\0")
        )
    {
        Some("image/bmp")
    } else if bytes.starts_with(b"II*\0") || bytes.starts_with(b"MM\0*") {
        Some("image/tiff")
    } else if bytes.starts_with(b"\0\0\x01\0") {
        Some("image/x-icon")
    } else if bytes.get(4..8) == Some(b"ftyp") {
        match bytes.get(8..12)? {
            b"avif" | b"avis" => Some("image/avif"),
            b"heic" | b"heix" => Some("image/heic"),
            b"mif1" | b"msf1" => Some("image/heif"),
            _ => None,
        }
    } else {
        None
    }
}

pub(super) fn file_image_type(file: &File, name: &str) -> Option<&'static str> {
    let mut bytes = [0; 32];
    file.read_at(&mut bytes, 0)
        .ok()
        .and_then(|size| identified_image(&bytes[..size]))
        .or_else(|| image_type(name))
}

pub(super) fn safe_name(name: &str) -> String {
    let filtered: String = name
        .trim()
        .chars()
        .filter(|&ch| {
            !ch.is_control() && !matches!(ch, '/' | '\\' | '⟦' | '⟧' | '\u{2028}' | '\u{2029}')
        })
        .collect();
    let mut clean = String::new();
    for ch in filtered.trim_start_matches('.').chars() {
        if ch != '.' || !clean.ends_with('.') {
            clean.push(ch);
        }
    }
    let (stem, extension) = split_name(clean.trim());
    let name = format!(
        "{}{}",
        truncate(stem, 180 - extension.len())
            .trim_end()
            .trim_end_matches('.'),
        extension
    );
    if name.is_empty() || name.starts_with('.') {
        "附件".into()
    } else {
        name
    }
}

fn split_name(name: &str) -> (&str, &str) {
    match name.rfind('.') {
        Some(index) if index > 0 && name.len() - index <= 20 => name.split_at(index),
        _ => (name, ""),
    }
}

fn truncate(value: &str, max: usize) -> &str {
    let mut end = max.min(value.len());
    while !value.is_char_boundary(end) {
        end -= 1;
    }
    &value[..end]
}

pub(super) fn relative_parts(path: &str) -> Option<Vec<&str>> {
    let parts: Vec<_> = path.split('/').collect();
    (path.len() < 1024
        && parts.iter().all(|part| {
            !part.is_empty()
                && !matches!(*part, "." | "..")
                && part.len() <= 255
                && !part.contains(['\\', '⟦', '⟧', '\u{2028}', '\u{2029}'])
                && !part.chars().any(char::is_control)
        }))
    .then_some(parts)
}

pub(super) fn marker_path(line: &str) -> Option<&str> {
    let path = line.strip_prefix("⟦附件：")?.strip_suffix('⟧')?;
    relative_parts(path).map(|_| path)
}

pub(super) fn clip_message(body: &str, max_chars: usize) -> String {
    let mut markers = body
        .lines()
        .filter(|line| marker_path(line).is_some())
        .take(MAX_ATTACHMENTS)
        .peekable();
    if markers.peek().is_none() {
        return body.chars().take(max_chars).collect();
    }
    let text = body
        .lines()
        .filter(|line| marker_path(line).is_none())
        .collect::<Vec<_>>()
        .join("\n");
    let text: String = text.chars().take(max_chars).collect();
    std::iter::once(text.trim_end())
        .filter(|line| !line.is_empty())
        .chain(markers)
        .collect::<Vec<_>>()
        .join("\n")
}

fn open_at(parent: &File, name: &CString, flags: i32) -> io::Result<File> {
    // The directory descriptor anchors lookup, and every name is a single component.
    let fd = unsafe { libc::openat(parent.as_raw_fd(), name.as_ptr(), flags, 0o600) };
    if fd < 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(unsafe { File::from_raw_fd(fd) })
}

fn descend(parent: &File, name: &str, create: bool) -> io::Result<File> {
    let name = CString::new(name)?;
    if create && unsafe { libc::mkdirat(parent.as_raw_fd(), name.as_ptr(), 0o700) } != 0 {
        let error = io::Error::last_os_error();
        if error.kind() != io::ErrorKind::AlreadyExists {
            return Err(error);
        }
    }
    open_at(parent, &name, DIRECTORY)
}

pub(super) fn directory(root: &Path, parts: &[&str]) -> io::Result<File> {
    let root = OpenOptions::new()
        .read(true)
        .custom_flags(DIRECTORY)
        .open(root)?;
    parts
        .iter()
        .try_fold(root, |parent, name| descend(&parent, name, false))
}

pub(super) fn resolve(root: File, path: &str) -> io::Result<File> {
    let parts = relative_parts(path).ok_or(io::ErrorKind::InvalidInput)?;
    let (name, dirs) = parts.split_last().unwrap();
    let parent = dirs
        .iter()
        .try_fold(root, |parent, name| descend(&parent, name, false))?;
    regular_file(open_at(&parent, &CString::new(*name)?, READ_FILE)?)
}

fn regular_file(file: File) -> io::Result<File> {
    if file.metadata()?.is_file() {
        Ok(file)
    } else {
        Err(io::ErrorKind::InvalidInput.into())
    }
}

pub(super) fn source(path: &Path) -> io::Result<File> {
    if !path.is_absolute() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    regular_file(
        OpenOptions::new()
            .read(true)
            .custom_flags(READ_FILE)
            .open(path)?,
    )
}

fn limit(image: bool) -> (u64, &'static str) {
    if image {
        (IMAGE_MAX, "图片不能超过 20 MB")
    } else {
        (FILE_MAX, "文件不能超过 50 MB")
    }
}

pub(super) fn read_image(file: File) -> io::Result<Vec<u8>> {
    if file.metadata()?.len() > IMAGE_MAX {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut bytes = Vec::new();
    file.take(IMAGE_MAX + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > IMAGE_MAX {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(bytes)
}

pub(super) fn store(
    root: File,
    date: &str,
    name: &str,
    size: u64,
    reader: impl Read,
) -> Result<String, String> {
    const FAILED: &str = "无法复制附件，请检查群文件夹和剩余磁盘空间。";
    let name = safe_name(name);
    let mut reader = BufReader::new(reader);
    let image = image_type(&name).is_some()
        || identified_image(reader.fill_buf().map_err(|_| FAILED)?).is_some();
    let (max, too_large) = limit(image);
    if size > max {
        return Err(format!("{name}：{too_large}。"));
    }
    let parent = ["files", "附件", date]
        .iter()
        .try_fold(root, |parent, name| descend(&parent, name, true))
        .map_err(|_| FAILED)?;
    let temporary = CString::new(format!(".attachment-{}", uuid::Uuid::new_v4())).unwrap();
    let mut output = open_at(
        &parent,
        &temporary,
        libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL | libc::O_NOFOLLOW | libc::O_CLOEXEC,
    )
    .map_err(|_| FAILED)?;
    let result = (|| {
        let size = io::copy(&mut reader.take(max + 1), &mut output).map_err(|_| FAILED)?;
        if size > max {
            return Err(format!("{name}：{too_large}。"));
        }
        output.sync_all().map_err(|_| FAILED)?;
        let (stem, extension) = split_name(&name);
        for index in 1..=10_000 {
            let candidate = if index == 1 {
                name.clone()
            } else {
                format!("{stem} ({index}){extension}")
            };
            let target = CString::new(candidate.as_str()).map_err(|_| FAILED)?;
            let fd = parent.as_raw_fd();
            // Publish the completed copy atomically without replacing an existing entry.
            if unsafe {
                libc::renameatx_np(
                    fd,
                    temporary.as_ptr(),
                    fd,
                    target.as_ptr(),
                    libc::RENAME_EXCL,
                )
            } == 0
            {
                return Ok(format!("files/附件/{date}/{candidate}"));
            }
            if io::Error::last_os_error().kind() != io::ErrorKind::AlreadyExists {
                return Err(FAILED.into());
            }
        }
        Err("同名附件太多，请先给文件改名。".into())
    })();
    if result.is_err() {
        // Only remove the private staging entry created by this invocation.
        unsafe { libc::unlinkat(parent.as_raw_fd(), temporary.as_ptr(), 0) };
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        fs,
        os::unix::fs::{symlink, DirBuilderExt},
        path::PathBuf,
    };

    struct Folder(PathBuf);

    impl Folder {
        fn new() -> Self {
            let path = std::env::temp_dir()
                .join(format!("constella-attachments-{}", uuid::Uuid::new_v4()));
            fs::DirBuilder::new().mode(0o700).create(&path).unwrap();
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn clips_chat_text_without_losing_attachment_paths() {
        let marker = "⟦附件：files/报告.pdf⟧";
        let body = format!("{}\n{marker}", "字".repeat(550));
        assert_eq!(
            clip_message(&body, 500),
            format!("{}\n{marker}", "字".repeat(500))
        );
        assert_eq!(clip_message(marker, 1), marker);
        assert_eq!(clip_message("字\n字", 2), "字\n");
    }

    #[test]
    fn normalizes_untrusted_names_and_preserves_the_extension() {
        assert_eq!(safe_name(" ../图\\片\0\u{0085}\n⟧.PNG "), "图片.PNG");
        assert_eq!(safe_name("notes...backup.txt"), "notes.backup.txt");
        assert_eq!(safe_name(".."), "附件");
        let long = safe_name(&format!("{}.jpeg", "图".repeat(100)));
        assert!(long.len() <= 180 && long.ends_with(".jpeg"));
    }

    #[test]
    fn resolves_regular_files_only_under_group_files() {
        let group = Folder::new();
        let outside = Folder::new();
        fs::create_dir(group.path().join("files")).unwrap();
        fs::write(group.path().join("files/report.txt"), "report").unwrap();
        fs::write(outside.path().join("outside.txt"), "secret").unwrap();
        symlink(outside.path(), group.path().join("files/escape")).unwrap();
        symlink(
            outside.path().join("outside.txt"),
            group.path().join("files/link.txt"),
        )
        .unwrap();
        let open = |path| resolve(directory(group.path(), &[]).unwrap(), path);
        fs::write(group.path().join("群规则.md"), "rule").unwrap();
        assert!(open("群规则.md").is_ok());
        assert!(open("files/report.txt").is_ok());
        for path in [
            "/files/report.txt",
            "files/../outside.txt",
            "files//report.txt",
            "files/escape/outside.txt",
            "files/link.txt",
        ] {
            assert!(open(path).is_err(), "{path}");
        }
        assert!(directory(group.path(), &["files", "escape"]).is_err());
    }

    #[test]
    fn copies_a_path_source_and_bounds_reads_of_existing_images() {
        let original = Folder::new();
        let group = Folder::new();
        let path = original.path().join("image.data");
        let image = b"\x89PNG\r\n\x1a\n";
        fs::write(&path, image).unwrap();
        let file = source(&path).unwrap();
        assert_eq!(file_image_type(&file, "image.data"), Some("image/png"));
        let root = directory(group.path(), &[]).unwrap();
        let saved = store(root, "2026-12-02", "image.data", image.len() as u64, file).unwrap();
        assert_eq!(fs::read(&path).unwrap(), image);
        assert_eq!(
            read_image(source(&group.path().join(saved)).unwrap()).unwrap(),
            image
        );
        File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_len(IMAGE_MAX + 1)
            .unwrap();
        assert!(read_image(source(&path).unwrap()).is_err());
    }

    #[test]
    fn copies_uniquely_and_rejects_symlink_destinations_and_oversize_files() {
        let group = Folder::new();
        let root = || directory(group.path(), &[]).unwrap();
        let date = "2026-12-02";
        for (body, name) in [(b"one", "report.png"), (b"two", "report (2).png")] {
            let path = store(root(), date, "../report.png", 3, &body[..]).unwrap();
            assert_eq!(path, format!("files/附件/{date}/{name}"));
            assert_eq!(fs::read(group.path().join(path)).unwrap(), body);
        }
        for (name, size, limit) in [("image.PNG", IMAGE_MAX, 20), ("text.txt", FILE_MAX, 50)] {
            assert!(store(root(), date, name, size + 1, io::empty())
                .unwrap_err()
                .contains(&format!("{limit} MB")));
            let path = store(root(), date, name, size, io::repeat(0).take(size)).unwrap();
            assert_eq!(fs::metadata(group.path().join(path)).unwrap().len(), size);
        }
        assert!(store(root(), date, "growing.png", 0, io::repeat(0))
            .unwrap_err()
            .contains("20 MB"));
        assert!(store(
            root(),
            date,
            "renamed.dat",
            IMAGE_MAX + 1,
            &b"\x89PNG\r\n\x1a\n"[..]
        )
        .unwrap_err()
        .contains("20 MB"));
        assert!(store(root(), date, "growing.txt", 0, io::repeat(0))
            .unwrap_err()
            .contains("50 MB"));
        let outside = Folder::new();
        symlink(outside.path(), group.path().join("files/附件/2026-12-03")).unwrap();
        assert!(store(root(), "2026-12-03", "report.txt", 1, &b"x"[..]).is_err());
        assert_eq!(fs::read_dir(outside.path()).unwrap().count(), 0);
    }
}
