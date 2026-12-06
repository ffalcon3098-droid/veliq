import React, { useEffect, useMemo, useState } from "react";
import {
  AlignLeft,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useI18n } from "../../i18n/useI18n";
import type { QuickNote } from "../../types/dock";
import "./notes-board.css";

type NoteFilter = "open" | "notes" | "all" | "done";

const NOTES_UI_KEY = "veliq.notes.ui.v1";

interface NotesUiDraft {
  filter: NoteFilter;
  kind: "todo" | "note";
  title: string;
  body: string;
  query: string;
}

function loadNotesUi(): NotesUiDraft {
  try {
    const raw = window.localStorage.getItem(NOTES_UI_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<NotesUiDraft>;
      return {
        filter:
          p.filter === "notes" || p.filter === "all" || p.filter === "done"
            ? p.filter
            : "open",
        kind: p.kind === "note" ? "note" : "todo",
        title: typeof p.title === "string" ? p.title : "",
        body: typeof p.body === "string" ? p.body : "",
        query: typeof p.query === "string" ? p.query : "",
      };
    }
  } catch {
    // ignore
  }
  return { filter: "open", kind: "todo", title: "", body: "", query: "" };
}

interface NotesBoardProps {
  notes: QuickNote[];
  expanded?: boolean;
  layoutId?: string;
  layoutName?: string;
  noteIds?: string[];
  onAdd: (text: string, body: string, kind: "todo" | "note") => void;
  onToggle: (id: string) => void;
  onUpdate: (id: string, patch: Partial<QuickNote>) => void;
  onDelete: (id: string) => void;
  onClearDone: () => void;
  onStartFocus?: (taskTitle: string) => void;
}

