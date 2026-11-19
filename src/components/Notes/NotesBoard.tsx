import React, { useMemo, useState } from "react";
import { Check, Pin, Plus, Trash2 } from "lucide-react";
import type { QuickNote } from "../../types/dock";

type NoteFilter = "open" | "notes" | "done";

interface NotesBoardProps {
  notes: QuickNote[];
  layoutId?: string;
  layoutName?: string;
  noteIds?: string[];
  onAdd: (text: string, body: string, kind: "todo" | "note") => void;
  onToggle: (id: string) => void;
  onUpdate: (id: string, patch: Partial<QuickNote>) => void;
  onDelete: (id: string) => void;
  onClearDone: () => void;
}

export const NotesBoard: React.FC<NotesBoardProps> = ({
  notes,
  layoutId = "",
  layoutName = "",
  noteIds = [],
  onAdd,
  onToggle,
  onUpdate,
  onDelete,
  onClearDone,
}) => {
  const [filter, setFilter] = useState<NoteFilter>("open");
  const [scope, setScope] = useState<"desk" | "all">("desk");
  const [kind, setKind] = useState<"todo" | "note">("todo");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const deskNotes = useMemo(() => {
    if (!layoutId || scope === "all") return notes;
    return notes.filter((note) => {
      const owner = note.layoutId ?? "";
      if (owner) return owner === layoutId;
      return noteIds.includes(note.id);
    });
  }, [notes, layoutId, noteIds, scope]);

  const shown = useMemo(() => {
    const list = deskNotes.filter((n) => {
      const noteKind = n.kind ?? "todo";
      if (filter === "done") return n.done;
      if (filter === "notes") return !n.done && noteKind === "note";
      return !n.done && noteKind !== "note";
    });
    return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [deskNotes, filter]);

  const openCount = deskNotes.filter((n) => !n.done && (n.kind ?? "todo") !== "note").length;
  const noteCount = deskNotes.filter((n) => !n.done && n.kind === "note").length;
  const doneCount = deskNotes.filter((n) => n.done).length;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAdd(title, body, kind);
    setTitle("");
    setBody("");
  };

  return (
    <div className="notes-board">
      {layoutId && (
        <div className="agent-filter-row">
          <button
            type="button"
            className={`agent-filter-chip ${scope === "desk" ? "is-selected" : ""}`}
            title={layoutName || "Bu düzen"}
            onClick={() => setScope("desk")}
          >
            {(layoutName || "Bu düzen").slice(0, 18)}
          </button>
          <button
            type="button"
            className={`agent-filter-chip ${scope === "all" ? "is-selected" : ""}`}
            onClick={() => setScope("all")}
          >
            Tümü
          </button>
        </div>
      )}
      <div className="agent-filter-row">
        {(
          [
            ["open", `To-do ${openCount}`],
            ["notes", `Notes ${noteCount}`],
            ["done", `Done ${doneCount}`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`agent-filter-chip ${filter === id ? "is-selected" : ""}`}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <form className="notes-composer" onSubmit={submit}>
        <div className="agent-filter-row">
          <button
            type="button"
            className={`agent-filter-chip ${kind === "todo" ? "is-selected" : ""}`}
            onClick={() => setKind("todo")}
          >
            To-do
          </button>
          <button
            type="button"
            className={`agent-filter-chip ${kind === "note" ? "is-selected" : ""}`}
            onClick={() => setKind("note")}
          >
            Note
          </button>
        </div>
        <input
          className="notes-input"
          value={title}
          placeholder={kind === "todo" ? "What needs doing?" : "Note title"}
          onChange={(e) => setTitle(e.target.value)}
        />
        <textarea
          className="notes-input notes-body"
          value={body}
          placeholder="Detail, optional"
          rows={2}
          onChange={(e) => setBody(e.target.value)}
        />
        <button type="submit" className="notes-add-btn notes-save-btn">
          <Plus size={14} />
          Save
        </button>
      </form>

      <div className="notes-list">
        {shown.length === 0 ? (
          <span className="notes-empty">
            {layoutId && scope === "desk" ? "Bu düzende not yok." : "Nothing in this list."}
          </span>
        ) : (
          shown.map((n) => (
            <article key={n.id} className={`note-card ${n.done ? "is-done" : ""} ${n.pinned ? "is-pinned" : ""}`}>
              {filter !== "notes" && (
                <button
                  type="button"
                  className="note-check-btn"
                  onClick={() => onToggle(n.id)}
                  aria-label="Toggle"
                >
                  {n.done && <Check size={11} />}
                </button>
              )}
              <div className="note-card-main">
                {editingId === n.id ? (
                  <input
                    className="notes-input"
                    value={draft}
                    autoFocus
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => {
                      if (draft.trim()) onUpdate(n.id, { text: draft.trim() });
                      setEditingId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className="note-text note-title-btn"
                    onClick={() => {
                      setEditingId(n.id);
                      setDraft(n.text);
                    }}
                  >
                    {n.text}
                  </button>
                )}
                {n.body ? <p className="note-detail">{n.body}</p> : null}
              </div>
              <button
                type="button"
                className={`note-del-btn ${n.pinned ? "is-pinned" : ""}`}
                onClick={() => onUpdate(n.id, { pinned: !n.pinned })}
                aria-label="Pin"
              >
                <Pin size={12} />
              </button>
              {layoutId && (n.layoutId ?? "") !== layoutId && (
                <button
                  type="button"
                  className="note-del-btn"
                  onClick={() => onUpdate(n.id, { layoutId })}
                  aria-label="Bu düzene al"
                  title="Bu düzene al"
                >
                  Al
                </button>
              )}
              <button
                type="button"
                className="note-del-btn"
                onClick={() => onDelete(n.id)}
                aria-label="Delete"
              >
                <Trash2 size={12} />
              </button>
            </article>
          ))
        )}
      </div>
      {doneCount > 0 && filter === "done" && (
        <button
          type="button"
          className="pomodoro-sec-btn"
          onClick={onClearDone}
        >
          Clear done
        </button>
      )}
    </div>
  );
};
