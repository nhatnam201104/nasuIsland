use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use nasu_protocol::json::JsonValue;
use nasu_protocol::{DownloadItem, DownloadStatus, ProtocolError};

const TEMP_DOWNLOAD_SUFFIXES: &[&str] = &[".part", ".crdownload", ".tmp", ".aria2", ".download"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DownloadFileEntry {
    pub file_name: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_ms: u64,
}

#[derive(Debug, Clone)]
struct TrackedEntry {
    file_name: String,
    path: String,
    last_size: u64,
    status: DownloadStatus,
    updated_at_ms: u64,
}

#[derive(Debug, Default)]
pub struct DownloadsTracker {
    tracked: BTreeMap<String, TrackedEntry>,
}

impl DownloadsTracker {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn scan_entries(
        &mut self,
        entries: Vec<DownloadFileEntry>,
        now_ms: u64,
    ) -> Vec<DownloadItem> {
        let mut next_seen: BTreeMap<String, DownloadFileEntry> = BTreeMap::new();
        for entry in entries {
            if entry.file_name.is_empty() || entry.file_name.starts_with('.') {
                continue;
            }
            next_seen.insert(entry.file_name.clone(), entry);
        }

        let mut next_tracked: BTreeMap<String, TrackedEntry> = BTreeMap::new();

        for (file_name, entry) in &next_seen {
            let is_temp = is_temp_download_name(file_name);
            let prev = self.tracked.get(file_name);
            let grew = prev.is_some_and(|p| entry.size_bytes > p.last_size);
            let status = if is_temp || grew {
                DownloadStatus::Active
            } else {
                DownloadStatus::Completed
            };
            let updated_at_ms = if entry.modified_ms > 0 {
                entry.modified_ms
            } else {
                now_ms
            };
            next_tracked.insert(
                file_name.clone(),
                TrackedEntry {
                    file_name: entry.file_name.clone(),
                    path: entry.path.clone(),
                    last_size: entry.size_bytes,
                    status,
                    updated_at_ms,
                },
            );
        }

        for (prev_name, prev) in &self.tracked {
            if next_seen.contains_key(prev_name) {
                continue;
            }
            if prev.status == DownloadStatus::Active {
                let completed_name = strip_temp_suffix(prev_name);
                if completed_name.is_some_and(|base| next_seen.contains_key(base)) {
                    continue;
                }
                next_tracked.insert(
                    prev_name.clone(),
                    TrackedEntry {
                        file_name: prev.file_name.clone(),
                        path: prev.path.clone(),
                        last_size: prev.last_size,
                        status: DownloadStatus::Failed,
                        updated_at_ms: now_ms,
                    },
                );
            }
        }

        self.tracked = next_tracked;

        let mut items: Vec<DownloadItem> = self
            .tracked
            .values()
            .map(|entry| {
                let bytes_total = if entry.status == DownloadStatus::Completed {
                    Some(entry.last_size)
                } else {
                    None
                };
                DownloadItem {
                    id: make_download_id(&entry.path),
                    file_name: entry.file_name.clone(),
                    path: entry.path.clone(),
                    bytes_received: entry.last_size,
                    bytes_total,
                    status: entry.status,
                    updated_at_ms: entry.updated_at_ms,
                }
            })
            .collect();

        items.sort_by(|a, b| {
            b.updated_at_ms
                .cmp(&a.updated_at_ms)
                .then_with(|| a.file_name.cmp(&b.file_name))
        });
        items
    }

    pub fn scan_dir(
        &mut self,
        dir: &Path,
        now_ms: u64,
    ) -> Result<Vec<DownloadItem>, ProtocolError> {
        if !dir.exists() {
            return Ok(self.scan_entries(Vec::new(), now_ms));
        }
        let Ok(read_dir) = fs::read_dir(dir) else {
            return Ok(self.scan_entries(Vec::new(), now_ms));
        };

        let mut entries = Vec::new();
        for dir_entry in read_dir.flatten() {
            let path = dir_entry.path();
            let Ok(meta) = dir_entry.metadata() else {
                continue;
            };
            if !meta.is_file() {
                continue;
            }
            let file_name = dir_entry.file_name().to_string_lossy().into_owned();
            if file_name.starts_with('.') {
                continue;
            }
            let modified_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map_or(now_ms, |d| d.as_millis() as u64);
            entries.push(DownloadFileEntry {
                file_name,
                path: path.to_string_lossy().into_owned(),
                size_bytes: meta.len(),
                modified_ms,
            });
        }

        Ok(self.scan_entries(entries, now_ms))
    }
}

pub struct DownloadsService {
    downloads_dir: PathBuf,
    tracker: DownloadsTracker,
}

impl DownloadsService {
    pub fn new(downloads_dir: PathBuf) -> Self {
        Self {
            downloads_dir,
            tracker: DownloadsTracker::new(),
        }
    }

    pub fn list_downloads(&mut self, now_ms: u64) -> Result<Vec<DownloadItem>, ProtocolError> {
        self.tracker.scan_dir(&self.downloads_dir, now_ms)
    }
}

pub fn is_temp_download_name(file_name: &str) -> bool {
    let lower = file_name.to_ascii_lowercase();
    TEMP_DOWNLOAD_SUFFIXES
        .iter()
        .any(|suffix| lower.ends_with(suffix))
}

fn strip_temp_suffix(file_name: &str) -> Option<&str> {
    let lower = file_name.to_ascii_lowercase();
    for suffix in TEMP_DOWNLOAD_SUFFIXES {
        if lower.ends_with(suffix) && file_name.len() > suffix.len() {
            return Some(&file_name[..file_name.len() - suffix.len()]);
        }
    }
    None
}

fn make_download_id(path: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in path.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("dl-{hash:016x}")
}

pub fn encode_download_item(item: &DownloadItem) -> JsonValue {
    let mut map = BTreeMap::new();
    map.insert("id".to_string(), JsonValue::String(item.id.clone()));
    map.insert(
        "fileName".to_string(),
        JsonValue::String(item.file_name.clone()),
    );
    map.insert("path".to_string(), JsonValue::String(item.path.clone()));
    map.insert(
        "bytesReceived".to_string(),
        JsonValue::Number(item.bytes_received as f64),
    );
    if let Some(total) = item.bytes_total {
        map.insert("bytesTotal".to_string(), JsonValue::Number(total as f64));
    }
    map.insert(
        "status".to_string(),
        JsonValue::String(item.status.as_str().to_string()),
    );
    map.insert(
        "updatedAtMs".to_string(),
        JsonValue::Number(item.updated_at_ms as f64),
    );
    JsonValue::Object(map)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tracks_active_temp_growth_completion_and_failure_transitions() {
        let mut tracker = DownloadsTracker::new();

        let step1 = tracker.scan_entries(
            vec![
                DownloadFileEntry {
                    file_name: "ubuntu.iso.crdownload".to_string(),
                    path: "/tmp/Downloads/ubuntu.iso.crdownload".to_string(),
                    size_bytes: 1024,
                    modified_ms: 1000,
                },
                DownloadFileEntry {
                    file_name: "video.mp4".to_string(),
                    path: "/tmp/Downloads/video.mp4".to_string(),
                    size_bytes: 500,
                    modified_ms: 900,
                },
                DownloadFileEntry {
                    file_name: "broken.tar.part".to_string(),
                    path: "/tmp/Downloads/broken.tar.part".to_string(),
                    size_bytes: 200,
                    modified_ms: 800,
                },
            ],
            1000,
        );
        assert_eq!(step1.len(), 3);
        assert_eq!(
            step1
                .iter()
                .find(|i| i.file_name == "ubuntu.iso.crdownload")
                .unwrap()
                .status,
            DownloadStatus::Active
        );
        assert_eq!(
            step1
                .iter()
                .find(|i| i.file_name == "video.mp4")
                .unwrap()
                .status,
            DownloadStatus::Completed
        );

        let step2 = tracker.scan_entries(
            vec![
                DownloadFileEntry {
                    file_name: "ubuntu.iso".to_string(),
                    path: "/tmp/Downloads/ubuntu.iso".to_string(),
                    size_bytes: 4096,
                    modified_ms: 2000,
                },
                DownloadFileEntry {
                    file_name: "video.mp4".to_string(),
                    path: "/tmp/Downloads/video.mp4".to_string(),
                    size_bytes: 1500,
                    modified_ms: 2000,
                },
            ],
            2000,
        );
        let iso = step2.iter().find(|i| i.file_name == "ubuntu.iso").unwrap();
        assert_eq!(iso.status, DownloadStatus::Completed);
        assert_eq!(iso.bytes_total, Some(4096));

        let video = step2.iter().find(|i| i.file_name == "video.mp4").unwrap();
        assert_eq!(video.status, DownloadStatus::Active);

        let failed = step2
            .iter()
            .find(|i| i.file_name == "broken.tar.part")
            .unwrap();
        assert_eq!(failed.status, DownloadStatus::Failed);
    }
}
