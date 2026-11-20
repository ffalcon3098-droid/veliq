import React, { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

interface SavedWindow {
  title: string;
  appName?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  visualX?: number;
  visualY?: number;
  visualWidth?: number;
  visualHeight?: number;
  minimized?: boolean;
}

interface LayoutPin {
  kind: string;
  path: string;
  label: string;
}

interface WorkLayout {
  id: string;
  name: string;
  color: string;
  focusLabel: string;
  focusTitle?: string;
  noteIds?: string[];
  windows?: SavedWindow[];
  pins?: LayoutPin[];
}

interface WindowPreview {
  appName: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  minimized: boolean;
  focused: boolean;
  image: string;
}

interface DeskFace {
  key: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  minimized: boolean;
  focused: boolean;
  image: string;
}

const RESUME_ID = "resume";

interface WorkLayoutFile {
  activeId: string;
  layouts: WorkLayout[];
}

interface LayoutApplyReport {
  file: WorkLayoutFile;
  placed: number;
  missing: number;
  launched: number;
  opened: number;
  focusLabel: string;
}

type Editor =
  | { mode: "save"; value: string }
  | { mode: "rename"; id: string; value: string }
  | null;

type Confirm =
  | { kind: "update" | "delete" | "apply"; id: string; name: string }
  | null;

function detail(layout: WorkLayout): string {
  const windows = layout.windows?.length ?? 0;
  const pins = layout.pins?.length ?? 0;
  const notes = layout.noteIds?.length ?? 0;
  const place = layout.focusLabel || layout.focusTitle;
  const focus = place ? ` · kaldığın yer ${place}` : "";
  return `${windows} pencere · ${pins} kayıt · ${notes} not${focus}`;
}

function windowLines(layout: WorkLayout): { key: string; text: string; focused: boolean }[] {
  const focusTitle = (layout.focusTitle || "").trim();
  const focusLabel = layout.focusLabel || "";
  return (layout.windows ?? []).map((window, index) => {
    const app = window.appName || window.title || "Pencere";
    const title = (window.title || "").trim();
    const extra = title && title !== app ? title : "";
    const short = extra.length > 42 ? `${extra.slice(0, 42)}…` : extra;
    const focused = focusTitle
      ? title.toLowerCase() === focusTitle.toLowerCase()
      : Boolean(focusLabel) && app === focusLabel;
    return { key: String(index), text: short ? `${app} · ${short}` : app, focused };
  });
}

function savedBox(window: SavedWindow): { x: number; y: number; width: number; height: number } {
  if (!window.minimized && (window.visualWidth ?? 0) > 40 && (window.visualHeight ?? 0) > 30) {
    return {
      x: window.visualX ?? 0,
      y: window.visualY ?? 0,
      width: window.visualWidth ?? 0,
      height: window.visualHeight ?? 0,
    };
  }
  return {
    x: window.x ?? 0,
    y: window.y ?? 0,
    width: window.width ?? 0,
    height: window.height ?? 0,
  };
}

interface PlacedWindow {
  key: string;
  name: string;
  left: number;
  top: number;
  width: number;
  height: number;
  focused: boolean;
  image: string;
}

interface DeskModel {
  screens: { key: string; windows: PlacedWindow[] }[];
  minimized: DeskFace[];
}

function clusterByMonitor(open: DeskFace[]): DeskFace[][] {
  const sorted = [...open].sort((a, b) => a.x - b.x || a.y - b.y);
  const groups: DeskFace[][] = [];
  for (const face of sorted) {
    const group = groups[groups.length - 1];
    if (!group) {
      groups.push([face]);
      continue;
    }
    const groupRight = Math.max(...group.map((item) => item.x + item.width));
    const left = Math.min(...group.map((item) => item.x), face.x);
    const right = Math.max(groupRight, face.x + face.width);
    const widest = Math.max(...group.map((item) => item.width), face.width);
    const overlaps = face.x < groupRight - 8;
    const beside = face.x - groupRight < 80;
    const fits = right - left <= Math.max(widest * 1.35, 1760);
    if ((overlaps || beside) && fits) group.push(face);
    else groups.push([face]);
  }
  return groups;
}

function layoutGroup(group: DeskFace[]): PlacedWindow[] {
  const minX = Math.min(...group.map((face) => face.x));
  const minY = Math.min(...group.map((face) => face.y));
  const spanW = Math.max(1, Math.max(...group.map((face) => face.x + face.width)) - minX);
  const spanH = Math.max(1, Math.max(...group.map((face) => face.y + face.height)) - minY);
  return group.map((face) => ({
    key: face.key,
    name: face.name,
    left: ((face.x - minX) / spanW) * 100,
    top: ((face.y - minY) / spanH) * 100,
    width: (face.width / spanW) * 100,
    height: (face.height / spanH) * 100,
    focused: face.focused,
    image: face.image,
  }));
}

function coveredShare(under: PlacedWindow, over: PlacedWindow): number {
  const x1 = Math.max(under.left, over.left);
  const y1 = Math.max(under.top, over.top);
  const x2 = Math.min(under.left + under.width, over.left + over.width);
  const y2 = Math.min(under.top + under.height, over.top + over.height);
  if (x2 <= x1 || y2 <= y1) return 0;
  return ((x2 - x1) * (y2 - y1)) / Math.max(1, under.width * under.height);
}

function revealOverlaps(windows: PlacedWindow[]): PlacedWindow[] {
  const placed = windows.map((window) => ({ ...window }));
  for (let front = 1; front < placed.length; front += 1) {
    const hidesAnother = placed.slice(0, front).some((behind) => coveredShare(behind, placed[front]) > 0.5);
    if (!hidesAnother) continue;
    const scale = 0.68;
    const next = placed[front];
    const width = next.width * scale;
    const height = next.height * scale;
    next.left += (next.width - width) / 2;
    next.top += (next.height - height) / 2;
    next.width = width;
    next.height = height;
  }
  return placed;
}

function placeDesk(faces: DeskFace[]): DeskModel {
  const minimized = faces.filter((face) => face.minimized || face.width < 80 || face.height < 60);
  const open = faces.filter((face) => !face.minimized && face.width >= 80 && face.height >= 60);
  if (open.length === 0) return { screens: [], minimized };
  return {
    screens: clusterByMonitor(open).map((group, index) => ({
      key: String(index),
      windows: revealOverlaps(layoutGroup(group)),
    })),
    minimized,
  };
}

function deskFaces(layout: WorkLayout, shots: WindowPreview[] | undefined): DeskFace[] {
  if (shots && shots.length > 0) {
    return shots.map((shot, index) => ({
      key: String(index),
      name: shot.appName || shot.title || "Pencere",
      x: shot.x,
      y: shot.y,
      width: shot.width,
      height: shot.height,
      minimized: shot.minimized,
      focused: shot.focused,
      image: shot.image,
    }));
  }
  const focus = layout.focusLabel || layout.focusTitle || "";
  return (layout.windows ?? []).map((window, index) => ({
    key: String(index),
    name: window.appName || window.title || "Pencere",
    ...savedBox(window),
    minimized: Boolean(window.minimized),
    focused: Boolean(focus) && (window.appName === focus || window.title === focus),
    image: "",
  }));
}

export const LayoutOrbit: React.FC = () => {
  const [file, setFile] = useState<WorkLayoutFile | null>(null);
  const [selectedId, setSelectedId] = useState(RESUME_ID);
  const [entered, setEntered] = useState(false);
  const [closing, setClosing] = useState(false);
  const [origin, setOrigin] = useState("90% 100%");
  const [hint, setHint] = useState("");
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<string, WindowPreview[]>>({});
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<Editor>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [draftPins, setDraftPins] = useState<LayoutPin[]>([]);
  const [siteDraft, setSiteDraft] = useState("");
  const closingRef = useRef(false);
  const editorRef = useRef(editor);
  const confirmRef = useRef(confirm);
  const hoverTicket = useRef(0);
  editorRef.current = editor;
  confirmRef.current = confirm;

  const reload = () => {
    invoke<WorkLayoutFile>("list_work_layouts")
      .then((next) => {
        setFile(next);
        setError("");
      })
      .catch((err) => setError(String(err)));
  };

  const close = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    window.setTimeout(() => {
      invoke("finish_layout_orbit").catch(() => {});
    }, 420);
  };

  useEffect(() => {
    invoke<WorkLayoutFile>("ensure_resume_layout")
      .then((next) => {
        setFile(next);
        setSelectedId(RESUME_ID);
        setError("");
      })
      .catch(() => reload());
    let alive = true;
    invoke<{ x: number; y: number }>("layout_orbit_origin")
      .then((frame) => {
        if (!alive) return;
        if (frame.x !== 0 || frame.y !== 0) setOrigin(`${frame.x}% ${frame.y}%`);
      })
      .catch(() => {});
    const frame = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (alive) setEntered(true);
      });
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (editorRef.current || confirmRef.current) {
        setEditor(null);
        setConfirm(null);
        return;
      }
      close();
    };
    window.addEventListener("keydown", onKey);
    const pending = listen<{ phase: string }>("dock://layout-orbit", (event) => {
      if (event.payload.phase === "hide") close();
      if (event.payload.phase === "show") {
        closingRef.current = false;
        setClosing(false);
        setEntered(false);
        requestAnimationFrame(() => {
          if (alive) setEntered(true);
        });
      }
    });
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
      pending.then((unlisten) => unlisten()).catch(() => {});
    };
  }, []);

  useEffect(() => {
    setPreviews({});
  }, [file]);

  useEffect(() => {
    if (!hoverId) return;
    const ticket = ++hoverTicket.current;
    let alive = true;
    invoke<WindowPreview[]>("layout_window_previews", { id: hoverId })
      .then((rows) => {
        if (!alive || ticket !== hoverTicket.current) return;
        setPreviews((prev) => ({ ...prev, [hoverId]: rows }));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [hoverId, file]);

  const enterLayout = (layout: WorkLayout) => {
    setHint(`${layout.name} · ${detail(layout)}`);
    setHoverId(layout.id);
  };

  const leaveLayout = () => {
    hoverTicket.current += 1;
    setHoverId(null);
    setHint("");
  };

  const active = file?.layouts.find((layout) => layout.id === file.activeId);
  const layouts = file?.layouts ?? [];
  const resume = layouts.find((layout) => layout.id === RESUME_ID);
  const named = layouts.filter((layout) => layout.id !== RESUME_ID);
  const selected = layouts.find((layout) => layout.id === selectedId) ?? resume ?? active;
  const hoverLayout = layouts.find((layout) => layout.id === hoverId) ?? null;
  const radius = 158;
  const desk = hoverLayout ? placeDesk(deskFaces(hoverLayout, previews[hoverLayout.id])) : null;

  const refreshResume = async () => {
    try {
      const next = await invoke<WorkLayoutFile>("stamp_resume_layout");
      setFile(next);
      setSelectedId(RESUME_ID);
      setStatus("Son nokta güncellendi");
      setError("");
    } catch (err) {
      setError(String(err));
    }
  };

  const saveNamed = async () => {
    if (!editor) return;
    try {
      if (editor.mode === "save") {
        setFile(await invoke<WorkLayoutFile>("save_work_layout", {
          name: editor.value,
          pins: draftPins.map(({ kind, path }) => ({ kind, path })),
        }));
        setDraftPins([]);
        setSiteDraft("");
        setStatus("Masa kaydedildi");
      } else {
        setFile(await invoke<WorkLayoutFile>("rename_work_layout", { id: editor.id, name: editor.value }));
        setStatus("Ad güncellendi");
      }
      setEditor(null);
      setError("");
    } catch (err) {
      setError(String(err));
    }
  };

  const apply = async (id: string, force = false) => {
    const layout = layouts.find((item) => item.id === id);
    try {
      if (!force) {
        const dirty = await invoke<boolean>("work_layout_drift").catch(() => false);
        if (dirty) {
          setConfirm({ kind: "apply", id, name: layout?.name || "Düzen" });
          return;
        }
      }
      setStatus("Masa açılıyor…");
      const report = await invoke<LayoutApplyReport>("apply_work_layout", { id });
      setFile(report.file);
      const focus = report.focusLabel ? ` · ${report.focusLabel}` : "";
      const empty = (layout?.windows?.length ?? 0) === 0;
      setStatus(
        empty
          ? "Sabitler uygulandı. Pencere yok — sağ tıkla yaz."
          : `${report.placed} yerine kondu · ${report.launched} program · ${report.opened} dosya · ${report.missing} yok${focus}`
      );
      setError("");
    } catch (err) {
      setError(String(err));
    }
  };

  const rememberPins = (pins: LayoutPin[]) => {
    setDraftPins((current) => {
      const next = [...current];
      for (const pin of pins) {
        if (next.some((item) => item.kind === pin.kind && item.path.toLowerCase() === pin.path.toLowerCase())) continue;
        if (next.length >= 12) break;
        next.push(pin);
      }
      return next;
    });
  };

  const pickPins = async (kind: "file" | "folder" | "exe") => {
    try {
      const paths = await invoke<string[]>("pick_layout_paths", { kind });
      if (paths.length === 0) return;
      if (editor?.mode === "save") {
        rememberPins(paths.map((path) => ({ kind, path, label: path.split(/[/\\]/).pop() || path })));
        return;
      }
      if (!selected) return;
      setFile(await invoke<WorkLayoutFile>("add_layout_pins", { id: selected.id, kind, paths }));
      setError("");
    } catch (err) {
      setError(String(err));
    }
  };

  const addSite = async () => {
    const path = siteDraft.trim();
    if (!path) return;
    try {
      if (editor?.mode === "save") {
        rememberPins([{ kind: "site", path, label: path.replace(/^https?:\/\//i, "") }]);
        setSiteDraft("");
        return;
      }
      if (!selected) return;
      setFile(await invoke<WorkLayoutFile>("add_layout_pins", { id: selected.id, kind: "site", paths: [path] }));
      setSiteDraft("");
      setError("");
    } catch (err) {
      setError(String(err));
    }
  };

  const dropPin = async (index: number) => {
    if (editor?.mode === "save") {
      setDraftPins((pins) => pins.filter((_, item) => item !== index));
      return;
    }
    if (!selected) return;
    try {
      setFile(await invoke<WorkLayoutFile>("remove_layout_pin", { id: selected.id, index }));
      setError("");
    } catch (err) {
      setError(String(err));
    }
  };

  const runConfirm = async () => {
    if (!confirm) return;
    try {
      if (confirm.kind === "update") {
        setFile(await invoke<WorkLayoutFile>("update_work_layout", { id: confirm.id }));
        setStatus("Düzen güncellendi");
      } else if (confirm.kind === "delete") {
        setFile(await invoke<WorkLayoutFile>("delete_work_layout", { id: confirm.id }));
        setStatus("Düzen silindi");
      } else {
        setConfirm(null);
        await apply(confirm.id, true);
        return;
      }
      setConfirm(null);
      setError("");
    } catch (err) {
      setError(String(err));
    }
  };

  const core = (() => {
    if (error) return { kicker: "Hata", title: "Olmadı", detail: error };
    if (editor) {
      return {
        kicker: editor.mode === "save" ? "Yeni düzen" : "Ad",
        title: editor.mode === "save" ? "Bu masayı kaydet" : "Yeniden adlandır",
        detail: "",
      };
    }
    if (confirm) {
      return {
        kicker: confirm.kind === "update" ? "Üstüne yaz" : confirm.kind === "delete" ? "Sil" : "Geç",
        title: confirm.name,
        detail:
          confirm.kind === "update"
            ? "Pencereler ve odak yenilenir. Eklenen dosya ve programlar durur."
            : confirm.kind === "delete"
              ? "Bu düzen silinsin mi?"
              : "Açık masa son kayıttan farklı. Yine de geçilsin mi?",
      };
    }
    if (selected) {
      const windows = selected.windows?.length ?? 0;
      const pins = selected.pins?.length ?? 0;
      const notes = selected.noteIds?.length ?? 0;
      return {
        kicker: selected.id === RESUME_ID ? "Son kayıt" : file?.activeId === selected.id ? "Açık masa" : "Düzen",
        title: selected.name,
        detail: status || `${windows} pencere · ${pins} kayıt · ${notes} not`,
      };
    }
    if (hint) return { kicker: "Düzen", title: hint.split(" · ")[0] || hint, detail: hint.split(" · ").slice(1).join(" · ") };
    if (status) return { kicker: "Masa", title: active?.name || "Düzen", detail: status };
    return { kicker: "Çalışma düzeni", title: active?.name || "Düzenler", detail: active ? detail(active) : "Bir daire seç" };
  })();

  const shownPins = editor?.mode === "save" ? draftPins : !editor && !confirm && selected ? selected.pins ?? [] : [];
  const pinsUi = editor?.mode === "save" || (!editor && !confirm && selected) ? (
    <>
      {shownPins.length > 0 && (
        <ul className="orbit-pins">
          {shownPins.map((pin, index) => (
            <li key={`${pin.kind}-${pin.path}`}>
              <span>{pin.label}</span>
              <button type="button" aria-label="Kaldır" onClick={() => void dropPin(index)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="orbit-pin-actions">
        <button type="button" onClick={() => void pickPins("exe")}>Program</button>
        <button type="button" onClick={() => void pickPins("file")}>Dosya</button>
        <button type="button" onClick={() => void pickPins("folder")}>Klasör</button>
      </div>
      <div className="orbit-site">
        <input
          className="orbit-input"
          placeholder="https://…"
          value={siteDraft}
          onChange={(event) => setSiteDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void addSite();
            }
          }}
        />
        <button type="button" onClick={() => void addSite()}>Site</button>
      </div>
    </>
  ) : null;

  return (
    <div className="orbit-root">
      <button type="button" className="orbit-dismiss" aria-label="Kapat" onClick={close} />
      <div
        className={`orbit-stage ${closing ? "is-close" : entered ? "is-open" : ""} ${desk ? "is-preview" : ""}`}
        style={{ transformOrigin: origin }}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <div className="orbit-disc" />
        <div className="orbit-ring" />
        <div className={`orbit-core ${(!editor && !confirm && selected) || editor?.mode === "save" ? "is-detail" : ""}`}>
          <span className="orbit-kicker">{core.kicker}</span>
          <strong className="orbit-title">{core.title}</strong>
          {editor ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void saveNamed();
              }}
            >
              <input
                className="orbit-input"
                autoFocus
                value={editor.value}
                onChange={(event) => setEditor({ ...editor, value: event.target.value })}
              />
              {pinsUi}
            </form>
          ) : (
            <span className="orbit-detail">{core.detail}</span>
          )}
          {!editor && !confirm && selected && (
            <>
              <span className="orbit-place">
                {selected.focusTitle || selected.focusLabel
                  ? `Kaldığın yer: ${selected.focusTitle || selected.focusLabel}`
                  : "Kaldığın yer henüz yok"}
              </span>
              <ul className="orbit-windows">
                {windowLines(selected).map((line) => (
                  <li key={line.key} className={line.focused ? "is-focus" : ""}>
                    {line.text}
                  </li>
                ))}
                {windowLines(selected).length === 0 && <li>Pencere yok</li>}
              </ul>
              {pinsUi}
            </>
          )}
          {(editor || confirm) && (
            <div className="orbit-actions">
              <button type="button" className="is-yes" onClick={() => void (editor ? saveNamed() : runConfirm())}>
                {confirm?.kind === "delete" ? "Sil" : confirm?.kind === "apply" ? "Geç" : "Kaydet"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditor(null);
                  setConfirm(null);
                }}
              >
                Vazgeç
              </button>
            </div>
          )}
          {!editor && !confirm && selected && (
            <div className="orbit-actions">
              <button type="button" className="is-yes" onClick={() => void apply(selected.id)}>
                {selected.id === RESUME_ID ? "Geri dön" : "Uygula"}
              </button>
              <button
                type="button"
                onClick={() => void (selected.id === RESUME_ID ? refreshResume() : setConfirm({ kind: "update", id: selected.id, name: selected.name }))}
              >
                {selected.id === RESUME_ID ? "Yenile" : "Yaz"}
              </button>
              {selected.id !== RESUME_ID && (
                <button type="button" onClick={() => setEditor({ mode: "rename", id: selected.id, value: selected.name })}>
                  Ad
                </button>
              )}
              {selected.id !== RESUME_ID && (
                <button type="button" onClick={() => setConfirm({ kind: "delete", id: selected.id, name: selected.name })}>
                  Sil
                </button>
              )}
            </div>
          )}
        </div>
        {desk && hoverLayout && (
          <div className="orbit-desk" aria-hidden="true">
            <span className="orbit-desk-name">{hoverLayout.name}</span>
            <div className={`orbit-desk-canvas ${desk.screens.length > 1 ? "is-split" : ""}`}>
              {desk.screens.length === 0 && <span className="orbit-desk-empty">Açık pencere yok</span>}
              {desk.screens.map((screen) => (
                <div className="orbit-screen" key={screen.key}>
                  {screen.windows.map((face) => (
                    <div
                      key={face.key}
                      className={`orbit-win ${face.focused ? "is-focus" : ""}`}
                      style={{
                        left: `${face.left}%`,
                        top: `${face.top}%`,
                        width: `${face.width}%`,
                        height: `${face.height}%`,
                      }}
                    >
                      {face.image ? <img src={face.image} alt="" /> : <span>{face.name}</span>}
                      <b>{face.name}</b>
                    </div>
                  ))}
                </div>
              ))}
            </div>
            {desk.minimized.length > 0 && (
              <div className="orbit-desk-mins">
                {desk.minimized.map((face) => (
                  <span key={face.key}>{face.name}</span>
                ))}
              </div>
            )}
          </div>
        )}
        <button
          type="button"
          className="orbit-node is-save"
          style={{ ["--x" as string]: "0px", ["--y" as string]: `${radius}px`, ["--i" as string]: "0" }}
          title="Bu masayı kaydet"
          onMouseEnter={() => setHint("Yeni düzen · bu masa kaydedilir")}
          onMouseLeave={() => setHint("")}
          onClick={() => {
            const count = named.length + 1;
            setSelectedId("");
            setDraftPins([]);
            setSiteDraft("");
            setEditor({ mode: "save", value: `Masa ${count}` });
          }}
        >
          <span className="orbit-node-mark">+</span>
          <span className="orbit-node-name">Kaydet</span>
        </button>
        {resume && (
          <button
            type="button"
            className={`orbit-node is-resume ${selectedId === resume.id ? "is-active" : ""} ${resume.windows?.length ? "" : "is-empty"}`}
            style={{
              ["--c" as string]: "#fbbf24",
              ["--x" as string]: "0px",
              ["--y" as string]: `${-radius}px`,
              ["--i" as string]: "1",
            }}
            title={`Son nokta · ${detail(resume)}`}
            onMouseEnter={() => enterLayout(resume)}
            onMouseLeave={leaveLayout}
            onClick={() => {
              if (selectedId === resume.id) {
                void apply(resume.id);
                return;
              }
              setSelectedId(resume.id);
              setStatus("");
            }}
          >
            <span className="orbit-node-mark">↩</span>
            <span className="orbit-node-name">Son nokta</span>
            <span className="orbit-node-count">{resume.windows?.length ?? 0}</span>
          </button>
        )}
        {named.map((layout, index) => {
          const count = named.length;
          const start = -Math.PI / 2 + 0.62;
          const sweep = Math.PI * 2 - 1.24;
          const angle = count === 1 ? 0 : start + (sweep * index) / (count - 1);
          const x = Math.cos(angle) * radius;
          const y = Math.sin(angle) * radius;
          return (
            <button
              key={layout.id}
              type="button"
              className={`orbit-node ${selectedId === layout.id ? "is-active" : ""} ${(layout.windows?.length ?? 0) === 0 && (layout.pins?.length ?? 0) === 0 ? "is-empty" : ""}`}
              style={{
                ["--c" as string]: layout.color,
                ["--x" as string]: `${x}px`,
                ["--y" as string]: `${y}px`,
                ["--i" as string]: String(index + 2),
              }}
              title={`${layout.name} · ${detail(layout)}`}
              onMouseEnter={() => enterLayout(layout)}
              onMouseLeave={leaveLayout}
              onDoubleClick={(event) => {
                event.preventDefault();
                setEditor({ mode: "rename", id: layout.id, value: layout.name });
              }}
              onClick={() => {
                if (selectedId === layout.id) {
                  void apply(layout.id);
                  return;
                }
                setSelectedId(layout.id);
                setStatus("");
                setEditor(null);
                setConfirm(null);
              }}
            >
              <span className="orbit-node-mark">{layout.name.slice(0, 1).toUpperCase()}</span>
              <span className="orbit-node-name">{layout.name}</span>
              <span className="orbit-node-count">{layout.windows?.length ?? 0}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
