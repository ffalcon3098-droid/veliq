import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  ArrowLeft,
  ArrowUp,
  Check,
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
  ZoomIn,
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

const CODE_KEYWORDS = new Set([
  "const",
  "let",
  "var",
  "function",
  "return",
  "import",
  "export",
  "from",
  "default",
  "async",
  "await",
  "if",
  "else",
  "for",
  "while",
  "switch",
  "case",
  "break",
  "continue",
  "try",
  "catch",
  "finally",
  "throw",
  "new",
  "class",
  "interface",
  "type",
  "enum",
  "pub",
  "fn",
  "struct",
  "impl",
  "trait",
  "mod",
  "use",
  "match",
  "mut",
  "ref",
  "self",
  "Self",
  "true",
  "false",
  "null",
  "None",
  "Some",
  "Ok",
  "Err",
  "def",
  "lambda",
  "yield",
  "with",
  "as",
  "in",
  "not",
  "and",
  "or",
  "SELECT",
  "FROM",
  "WHERE",
  "INSERT",
  "UPDATE",
  "DELETE",
]);

function renderHighlightedLine(line: string, idx: number): React.ReactNode {
  const trimmed = line.trimStart();
  if (trimmed.startsWith("//") || trimmed.startsWith("#") || trimmed.startsWith("--")) {
    return (
      <span key={idx} className="vtok-cmt">
        {line}
      </span>
    );
  }
  const tokens: React.ReactNode[] = [];
  const regex = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = regex.exec(line)) !== null) {
    if (m.index > last) {
      tokens.push(line.slice(last, m.index));
    }
    const word = m[0];
    if (word.startsWith('"') || word.startsWith("'") || word.startsWith("`")) {
      tokens.push(
        <span key={k++} className="vtok-str">
          {word}
        </span>
      );
    } else if (/^\d/.test(word)) {
      tokens.push(
        <span key={k++} className="vtok-num">
          {word}
        </span>
      );
    } else if (CODE_KEYWORDS.has(word)) {
      tokens.push(
        <span key={k++} className="vtok-kw">
          {word}
        </span>
      );
    } else {
      tokens.push(word);
    }
    last = m.index + word.length;
  }
  if (last < line.length) {
    tokens.push(line.slice(last));
  }
  return tokens.length > 0 ? tokens : " ";
}

function formatDateShort(ms: number): string {
  if (!ms) return "—";
  const d = new Date(ms);
  const now = new Date();
  if (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  ) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString([], { day: "numeric", month: "short" });
}

