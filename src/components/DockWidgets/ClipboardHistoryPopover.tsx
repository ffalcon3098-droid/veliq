import React, { useEffect, useMemo, useState } from "react";
import {
  AlignLeft,
  Check,
  ClipboardList,
  Code2,
  Link2,
  Pause,
  Pin,
  Play,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useI18n } from "../../i18n/useI18n";
import type { ClipboardEntry, ClipboardSnapshot } from "../../types/dock";

function formatAge(ms: number, isTr: boolean): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return isTr ? "şimdi" : "now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return isTr ? `${mins}dk` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return isTr ? `${hrs}s` : `${hrs}h`;
  return isTr ? `${Math.floor(hrs / 24)}g` : `${Math.floor(hrs / 24)}d`;
}

function EntryKindBadge({ entry }: { entry: ClipboardEntry }) {
  if (entry.kind === "color") {
    return (
      <span
        className="cb-color-dot"
        style={{ backgroundColor: entry.text.trim() }}
        aria-hidden="true"
      />
    );
  }
  if (entry.kind === "url") return <Link2 size={12} />;
  if (entry.kind === "code") return <Code2 size={12} />;
  return <AlignLeft size={12} />;
}

export const ClipboardHistoryPopover: React.FC<{ onClose: () => void }> = ({
  onClose,
}) => {
  const { lang } = useI18n();
  const isTr = lang === "tr";
  const [snap, setSnap] = useState<ClipboardSnapshot>({ items: [], paused: false });
  const [query, setQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    dockBridge
      .getClipboardHistory()
      .then((res) => {
        if (alive) setSnap(res);
      })
      .catch(() => {});
    let unlisten: (() => void) | null = null;
    dockBridge
      .onClipboardUpdated((res) => {
        if (alive) setSnap(res);
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return snap.items;
    return snap.items.filter(
      (item) =>
        item.text.toLowerCase().includes(q) ||
        item.kind.toLowerCase().includes(q)
    );
  }, [snap.items, query]);

  const handleCopy = async (id: string) => {
    try {
      const next = await dockBridge.copyClipboardItem(id);
      setSnap(next);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 900);
    } catch {
      // ignore
    }
  };

  return (
    <div className="cb-shell">
      <div className="cb-head">
        <span className="cb-title">
          <ClipboardList size={14} />
          <span>{isTr ? "Pano Geçmişi" : "Clipboard History"}</span>
          <em className="cb-ram-tag">RAM</em>
        </span>
        <div className="sm-head-actions">
          <button
            type="button"
            className={`dl-icon-btn ${snap.paused ? "is-warn-btn" : ""}`}
            onClick={() => {
              void dockBridge.setClipboardPaused(!snap.paused).then(setSnap);
            }}
            title={
              snap.paused
                ? isTr
                  ? "Kaydı Devam Ettir"
                  : "Resume Capture"
                : isTr
                  ? "Kaydı Duraklat (Gizlilik)"
                  : "Pause Capture (Privacy)"
            }
          >
            {snap.paused ? <Play size={11} /> : <Pause size={11} />}
          </button>
          <button
            type="button"
            className="dl-icon-btn"
            onClick={() => {
              void dockBridge.clearClipboardHistory(false).then(setSnap);
            }}
            title={isTr ? "Sabitlenmemişleri Temizle" : "Clear Unpinned"}
          >
            <Trash2 size={11} />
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

      <div className="qf-search">
        <Search size={11} />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={
            snap.paused
              ? isTr
                ? "Kayıt duraklatıldı · geçmişte ara..."
                : "Capture paused · search history..."
              : isTr
                ? "Kopyalanan metin, URL veya kod ara..."
                : "Search copied text, URLs or code..."
          }
          aria-label="Search clipboard history"
        />
        {query && (
          <button
            type="button"
            className="sm-proc-clear"
            onClick={() => setQuery("")}
            aria-label="Clear search"
          >
            <X size={10} />
          </button>
        )}
      </div>

      <div className="cb-list">
        {filtered.length === 0 ? (
          <div className="dl-stack-empty">
            {query
              ? isTr
                ? "Eşleşen pano öğesi yok."
                : "No matching clipboard entries."
              : isTr
                ? "Henüz metin kopyalanmadı. Yalnızca RAM'de tutulur."
                : "Nothing copied yet. Stored in RAM only."}
          </div>
        ) : (
          filtered.map((entry) => {
            const isCopied = copiedId === entry.id;
            return (
              <div
                key={entry.id}
                className={`cb-row ${entry.pinned ? "is-pinned" : ""} ${
                  isCopied ? "is-copied" : ""
                }`}
              >
                <button
                  type="button"
                  className="cb-row-main"
                  onClick={() => void handleCopy(entry.id)}
                  title={entry.text.slice(0, 400)}
                >
                  <span className="cb-kind-ico">
                    {isCopied ? <Check size={12} /> : <EntryKindBadge entry={entry} />}
                  </span>
                  <span className="cb-copy">
                    <strong>{entry.preview || entry.text}</strong>
                    <small>
                      {isCopied
                        ? isTr
                          ? "Panoya kopyalandı"
                          : "Copied to clipboard"
                        : `${formatAge(entry.capturedAtMs, isTr)} · ${entry.charCount} ch${
                            entry.lineCount > 1 ? ` · ${entry.lineCount}L` : ""
                          }`}
                    </small>
                  </span>
                </button>
                <div className="cb-row-actions">
                  <button
                    type="button"
                    className={`cb-act-btn ${entry.pinned ? "is-active" : ""}`}
                    onClick={() => {
                      void dockBridge.togglePinClipboardItem(entry.id).then(setSnap);
                    }}
                    title={entry.pinned ? (isTr ? "Sabitlemeyi Kaldır" : "Unpin") : isTr ? "Sabitle" : "Pin"}
                    aria-label="Pin item"
                  >
                    <Pin size={11} />
                  </button>
                  <button
                    type="button"
                    className="cb-act-btn is-del"
                    onClick={() => {
                      void dockBridge.deleteClipboardItem(entry.id).then(setSnap);
                    }}
                    title={isTr ? "Sil" : "Delete"}
                    aria-label="Delete item"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