export const NotesBoard: React.FC<NotesBoardProps> = React.memo(
  ({
    notes,
    expanded = false,
    layoutId = "",
    layoutName = "",
    noteIds = [],
    onAdd,
    onToggle,
    onUpdate,
    onDelete,
    onClearDone,
    onStartFocus,
  }) => {
    const { locale } = useI18n();
    const isTr = locale.startsWith("tr");
    const initial = useMemo(() => loadNotesUi(), []);
    const [filter, setFilter] = useState<NoteFilter>(initial.filter);
    const [scope, setScope] = useState<"desk" | "all">("all");
    const [kind, setKind] = useState<"todo" | "note">(initial.kind);
    const [title, setTitle] = useState(initial.title);
    const [body, setBody] = useState(initial.body);
    const [showBodyInput, setShowBodyInput] = useState(Boolean(initial.body));
    const [query, setQuery] = useState(initial.query);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [draftTitle, setDraftTitle] = useState("");
    const [draftBody, setDraftBody] = useState("");
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [aiSummary, setAiSummary] = useState("");
    const [aiBusy, setAiBusy] = useState(false);

    useEffect(() => {
      try {
        window.localStorage.setItem(
          NOTES_UI_KEY,
          JSON.stringify({ filter, kind, title, body, query })
        );
      } catch {
        // ignore
      }
    }, [filter, kind, title, body, query]);

    const deskNotes = useMemo(() => {
      if (!layoutId || scope === "all") return notes;
      return notes.filter((note) => {
        const owner = note.layoutId ?? "";
        if (owner) return owner === layoutId;
        return noteIds.includes(note.id);
      });
    }, [notes, layoutId, noteIds, scope]);

    const counts = useMemo(() => {
      let open = 0;
      let noteCount = 0;
      let done = 0;
      let totalTodos = 0;
      for (const n of deskNotes) {
        const nk = n.kind ?? "todo";
        if (nk !== "note") totalTodos++;
        if (n.done) {
          done++;
        } else if (nk === "note") {
          noteCount++;
        } else {
          open++;
        }
      }
      const doneTodos = Math.max(0, totalTodos - open);
      return {
        open,
        noteCount,
        done,
        all: deskNotes.length,
        totalTodos,
        doneTodos,
      };
    }, [deskNotes]);

    const shown = useMemo(() => {
      const q = query.trim().toLowerCase();
      const list = deskNotes.filter((n) => {
        const noteKind = n.kind ?? "todo";
        if (filter === "done" && !n.done) return false;
        if (filter === "notes" && (n.done || noteKind !== "note")) return false;
        if (filter === "open" && (n.done || noteKind === "note")) return false;
        if (q) {
          const hay = `${n.text} ${n.body ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      return [...list].sort((a, b) => {
        if (a.done !== b.done) return Number(a.done) - Number(b.done);
        return Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      });
    }, [deskNotes, filter, query]);

    const progressPct =
      counts.totalTodos > 0
        ? Math.round((counts.doneTodos / counts.totalTodos) * 100)
        : 0;

    const submit = (e: React.FormEvent) => {
      e.preventDefault();
      if (!title.trim()) return;
      onAdd(title.trim(), body.trim(), kind);
      setTitle("");
      setBody("");
      setShowBodyInput(false);
    };

    const handleAiSummarize = async () => {
      const openItems = deskNotes
        .filter((n) => !n.done)
        .slice(0, 14)
        .map(
          (n) =>
            `- [${n.kind === "note" ? "Note" : "Task"}] ${n.text}${
              n.body ? ` (${n.body})` : ""
            }`
        )
        .join("\n");
      if (!openItems) {
        setAiSummary(
          isTr
            ? "Önceliklendirilecek açık görev veya not yok."
            : "No open tasks or notes to prioritize."
        );
        return;
      }
      setAiBusy(true);
      try {
        const res = await dockBridge.localAiQuickAssist(
          "Prioritize these tasks & notes into top 3 immediate focus actions.",
          "summarize",
          openItems,
          []
        );
        setAiSummary(res.answer);
      } catch (err) {
        setAiSummary(`Error: ${String(err)}`);
      } finally {
        setAiBusy(false);
      }
    };

    const startEdit = (n: QuickNote) => {
      setEditingId(n.id);
      setDraftTitle(n.text);
      setDraftBody(n.body ?? "");
    };

    const commitEdit = (id: string) => {
      if (draftTitle.trim()) {
        onUpdate(id, { text: draftTitle.trim(), body: draftBody.trim() });
      }
      setEditingId(null);
    };

    const copyItem = (n: QuickNote) => {
      const content = n.body ? `${n.text}\n${n.body}` : n.text;
      void navigator.clipboard?.writeText(content);
      setCopiedId(n.id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === n.id ? null : cur));
      }, 1400);
    };

    return (
      <div className={`nb-shell ${expanded ? "is-expanded" : ""}`}>
        {/* Progress Header */}
        <div className="nb-progress-card">
          <div className="nb-progress-head">
            <div className="nb-progress-title">
              <span className="nb-progress-dot" />
              <span>
                {isTr ? "Görev İlerlemesi" : "Tasks Progress"}
              </span>
              <strong className="nb-progress-ratio">
                {counts.doneTodos}/{counts.totalTodos}
              </strong>
            </div>
            <div className="nb-progress-actions">
              {layoutId && (
                <button
                  type="button"
                  className={`nb-mini-chip ${scope === "desk" ? "is-on" : ""}`}
                  onClick={() => setScope(scope === "desk" ? "all" : "desk")}
                >
                  {scope === "desk"
                    ? (layoutName || "Layout").slice(0, 12)
                    : isTr
                    ? "Tümü"
                    : "All"}
                </button>
              )}
              <button
                type="button"
                className="nb-mini-chip is-ai"
                disabled={aiBusy}
                onClick={() => void handleAiSummarize()}
                title="AI Focus Summary"
              >
                <Sparkles size={11} />
                <span>{aiBusy ? "..." : "AI"}</span>
              </button>
              <span className="nb-pct-pill">{progressPct}%</span>
            </div>
          </div>
          <div className="nb-progress-track" aria-hidden="true">
            <span
              className="nb-progress-bar"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* AI Summary Box */}
        {aiSummary && (
          <div className="nb-ai-card">
            <div className="nb-ai-head">
              <span>
                <Sparkles size={11} /> AI Focus
              </span>
              <button
                type="button"
                className="nb-icon-xs"
                onClick={() => setAiSummary("")}
                aria-label="Dismiss"
              >
                <X size={11} />
              </button>
            </div>
            <p className="nb-ai-text">{aiSummary}</p>
          </div>
        )}

        {/* Quick Composer */}
        <form className="nb-composer" onSubmit={submit}>
          <div className="nb-composer-top">
            <div className="nb-kind-switch" role="group" aria-label="Item type">
              <button
                type="button"
                className={`nb-kind-btn ${kind === "todo" ? "is-todo-on" : ""}`}
                onClick={() => setKind("todo")}
              >
                <CheckCircle2 size={11} />
                <span>{isTr ? "Görev" : "To-Do"}</span>
              </button>
              <button
                type="button"
                className={`nb-kind-btn ${kind === "note" ? "is-note-on" : ""}`}
                onClick={() => setKind("note")}
              >
                <FileText size={11} />
                <span>{isTr ? "Not" : "Note"}</span>
              </button>
            </div>
            <button
              type="button"
              className={`nb-icon-xs ${showBodyInput ? "is-lit" : ""}`}
              onClick={() => setShowBodyInput((v) => !v)}
              title={isTr ? "Detay ekle" : "Add details"}
            >
              <AlignLeft size={12} />
            </button>
          </div>

          <div className="nb-input-row">
            <input
              type="text"
              className="nb-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                kind === "todo"
                  ? isTr
                    ? "Yeni görev ekle..."
                    : "Add a new task..."
                  : isTr
                  ? "Yeni not başlığı..."
                  : "Add a quick note..."
              }
            />
            <button
              type="submit"
              className={`nb-submit-btn ${
                kind === "note" ? "is-note" : "is-todo"
              }`}
              disabled={!title.trim()}
              aria-label="Add"
            >
              <Plus size={14} />
            </button>
          </div>

          {showBodyInput && (
            <textarea
              className="nb-textarea"
              rows={2}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={
                isTr ? "Açıklama veya detay (opsiyonel)..." : "Details (optional)..."
              }
            />
          )}
        </form>

        {/* Segmented Filter Tabs */}
        <div className="nb-tabs" role="tablist">
          {(
            [
              {
                id: "open",
                label: isTr ? "Yapılacak" : "To-Dos",
                count: counts.open,
              },
              {
                id: "notes",
                label: isTr ? "Notlar" : "Notes",
                count: counts.noteCount,
              },
              {
                id: "all",
                label: isTr ? "Tümü" : "All",
                count: counts.all,
              },
              {
                id: "done",
                label: isTr ? "Biten" : "Done",
                count: counts.done,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              className={`nb-tab ${filter === tab.id ? "is-active" : ""}`}
              onClick={() => setFilter(tab.id)}
            >
              <span>{tab.label}</span>
              <em className="nb-tab-count">{tab.count}</em>
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="nb-search">
          <Search size={12} className="nb-search-ico" />
          <input
            type="text"
            className="nb-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isTr ? "Görev veya not ara..." : "Search tasks & notes..."}
          />
          {query && (
            <button
              type="button"
              className="nb-icon-xs"
              onClick={() => setQuery("")}
              aria-label="Clear"
            >
              <X size={11} />
            </button>
          )}
        </div>

        {/* Cards List */}
        <div className="nb-list">
          {shown.length === 0 ? (
            <div className="nb-empty">
              {filter === "notes" ? (
                <FileText size={20} className="nb-empty-ico" />
              ) : (
                <CheckCircle2 size={20} className="nb-empty-ico" />
              )}
              <span>
                {query
                  ? isTr
                    ? "Eşleşen kayıt bulunamadı."
                    : "No matching items."
                  : filter === "done"
                  ? isTr
                    ? "Henüz tamamlanan görev yok."
                    : "No completed tasks yet."
                  : isTr
                  ? "Her şey tertemiz — yukarıdan yeni kayıt ekle."
                  : "All clear — add a task or note above."}
              </span>
            </div>
          ) : (
            shown.map((n) => {
              const isNote = n.kind === "note";
              const isEditing = editingId === n.id;

              if (isEditing) {
                return (
                  <div key={n.id} className="nb-card is-editing">
                    <input
                      type="text"
                      className="nb-edit-input"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitEdit(n.id);
                        if (e.key === "Escape") setEditingId(null);
                      }}
                      autoFocus
                    />
                    <textarea
                      className="nb-textarea"
                      rows={2}
                      value={draftBody}
                      onChange={(e) => setDraftBody(e.target.value)}
                      placeholder={isTr ? "Detay..." : "Details..."}
                    />
                    <div className="nb-edit-actions">
                      <button
                        type="button"
                        className="nb-mini-chip"
                        onClick={() => setEditingId(null)}
                      >
                        {isTr ? "İptal" : "Cancel"}
                      </button>
                      <button
                        type="button"
                        className="nb-mini-chip is-save"
                        onClick={() => commitEdit(n.id)}
                      >
                        <Check size={11} /> {isTr ? "Kaydet" : "Save"}
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={n.id}
                  className={`nb-card ${isNote ? "is-note-card" : "is-todo-card"}${
                    n.done ? " is-done" : ""
                  }${n.pinned ? " is-pinned" : ""}`}
                >
                  {!isNote ? (
                    <button
                      type="button"
                      className={`nb-check ${n.done ? "is-checked" : ""}`}
                      onClick={() => onToggle(n.id)}
                      aria-label={n.done ? "Mark incomplete" : "Mark complete"}
                    >
                      {n.done && <Check size={11} strokeWidth={3} />}
                    </button>
                  ) : (
                    <span className="nb-note-badge-ico">
                      <FileText size={13} />
                    </span>
                  )}

                  <div
                    className="nb-card-body"
                    onDoubleClick={() => startEdit(n)}
                    title={isTr ? "Düzenlemek için çift tıkla" : "Double-click to edit"}
                  >
                    <div className="nb-card-title">{n.text}</div>
                    {n.body && <div className="nb-card-sub">{n.body}</div>}
                  </div>

                  <div className="nb-card-actions">
                    {!isNote && !n.done && onStartFocus && (
                      <button
                        type="button"
                        className="nb-act-btn"
                        onClick={() => onStartFocus(n.text)}
                        title={isTr ? "Bu görevle Deep Vibe başlat" : "Focus on this task in Deep Vibe"}
                      >
                        <Sparkles size={11} />
                      </button>
                    )}
                    <button
                      type="button"
                      className={`nb-act-btn ${n.pinned ? "is-pinned-btn" : ""}`}
                      onClick={() => onUpdate(n.id, { pinned: !n.pinned })}
                      title={n.pinned ? "Unpin" : "Pin"}
                    >
                      <Pin size={11} />
                    </button>
                    <button
                      type="button"
                      className="nb-act-btn"
                      onClick={() => copyItem(n)}
                      title="Copy"
                    >
                      {copiedId === n.id ? (
                        <Check size={11} className="nb-emerald" />
                      ) : (
                        <Copy size={11} />
                      )}
                    </button>
                    <button
                      type="button"
                      className="nb-act-btn is-del"
                      onClick={() => onDelete(n.id)}
                      title="Delete"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Clear Done */}
        {counts.done > 0 && (
          <div className="nb-footer">
            <button
              type="button"
              className="nb-clear-btn"
              onClick={onClearDone}
            >
              <Trash2 size={11} />
              <span>
                {isTr
                  ? `Tamamlananları temizle (${counts.done})`
                  : `Clear completed (${counts.done})`}
              </span>
            </button>
          </div>
        )}
      </div>
    );
  }
);
