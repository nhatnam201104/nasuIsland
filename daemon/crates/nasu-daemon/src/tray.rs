use std::ffi::OsString;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::thread;

use nasu_protocol::{IpcErrorCode, ProtocolError};

pub trait TrayBackend: Send + Sync {
    fn compress_zip(
        &self,
        paths: &[String],
        output_path: &str,
    ) -> Result<(String, usize), ProtocolError>;
    fn open_path(&self, path: &str) -> Result<bool, ProtocolError>;
}

pub fn validate_safe_path(raw: &str) -> Result<PathBuf, ProtocolError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(ProtocolError::new(
            IpcErrorCode::InvalidParams,
            "path must not be empty",
        ));
    }
    if trimmed.starts_with('-') {
        return Err(ProtocolError::new(
            IpcErrorCode::InvalidParams,
            "path must not start with '-'",
        ));
    }
    if trimmed.bytes().any(|b| b == 0 || b < 0x20) {
        return Err(ProtocolError::new(
            IpcErrorCode::InvalidParams,
            "path contains invalid control characters",
        ));
    }
    let path = PathBuf::from(trimmed);
    for component in path.components() {
        if matches!(component, Component::ParentDir) {
            return Err(ProtocolError::new(
                IpcErrorCode::InvalidParams,
                "path must not contain '..' traversal segments",
            ));
        }
    }
    Ok(path)
}

#[derive(Debug, Default)]
pub struct SystemTrayBackend;

impl SystemTrayBackend {
    pub fn new() -> Self {
        Self
    }
}

fn build_zip_args(output: &Path, inputs: &[PathBuf]) -> Vec<OsString> {
    let mut args = Vec::with_capacity(4 + inputs.len());
    args.push(OsString::from("-r"));
    args.push(OsString::from("-q"));
    args.push(OsString::from("-j"));
    args.push(output.as_os_str().to_os_string());
    for input in inputs {
        args.push(input.as_os_str().to_os_string());
    }
    args
}

impl TrayBackend for SystemTrayBackend {
    fn compress_zip(
        &self,
        paths: &[String],
        output_path: &str,
    ) -> Result<(String, usize), ProtocolError> {
        if paths.is_empty() {
            return Err(ProtocolError::new(
                IpcErrorCode::InvalidParams,
                "tray.compressZip requires at least one path",
            ));
        }

        let mut validated_inputs = Vec::with_capacity(paths.len());
        for raw in paths {
            let p = validate_safe_path(raw)?;
            if !p.exists() {
                return Err(ProtocolError::new(
                    IpcErrorCode::NotFound,
                    format!("input path does not exist: {}", p.display()),
                ));
            }
            validated_inputs.push(p);
        }

        let out = validate_safe_path(output_path)?;
        if out.is_dir() {
            return Err(ProtocolError::new(
                IpcErrorCode::InvalidParams,
                "outputPath must be a file path, not a directory",
            ));
        }
        if let Some(parent) = out.parent().filter(|p| !p.as_os_str().is_empty()) {
            if !parent.exists() {
                return Err(ProtocolError::new(
                    IpcErrorCode::NotFound,
                    format!("output directory does not exist: {}", parent.display()),
                ));
            }
        }

        if let Ok(meta) = fs::symlink_metadata(&out) {
            if meta.is_dir() {
                return Err(ProtocolError::new(
                    IpcErrorCode::InvalidParams,
                    "outputPath must be a file path, not a directory",
                ));
            }
            fs::remove_file(&out).map_err(|err| {
                ProtocolError::new(
                    IpcErrorCode::InternalError,
                    format!("failed to replace existing archive: {err}"),
                )
            })?;
        }

        let mut cmd = Command::new("zip");
        cmd.args(build_zip_args(&out, &validated_inputs));

        match cmd.output() {
            Ok(res) if res.status.success() => {
                Ok((out.to_string_lossy().into_owned(), validated_inputs.len()))
            }
            Ok(_) | Err(_) => {
                write_store_zip(&out, &validated_inputs).map_err(|err| {
                    ProtocolError::new(
                        IpcErrorCode::InternalError,
                        format!("failed to create zip archive: {err}"),
                    )
                })?;
                Ok((out.to_string_lossy().into_owned(), validated_inputs.len()))
            }
        }
    }

    fn open_path(&self, path: &str) -> Result<bool, ProtocolError> {
        let safe = validate_safe_path(path)?;
        if !safe.exists() {
            return Err(ProtocolError::new(
                IpcErrorCode::NotFound,
                format!("path does not exist: {}", safe.display()),
            ));
        }
        let canonical = fs::canonicalize(&safe).map_err(|err| {
            ProtocolError::new(
                IpcErrorCode::InternalError,
                format!("failed to resolve path: {err}"),
            )
        })?;
        let mut child = Command::new("xdg-open")
            .arg(&canonical)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|err| {
                ProtocolError::new(
                    IpcErrorCode::Unavailable,
                    format!("xdg-open unavailable: {err}"),
                )
            })?;
        match child.try_wait() {
            Ok(Some(status)) if !status.success() => {
                return Err(ProtocolError::new(
                    IpcErrorCode::Unavailable,
                    format!("xdg-open exited with status {status}"),
                ));
            }
            Ok(Some(_)) => {}
            Ok(None) | Err(_) => {
                thread::spawn(move || {
                    let _ = child.wait();
                });
            }
        }
        Ok(true)
    }
}

