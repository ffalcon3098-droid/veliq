import React, { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  ArrowLeft,
  ArrowUp,
  ChevronRight,
  ClipboardPaste,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  FileImage,
  FileText,
  Folder,
  FolderPlus,
  HardDrive,
  Home,
  LayoutGrid,
  List,
  Maximize2,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Scissors,
  Search,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useDockState } from "../../hooks/useDockState";
import type {
  DirectoryListing,
  DockSettings,
  FileEntry,
  FilePreviewResult,
} from "../../types/dock";
import "./veliq-os.css";

interface VeliqFilesWindowProps {
  settings: DockSettings;
  initialPath?: string | null;
  standalone?: boolean;
  onClose: () => void;
}

interface FileTab {
  id: string;
  label: string;
  path: string | null;
}

function formatSize(bytes: number): string {
  if (bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function shortTabName(path: string | null): string {
  if (!path || path === "home") return "Home";
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function EntryIcon({ entry, size = 18 }: { entry: FileEntry; size?: number }) {
  if (entry.isDir) {
    return (
      <Folder
        size={size}
        style={{
          color: "var(--q-accent)",
          fill: "color-mix(in srgb, var(--q-accent) 18%, transparent)",
        }}
      />
    );
  }
  const e = entry.ext;
  if (["png", "jpg", "jpeg", "webp", "gif", "svg", "ico", "bmp"].includes(e)) {
    return <FileImage size={size} style={{ color: "#7DCFFF" }} />;
  }
  if (
    [
      "ts",
      "tsx",
      "js",
      "jsx",
      "rs",
      "py",
      "go",
      "c",
      "cpp",
      "json",
      "toml",
      "yaml",
      "yml",
      "css",
      "html",
      "sh",
      "ps1",
    ].includes(e)
  ) {
    return <FileCode2 size={size} style={{ color: "#A6E3A1" }} />;
  }
  return <FileText size={size} style={{ color: "var(--q-text-muted)" }} />;
}

export const VeliqFilesWindow: React.FC<VeliqFilesWindowProps> = ({
  settings,
  initialPath,
  standalone = false,
  onClose,
}) => {
  const isTr = settings.language === "tr";
  const [tabs, setTabs] = useState<FileTab[]>([
    { id: "tab-1", label: shortTabName(initialPath ?? "home"), path: initialPath ?? "home" },
  ]);
  const [activeTabId, setActiveTabId] = useState("tab-1");
  const [listing, setListing] = useState<DirectoryListing | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [selected, setSelected] = useState<FileEntry | null>(null);
  const [preview, setPreview] = useState<FilePreviewResult | null>(null);
  const [filter, setFilter] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "list">("list");
  const [showHidden, setShowHidden] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [clipboardOp, setClipboardOp] = useState<{
    path: string;
    name: string;
    mode: "copy" | "cut";
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );

  const navigate = useCallback(
    async (targetPath: string | null, pushHistory = true) => {
      setNotice(null);
      try {
        const next = await dockBridge.listDirectoryDetailed(targetPath, showHidden);
        setListing((prev) => {
          if (pushHistory && prev && prev.currentPath !== next.currentPath) {
            setHistory((h) => [...h.slice(-24), prev.currentPath]);
          }
          return next;
        });
        setTabs((prev) =>
          prev.map((t) =>
            t.id === activeTabId
              ? { ...t, path: next.currentPath, label: shortTabName(next.currentPath) }
              : t
          )
        );
        setSelected(null);
        setPreview(null);
        setRenaming(false);
        setFilter("");
      } catch (err) {
        setNotice(err instanceof Error ? err.message : String(err));
      }
    },
    [showHidden, activeTabId]
  );

  useEffect(() => {
    void navigate(activeTab?.path ?? "home", false);
  }, [activeTabId, showHidden]);

  useEffect(() => {
    if (!standalone) return;
    let unlisten: (() => void) | undefined;
    listen<string>("veliq-files://navigate", (ev) => {
      if (ev.payload) void navigate(ev.payload, true);
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, [standalone, navigate]);

  useEffect(() => {
    if (!selected) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    dockBridge
      .readFilePreview(selected.path)
      .then((res) => {
        if (!cancelled) setPreview(res);
      })
      .catch(() => {
        if (!cancelled) setPreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const filteredEntries = useMemo(() => {
    const entries = listing?.entries ?? [];
    const q = filter.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => e.name.toLowerCase().includes(q));
  }, [listing, filter]);

  const handleOpenEntry = (entry: FileEntry) => {
    if (entry.isDir) {
      void navigate(entry.path, true);
    } else {
      void dockBridge.openPathDefault(entry.path).catch(() => {});
    }
  };

  const handleBack = () => {
    if (history.length === 0) return;
    const prevPath = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    void navigate(prevPath, false);
  };

  const handleCreateFolder = async () => {
    if (!listing || !newFolderName.trim()) return;
    try {
      await dockBridge.createDirectoryAt(listing.currentPath, newFolderName.trim());
      setNewFolderName("");
      setCreatingFolder(false);
      void navigate(listing.currentPath, false);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRenameSubmit = async () => {
    if (!selected || !listing || !renameDraft.trim()) return;
    try {
      await dockBridge.renameEntry(selected.path, renameDraft.trim());
      setRenaming(false);
      setRenameDraft("");
      void navigate(listing.currentPath, false);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteSelected = async () => {
    if (!selected || !listing) return;
    try {
      await dockBridge.deleteToTrash(selected.path);
      setNotice(
        isTr
          ? `"${selected.name}" Geri Dönüşüm Kutusuna taşındı.`
          : `Moved "${selected.name}" to Recycle Bin.`
      );
      void navigate(listing.currentPath, false);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePaste = async () => {
    if (!clipboardOp || !listing) return;
    try {
      await dockBridge.copyOrMoveEntry(
        clipboardOp.path,
        listing.currentPath,
        clipboardOp.mode === "cut"
      );
      setNotice(
        clipboardOp.mode === "cut"
          ? isTr
            ? `"${clipboardOp.name}" taşındı.`
            : `Moved "${clipboardOp.name}".`
          : isTr
            ? `"${clipboardOp.name}" kopyalandı.`
            : `Copied "${clipboardOp.name}".`
      );
      if (clipboardOp.mode === "cut") setClipboardOp(null);
      void navigate(listing.currentPath, false);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAddTab = () => {
    const id = `tab-${Date.now()}`;
    const startPath = listing?.currentPath ?? "home";
    setTabs((prev) => [...prev, { id, label: shortTabName(startPath), path: startPath }]);
    setActiveTabId(id);
  };

  const handleCloseTab = (id: string) => {
    if (tabs.length <= 1) return;
    const remaining = tabs.filter((t) => t.id !== id);
    setTabs(remaining);
    if (activeTabId === id) {
      setActiveTabId(remaining[remaining.length - 1].id);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const targetTag = (e.target as HTMLElement)?.tagName;
    if (targetTag === "INPUT" || targetTag === "TEXTAREA") return;
    if (e.key === "F2" && selected) {
      e.preventDefault();
      setRenameDraft(selected.name);
      setRenaming(true);
    } else if (e.key === "Delete" && selected) {
      e.preventDefault();
      void handleDeleteSelected();
    } else if (e.ctrlKey && e.key.toLowerCase() === "c" && selected) {
      e.preventDefault();
      setClipboardOp({ path: selected.path, name: selected.name, mode: "copy" });
      setNotice(isTr ? `Kopyalandı: ${selected.name}` : `Copied: ${selected.name}`);
    } else if (e.ctrlKey && e.key.toLowerCase() === "x" && selected) {
      e.preventDefault();
      setClipboardOp({ path: selected.path, name: selected.name, mode: "cut" });
      setNotice(isTr ? `Kesildi: ${selected.name}` : `Cut: ${selected.name}`);
    } else if (e.ctrlKey && e.key.toLowerCase() === "v" && clipboardOp) {
      e.preventDefault();
      void handlePaste();
    } else if (e.ctrlKey && e.key.toLowerCase() === "t") {
      e.preventDefault();
      handleAddTab();
    }
  };

  return (
    <div
      className="vos-shell"
      role="dialog"
      aria-label="VELIQ Files"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      {/* Omarchy Draggable Header + Multi-Tab Bar */}
      <header
        className="vos-header"
        data-tauri-drag-region={standalone ? true : undefined}
        style={{ padding: "8px 12px" }}
      >
        <div className="vos-brand" data-tauri-drag-region={standalone ? true : undefined}>
          <span className="vos-diamond">◆</span>
          <span className="vos-brand-title">VELIQ FILES</span>
          <span className="vos-brand-pill">OMARCHY</span>
        </div>

        <div className="vos-search-wrap" style={{ maxWidth: 260 }}>
          <Search size={12} />
          <input
            className="vos-search-input"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={isTr ? "Bu klasörde filtrele..." : "Filter current folder..."}
          />
        </div>

        <div style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          {listing && (
            <>
              <button
                type="button"
                className="vos-icon-btn"
                title={isTr ? "Burada Terminal Aç" : "Open Terminal Here"}
                onClick={() =>
                  void dockBridge.openPathInTool(listing.currentPath, "terminal").catch(() => {})
                }
              >
                <Terminal size={12} />
                <span>Term</span>
              </button>
              <button
                type="button"
                className="vos-icon-btn"
                title={isTr ? "VS Code ile Aç" : "Open in VS Code"}
                onClick={() =>
                  void dockBridge
                    .openPathInTool(selected?.path ?? listing.currentPath, "code")
                    .catch(() => {})
                }
              >
                <Code2 size={12} />
                <span>Code</span>
              </button>
            </>
          )}

          {standalone ? (
            <div className="vfiles-win-controls">
              <button
                type="button"
                className="vos-icon-btn"
                onClick={() => void getCurrentWebviewWindow().minimize().catch(() => {})}
                title="Minimize"
              >
                <Minus size={12} />
              </button>
              <button
                type="button"
                className="vos-icon-btn"
                onClick={() => void getCurrentWebviewWindow().toggleMaximize().catch(() => {})}
                title="Maximize"
              >
                <Maximize2 size={11} />
              </button>
              <button
                type="button"
                className="vos-icon-btn"
                onClick={onClose}
                title="Close"
              >
                <X size={13} />
              </button>
            </div>
          ) : (
            <button type="button" className="vos-icon-btn" onClick={onClose} title="Esc">
              <X size={13} />
            </button>
          )}
        </div>
      </header>

      <div className="vfiles-tabstrip">
        {tabs.map((tab) => (
          <div
            key={tab.id}
            role="tab"
            aria-selected={tab.id === activeTabId}
            className={`vfiles-tab ${tab.id === activeTabId ? "is-active" : ""}`}
            onClick={() => setActiveTabId(tab.id)}
          >
            <Folder size={11} />
            <span className="vfiles-tab-label">{tab.label}</span>
            {tabs.length > 1 && (
              <button
                type="button"
                className="vfiles-tab-close"
                onClick={(e) => {
                  e.stopPropagation();
                  handleCloseTab(tab.id);
                }}
              >
                <X size={10} />
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className="vos-icon-btn"
          style={{ height: 24, minWidth: 24, padding: 0, marginBottom: 4 }}
          onClick={handleAddTab}
          title={isTr ? "Yeni Sekme (Ctrl+T)" : "New Tab (Ctrl+T)"}
        >
          <Plus size={11} />
        </button>
      </div>

      <div className="vfiles-toolbar">
        <button
          type="button"
          className="vos-icon-btn"
          disabled={history.length === 0}
          onClick={handleBack}
          title={isTr ? "Geri" : "Back"}
        >
          <ArrowLeft size={12} />
        </button>
        <button
          type="button"
          className="vos-icon-btn"
          disabled={!listing?.parentPath}
          onClick={() => listing?.parentPath && void navigate(listing.parentPath, true)}
          title={isTr ? "Üst Klasör" : "Up"}
        >
          <ArrowUp size={12} />
        </button>
        <button
          type="button"
          className="vos-icon-btn"
          onClick={() => listing && void navigate(listing.currentPath, false)}
          title={isTr ? "Yenile" : "Refresh"}
        >
          <RefreshCw size={12} />
        </button>

        <div className="vfiles-breadcrumbs">
          {(listing?.breadcrumbs ?? []).map((b, idx, arr) => (
            <React.Fragment key={b.path}>
              {idx > 0 && (
                <ChevronRight size={11} style={{ color: "var(--q-text-dim)", flexShrink: 0 }} />
              )}
              <button
                type="button"
                className={`vfiles-crumb ${idx === arr.length - 1 ? "is-last" : ""}`}
                onClick={() => void navigate(b.path, true)}
              >
                {b.label}
              </button>
            </React.Fragment>
          ))}
        </div>

        {selected && (
          <>
            <button
              type="button"
              className="vos-icon-btn"
              onClick={() => {
                setClipboardOp({ path: selected.path, name: selected.name, mode: "copy" });
                setNotice(isTr ? `Kopyalandı: ${selected.name}` : `Copied: ${selected.name}`);
              }}
              title="Copy (Ctrl+C)"
            >
              <Copy size={12} />
            </button>
            <button
              type="button"
              className="vos-icon-btn"
              onClick={() => {
                setClipboardOp({ path: selected.path, name: selected.name, mode: "cut" });
                setNotice(isTr ? `Kesildi: ${selected.name}` : `Cut: ${selected.name}`);
              }}
              title="Cut (Ctrl+X)"
            >
              <Scissors size={12} />
            </button>
            <button
              type="button"
              className="vos-icon-btn"
              onClick={() => {
                setRenameDraft(selected.name);
                setRenaming(true);
              }}
              title="Rename (F2)"
            >
              <Pencil size={12} />
            </button>
            <button
              type="button"
              className="vos-icon-btn"
              onClick={() => void handleDeleteSelected()}
              title={isTr ? "Geri Dönüşüme Sil (Del)" : "Move to Recycle Bin (Del)"}
            >
              <Trash2 size={12} />
            </button>
          </>
        )}

        {clipboardOp && (
          <button
            type="button"
            className="vos-icon-btn is-active"
            onClick={() => void handlePaste()}
            title="Paste (Ctrl+V)"
          >
            <ClipboardPaste size={12} />
            <span>{isTr ? "Yapıştır" : "Paste"}</span>
          </button>
        )}

        <button
          type="button"
          className={`vos-icon-btn ${creatingFolder ? "is-active" : ""}`}
          onClick={() => setCreatingFolder((v) => !v)}
          title={isTr ? "Yeni Klasör" : "New Folder"}
        >
          <FolderPlus size={12} />
        </button>
        <button
          type="button"
          className={`vos-icon-btn ${showHidden ? "is-active" : ""}`}
          onClick={() => setShowHidden((v) => !v)}
          title={isTr ? "Gizli Dosyaları Göster (.env, .git)" : "Toggle Hidden Dotfiles"}
        >
          {showHidden ? <Eye size={12} /> : <EyeOff size={12} />}
        </button>
        <button
          type="button"
          className="vos-icon-btn"
          onClick={() => setViewMode((m) => (m === "grid" ? "list" : "grid"))}
          title={viewMode === "grid" ? "List View" : "Grid View"}
        >
          {viewMode === "grid" ? <List size={12} /> : <LayoutGrid size={12} />}
        </button>
      </div>

      {creatingFolder && (
        <div className="vfiles-toolbar" style={{ background: "rgba(0,0,0,0.28)" }}>
          <input
            className="vos-search-input"
            autoFocus
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleCreateFolder();
              if (e.key === "Escape") setCreatingFolder(false);
            }}
            placeholder={isTr ? "Yeni klasör adı..." : "New folder name..."}
          />
          <button
            type="button"
            className="vos-icon-btn is-primary"
            onClick={() => void handleCreateFolder()}
          >
            {isTr ? "Oluştur" : "Create"}
          </button>
        </div>
      )}

      {renaming && selected && (
        <div className="vfiles-toolbar" style={{ background: "rgba(0,0,0,0.28)" }}>
          <input
            className="vos-search-input"
            autoFocus
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleRenameSubmit();
              if (e.key === "Escape") setRenaming(false);
            }}
          />
          <button
            type="button"
            className="vos-icon-btn is-primary"
            onClick={() => void handleRenameSubmit()}
          >
            {isTr ? "Yeniden Adlandır" : "Rename"}
          </button>
        </div>
      )}

      {notice && (
        <div style={{ padding: "6px 12px" }}>
          <div className="q-set-notice">{notice}</div>
        </div>
      )}

      <div className="vfiles-body">
        <aside className="vfiles-sidebar">
          <div className="vfiles-side-section">
            <span className="vfiles-side-label">{isTr ? "Hızlı Erişim" : "Places"}</span>
            {(listing?.quickPlaces ?? []).map((qp) => (
              <button
                key={qp.id}
                type="button"
                className={`vos-rail-btn ${listing?.currentPath === qp.path ? "is-active" : ""}`}
                onClick={() => void navigate(qp.path, true)}
              >
                {qp.id === "home" ? <Home size={13} /> : <Folder size={13} />}
                <span>{qp.label}</span>
              </button>
            ))}
          </div>

          <div className="vfiles-side-section">
            <span className="vfiles-side-label">{isTr ? "Diskler" : "Drives"}</span>
            {(listing?.drives ?? []).map((drv) => {
              const usedPct =
                drv.totalGb > 0
                  ? Math.min(
                      100,
                      Math.max(4, Math.round(((drv.totalGb - drv.freeGb) / drv.totalGb) * 100))
                    )
                  : 0;
              return (
                <button
                  key={drv.letter}
                  type="button"
                  className="vfiles-drive-item"
                  onClick={() => void navigate(drv.path, true)}
                >
                  <div className="vfiles-drive-top">
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                      <HardDrive size={12} style={{ color: "var(--q-accent)" }} />
                      <strong>{drv.letter}</strong>
                    </span>
                    <span style={{ color: "var(--q-text-dim)", fontSize: 9.5 }}>
                      {drv.freeGb}G free
                    </span>
                  </div>
                  <div className="vfiles-drive-bar">
                    <div className="vfiles-drive-fill" style={{ width: `${usedPct}%` }} />
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        <section className="vfiles-content">
          {viewMode === "grid" ? (
            <div className="vfiles-grid">
              {filteredEntries.map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  className={`vfiles-card ${selected?.path === entry.path ? "is-selected" : ""}`}
                  onClick={() => setSelected(entry)}
                  onDoubleClick={() => handleOpenEntry(entry)}
                >
                  <EntryIcon entry={entry} size={28} />
                  <span className="vfiles-card-name">{entry.name}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="vfiles-list">
              {filteredEntries.map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  className={`vfiles-list-row ${selected?.path === entry.path ? "is-selected" : ""}`}
                  onClick={() => setSelected(entry)}
                  onDoubleClick={() => handleOpenEntry(entry)}
                >
                  <EntryIcon entry={entry} size={15} />
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {entry.name}
                  </span>
                  <span className="vfiles-list-meta">
                    {entry.isDir ? "DIR" : entry.ext ? entry.ext.toUpperCase() : "FILE"}
                  </span>
                  <span className="vfiles-list-meta">
                    {entry.isDir ? "—" : formatSize(entry.sizeBytes)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <aside className="vfiles-preview">
          <span className="vfiles-side-label" style={{ padding: 0 }}>
            {isTr ? "Canlı Önizleme" : "Live Inspector"}
          </span>
          {!selected ? (
            <div style={{ fontSize: 11.5, color: "var(--q-text-dim)", lineHeight: 1.5 }}>
              {isTr
                ? "Önizlemek için dosya veya klasör seçin. Ctrl+C/X/V, F2 (yeniden adlandır), Del (geri dönüşüm) desteklenir."
                : "Select any item to inspect. Supports Ctrl+C/X/V, F2 rename, Del recycle bin, and Ctrl+T tabs."}
            </div>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <EntryIcon entry={selected} size={20} />
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 650,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {selected.name}
                  </div>
                  <div
                    style={{
                      fontFamily: "var(--q-font-mono)",
                      fontSize: 10,
                      color: "var(--q-text-dim)",
                    }}
                  >
                    {selected.isDir ? "Directory" : formatSize(selected.sizeBytes)}
                  </div>
                </div>
              </div>

              {preview?.kind === "image" && preview.imageDataUrl && (
                <img
                  src={preview.imageDataUrl}
                  alt={selected.name}
                  className="vfiles-preview-img"
                />
              )}

              {preview?.kind === "text" && preview.textContent != null && (
                <pre className="vfiles-preview-code">{preview.textContent}</pre>
              )}

              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: "auto" }}>
                <button
                  type="button"
                  className="vos-icon-btn is-primary"
                  onClick={() => handleOpenEntry(selected)}
                >
                  <ExternalLink size={11} />
                  <span>
                    {selected.isDir
                      ? isTr
                        ? "Gir"
                        : "Open Dir"
                      : isTr
                        ? "Aç"
                        : "Open"}
                  </span>
                </button>
                <button
                  type="button"
                  className="vos-icon-btn"
                  onClick={() =>
                    void dockBridge.openPathInTool(selected.path, "cursor").catch(() => {})
                  }
                >
                  <span>Cursor</span>
                </button>
                <button
                  type="button"
                  className="vos-icon-btn"
                  onClick={() =>
                    void dockBridge.revealFileInExplorer(selected.path).catch(() => {})
                  }
                >
                  <span>Explorer</span>
                </button>
              </div>
            </>
          )}
        </aside>
      </div>

      <footer className="vfiles-statusbar">
        <span>
          {listing
            ? `${listing.totalDirs} ${isTr ? "klasör" : "folders"} · ${listing.totalFiles} ${isTr ? "dosya" : "files"}`
            : "..."}
        </span>
        <span>{listing?.currentPath ?? ""}</span>
      </footer>
    </div>
  );
};

export const VeliqFilesStandalone: React.FC = () => {
  const { settings } = useDockState("topbar");
  return (
    <div
      className="vfiles-standalone-root"
      data-studio-surface="nocturne"
      data-dock-theme={settings.theme}
    >
      <VeliqFilesWindow
        settings={settings}
        standalone
        onClose={() => {
          void getCurrentWebviewWindow().close().catch(() => {});
        }}
      />
    </div>
  );
};
