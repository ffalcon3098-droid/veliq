use serde::Serialize;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogTailSnapshot {
    pub file_path: String,
    pub exists: bool,
    pub error_count: usize,
    pub warn_count: usize,
    pub lines: Vec<String>,
}

/// Reads the trailing `max_bytes` (default ~16 KiB) of `file_path` without blocking on huge logs.
pub fn tail_log_file(file_path: &str, max_lines: usize) -> LogTailSnapshot {
    let trimmed = file_path.trim();
    if trimmed.is_empty() || !Path::new(trimmed).exists() {
        return LogTailSnapshot {
            file_path: trimmed.to_string(),
            exists: false,
            error_count: 0,
            warn_count: 0,
            lines: Vec::new(),
        };
    }

    let Ok(mut f) = File::open(trimmed) else {
        return LogTailSnapshot {
            file_path: trimmed.to_string(),
            exists: false,
            ..LogTailSnapshot::default()
        };
    };

    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
    let read_start = len.saturating_sub(16_384);
    if f.seek(SeekFrom::Start(read_start)).is_err() {
        return LogTailSnapshot {
            file_path: trimmed.to_string(),
            exists: false,
            ..LogTailSnapshot::default()
        };
    }

    // Read raw bytes + lossy UTF-8 decode so seeking mid-file across multibyte chars never drops output.
    let mut buf = Vec::new();
    let _ = f.read_to_end(&mut buf);
    let raw = String::from_utf8_lossy(&buf);
    let mut all_lines: Vec<String> = raw.lines().map(str::to_string).collect();
    if read_start > 0 && !all_lines.is_empty() {
        // Drop potentially partial first line when seeking mid-file
        all_lines.remove(0);
    }

    let start_idx = all_lines.len().saturating_sub(max_lines);
    let recent: Vec<String> = all_lines.into_iter().skip(start_idx).collect();

    let mut error_count = 0usize;
    let mut warn_count = 0usize;
    for l in &recent {
        let upper = l.to_ascii_uppercase();
        if upper.contains("ERROR") || upper.contains("FATAL") || upper.contains("PANIC") {
            error_count += 1;
        } else if upper.contains("WARN") {
            warn_count += 1;
        }
    }

    LogTailSnapshot {
        file_path: trimmed.to_string(),
        exists: true,
        error_count,
        warn_count,
        lines: recent,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn tails_log_lines_and_counts_errors_and_warnings() {
        let path = std::env::temp_dir().join(format!("veliq-log-test-{}.log", std::process::id()));
        fs::write(
            &path,
            "INFO started\nWARN slow query\nERROR connection refused\nERROR timeout\n",
        )
        .unwrap();
        let snap = tail_log_file(&path.to_string_lossy(), 20);
        assert!(snap.exists);
        assert_eq!(snap.error_count, 2);
        assert_eq!(snap.warn_count, 1);
        assert_eq!(snap.lines.len(), 4);
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn tails_multibyte_utf8_large_log_without_empty_read() {
        let path = std::env::temp_dir().join(format!("veliq-log-utf8-{}.log", std::process::id()));
        // Exceed 16 KiB with repeating multi-byte Turkish UTF-8 sequences so seek lands mid-char.
        let mut content = "şğıüöç 🚀 ".repeat(2200);
        content.push_str("\nINFO healthy\nERROR finalutf8\n");
        fs::write(&path, content).unwrap();
        let snap = tail_log_file(&path.to_string_lossy(), 10);
        assert!(snap.exists);
        assert_eq!(snap.error_count, 1);
        assert!(snap.lines.iter().any(|l| l.contains("finalutf8")));
        let _ = fs::remove_file(&path);
    }
}
