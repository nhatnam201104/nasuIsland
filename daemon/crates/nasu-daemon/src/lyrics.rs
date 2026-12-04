use std::collections::BTreeMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use nasu_protocol::json::{parse_json, serialize_json, JsonValue};
use nasu_protocol::{
    decode_lyrics_response, IpcErrorCode, LyricsLine, LyricsResponse, LyricsSource, ProtocolError,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LrclibRecord {
    pub synced_lyrics: Option<String>,
    pub plain_lyrics: Option<String>,
}

pub trait LrclibClient: Send + Sync {
    fn fetch_get(
        &self,
        artist: &str,
        title: &str,
        album: Option<&str>,
        duration_sec: Option<u64>,
    ) -> Result<Option<LrclibRecord>, ProtocolError>;

    fn fetch_search(
        &self,
        artist: &str,
        title: &str,
    ) -> Result<Option<LrclibRecord>, ProtocolError>;
}

pub struct LyricsService {
    cache_dir: PathBuf,
    client: Arc<dyn LrclibClient>,
}

impl LyricsService {
    pub fn new(cache_dir: PathBuf, client: Arc<dyn LrclibClient>) -> Self {
        Self { cache_dir, client }
    }

    pub fn get_lyrics(
        &self,
        artist: &str,
        title: &str,
        album: Option<&str>,
        duration_sec: Option<u64>,
    ) -> Result<LyricsResponse, ProtocolError> {
        let artist_clean = artist.trim();
        let title_clean = title.trim();
        if artist_clean.is_empty() || title_clean.is_empty() {
            return Err(ProtocolError::new(
                IpcErrorCode::InvalidParams,
                "lyrics.get requires non-empty artist and title",
            ));
        }

        let cache_path =
            resolve_safe_cache_path(&self.cache_dir, artist_clean, title_clean, album)?;
        if let Some(cached) = read_cached_lyrics(&cache_path) {
            return Ok(LyricsResponse {
                synced_lines: cached.synced_lines,
                plain_lyrics: cached.plain_lyrics,
                source: LyricsSource::Cache,
            });
        }

        let record = match self
            .client
            .fetch_get(artist_clean, title_clean, album, duration_sec)?
        {
            Some(found) => Some(found),
            None => self.client.fetch_search(artist_clean, title_clean)?,
        };

        let Some(rec) = record else {
            return Ok(LyricsResponse {
                synced_lines: Vec::new(),
                plain_lyrics: None,
                source: LyricsSource::None,
            });
        };

        let synced_lines = rec
            .synced_lyrics
            .as_deref()
            .map(parse_lrc)
            .unwrap_or_default();
        let plain_lyrics = rec
            .plain_lyrics
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        if synced_lines.is_empty() && plain_lyrics.is_none() {
            return Ok(LyricsResponse {
                synced_lines: Vec::new(),
                plain_lyrics: None,
                source: LyricsSource::None,
            });
        }

        let response = LyricsResponse {
            synced_lines,
            plain_lyrics,
            source: LyricsSource::Lrclib,
        };
        let _ = write_cached_lyrics(&cache_path, &response);
        Ok(response)
    }
}

pub fn parse_lrc(raw: &str) -> Vec<LyricsLine> {
    let mut offset_ms: i64 = 0;
    let mut lines = Vec::new();

    for raw_line in raw.lines() {
        let mut cursor = raw_line.trim();
        if cursor.is_empty() {
            continue;
        }
        let mut timestamps = Vec::new();
        while cursor.starts_with('[') {
            let Some(close_idx) = cursor.find(']') else {
                break;
            };
            let tag = &cursor[1..close_idx];
            if let Some(ms) = parse_lrc_timestamp(tag) {
                timestamps.push(ms);
            } else if let Some(off) = tag.strip_prefix("offset:") {
                if let Ok(parsed_off) = off.trim().parse::<i64>() {
                    offset_ms = parsed_off;
                }
            }
            cursor = cursor[close_idx + 1..].trim_start();
        }

        if timestamps.is_empty() {
            continue;
        }
        let text = cursor.trim().to_string();
        if text.is_empty() {
            continue;
        }
        for ts in timestamps {
            let adjusted = (ts as i64).saturating_add(offset_ms).max(0) as u64;
            lines.push(LyricsLine {
                time_ms: adjusted,
                text: text.clone(),
            });
        }
    }

    lines.sort_by_key(|line| line.time_ms);
    lines
}

fn parse_lrc_timestamp(tag: &str) -> Option<u64> {
    let (min_part, sec_part) = tag.split_once(':')?;
    if min_part.is_empty() || !min_part.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let minutes = min_part.parse::<u64>().ok()?;
    let (sec_str, frac_ms) = match sec_part.split_once('.') {
        Some((s, frac)) => {
            if frac.is_empty() || !frac.chars().all(|c| c.is_ascii_digit()) {
                return None;
            }
            let ms = match frac.len() {
                1 => frac.parse::<u64>().ok()? * 100,
                2 => frac.parse::<u64>().ok()? * 10,
                _ => frac[..3].parse::<u64>().ok()?,
            };
            (s, ms)
        }
        None => (sec_part, 0),
    };
    if sec_str.is_empty() || !sec_str.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let seconds = sec_str.parse::<u64>().ok()?;
    Some(minutes * 60_000 + seconds * 1_000 + frac_ms)
}

pub fn sanitize_cache_filename(artist: &str, title: &str, album: Option<&str>) -> String {
    let raw_key = format!(
        "{}\u{1f}{}\u{1f}{}",
        artist.trim().to_lowercase(),
        title.trim().to_lowercase(),
        album.unwrap_or("").trim().to_lowercase()
    );
    let hash = fnv1a_64(raw_key.as_bytes());

    let mut slug = String::new();
    let mut prev_underscore = false;
    for ch in format!("{artist}_{title}").chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch.to_ascii_lowercase());
            prev_underscore = false;
        } else if !prev_underscore && !slug.is_empty() {
            slug.push('_');
            prev_underscore = true;
        }
        if slug.len() >= 48 {
            break;
        }
    }
    let trimmed_slug = slug.trim_matches('_');
    let prefix = if trimmed_slug.is_empty() {
        "track"
    } else {
        trimmed_slug
    };
    format!("{prefix}_{hash:016x}.json")
}