struct ZipEntryRecord {
    name: Vec<u8>,
    crc32: u32,
    size: u32,
    local_header_offset: u32,
}

fn collect_files(path: &Path, prefix: &str, out: &mut Vec<(String, PathBuf)>) -> io::Result<()> {
    let meta = fs::symlink_metadata(path)?;
    let file_type = meta.file_type();
    if file_type.is_symlink() {
        return Ok(());
    }
    if file_type.is_file() {
        let name = if prefix.is_empty() {
            path.file_name()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| "file".to_string())
        } else {
            prefix.to_string()
        };
        out.push((name, path.to_path_buf()));
        return Ok(());
    }
    if file_type.is_dir() {
        let base = if prefix.is_empty() {
            path.file_name()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| "dir".to_string())
        } else {
            prefix.to_string()
        };
        for entry in fs::read_dir(path)? {
            let entry = entry?;
            if entry.file_type()?.is_symlink() {
                continue;
            }
            let child_path = entry.path();
            let child_name = format!("{base}/{}", entry.file_name().to_string_lossy());
            collect_files(&child_path, &child_name, out)?;
        }
    }
    Ok(())
}

pub fn write_store_zip(output_path: &Path, inputs: &[PathBuf]) -> io::Result<()> {
    let mut files = Vec::new();
    for input in inputs {
        collect_files(input, "", &mut files)?;
    }

    let mut file = File::create(output_path)?;
    let mut records = Vec::with_capacity(files.len());
    let mut offset: u32 = 0;

    for (entry_name, source_path) in files {
        let data = fs::read(&source_path)?;
        let crc = crc32_ieee(&data);
        let size = u32::try_from(data.len())
            .map_err(|_| io::Error::other("file exceeds ZIP 4GiB limit"))?;
        let name_bytes = entry_name.into_bytes();
        let name_len = u16::try_from(name_bytes.len())
            .map_err(|_| io::Error::other("ZIP entry filename too long"))?;

        file.write_all(&0x0403_4b50u32.to_le_bytes())?;
        file.write_all(&20u16.to_le_bytes())?;
        file.write_all(&0u16.to_le_bytes())?;
        file.write_all(&0u16.to_le_bytes())?;
        file.write_all(&0u16.to_le_bytes())?;
        file.write_all(&0u16.to_le_bytes())?;
        file.write_all(&crc.to_le_bytes())?;
        file.write_all(&size.to_le_bytes())?;
        file.write_all(&size.to_le_bytes())?;
        file.write_all(&name_len.to_le_bytes())?;
        file.write_all(&0u16.to_le_bytes())?;
        file.write_all(&name_bytes)?;
        file.write_all(&data)?;

        let local_header_offset = offset;
        offset = offset
            .checked_add(30 + u32::from(name_len) + size)
            .ok_or_else(|| io::Error::other("ZIP archive exceeds 4GiB"))?;

        records.push(ZipEntryRecord {
            name: name_bytes,
            crc32: crc,
            size,
            local_header_offset,
        });
    }

    let central_dir_offset = offset;
    let mut central_dir_size: u32 = 0;

    for rec in &records {
        let name_len = rec.name.len() as u16;
        file.write_all(&0x0201_4b50u32.to_le_bytes())?;
        file.write_all(&20u16.to_le_bytes())?;
        file.write_all(&20u16.to_le_bytes())?;
        file.write_all(&0u16.to_le_bytes())?;
        file.write_all(&0u16.to_le_bytes())?;
        file.write_all(&0u16.to_le_bytes())?;
        file.write_all(&0u16.to_le_bytes())?;
        file.write_all(&rec.crc32.to_le_bytes())?;
        file.write_all(&rec.size.to_le_bytes())?;
        file.write_all(&rec.size.to_le_bytes())?;
        file.write_all(&name_len.to_le_bytes())?;
        file.write_all(&0u16.to_le_bytes())?;
        file.write_all(&0u16.to_le_bytes())?;
        file.write_all(&0u16.to_le_bytes())?;
        file.write_all(&0u16.to_le_bytes())?;
        file.write_all(&0u32.to_le_bytes())?;
        file.write_all(&rec.local_header_offset.to_le_bytes())?;
        file.write_all(&rec.name)?;
        central_dir_size += 46 + u32::from(name_len);
    }

    let count = records.len() as u16;
    file.write_all(&0x0605_4b50u32.to_le_bytes())?;
    file.write_all(&0u16.to_le_bytes())?;
    file.write_all(&0u16.to_le_bytes())?;
    file.write_all(&count.to_le_bytes())?;
    file.write_all(&count.to_le_bytes())?;
    file.write_all(&central_dir_size.to_le_bytes())?;
    file.write_all(&central_dir_offset.to_le_bytes())?;
    file.write_all(&0u16.to_le_bytes())?;
    file.flush()
}

