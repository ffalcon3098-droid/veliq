import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Bug,
  Check,
  CheckCircle2,
  ExternalLink,
  FolderGit2,
  GitBranch,
  Grid,
  Mic,
  MicOff,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Smartphone,
  Square,
  Tablet,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import type {
  AgentCenterSnapshot,
  AudioMixerSnapshot,
  AuditLogEntry,
  CompanionDeviceInfo,
  DeviceRole,
  MacroExecResult,
  MacroTileConfig,
  WatchdogSnapshotResult,
  WidgetTelemetrySnapshot,
  WorkspaceKitId,
} from "../types/dock";
import { QaCanvas } from "./qaCanvas";

type CompanionMode = "now" | "do" | "note";

export interface CompanionSnapshotPayload {
  hostName: string;
  version: string;
  activeKit?: WorkspaceKitId | string;
  device: CompanionDeviceInfo;
  agents: AgentCenterSnapshot;
  telemetry: WidgetTelemetrySnapshot;
  macros: MacroTileConfig[];
  recentAudit: AuditLogEntry[];
}

const TOKEN_STORAGE_KEY = "veliq.companion.token";

const AuthQaImage: React.FC<{
  attachmentId: string;
  token: string;
  alt: string;
}> = ({ attachmentId, token, alt }) => {
  const [srcUrl, setSrcUrl] = useState<string>("");

  useEffect(() => {
    let active = true;
    let objUrl = "";
    fetch(`/api/qa/attachments/${encodeURIComponent(attachmentId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.blob() : null))
      .then((blob) => {
        if (!active || !blob) return;
        objUrl = URL.createObjectURL(blob);
        setSrcUrl(objUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [attachmentId, token]);

  if (!srcUrl) return null;
  return (
    <img
      src={srcUrl}
      alt={alt}
      style={{
        width: "100%",
        maxHeight: 180,
        objectFit: "cover",
        borderRadius: 10,
      }}
    />
  );
};

export const CompanionApp: React.FC<{ preview?: boolean; demoSnapshot?: CompanionSnapshotPayload }> = ({ preview = false, demoSnapshot }) => {
  const queryPairCode = useMemo(
    () => new URLSearchParams(window.location.search).get("pair") ?? "",
    []
  );
  const [token, setToken] = useState<string>(
    () => (preview || demoSnapshot) ? "" : localStorage.getItem(TOKEN_STORAGE_KEY) ?? ""
  );
  const [mode, setMode] = useState<CompanionMode>("now");
  const [hostSnapshot, setSnapshot] = useState<CompanionSnapshotPayload | null>(
    null
  );
  const snapshot = demoSnapshot ?? hostSnapshot;
  const [connected, setConnected] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [oledBurnInSafe] = useState(false);
  const [burnInShift, setBurnInShift] = useState({ x: 0, y: 0 });

  // Pairing flow state
  const [pairCode, setPairCode] = useState(queryPairCode);
  const [deviceName, setDeviceName] = useState(() =>
    preview ? "" : window.innerWidth >= 760 ? "Developer Tablet" : "Developer Phone"
  );
  const [deviceType, setDeviceType] = useState<"phone" | "tablet">(() =>
    window.innerWidth >= 760 ? "tablet" : "phone"
  );
  const [requestedRole, setRequestedRole] = useState<DeviceRole>("macro_runner");
  const [pendingReqId, setPendingReqId] = useState<string | null>(null);
  const [pairStatusMsg, setPairStatusMsg] = useState<string | null>(null);

  // Interaction states
  const [selectedWorkspace, setSelectedWorkspace] = useState<string>("");
  const [watchdogSnap, setWatchdogSnap] = useState<WatchdogSnapshotResult | null>(null);
  const [watchdogBusy, setWatchdogBusy] = useState(false);
  const [audioMixer, setAudioMixer] = useState<AudioMixerSnapshot | null>(null);
  const [audioBusy, setAudioBusy] = useState(false);
  const [pitchRemote, setPitchRemote] = useState<{
    active: boolean;
    allowedWindows: Array<{ hwnd: number; appName: string; title: string; isActive: boolean }>;
  } | null>(null);
  const [pitchBusy, setPitchBusy] = useState(false);

  const handleFetchPitchRemote = async () => {
    if (demoSnapshot || !token) return;
    setPitchBusy(true);
    try {
      const res = await fetch("/api/companion/pitch", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setPitchRemote(await res.json());
      }
    } catch {
      // ignore
    } finally {
      setPitchBusy(false);
    }
  };

  const handleFocusPitchWindow = async (hwnd: number) => {
    if (demoSnapshot || !token) return;
    try {
      const res = await fetch("/api/companion/pitch/focus", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ hwnd }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        setBanner(b.error ?? `Pitch focus blocked (${res.status})`);
        return;
      }
      await handleFetchPitchRemote();
    } catch {
      setBanner("Could not switch pitch window.");
    }
  };

  const handleFetchWatchdogSnapshot = async () => {
    if (demoSnapshot || !token) return;
    setWatchdogBusy(true);
    try {
      const res = await fetch("/api/companion/window-snapshot", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setBanner(body.error ?? `Watchdog snapshot unavailable (${res.status})`);
        return;
      }
      const data = (await res.json()) as WatchdogSnapshotResult;
      setWatchdogSnap(data);
      if (
        data.status.state === "hung" ||
        data.status.state === "closed" ||
        (data.staticStreak ?? 0) >= 3
      ) {
        try {
          navigator.vibrate?.([200, 100, 200]);
        } catch {
          // ignore
        }
      }
    } catch {
      setBanner("Could not reach host for window snapshot.");
    } finally {
      setWatchdogBusy(false);
    }
  };

  const handleFetchAudioMixer = async () => {
    if (demoSnapshot || !token) return;
    setAudioBusy(true);
    try {
      const res = await fetch("/api/companion/audio", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setAudioMixer((await res.json()) as AudioMixerSnapshot);
      }
    } catch {
      // ignore
    } finally {
      setAudioBusy(false);
    }
  };

  const handleCompanionAppAudio = async (
    pid: number,
    patch: { volume?: number; muted?: boolean }
  ) => {
    if (demoSnapshot || !token) return;
    try {
      const res = await fetch("/api/companion/audio/app", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ pid, ...patch }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        setBanner(b.error ?? `Audio control blocked (${res.status})`);
        return;
      }
      setAudioMixer((await res.json()) as AudioMixerSnapshot);
    } catch {
      setBanner("Audio update failed.");
    }
  };

  const handleCompanionMicToggle = async () => {
    if (demoSnapshot || !token || !audioMixer) return;
    try {
      const res = await fetch("/api/companion/audio/mic", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ muted: !audioMixer.micMuted }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        setBanner(b.error ?? `Mic mute blocked (${res.status})`);
        return;
      }
      setAudioMixer((await res.json()) as AudioMixerSnapshot);
    } catch {
      setBanner("Mic mute update failed.");
    }
  };
  const [taskInput, setTaskInput] = useState("");
  const [voiceListening, setVoiceListening] = useState(false);
  const [confirmMacro, setConfirmMacro] = useState<MacroTileConfig | null>(null);
  const [macroResult, setMacroResult] = useState<MacroExecResult | null>(null);

  // QA Mode states
  const [qaTitle, setQaTitle] = useState("");
  const [qaSeverity, setQaSeverity] = useState("medium");
  const [qaNotes, setQaNotes] = useState("");
  const [qaSessionId, setQaSessionId] = useState("");
  const [qaLinkTask, setQaLinkTask] = useState(true);
  const [qaFile, setQaFile] = useState<File | null>(null);
  const [qaAttachmentId, setQaAttachmentId] = useState<string | null>(null);
  const [qaAnnotations, setQaAnnotations] = useState<string | null>(null);

  const prevApprovalsRef = useRef(0);
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(
    () => typeof Notification !== "undefined" && Notification.permission === "granted"
  );

  // Fire browser Notification when new approval arrives (if user opted in)
  useEffect(() => {
    const count = snapshot?.agents.pendingApprovals?.length ?? 0;
    if (alertsEnabled && count > prevApprovalsRef.current && count > 0) {
      const top = snapshot?.agents.pendingApprovals?.[0];
      try {
        new Notification("veliq. Approval Required", {
          body: top ? `${top.provider}: ${top.summary}` : `${count} pending approval(s)`,
        });
      } catch {
        // ignore notification errors
      }
    }
    prevApprovalsRef.current = count;
  }, [snapshot?.agents.pendingApprovals, alertsEnabled]);

  const enableBrowserAlerts = async () => {
    if (typeof Notification === "undefined") {
      setBanner("Web Notifications unavailable in this browser.");
      return;
    }
    const perm = await Notification.requestPermission();
    setAlertsEnabled(perm === "granted");
    setBanner(
      perm === "granted"
        ? "Approval alerts enabled for this device."
        : "Browser notification permission denied."
    );
  };

  const authFetch = async (url: string, init: RequestInit = {}) => {
    if (demoSnapshot) return new Response(JSON.stringify({ error: "This workspace is an interactive demo." }), { status: 403, headers: { "Content-Type": "application/json" } });
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    const res = await fetch(url, { ...init, headers });
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      setToken("");
      setSnapshot(null);
      setConnected(false);
      setBanner("Device access was revoked or expired.");
      throw new Error("Unauthorized");
    }
    return res;
  };

  // Burn-in pixel shift (1-2px every 75s when Desk Mode / OLED guard enabled)
  useEffect(() => {
    document.body.classList.toggle("oled-burnin", oledBurnInSafe);
    if (!oledBurnInSafe) {
      setBurnInShift({ x: 0, y: 0 });
      return;
    }
    const id = window.setInterval(() => {
      setBurnInShift({
        x: Math.round(Math.random() * 2 - 1),
        y: Math.round(Math.random() * 2 - 1),
      });
    }, 75_000);
    return () => {
      window.clearInterval(id);
      document.body.classList.remove("oled-burnin");
    };
  }, [oledBurnInSafe]);

  // Authenticated WebSocket + exponential backoff recovery
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    let ws: WebSocket | null = null;
    let backoff = 1000;
    let timer: number | null = null;

    const connect = async () => {
      if (cancelled) return;
      let ticketParam = "";
      try {
        const res = await fetch("/api/ws-ticket", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          setToken("");
          setSnapshot(null);
          setConnected(false);
          setBanner("Device access was revoked or expired.");
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as { ticket?: string };
          if (data.ticket) {
            ticketParam = `ticket=${encodeURIComponent(data.ticket)}`;
          }
        }
      } catch {
        // Fall through to retry timer on network error
      }
      if (cancelled) return;
      if (!ticketParam) {
        timer = window.setTimeout(connect, backoff);
        backoff = Math.min(backoff * 1.7, 10000);
        return;
      }
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${proto}//${window.location.host}/ws?${ticketParam}`);
      ws.onopen = () => {
        if (cancelled) return;
        backoff = 1000;
        setConnected(true);
        setBanner(null);
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "snapshot" && msg.payload) {
            setSnapshot(msg.payload);
          }
        } catch {
          // ignore
        }
      };
      ws.onclose = (ev) => {
        if (cancelled) return;
        setConnected(false);
        if (ev.code === 1008 || ev.code === 4001) {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          setToken("");
          setSnapshot(null);
          return;
        }
        timer = window.setTimeout(() => {
          backoff = Math.min(15_000, backoff * 1.8);
          connect();
        }, backoff);
      };
    };

    // Initial HTTP snapshot load so UI renders even before first WS frame
    authFetch("/api/snapshot")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && !cancelled) setSnapshot(d);
      })
      .catch(() => {});

    connect();

    const pingId = window.setInterval(() => {
      if (ws?.readyState === WebSocket.OPEN) ws.send("ping");
    }, 20_000);

    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
      window.clearInterval(pingId);
      ws?.close();
    };
  }, [token]);

  // Poll desktop mutual pairing approval when waiting
  useEffect(() => {
    if (!pendingReqId) return;
    const id = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/pair/status/${encodeURIComponent(pendingReqId)}`);
        const data = await res.json();
        if (data.status === "approved" && data.token) {
          localStorage.setItem(TOKEN_STORAGE_KEY, data.token);
          setToken(data.token);
          setPendingReqId(null);
          setPairStatusMsg(null);
        } else if (data.status === "rejected" || data.status === "expired") {
          setPendingReqId(null);
          setPairStatusMsg(`Pairing ${data.status} by desktop host.`);
        }
      } catch {
        // retry on next tick
      }
    }, 1500);
    return () => window.clearInterval(id);
  }, [pendingReqId]);

  const activeProjects = snapshot?.agents.projects ?? [];
  const defaultWorkspace =
    selectedWorkspace || activeProjects[0]?.workspacePath || "General";

  const submitPair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (preview || demoSnapshot) {
      setPairStatusMsg("This preview is not connected to a desktop host. Pairing is available in VELIQ on your local network.");
      return;
    }
    setPairStatusMsg(null);
    const res = await fetch("/api/pair/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pairCode: pairCode.trim(),
        deviceName: deviceName.trim(),
        deviceType,
        requestedRole,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setPairStatusMsg(data.error ?? "Pairing request failed");
      return;
    }
    setPendingReqId(data.reqId);
    setPairStatusMsg(
      "Waiting for confirmation on your Windows Desktop..."
    );
  };

  const handleDecideApproval = async (
    apr: { id: string; sessionId: string; provider: string },
    allow: boolean
  ) => {
    const res = await authFetch(`/api/approvals/${encodeURIComponent(apr.id)}/decide`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        allow,
        expectedSessionId: apr.sessionId,
        expectedProvider: apr.provider,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner(data.error ?? "Approval failed");
    } else {
      setBanner(allow ? "Approved via Companion" : "Denied via Companion");
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskInput.trim()) return;
    const res = await authFetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workspacePath: defaultWorkspace,
        title: taskInput.trim(),
        sourceProvider: `companion-${snapshot?.device.deviceType ?? "mobile"}`,
      }),
    });
    if (res.ok) {
      setTaskInput("");
      setBanner("Task added to workspace queue");
    } else {
      const err = await res.json().catch(() => ({}));
      setBanner(err.error ?? "Could not add task");
    }
  };

  const startVoiceCapture = () => {
    if (demoSnapshot) { setBanner("Voice capture is available when paired with the desktop app."); return; }
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
    if (!SpeechRec) {
      setBanner("Speech recognition unsupported in this browser; type note directly.");
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rec = new (SpeechRec as any)();
    rec.lang = "en-US";
    rec.interimResults = false;
    setVoiceListening(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onresult = (ev: any) => {
      const text = ev.results?.[0]?.[0]?.transcript ?? "";
      if (text) setTaskInput((prev) => (prev ? `${prev} ${text}` : text));
      setVoiceListening(false);
    };
    rec.onerror = () => setVoiceListening(false);
    rec.onend = () => setVoiceListening(false);
    rec.start();
  };

  const executeMacro = async (m: MacroTileConfig, confirmed = false) => {
    if (m.requiresConfirm && !confirmed) {
      setConfirmMacro(m);
      return;
    }
    setConfirmMacro(null);
    const res = await authFetch(`/api/macros/${encodeURIComponent(m.id)}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workspacePath: selectedWorkspace || m.workspacePath || undefined,
        confirmed,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner(data.error ?? "Macro failed");
      return;
    }
    setMacroResult(data);
    if (m.kind === "capture_bug_report") {
      setMode("note");
    }
  };

  const uploadAnnotatedImage = async (blob: Blob, annotations: string) => {
    const fd = new FormData();
    fd.append("image", blob, "qa-capture.png");
    const res = await authFetch("/api/qa/upload", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok) {
      setBanner(data.error ?? "Image upload failed");
      return;
    }
    setQaAttachmentId(data.attachmentId);
    setQaAnnotations(annotations);
    setBanner("Annotated screenshot uploaded and attached to draft report.");
  };

  const submitQaIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qaTitle.trim()) return;
    const res = await authFetch("/api/qa/issues", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workspacePath: defaultWorkspace,
        sessionId: qaSessionId || null,
        title: qaTitle.trim(),
        severity: qaSeverity,
        notes: qaNotes.trim(),
        attachmentId: qaAttachmentId,
        annotationsJson: qaAnnotations,
        linkTask: qaLinkTask,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner(data.error ?? "QA report failed");
      return;
    }
    setQaTitle("");
    setQaNotes("");
    setQaFile(null);
    setQaAttachmentId(null);
    setQaAnnotations(null);
    setBanner("QA issue & linked task submitted!");
  };

  // Unpaired view
  if (!token && !demoSnapshot) {
    return (
      <div className="cmp-shell">
        <form className="cmp-card cmp-pair-card" onSubmit={submitPair}>
          <div className="cmp-card-head">
            <strong className="cmp-card-title">
              <ShieldAlert size={16} color="var(--cyan)" /> Pair with veliq. Host
            </strong>
            <span className="cmp-badge">TLS</span>
          </div>
          <span className="cmp-muted">
            QR codes never grant permanent access on their own. Submit this
            request and confirm it on your Windows workstation.
          </span>

          <label className="cmp-muted">
            Pairing Code
            <input
              className="cmp-input"
              value={pairCode}
              onChange={(e) => setPairCode(e.target.value)}
              placeholder="Scan QR or paste pairing code"
              required
            />
          </label>

          <label className="cmp-muted">
            Device Name
            <input
              className="cmp-input"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              required
            />
          </label>

          <div className="cmp-row-gap">
            <button
              type="button"
              className={`cmp-btn ${deviceType === "phone" ? "cmp-btn-primary" : ""}`}
              onClick={() => setDeviceType("phone")}
            >
              <Smartphone size={14} /> Phone
            </button>
            <button
              type="button"
              className={`cmp-btn ${deviceType === "tablet" ? "cmp-btn-primary" : ""}`}
              onClick={() => setDeviceType("tablet")}
            >
              <Tablet size={14} /> Tablet
            </button>
          </div>

          <label className="cmp-muted">
            Requested Permission Scope
            <select
              className="cmp-select"
              value={requestedRole}
              onChange={(e) => setRequestedRole(e.target.value as DeviceRole)}
            >
              <option value="read_only">Read-Only Monitor (Desk)</option>
              <option value="qa_writer">QA & Tasks Writer</option>
              <option value="macro_runner">QA + Safe Macro Pad</option>
              <option value="approver">Full Companion + Remote Approvals</option>
            </select>
          </label>

          {pairStatusMsg && <div className="cmp-banner-warn">{pairStatusMsg}</div>}
          {banner && <div className="cmp-banner-warn">{banner}</div>}

          <button
            type="submit"
            className="cmp-btn cmp-btn-primary"
            disabled={!!pendingReqId}
          >
            {pendingReqId ? "Awaiting Desktop Approval..." : "Request Pairing"}
          </button>
        </form>
      </div>
    );
  }

  const agents = snapshot?.agents;
  const approvals = agents?.pendingApprovals ?? [];
  const sessions = agents?.sessions ?? [];
  const tasks = agents?.tasks ?? [];
  const qaIssues = agents?.qaIssues ?? [];
  const canApprover = snapshot?.device.role === "approver";

  return (
    <div
      className="cmp-shell"
      style={{
        transform: `translate(${burnInShift.x}px, ${burnInShift.y}px)`,
      }}
    >
      <header className="cmp-topbar">
        <div className="cmp-brand">
          <strong>veliq. Companion · {snapshot?.hostName ?? "Host"}</strong>
          <span className="cmp-muted">
            {snapshot?.device.name ?? "Device"} ({snapshot?.device.role ?? "..."})
            {snapshot?.activeKit ? ` · ${snapshot.activeKit.toUpperCase()} KIT` : ""}
          </span>
        </div>
        <div className="cmp-row-gap">
          {!demoSnapshot && !alertsEnabled && (
            <button
              type="button"
              className="cmp-btn"
              onClick={enableBrowserAlerts}
              title="Enable Approval Notifications"
            >
              Alerts
            </button>
          )}
          <span
            className={`cmp-status-pill ${
              !demoSnapshot && connected ? "is-online" : "is-offline"
            }`}
          >
            {!demoSnapshot && connected ? <Wifi size={12} /> : <WifiOff size={12} />}
            {demoSnapshot ? "Preview" : connected ? "Live" : "Offline"}
          </span>
        </div>
      </header>

      <nav className="cmp-tab-nav" aria-label="Companion sections">
        <button type="button" className={mode === "now" ? "is-active" : ""} onClick={() => setMode("now")}>
          Now
        </button>
        <button type="button" className={mode === "do" ? "is-active" : ""} onClick={() => setMode("do")}>
          Do
        </button>
        <button type="button" className={mode === "note" ? "is-active" : ""} onClick={() => setMode("note")}>
          Note
        </button>
      </nav>

      {banner && (
        <div className="cmp-banner-warn" onClick={() => setBanner(null)}>
          {banner}
        </div>
      )}

      {mode === "now" && (
        <div className="cmp-grid-desk">
          {(snapshot?.activeKit === "industrial" || snapshot?.activeKit === "hybrid") && (
            <section className="cmp-card">
              <div className="cmp-card-head">
                <span className="cmp-card-title">
                  Client Pitch Remote ({pitchRemote?.active ? "LIVE" : "STANDBY"})
                </span>
                <button
                  type="button"
                  className="cmp-btn"
                  disabled={pitchBusy || Boolean(demoSnapshot)}
                  onClick={() => void handleFetchPitchRemote()}
                >
                  <RefreshCw size={12} /> Sync
                </button>
              </div>
              {!pitchRemote || !pitchRemote.active ? (
                <span className="cmp-muted">
                  Activate Allowlist Pitch Shield on desktop to switch between approved CAD &amp; slide windows from your phone.
                </span>
              ) : pitchRemote.allowedWindows.length === 0 ? (
                <span className="cmp-muted">No allowlisted windows currently open.</span>
              ) : (
                pitchRemote.allowedWindows.map((w) => (
                  <div key={w.hwnd} className="cmp-session-item">
                    <div className="cmp-card-head">
                      <strong>{w.appName}</strong>
                      <button
                        type="button"
                        className="cmp-btn cmp-btn-primary"
                        onClick={() => void handleFocusPitchWindow(w.hwnd)}
                      >
                        <ExternalLink size={12} /> Show
                      </button>
                    </div>
                    <span className="cmp-muted">{w.title}</span>
                  </div>
                ))
              )}
            </section>
          )}
          {(snapshot?.activeKit === "gaming" || snapshot?.activeKit === "hybrid") && (
            <section className="cmp-card">
              <div className="cmp-card-head">
                <span className="cmp-card-title">
                  AFK Window Watchdog ({watchdogSnap?.status.state.toUpperCase() ?? "OPT-IN"})
                </span>
                <button
                  type="button"
                  className="cmp-btn"
                  disabled={watchdogBusy || Boolean(demoSnapshot)}
                  onClick={() => void handleFetchWatchdogSnapshot()}
                >
                  <RefreshCw size={12} /> Snapshot
                </button>
              </div>
              <span className="cmp-muted">
                {watchdogSnap?.status.watchedTitle
                  ? `${watchdogSnap.status.watchedTitle} · ${
                      watchdogSnap.status.gameAutoSleepActive
                        ? "Auto-Sleep Active"
                        : "Desktop Active"
                    }${
                      (watchdogSnap.staticStreak ?? 0) >= 3
                        ? ` · ⚠ Static (${watchdogSnap.staticStreak}x)`
                        : ""
                    }`
                  : "Opt in to a watched window on desktop to view rate-limited snapshots."}
              </span>
              {watchdogSnap?.imageDataUrl && (
                <img
                  src={watchdogSnap.imageDataUrl}
                  alt="Watched game window snapshot"
                  style={{
                    width: "100%",
                    maxHeight: 190,
                    objectFit: "contain",
                    borderRadius: 10,
                    background: "#090b10",
                  }}
                />
              )}
            </section>
          )}
          {(snapshot?.activeKit === "gaming" || snapshot?.activeKit === "hybrid") && (
            <section className="cmp-card">
              <div className="cmp-card-head">
                <span className="cmp-card-title">
                  <Sliders size={14} /> Stream Deck Audio Mixer
                </span>
                <div className="cmp-row-gap">
                  <button
                    type="button"
                    className={`cmp-btn ${audioMixer?.micMuted ? "cmp-btn-danger" : ""}`}
                    disabled={Boolean(demoSnapshot) || !audioMixer?.micAvailable}
                    onClick={() => void handleCompanionMicToggle()}
                  >
                    {audioMixer?.micMuted ? <MicOff size={12} /> : <Mic size={12} />}
                    {audioMixer?.micMuted ? "Mic Off" : "Mic On"}
                  </button>
                  <button
                    type="button"
                    className="cmp-btn"
                    disabled={audioBusy || Boolean(demoSnapshot)}
                    onClick={() => void handleFetchAudioMixer()}
                  >
                    <RefreshCw size={12} /> Sync
                  </button>
                </div>
              </div>
              {!audioMixer ? (
                <span className="cmp-muted">
                  Tap Sync to control Discord, Spotify &amp; game volume from your phone without Alt-Tab.
                </span>
              ) : audioMixer.sessions.length === 0 ? (
                <span className="cmp-muted">No active desktop audio apps right now.</span>
              ) : (
                audioMixer.sessions.map((s) => (
                  <div key={s.pid} className="cmp-session-item">
                    <div className="cmp-card-head">
                      <strong>{s.appName}</strong>
                      <button
                        type="button"
                        className="cmp-btn"
                        onClick={() => void handleCompanionAppAudio(s.pid, { muted: !s.muted })}
                      >
                        {s.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                        {s.muted ? "Muted" : `${s.volumePercent}%`}
                      </button>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={s.volumePercent}
                      style={{ width: "100%" }}
                      onChange={(e) =>
                        void handleCompanionAppAudio(s.pid, { volume: Number(e.target.value) })
                      }
                    />
                  </div>
                ))
              )}
            </section>
          )}
          <section className="cmp-card">
            <div className="cmp-card-head">
              <span className="cmp-card-title">
                <ShieldAlert size={15} color="#f59e0b" /> Approval Queue (
                {approvals.length})
              </span>
              <span className="cmp-muted">
                {agents?.analytics.workingCount ?? 0}W ·{" "}
                {agents?.analytics.needsApprovalCount ?? 0}A
              </span>
            </div>
            {approvals.length === 0 ? (
              <span className="cmp-muted">No pending remote approvals.</span>
            ) : (
              approvals.map((apr) => (
                <div key={apr.id} className="cmp-session-item">
                  <div className="cmp-card-head">
                    <strong>{apr.provider}</strong>
                    <span className="cmp-badge status-needs_approval">
                      {apr.toolName}
                    </span>
                  </div>
                  <span className="cmp-muted">{apr.summary}</span>
                  {apr.canRemoteDecide && canApprover ? (
                    <div className="cmp-row-gap">
                      <button
                        type="button"
                        className="cmp-btn cmp-btn-approve"
                        onClick={() => handleDecideApproval(apr, true)}
                      >
                        <Check size={14} /> Approve
                      </button>
                      <button
                        type="button"
                        className="cmp-btn cmp-btn-danger"
                        onClick={() => handleDecideApproval(apr, false)}
                      >
                        <X size={14} /> Deny
                      </button>
                    </div>
                  ) : (
                    <span className="cmp-muted">
                      {canApprover
                        ? "Provider requires confirmation in desktop host."
                        : "Read-only permission (cannot approve remotely)."}
                    </span>
                  )}
                </div>
              ))
            )}
          </section>

          <section className="cmp-card">
            <div className="cmp-card-head">
              <span className="cmp-card-title">
                <Bot size={15} color="var(--cyan)" /> Live AI Agents ({sessions.length})
              </span>
            </div>
            {sessions.length === 0 && (
              <span className="cmp-muted">No agents running. Refresh from the desktop host.</span>
            )}
            {sessions.slice(0, 3).map((s) => (
              <div key={s.id} className="cmp-session-item">
                <div className="cmp-card-head">
                  <strong>{s.provider}</strong>
                  <span className={`cmp-badge status-${s.status}`}>{s.status}</span>
                </div>
                <span className="cmp-muted">
                  <FolderGit2 size={11} /> {s.projectName ?? "Unbound"} ·{" "}
                  {s.statusConfidence}
                </span>
                {s.currentTask && <span>{s.currentTask}</span>}
              </div>
            ))}
          </section>

          <section className="cmp-card cmp-now-primary">
            {snapshot?.telemetry.git?.isGitRepo && (
              <span className="cmp-muted">
                <GitBranch size={12} /> {snapshot.telemetry.git.repoName} · {snapshot.telemetry.git.branch} · {snapshot.telemetry.git.dirtyCount} dirty
              </span>
            )}
            <span className="cmp-muted">
              {agents?.analytics.workingCount ?? 0} working · {agents?.analytics.needsApprovalCount ?? 0} waiting
            </span>
            {demoSnapshot && (
              <span className="cmp-muted">Host is off. This screen is a preview.</span>
            )}
            <button
              type="button"
              className="cmp-btn cmp-btn-primary cmp-btn-block"
              onClick={() => {
                const primary = (snapshot?.macros ?? []).find((m) => m.kind === "run_tests")
                  ?? (snapshot?.macros ?? [])[0];
                if (primary) executeMacro(primary, false);
              }}
            >
              {(snapshot?.macros ?? []).find((m) => m.kind === "run_tests")?.label ?? "Run tests"}
            </button>
          </section>

          <section className="cmp-card">
            <div className="cmp-card-head">
              <span className="cmp-card-title">
                <CheckCircle2 size={15} color="var(--cyan)" /> Active Tasks (
                {tasks.filter((t) => !t.done).length})
              </span>
            </div>
            {tasks.slice(0, 6).map((t) => (
              <button
                key={t.id}
                type="button"
                className="cmp-session-item"
                style={{ textAlign: "left", cursor: "pointer", color: "inherit" }}
                onClick={() => authFetch(`/api/tasks/${t.id}/toggle`, { method: "POST" })}
              >
                <span style={{ textDecoration: t.done ? "line-through" : "none" }}>
                  {t.done ? "✓ " : "○ "}
                  {t.title}
                </span>
              </button>
            ))}
          </section>
        </div>
      )}

      {false && (
        <div className="cmp-grid-desk">
          {approvals.length > 0 && (
            <section className="cmp-card">
              <span className="cmp-card-title">
                <AlertTriangle size={15} color="#f59e0b" /> Urgent Approvals
              </span>
              {approvals.map((apr) => (
                <div key={apr.id} className="cmp-session-item">
                  <strong>
                    {apr.provider} · {apr.toolName}
                  </strong>
                  <span className="cmp-muted">{apr.summary}</span>
                  {apr.canRemoteDecide && canApprover ? (
                    <div className="cmp-row-gap">
                      <button
                        type="button"
                        className="cmp-btn cmp-btn-approve"
                        onClick={() => handleDecideApproval(apr, true)}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="cmp-btn cmp-btn-danger"
                        onClick={() => handleDecideApproval(apr, false)}
                      >
                        Deny
                      </button>
                    </div>
                  ) : (
                    <span className="cmp-muted">Desktop approval required.</span>
                  )}
                </div>
              ))}
            </section>
          )}

          <section className="cmp-card">
            <span className="cmp-card-title">
              <Mic size={15} color="var(--cyan)" /> Voice / Quick Task Request
            </span>
            <form className="cmp-row-gap" onSubmit={handleAddTask}>
              <select
                className="cmp-select"
                value={defaultWorkspace}
                onChange={(e) => setSelectedWorkspace(e.target.value)}
              >
                {activeProjects.length === 0 && (
                  <option value="General">General</option>
                )}
                {activeProjects.map((p) => (
                  <option key={p.id} value={p.workspacePath}>
                    {p.name}
                  </option>
                ))}
              </select>
              <input
                className="cmp-input"
                value={taskInput}
                onChange={(e) => setTaskInput(e.target.value)}
                placeholder="Describe next instruction or task..."
              />
              <button
                type="button"
                className={`cmp-btn ${voiceListening ? "cmp-btn-danger" : ""}`}
                onClick={startVoiceCapture}
              >
                <Mic size={14} /> {voiceListening ? "Listening..." : "Voice"}
              </button>
              <button type="submit" className="cmp-btn cmp-btn-primary">
                <Plus size={14} /> Add Task
              </button>
            </form>
          </section>

          <section className="cmp-card">
            <span className="cmp-card-title">
              <Bot size={15} color="var(--cyan)" /> Sessions (Capability-Aware)
            </span>
            {sessions.map((s) => (
              <div key={s.id} className="cmp-session-item">
                <div className="cmp-card-head">
                  <strong>{s.provider}</strong>
                  <span className={`cmp-badge status-${s.status}`}>{s.status}</span>
                </div>
                <span className="cmp-muted">
                  {s.capabilities?.mechanism ?? "Standard hook"}
                </span>
                <div className="cmp-row-gap">
                  <button
                    type="button"
                    className="cmp-btn"
                    onClick={() =>
                      authFetch(`/api/sessions/${encodeURIComponent(s.id)}/focus`, {
                        method: "POST",
                      })
                    }
                  >
                    <ExternalLink size={12} /> Open on Desktop
                  </button>
                  {s.capabilities?.cancellation && canApprover && (
                    <button
                      type="button"
                      className="cmp-btn cmp-btn-danger"
                      onClick={() =>
                        authFetch(
                          `/api/sessions/${encodeURIComponent(s.id)}/cancel`,
                          { method: "POST" }
                        )
                      }
                    >
                      <Square size={12} /> Cancel Turn
                    </button>
                  )}
                </div>
              </div>
            ))}
          </section>
        </div>
      )}

      {mode === "note" && (
        <div className="cmp-grid-desk">
          <form className="cmp-card" onSubmit={submitQaIssue}>
            <span className="cmp-card-title">
              <Bug size={15} color="#f43f5e" /> Capture Bug / Visual QA Report
            </span>
            <select
              className="cmp-select"
              value={defaultWorkspace}
              onChange={(e) => setSelectedWorkspace(e.target.value)}
            >
              {activeProjects.length === 0 && <option value="General">General</option>}
              {activeProjects.map((p) => (
                <option key={p.id} value={p.workspacePath}>
                  {p.name}
                </option>
              ))}
            </select>
            <input
              className="cmp-input"
              placeholder="Issue summary (e.g. Modal clipped on 125% DPI)"
              value={qaTitle}
              onChange={(e) => setQaTitle(e.target.value)}
              required
            />
            <select
              className="cmp-select"
              value={qaSeverity}
              onChange={(e) => setQaSeverity(e.target.value)}
            >
              <option value="low">Low Severity</option>
              <option value="medium">Medium Severity</option>
              <option value="high">High Severity</option>
              <option value="critical">Critical Blocker</option>
            </select>
            <select
              className="cmp-select"
              value={qaSessionId}
              onChange={(e) => setQaSessionId(e.target.value)}
            >
              <option value="">Associate with Agent Session (optional)</option>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.provider} · {s.projectName ?? s.id}
                </option>
              ))}
            </select>
            <textarea
              className="cmp-textarea"
              rows={3}
              placeholder="Steps to reproduce / expected behavior..."
              value={qaNotes}
              onChange={(e) => setQaNotes(e.target.value)}
            />
            <label className="cmp-muted">
              Screenshot / Camera Photo
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                capture="environment"
                onChange={(e) => {
                  setQaFile(e.target.files?.[0] ?? null);
                  setQaAttachmentId(null);
                }}
              />
            </label>
            <QaCanvas
              imageFile={qaFile}
              onExportAnnotated={uploadAnnotatedImage}
            />
            {qaAttachmentId && (
              <span className="cmp-muted">Attached image ID: {qaAttachmentId}</span>
            )}
            <label className="cmp-row-gap cmp-muted">
              <input
                type="checkbox"
                checked={qaLinkTask}
                onChange={(e) => setQaLinkTask(e.target.checked)}
              />
              Create linked project task in veliq. Agent Center
            </label>
            <button type="submit" className="cmp-btn cmp-btn-primary">
              Submit QA Issue
            </button>
          </form>

          <section className="cmp-card">
            <span className="cmp-card-title">Recent QA Reports ({qaIssues.length})</span>
            {qaIssues.map((q) => (
              <div key={q.id} className="cmp-session-item">
                <div className="cmp-card-head">
                  <strong>{q.title}</strong>
                  <span className="cmp-badge">{q.severity}</span>
                </div>
                {q.notes && <span className="cmp-muted">{q.notes}</span>}
                {q.attachmentId && (
                  <AuthQaImage
                    attachmentId={q.attachmentId}
                    token={token}
                    alt={q.title}
                  />
                )}
              </div>
            ))}
          </section>
        </div>
      )}

      {mode === "do" && (
        <div className="cmp-grid-desk">
          <section className="cmp-card" style={{ gridColumn: "1 / -1" }}>
            <div className="cmp-card-head">
              <span className="cmp-card-title">
                <Grid size={15} color="var(--cyan)" /> AI Macro Pad (Allowlisted Safe Commands)
              </span>
              <button
                type="button"
                className="cmp-btn"
                onClick={() => authFetch("/api/snapshot").then((r) => r.json()).then(setSnapshot)}
              >
                <RefreshCw size={13} /> Sync
              </button>
            </div>
            <select
              className="cmp-select"
              value={defaultWorkspace}
              onChange={(e) => setSelectedWorkspace(e.target.value)}
            >
              {activeProjects.length === 0 && <option value="General">General</option>}
              {activeProjects.map((p) => (
                <option key={p.id} value={p.workspacePath}>
                  Target Workspace: {p.name}
                </option>
              ))}
            </select>
            <div className="cmp-macro-grid">
              {(snapshot?.macros ?? []).slice(0, 6).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="cmp-macro-tile"
                  onClick={() => executeMacro(m, false)}
                >
                  <strong>{m.label}</strong>
                  <span className="cmp-muted">
                    {m.requiresConfirm ? "Confirm Required" : m.kind}
                  </span>
                </button>
              ))}
            </div>
            {macroResult && (
              <div className="cmp-session-item">
                <div className="cmp-card-head">
                  <strong>{macroResult.summary}</strong>
                  <span
                    className={`cmp-badge ${
                      macroResult.ok ? "status-done" : "status-error"
                    }`}
                  >
                    {macroResult.ok ? "OK" : "FAILED"}
                  </span>
                </div>
                {macroResult.outputTail && (
                  <pre className="cmp-pre">{macroResult.outputTail}</pre>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {confirmMacro && (
        <div className="cmp-modal-backdrop">
          <div className="cmp-modal">
            <strong>Confirm Macro Execution</strong>
            <span className="cmp-muted">
              Run allowlisted action <strong>{confirmMacro.label}</strong> on workspace{" "}
              <code>{defaultWorkspace}</code>?
            </span>
            <div className="cmp-row-gap">
              <button
                type="button"
                className="cmp-btn cmp-btn-approve"
                onClick={() => executeMacro(confirmMacro, true)}
              >
                Confirm & Run
              </button>
              <button
                type="button"
                className="cmp-btn"
                onClick={() => setConfirmMacro(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