pub fn resolve_safe_cache_path(
    cache_dir: &Path,
    artist: &str,
    title: &str,
    album: Option<&str>,
) -> Result<PathBuf, ProtocolError> {
    let filename = sanitize_cache_filename(artist, title, album);
    if filename.contains('/')
        || filename.contains('\\')
        || filename.contains("..")
        || filename.starts_with('.')
    {
        return Err(ProtocolError::new(
            IpcErrorCode::InvalidParams,
            "unsafe lyrics cache filename",
        ));
    }
    let file_path = cache_dir.join(&filename);
    if file_path.parent() != Some(cache_dir) {
        return Err(ProtocolError::new(
            IpcErrorCode::InvalidParams,
            "lyrics cache path escaped cache directory",
        ));
    }
    if Path::new(&filename)
        .components()
        .any(|c| !matches!(c, Component::Normal(_)))
    {
        return Err(ProtocolError::new(
            IpcErrorCode::InvalidParams,
            "invalid lyrics cache path component",
        ));
    }
    Ok(file_path)
}

fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash
}

fn read_cached_lyrics(path: &Path) -> Option<LyricsResponse> {
    let content = fs::read_to_string(path).ok()?;
    let parsed = parse_json(&content).ok()?;
    let JsonValue::Object(map) = parsed else {
        return None;
    };
    decode_lyrics_response(&map).ok()
}

fn write_cached_lyrics(path: &Path, response: &LyricsResponse) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let encoded = serialize_json(&JsonValue::Object(encode_lyrics_response(response)));
    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, encoded)?;
    fs::rename(&tmp_path, path)?;
    Ok(())
}

pub fn encode_lyrics_response(response: &LyricsResponse) -> BTreeMap<String, JsonValue> {
    let mut map = BTreeMap::new();
    map.insert(
        "kind".to_string(),
        JsonValue::String("lyrics.response".to_string()),
    );
    let lines = response
        .synced_lines
        .iter()
        .map(|line| {
            let mut item = BTreeMap::new();
            item.insert("timeMs".to_string(), JsonValue::Number(line.time_ms as f64));
            item.insert("text".to_string(), JsonValue::String(line.text.clone()));
            JsonValue::Object(item)
        })
        .collect();
    map.insert("syncedLines".to_string(), JsonValue::Array(lines));
    if let Some(plain) = &response.plain_lyrics {
        map.insert("plainLyrics".to_string(), JsonValue::String(plain.clone()));
    }
    map.insert(
        "source".to_string(),
        JsonValue::String(response.source.as_str().to_string()),
    );
    map
}

#[derive(Debug, Default)]
pub struct CurlLrclibClient;