function isImageExt(ext: string): boolean {
  return ["png", "jpg", "jpeg", "webp", "gif", "svg", "bmp", "ico"].includes(ext);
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
  const [previewLoading, setPreviewLoading] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [copiedFlag, setCopiedFlag] = useState(false);
  const [filter, setFilter] = useState("");
  const [sortBy, setSortBy] = useState<"name" | "size" | "date" | "type">("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [gridThumbs, setGridThumbs] = useState<Record<string, string>>({});
  const thumbAttemptedRef = useRef<Set<string>>(new Set());
  const navSeqRef = useRef(0);
  const currentPathRef = useRef<string | null>(null);
  const navigateRef = useRef<(targetPath: string | null, pushHistory?: boolean, preserveNotice?: boolean) => Promise<void>>(async () => {});
  const copyTimerRef = useRef<number | null>(null);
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
    async (targetPath: string | null, pushHistory = true, preserveNotice = false) => {
      const seq = ++navSeqRef.current;
      if (!preserveNotice) setNotice(null);
      setLightboxOpen(false);
      try {
        const next = await dockBridge.listDirectoryDetailed(targetPath, showHidden);
        if (seq !== navSeqRef.current) return;
        const prevPath = currentPathRef.current;
        if (pushHistory && prevPath && prevPath !== next.currentPath) {
          setHistory((h) => [...h.slice(-24), prevPath]);
        }
        if (prevPath !== next.currentPath) {
          setGridThumbs({});
          thumbAttemptedRef.current.clear();
        }
        currentPathRef.current = next.currentPath;
        setListing(next);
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
        if (seq === navSeqRef.current) {
          setNotice(err instanceof Error ? err.message : String(err));
        }
      }
    },
    [showHidden, activeTabId]
  );

  navigateRef.current = navigate;

  useEffect(() => {
    void navigate(activeTab?.path ?? "home", false);
  }, [activeTabId, showHidden]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onWinKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        setLightboxOpen(false);
      }
    };
    window.addEventListener("keydown", onWinKey);
    return () => window.removeEventListener("keydown", onWinKey);
  }, [lightboxOpen]);

  useEffect(() => {
    if (!standalone) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    listen<string>("veliq-files://navigate", (ev) => {
      if (ev.payload) void navigateRef.current(ev.payload, true);
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [standalone]);

  useEffect(() => {
    if (!selected) {
      setPreview(null);
      setPreviewLoading(false);
      setLightboxOpen(false);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    dockBridge
      .readFilePreview(selected.path)
      .then((res) => {
        if (!cancelled) setPreview(res);
      })
      .catch(() => {
        if (!cancelled) setPreview(null);
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const filteredEntries = useMemo(() => {
    const entries = listing?.entries ?? [];
    const q = filter.trim().toLowerCase();
    const matched = q ? entries.filter((e) => e.name.toLowerCase().includes(q)) : [...entries];
    const dirMul = sortDir === "asc" ? 1 : -1;
    matched.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      if (sortBy === "size") return (a.sizeBytes - b.sizeBytes) * dirMul;
      if (sortBy === "date") return (a.modifiedMs - b.modifiedMs) * dirMul;
      if (sortBy === "type") return a.ext.localeCompare(b.ext) * dirMul || a.name.localeCompare(b.name);
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) * dirMul;
    });
    return matched;
  }, [listing, filter, sortBy, sortDir]);

  // Lazily load crisp image thumbnails when browsing in Grid View
  useEffect(() => {
    if (viewMode !== "grid") return;
    const targets = filteredEntries
      .filter((e) => !e.isDir && isImageExt(e.ext) && !thumbAttemptedRef.current.has(e.path))
      .slice(0, 18);
    if (targets.length === 0) return;
    let cancelled = false;
    (async () => {
      for (const item of targets) {
        if (cancelled) break;
        try {
          const res = await dockBridge.readFilePreview(item.path);
          if (cancelled) break;
          thumbAttemptedRef.current.add(item.path);
          if (res.kind === "image" && res.imageDataUrl) {
            setGridThumbs((prev) => ({ ...prev, [item.path]: res.imageDataUrl! }));
          }
        } catch {
          if (!cancelled) thumbAttemptedRef.current.add(item.path);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [viewMode, filteredEntries]);

  const toggleSort = (col: "name" | "size" | "date" | "type") => {
    if (sortBy === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir(col === "date" || col === "size" ? "desc" : "asc");
    }
  };

  const codeLines = useMemo(() => {
    if (preview?.kind !== "text" || !preview.textContent) return [];
    let raw = preview.textContent;
    if (preview.ext === "json" && raw.length < 18000) {
      try {
        raw = JSON.stringify(JSON.parse(raw), null, 2);
      } catch {
        // keep original
      }
    }
    return raw.split(/\r?\n/).slice(0, 260);
  }, [preview]);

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
      void navigate(listing.currentPath, false, true);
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
      void navigate(listing.currentPath, false, true);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCopyText = (txt: string) => {
    void navigator.clipboard.writeText(txt).catch(() => {});
    setCopiedFlag(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedFlag(false), 1600);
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
    const targetEl = e.target as HTMLElement | null;
    const targetTag = targetEl?.tagName;
    if (targetTag === "INPUT" || targetTag === "TEXTAREA") return;
    const isFileItemBtn =
      targetEl?.classList.contains("vfiles-list-row") ||
      targetEl?.classList.contains("vfiles-card");
    if ((targetTag === "BUTTON" || targetTag === "A") && !isFileItemBtn) return;

    if (e.key === "Escape" && lightboxOpen) {
      e.preventDefault();
      setLightboxOpen(false);
      return;
    }

    if (e.key === "ArrowDown" && filteredEntries.length > 0) {
      e.preventDefault();
      const idx = selected ? filteredEntries.findIndex((x) => x.path === selected.path) : -1;
      const nextIdx = Math.min(filteredEntries.length - 1, idx + 1);
      setSelected(filteredEntries[nextIdx]);
    } else if (e.key === "ArrowUp" && filteredEntries.length > 0) {
      e.preventDefault();
      const idx = selected ? filteredEntries.findIndex((x) => x.path === selected.path) : 0;
      const nextIdx = Math.max(0, idx - 1);
      setSelected(filteredEntries[nextIdx]);
    } else if (e.key === "Enter" && selected) {
      e.preventDefault();
      handleOpenEntry(selected);
    } else if (e.key === "Backspace" && listing?.parentPath) {
      e.preventDefault();
      void navigate(listing.parentPath, true);
    } else if (e.key === " " && preview?.kind === "image" && preview.imageDataUrl) {
      e.preventDefault();
      setLightboxOpen((v) => !v);
    } else if (e.key === "F2" && selected) {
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
      aria-label="Files"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      <header
        className="vos-header"
        data-tauri-drag-region={standalone ? true : undefined}
        style={{ padding: "8px 12px" }}
      >
        <div className="vos-brand" data-tauri-drag-region={standalone ? true : undefined}>
          <span className="vos-diamond">◆</span>
          <span className="vos-brand-title">{isTr ? "Dosyalar" : "Files"}</span>
        </div>

        <div className="vos-search-wrap" style={{ maxWidth: 260 }}>
          <Search size={12} />
          <input
            className="vos-search-input"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={isTr ? "Bu klasörde filtrele..." : "Filter folder..."}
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
              <button type="button" className="vos-icon-btn" onClick={onClose} title="Close">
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
          title={isTr ? "Üst Klasör (Backspace)" : "Up (Backspace)"}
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
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setCreatingFolder(false);
              }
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
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setRenaming(false);
              }
            }}
          />
          <button
            type="button"
            className="vos-icon-btn is-primary"
            onClick={() => void handleRenameSubmit()}
          >
            {isTr ? "Kaydet" : "Save"}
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
              {filteredEntries.map((entry) => {
                const thumb = !entry.isDir ? gridThumbs[entry.path] : undefined;
                return (
                  <button
                    key={entry.path}
                    type="button"
                    className={`vfiles-card ${selected?.path === entry.path ? "is-selected" : ""}`}
                    onClick={() => setSelected(entry)}
                    onDoubleClick={() => handleOpenEntry(entry)}
                  >
                    {thumb ? (
                      <img src={thumb} alt="" className="vfiles-grid-thumb" draggable={false} />
                    ) : (
                      <EntryIcon entry={entry} size={28} />
                    )}
                    <span className="vfiles-card-name">{entry.name}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="vfiles-list">
              <div className="vfiles-list-head">
                <span />
                <button type="button" className={`vfiles-sort-btn ${sortBy === "name" ? "is-on" : ""}`} onClick={() => toggleSort("name")}>
                  {isTr ? "Ad" : "Name"} {sortBy === "name" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                </button>
                <button type="button" className={`vfiles-sort-btn is-r ${sortBy === "type" ? "is-on" : ""}`} onClick={() => toggleSort("type")}>
                  {isTr ? "Tür" : "Type"} {sortBy === "type" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                </button>
                <button type="button" className={`vfiles-sort-btn is-r ${sortBy === "size" ? "is-on" : ""}`} onClick={() => toggleSort("size")}>
                  {isTr ? "Boyut" : "Size"} {sortBy === "size" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                </button>
                <button type="button" className={`vfiles-sort-btn is-r ${sortBy === "date" ? "is-on" : ""}`} onClick={() => toggleSort("date")}>
                  {isTr ? "Tarih" : "Modified"} {sortBy === "date" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                </button>
              </div>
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
                  <span className="vfiles-list-meta">{formatDateShort(entry.modifiedMs)}</span>
                </button>
              ))}
            </div>
          )}
        </section>

        <aside className="vfiles-preview">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span className="vfiles-side-label" style={{ padding: 0 }}>
              {isTr ? "Önizleme" : "Inspector"}
            </span>
            {preview?.kind === "image" && preview.imageDataUrl && (
              <button
                type="button"
                className="vos-icon-btn"
                style={{ height: 22, padding: "0 6px" }}
                onClick={() => setLightboxOpen(true)}
                title="Zoom (Space)"
              >
                <ZoomIn size={11} />
                <span>{isTr ? "Büyüt" : "Zoom"}</span>
              </button>
            )}
            {preview?.kind === "text" && preview.textContent && (
              <button
                type="button"
                className="vos-icon-btn"
                style={{ height: 22, padding: "0 6px" }}
                onClick={() => handleCopyText(preview.textContent ?? "")}
              >
                {copiedFlag ? <Check size={11} /> : <Copy size={11} />}
                <span>{copiedFlag ? (isTr ? "Kopyalandı" : "Copied") : isTr ? "Kopyala" : "Copy"}</span>
              </button>
            )}
          </div>

          {!selected ? (
            <div style={{ fontSize: 11.5, color: "var(--q-text-dim)", lineHeight: 1.55 }}>
              {isTr
                ? "Görsel, kod veya klasör önizlemek için bir öğe seçin. Ok tuşlarıyla (↑/↓) hızlıca gezinebilir, Space ile görseli büyütebilirsiniz."
                : "Select any image, code file, or folder for live preview. Use ↑/↓ arrows to browse quickly and Space to zoom images."}
            </div>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <EntryIcon entry={selected} size={20} />
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 12.5,
                      fontWeight: 650,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {selected.name}
                  </div>
                  <div className="vfiles-preview-meta-pills" style={{ marginTop: 4 }}>
                    {preview?.language && <span className="vfiles-meta-pill">{preview.language}</span>}
                    {preview?.imageWidth && preview?.imageHeight && (
                      <span className="vfiles-meta-pill">
                        {preview.imageWidth}×{preview.imageHeight}
                      </span>
                    )}
                    {preview?.lineCount != null && (
                      <span className="vfiles-meta-pill">
                        {preview.lineCount} {isTr ? "satır" : "lines"}
                      </span>
                    )}
                    {!selected.isDir && (
                      <span className="vfiles-meta-pill">{formatSize(selected.sizeBytes)}</span>
                    )}
                    {selected.isDir && preview?.dirSubdirs != null && (
                      <span className="vfiles-meta-pill">
                        {preview.dirSubdirs} {isTr ? "klasör" : "dirs"} · {preview.dirFiles ?? 0}{" "}
                        {isTr ? "dosya" : "files"}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {previewLoading && (
                <div style={{ fontSize: 11, color: "var(--q-text-dim)" }}>
                  {isTr ? "Önizleme yükleniyor..." : "Loading preview..."}
                </div>
              )}

              {!previewLoading && preview?.kind === "image" && preview.imageDataUrl && (
                <div
                  className="vfiles-preview-img-wrap"
                  onClick={() => setLightboxOpen(true)}
                  title={isTr ? "Büyütmek için tıkla (Space)" : "Click to zoom (Space)"}
                >
                  <img
                    src={preview.imageDataUrl}
                    alt={selected.name}
                    className="vfiles-preview-img"
                  />
                </div>
              )}

              {!previewLoading && preview?.kind === "text" && codeLines.length > 0 && (
                <div className="vfiles-code-box">
                  {codeLines.map((line, i) => (
                    <div key={i} className="vfiles-code-line">
                      <span className="vfiles-code-ln">{i + 1}</span>
                      <span className="vfiles-code-text">{renderHighlightedLine(line, i)}</span>
                    </div>
                  ))}
                  {preview.truncated && (
                    <div style={{ padding: "6px 10px", color: "var(--q-text-dim)", fontSize: 10 }}>
                      … ({isTr ? "İlk 36 KB gösteriliyor" : "Showing first 36 KB"})
                    </div>
                  )}
                </div>
              )}

              {!previewLoading && preview?.kind === "dir" && (preview.dirSample?.length ?? 0) > 0 && (
                <div className="vfiles-dir-peek">
                  {preview.dirSample!.map((item) => (
                    <div
                      key={item}
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item}
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: "auto" }}>
                <button
                  type="button"
                  className="vos-icon-btn is-primary"
                  onClick={() => handleOpenEntry(selected)}
                >
                  <ExternalLink size={11} />
                  <span>
                    {selected.isDir ? (isTr ? "Gir" : "Open Dir") : isTr ? "Aç" : "Open"}
                  </span>
                </button>
                <button
                  type="button"
                  className="vos-icon-btn"
                  onClick={() => handleCopyText(selected.path)}
                  title={isTr ? "Yolu Kopyala" : "Copy Path"}
                >
                  <Copy size={11} />
                  <span>{isTr ? "Yol" : "Path"}</span>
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

      {lightboxOpen && preview?.kind === "image" && preview.imageDataUrl && (
        <div className="vfiles-lightbox" onClick={() => setLightboxOpen(false)}>
          <img
            src={preview.imageDataUrl}
            alt={selected?.name ?? ""}
            onClick={(e) => e.stopPropagation()}
          />
          <div
            style={{ display: "inline-flex", alignItems: "center", gap: 10 }}
            onClick={(e) => e.stopPropagation()}
          >
            <span className="vfiles-meta-pill">
              {selected?.name}
              {preview.imageWidth && preview.imageHeight
                ? ` · ${preview.imageWidth}×${preview.imageHeight}`
                : ""}
            </span>
            <button
              type="button"
              className="vos-icon-btn"
              onClick={() => setLightboxOpen(false)}
            >
              <X size={12} />
              <span>Esc</span>
            </button>
          </div>
        </div>
      )}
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
