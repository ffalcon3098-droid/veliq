import React, { useEffect, useMemo, useState } from "react";
import {
  ExternalLink,
  File,
  FileArchive,
  FileCode,
  FileImage,
  FileText,
  Folder,
  FolderOpen,
  Search,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useI18n } from "../../i18n/useI18n";
import type { DownloadEntry } from "../../types/dock";

type QuickFolderId = "downloads" | "desktop" | "documents";

function formatSize(bytes: number): string {
  if (bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function FileTypeIcon({ entry }: { entry: DownloadEntry }) {
  if (entry.isDir) return <Folder size={14} />;
  const ext = entry.ext.toLowerCase();
  if (["png", "jpg", "jpeg", "webp", "gif", "svg"].includes(ext)) return <FileImage size={14} />;
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return <FileArchive size={14} />;
  if (["ts", "tsx", "js", "rs", "py", "json", "md", "html", "css"].includes(ext)) return <FileCode size={14} />;
  if (["pdf", "doc", "docx", "txt", "xlsx"].includes(ext)) return <FileText size={14} />;
  return <File size={14} />;
}

export const DownloadsStackPopover: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { locale } = useI18n();
  const isTr = locale.startsWith("tr");
  const [folder, setFolder] = useState<QuickFolderId>("downloads");
  const [items, setItems] = useState<DownloadEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    dockBridge
      .listFolderEntries(folder, 24)
      .then((list) => {
        if (alive) {
          setItems(list);
          setLoading(false);
        }
      })
      .catch(() => {
        if (alive) {
          setItems([]);
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [folder]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((e) => e.name.toLowerCase().includes(q));
  }, [items, query]);

  const tabs: Array<{ id: QuickFolderId; label: string }> = [
    { id: "downloads", label: isTr ? "İndirilenler" : "Downloads" },
    { id: "desktop", label: isTr ? "Masaüstü" : "Desktop" },
    { id: "documents", label: isTr ? "Belgeler" : "Documents" },
  ];

  return (
    <div className="dl-stack-shell">
      <div className="dl-stack-head">
        <span className="dl-stack-title">
          <FolderOpen size={14} />
          <span>{isTr ? "Hızlı Klasörler" : "Quick Folders"}</span>
        </span>
        <div className="dl-stack-head-actions">
          <button
            type="button"
            className="dl-stack-open-btn"
            onClick={() => {
              void dockBridge.openFilePath(folder);
              onClose();
            }}
          >
            <span>{isTr ? "Explorer" : "Open"}</span>
            <ExternalLink size={11} />
          </button>
          <button
            type="button"
            className="tc-close"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <div className="qf-tabs" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={folder === t.id}
            className={`qf-tab ${folder === t.id ? "is-active" : ""}`}
            onClick={() => {
              setFolder(t.id);
              setQuery("");
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="qf-search">
        <Search size={11} />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={isTr ? "Dosya veya klasör ara..." : "Filter files & folders..."}
          aria-label="Filter folder entries"
        />
        {query && (
          <button
            type="button"
            className="sm-proc-clear"
            onClick={() => setQuery("")}
            aria-label="Clear filter"
          >
            <X size={10} />
          </button>
        )}
      </div>

      <div className="dl-stack-list">
        {loading ? (
          <div className="dl-stack-empty">{isTr ? "Yükleniyor..." : "Loading..."}</div>
        ) : filtered.length === 0 ? (
          <div className="dl-stack-empty">
            {query
              ? isTr
                ? "Eşleşen dosya yok."
                : "No matching files."
              : isTr
                ? "Bu klasör boş."
                : "Folder is empty."}
          </div>
        ) : (
          filtered.map((entry) => (
            <div key={entry.path} className="qf-row-wrap">
              <button
                type="button"
                className="dl-stack-row"
                onClick={() => {
                  void dockBridge.openFilePath(entry.path);
                  onClose();
                }}
                title={entry.path}
              >
                <span className="dl-stack-ico">
                  <FileTypeIcon entry={entry} />
                </span>
                <span className="dl-stack-copy">
                  <strong>{entry.name}</strong>
                  <small>
                    {entry.isDir ? (isTr ? "Klasör" : "Folder") : formatSize(entry.sizeBytes)}
                    {entry.ext && !entry.isDir ? ` · ${entry.ext.toUpperCase()}` : ""}
                  </small>
                </span>
              </button>
              <button
                type="button"
                className="qf-reveal-btn"
                onClick={() => {
                  void dockBridge.revealFileInExplorer(entry.path);
                  onClose();
                }}
                title={isTr ? "Explorer'da Göster" : "Reveal in Explorer"}
                aria-label="Reveal in Explorer"
              >
                <ExternalLink size={11} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