impl CurlLrclibClient {
    pub fn new() -> Self {
        Self
    }

    fn run_curl(url: &str, params: &[(&str, String)]) -> Result<Option<String>, ProtocolError> {
        let mut cmd = Command::new("curl");
        cmd.args([
            "-sS",
            "--max-time",
            "8",
            "-w",
            "\n%{http_code}",
            "-A",
            "nasuIsland/0.1.0 (https://github.com/nhatnam201104/nasuIsland)",
            "--get",
        ]);
        for (key, val) in params {
            cmd.arg("--data-urlencode").arg(format!("{key}={val}"));
        }
        cmd.arg(url);

        let output = cmd.output().map_err(|err| {
            ProtocolError::new(
                IpcErrorCode::Unavailable,
                format!("curl unavailable for LRCLIB: {err}"),
            )
        })?;
        if !output.status.success() {
            return Err(ProtocolError::new(
                IpcErrorCode::Unavailable,
                format!("LRCLIB request failed: {}", output.status),
            ));
        }

        let stdout = String::from_utf8_lossy(&output.stdout);
        let (body, status_line) = match stdout.rsplit_once('\n') {
            Some((b, s)) => (b, s.trim()),
            None => ("", stdout.trim()),
        };
        let status_code = status_line.parse::<u16>().unwrap_or(500);
        if status_code == 404 {
            return Ok(None);
        }
        if !(200..300).contains(&status_code) {
            return Err(ProtocolError::new(
                IpcErrorCode::Unavailable,
                format!("LRCLIB returned HTTP {status_code}"),
            ));
        }
        Ok(Some(body.to_string()))
    }
}

impl LrclibClient for CurlLrclibClient {
    fn fetch_get(
        &self,
        artist: &str,
        title: &str,
        album: Option<&str>,
        duration_sec: Option<u64>,
    ) -> Result<Option<LrclibRecord>, ProtocolError> {
        let mut params = vec![
            ("artist_name", artist.to_string()),
            ("track_name", title.to_string()),
        ];
        if let Some(alb) = album.filter(|a| !a.trim().is_empty()) {
            params.push(("album_name", alb.to_string()));
        }
        if let Some(dur) = duration_sec {
            params.push(("duration", dur.to_string()));
        }
        let Some(body) = Self::run_curl("https://lrclib.net/api/get", &params)? else {
            return Ok(None);
        };
        parse_lrclib_get_json(&body)
    }

    fn fetch_search(
        &self,
        artist: &str,
        title: &str,
    ) -> Result<Option<LrclibRecord>, ProtocolError> {
        let params = vec![
            ("artist_name", artist.to_string()),
            ("track_name", title.to_string()),
        ];
        let Some(body) = Self::run_curl("https://lrclib.net/api/search", &params)? else {
            return Ok(None);
        };
        parse_lrclib_search_json(&body)
    }
}

pub fn parse_lrclib_get_json(raw: &str) -> Result<Option<LrclibRecord>, ProtocolError> {
    let parsed = parse_json(raw)
        .map_err(|err| ProtocolError::new(IpcErrorCode::InternalError, err.to_string()))?;
    let JsonValue::Object(map) = parsed else {
        return Ok(None);
    };
    Ok(extract_lrclib_record(&map))
}

pub fn parse_lrclib_search_json(raw: &str) -> Result<Option<LrclibRecord>, ProtocolError> {
    let parsed = parse_json(raw)
        .map_err(|err| ProtocolError::new(IpcErrorCode::InternalError, err.to_string()))?;
    let JsonValue::Array(items) = parsed else {
        return Ok(None);
    };
    let mut fallback_plain = None;
    for item in items {
        if let JsonValue::Object(map) = item {
            if let Some(rec) = extract_lrclib_record(&map) {
                if rec.synced_lyrics.is_some() {
                    return Ok(Some(rec));
                }
                if fallback_plain.is_none() {
                    fallback_plain = Some(rec);
                }
            }
        }
    }
    Ok(fallback_plain)
}

fn extract_lrclib_record(map: &BTreeMap<String, JsonValue>) -> Option<LrclibRecord> {
    let synced_lyrics = match map.get("syncedLyrics") {
        Some(JsonValue::String(s)) if !s.trim().is_empty() => Some(s.clone()),
        _ => None,
    };
    let plain_lyrics = match map.get("plainLyrics") {
        Some(JsonValue::String(s)) if !s.trim().is_empty() => Some(s.clone()),
        _ => None,
    };
    if synced_lyrics.is_none() && plain_lyrics.is_none() {
        return None;
    }
    Some(LrclibRecord {
        synced_lyrics,
        plain_lyrics,
    })
}

