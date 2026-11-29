import React, { useEffect, useMemo, useState } from "react";
import {
  AlignLeft,
  Check,
  Copy,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import type { QuickNote } from "../../types/dock";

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
}

export const NotesBoard: React.FC<NotesBoardProps> = React.memo(({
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
}) => {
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

  // Persist draft/filter/search so closing and reopening never wipes user work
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
    return { open, noteCount, done, all: deskNotes.length, totalTodos, doneTodos };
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
  };

  const handleAiSummarize = async () => {
    const openItems = deskNotes
      .filter((n) => !n.done)
      .slice(0, 14)
      .map((n) => `- [${n.kind === "note" ? "Note" : "Task"}] ${n.text}${n.body ? ` (${n.body})` : ""}`)
      .join("\n");
    if (!openItems) {
      setAiSummary("No open tasks or notes to prioritize.");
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

  return (
    <div className={`notes-board ${expanded ? "is-expanded" : ""}`}>
      {/* Progress & Scope Header */}
      <div className="notes-progress-strip">
        <div className="notes-progress-top">
          <span className="notes-progress-label">
            Tasks Progress · {counts.doneTodos}/{counts.totalTodos} ({progressPct}%)
          </span>
          <div className="notes-progress-actions">
            {layoutId && (
              <button
                type="button"
                className={`pico-preset-chip ${scope === "desk" ? "is-selected" : ""}`}
                onClick={() => setScope(scope === "desk" ? "all" : "desk")}
                title={scope === "desk" ? `Filtered to ${layoutName || "layout"}` : "Showing all notes"}
              >
                {scope === "desk" ? (layoutName || "Layout").slice(0, 14) : "All"}
              </button>
            )}
            <button
              type="button"
              className="pico-preset-chip"
              disabled={aiBusy}
              onClick={() => void handleAiSummarize()}
              title="Prioritize open items with local PicoCode AI"
            >
              <Sparkles size={10} /> {aiBusy ? "..." : "AI Focus"}
            </button>
          </div>
        </div>
        <div className="notes-progress-track" aria-hidden="true">
          <span style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      {/* Search & Filter Row */}
      <div className="notes-search-wrap">
        <Search size={12} className="notes-search-ico" />
        <input
          type="text"
          className="notes-search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search tasks & notes..."
        />
        {query && (
          <button
            type="button"
            className="notes-search-clear"
            onClick={() => setQuery("")}
            aria-label="Clear search"
          >
            <X size={11} />
          </button>
        )}
      </div>

      <div className="notes-filter-tabs">
        {(
          [
            ["open", "To-Do", counts.open],
            ["notes", "Notes", counts.noteCount],
            ["all", "All", counts.all],
            ["done", "Done", counts.done],
          ] as const
        ).map(([id, label, count]) => (
          <button
            key={id}
            type="button"
            className={`notes-filter-tab ${filter === id ? "is-active" : ""}`}
            onClick={() => setFilter(id)}
          >
            <span>{label}</span>
            <em>{count}</em>
          </button>
        ))}
      </div>

      {/* Quick-Add Composer */}
      <form className="notes-quick-form" onSubmit={submit}>
        <div className="notes-quick-row">
          <button
            type="button"
            className={`notes-kind-toggle ${kind === "note" ? "is-note" : ""}`}
            onClick={() => setKind(kind === "todo" ? "note" : "todo")}
            title="Switch between Task and Note"
          >
            {kind === "todo" ? "Task" : "Note"}
          </button>
          <input
            className="notes-input"
            value={title}
            placeholder={kind === "todo" ? "Add task (Enter)..." : "Add note title (Enter)..."}
            onChange={(e) => setTitle(e.target.value)}
          />
          <button
            type="button"
            className={`settings-icon-btn ${showBodyInput ? "is-active-pin" : ""}`}
            onClick={() => setShowBodyInput((v) => !v)}
            title="Add details"
          >
            <AlignLeft size={12} />
          </button>
          <button type="submit" className="notes-add-btn" title="Save">
            <Plus size={14} />
          </button>
        </div>
        {showBodyInput && (
          <textarea
            className="notes-input notes-body"
            value={body}
            placeholder="Optional details..."
            rows={2}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && e.ctrlKey) {
                e.preventDefault();
                submit(e);
              }
            }}
          />
        )}
      </form>

      {/* Optional AI Summary Card */}
      {aiSummary && (
        <div className="notes-ai-card">
          <div className="agent-session-top">
            <span className="agent-provider-name">
              <Sparkles size={11} className="widget-pico-ico" /> AI Focus Brief
            </span>
            <button
              type="button"
              className="settings-icon-btn"
              onClick={() => setAiSummary("")}
              title="Dismiss"
            >
              <X size={11} />
            </button>
          </div>
          <pre className="notes-ai-pre">{aiSummary}</pre>
        </div>
      )}

      {/* Items List */}
      <div className="notes-list">
        {shown.length === 0 ? (
          <span className="notes-empty">
            {query ? "No matching tasks or notes." : "Nothing here yet."}
          </span>
        ) : (
          shown.map((n) => (
            <article
              key={n.id}
              className={`note-card ${n.done ? "is-done" : ""} ${n.pinned ? "is-pinned" : ""}`}
            >
              {(n.kind ?? "todo") !== "note" && (
                <button
                  type="button"
                  className="note-check-btn"
                  onClick={() => onToggle(n.id)}
                  aria-label="Toggle task"
                >
                  {n.done && <Check size={11} />}
                </button>
              )}
              <div className="note-card-main">
                {editingId === n.id ? (
                  <div className="note-edit-stack">
                    <input
                      className="notes-input"
                      value={draftTitle}
                      autoFocus
                      onChange={(e) => setDraftTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitEdit(n.id);
                        if (e.key === "Escape") setEditingId(null);
                      }}
                    />
                    <textarea
                      className="notes-input notes-body"
                      rows={2}
                      value={draftBody}
                      placeholder="Details..."
                      onChange={(e) => setDraftBody(e.target.value)}
                    />
                    <div className="agent-action-btns">
                      <button
                        type="button"
                        className="settings-btn is-selected"
                        onClick={() => commitEdit(n.id)}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="settings-btn"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="note-text note-title-btn"
                      onClick={() => startEdit(n)}
                      title="Click to edit"
                    >
                      {n.text}
                    </button>
                    {n.body ? <p className="note-detail">{n.body}</p> : null}
                  </>
                )}
              </div>
              <div className="note-card-actions">
                <button
                  type="button"
                  className="note-del-btn"
                  onClick={() => {
                    void navigator.clipboard?.writeText(
                      n.body ? `${n.text}\n${n.body}` : n.text
                    );
                    setCopiedId(n.id);
                    window.setTimeout(() => setCopiedId((c) => (c === n.id ? null : c)), 1200);
                  }}
                  title="Copy"
                >
                  {copiedId === n.id ? <Check size={11} /> : <Copy size={11} />}
                </button>
                <button
                  type="button"
                  className={`note-del-btn ${n.pinned ? "is-pinned" : ""}`}
                  onClick={() => onUpdate(n.id, { pinned: !n.pinned })}
                  title={n.pinned ? "Unpin" : "Pin to top"}
                >
                  <Pin size={11} />
                </button>
                <button
                  type="button"
                  className="note-del-btn"
                  onClick={() => onDelete(n.id)}
                  title="Delete"
                >
                  <Trash2 size={11} />
                </button>
              </div>
            </article>
          ))
        )}
      </div>

      {counts.done > 0 && (filter === "done" || filter === "all") && (
        <button
          type="button"
          className="pomodoro-sec-btn"
          onClick={onClearDone}
        >
          Clear completed ({counts.done})
        </button>
      )}
    </div>
  );
});