fn crc32_ieee(bytes: &[u8]) -> u32 {
    let mut crc: u32 = 0xffff_ffff;
    for &byte in bytes {
        crc ^= u32::from(byte);
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xedb8_8320 & mask);
        }
    }
    !crc
}

#[derive(Debug, Default)]
pub struct MockTrayBackend {
    pub opened_paths: Mutex<Vec<String>>,
}

impl MockTrayBackend {
    pub fn new() -> Self {
        Self::default()
    }
}

impl TrayBackend for MockTrayBackend {
    fn compress_zip(
        &self,
        paths: &[String],
        output_path: &str,
    ) -> Result<(String, usize), ProtocolError> {
        let mut validated = Vec::with_capacity(paths.len());
        for p in paths {
            let safe = validate_safe_path(p)?;
            if !safe.exists() {
                return Err(ProtocolError::new(
                    IpcErrorCode::NotFound,
                    format!("input path does not exist: {}", safe.display()),
                ));
            }
            validated.push(safe);
        }
        let out = validate_safe_path(output_path)?;
        write_store_zip(&out, &validated).map_err(|err| {
            ProtocolError::new(IpcErrorCode::InternalError, format!("zip failed: {err}"))
        })?;
        Ok((out.to_string_lossy().into_owned(), validated.len()))
    }

    fn open_path(&self, path: &str) -> Result<bool, ProtocolError> {
        let safe = validate_safe_path(path)?;
        if !safe.exists() {
            return Err(ProtocolError::new(
                IpcErrorCode::NotFound,
                format!("path does not exist: {}", safe.display()),
            ));
        }
        if let Ok(mut guard) = self.opened_paths.lock() {
            guard.push(safe.to_string_lossy().into_owned());
        }
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use std::env;

    use super::*;

    #[test]
    fn rejects_dangerous_and_traversal_paths() {
        assert!(validate_safe_path("").is_err());
        assert!(validate_safe_path("   ").is_err());
        assert!(validate_safe_path("-rf").is_err());
        assert!(validate_safe_path("/tmp/../etc/passwd").is_err());
        assert!(validate_safe_path("/tmp/bad\0file").is_err());
        assert!(validate_safe_path("/tmp/good.txt").is_ok());
    }

    #[test]
    fn writes_valid_zip_archive_pure_rust() {
        let dir = env::temp_dir().join(format!("nasu-tray-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let f1 = dir.join("report.txt");
        let f2 = dir.join("note.txt");
        fs::write(&f1, b"hello nasuIsland").unwrap();
        fs::write(&f2, b"second file").unwrap();

        let archive = dir.join("bundle.zip");
        write_store_zip(&archive, &[f1, f2]).unwrap();

        let bytes = fs::read(&archive).unwrap();
        assert!(bytes.starts_with(b"PK\x03\x04"));
        assert!(bytes.windows(4).any(|w| w == b"PK\x05\x06"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn zip_command_args_omit_double_dash_for_info_zip() {
        let out = PathBuf::from("/tmp/out.zip");
        let inputs = vec![PathBuf::from("/tmp/a.txt"), PathBuf::from("/tmp/b.txt")];
        let args = build_zip_args(&out, &inputs);
        assert!(!args.iter().any(|arg| arg == "--"));
        assert_eq!(args[0], "-r");
        assert_eq!(args[1], "-q");
        assert_eq!(args[2], "-j");
        assert_eq!(args[3], "/tmp/out.zip");
        assert_eq!(args[4], "/tmp/a.txt");
        assert_eq!(args[5], "/tmp/b.txt");
    }

    #[cfg(unix)]
    #[test]
    fn skips_symlinks_and_avoids_symlink_loops_in_store_zip() {
        use std::os::unix::fs::symlink;

        let dir = env::temp_dir().join(format!("nasu-tray-symlink-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let root = dir.join("root");
        fs::create_dir_all(&root).unwrap();

        let real_file = root.join("real.txt");
        fs::write(&real_file, b"safe payload").unwrap();
        symlink(&root, root.join("loop")).unwrap();
        symlink(&real_file, root.join("leak.txt")).unwrap();

        let mut collected = Vec::new();
        collect_files(&root, "", &mut collected).unwrap();
        assert_eq!(collected.len(), 1);
        assert_eq!(collected[0].0, "root/real.txt");

        let archive = dir.join("safe.zip");
        write_store_zip(&archive, &[root]).unwrap();
        let bytes = fs::read(&archive).unwrap();
        assert!(bytes.starts_with(b"PK\x03\x04"));
        assert!(bytes.windows(13).any(|w| w == b"root/real.txt"));
        assert!(!bytes.windows(4).any(|w| w == b"loop"));
        assert!(!bytes.windows(8).any(|w| w == b"leak.txt"));

        let _ = fs::remove_dir_all(&dir);
    }
}