#[derive(Debug, Default)]
pub struct MockLrclibClient {
    pub get_response: Option<LrclibRecord>,
    pub search_response: Option<LrclibRecord>,
    pub calls: std::sync::atomic::AtomicUsize,
}

impl LrclibClient for MockLrclibClient {
    fn fetch_get(
        &self,
        _artist: &str,
        _title: &str,
        _album: Option<&str>,
        _duration_sec: Option<u64>,
    ) -> Result<Option<LrclibRecord>, ProtocolError> {
        self.calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Ok(self.get_response.clone())
    }

    fn fetch_search(
        &self,
        _artist: &str,
        _title: &str,
    ) -> Result<Option<LrclibRecord>, ProtocolError> {
        self.calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Ok(self.search_response.clone())
    }
}

#[cfg(test)]
mod tests {
    use std::env;
    use std::sync::atomic::Ordering;

    use super::*;

    #[test]
    fn parses_synced_lrc_with_multi_timestamps_and_offset() {
        let raw = "\
[ar:Đen]
[ti:Mang Tiền Về Cho Mẹ]
[offset:200]
[00:12.00]Mang tiền về cho mẹ
[00:15.40][01:02.500]Đừng mang ưu phiền về cho mẹ
";
        let lines = parse_lrc(raw);
        assert_eq!(lines.len(), 3);
        assert_eq!(lines[0].time_ms, 12_200);
        assert_eq!(lines[0].text, "Mang tiền về cho mẹ");
        assert_eq!(lines[1].time_ms, 15_600);
        assert_eq!(lines[2].time_ms, 62_700);
    }

    #[test]
    fn sanitizes_cache_filenames_against_path_traversal() {
        let evil = sanitize_cache_filename("../../etc/passwd", "../shadow\0", Some(".."));
        assert!(!evil.contains('/'));
        assert!(!evil.contains('\\'));
        assert!(!evil.contains(".."));
        assert!(!evil.starts_with('.'));
        assert!(evil.ends_with(".json"));

        let vi1 = sanitize_cache_filename("Đen", "Mang Tiền Về Cho Mẹ", None);
        let vi2 = sanitize_cache_filename("Đen", "Lối Nhỏ", None);
        assert_ne!(vi1, vi2);
    }

    #[test]
    fn parses_lrclib_get_and_search_and_caches_locally() {
        let raw_get = r#"{"syncedLyrics":"[00:12.00]Line 1","plainLyrics":"Line 1"}"#;
        let rec = parse_lrclib_get_json(raw_get).unwrap().unwrap();
        assert_eq!(rec.synced_lyrics.as_deref(), Some("[00:12.00]Line 1"));

        let raw_search = r#"[{"plainLyrics":"Plain only"},{"syncedLyrics":"[00:01.50]Synced"}]"#;
        let search_rec = parse_lrclib_search_json(raw_search).unwrap().unwrap();
        assert_eq!(
            search_rec.synced_lyrics.as_deref(),
            Some("[00:01.50]Synced")
        );

        let cache_dir = env::temp_dir().join(format!("nasu-lyrics-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&cache_dir);

        let mock = Arc::new(MockLrclibClient {
            get_response: None,
            search_response: Some(LrclibRecord {
                synced_lyrics: Some("[00:12.00]Mang tiền về cho mẹ".to_string()),
                plain_lyrics: Some("Mang tiền về cho mẹ".to_string()),
            }),
            calls: std::sync::atomic::AtomicUsize::new(0),
        });
        let service = LyricsService::new(cache_dir.clone(), mock.clone());

        let first = service
            .get_lyrics("Đen", "Mang Tiền Về Cho Mẹ", Some("Single"), Some(405))
            .unwrap();
        assert_eq!(first.source, LyricsSource::Lrclib);
        assert_eq!(first.synced_lines.len(), 1);
        assert_eq!(mock.calls.load(Ordering::SeqCst), 2);

        let second = service
            .get_lyrics("Đen", "Mang Tiền Về Cho Mẹ", Some("Single"), Some(405))
            .unwrap();
        assert_eq!(second.source, LyricsSource::Cache);
        assert_eq!(second.synced_lines, first.synced_lines);
        assert_eq!(mock.calls.load(Ordering::SeqCst), 2);

        let _ = fs::remove_dir_all(&cache_dir);
    }
}
