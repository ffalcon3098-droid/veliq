import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Bug,
  Check,
  CheckCircle2,
  Cpu,
  ExternalLink,
  FolderGit2,
  GitBranch,
  Grid,
  Mic,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Square,
  Tablet,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import type {
  AgentCenterSnapshot,
  AuditLogEntry,
  CompanionDeviceInfo,
  DeviceRole,
  MacroExecResult,
  MacroTileConfig,
  WidgetTelemetrySnapshot,
} from "../types/dock";
import { QaCanvas } from "./qaCanvas";

type CompanionMode = "desk" | "pocket" | "qa" | "macros";

interface CompanionSnapshotPayload {
  hostName: string;
  version: string;
  device: CompanionDeviceInfo;
  agents: AgentCenterSnapshot;
  telemetry: WidgetTelemetrySnapshot;
  macros: MacroTileConfig[];
  recentAudit: AuditLogEntry[];
}

const TOKEN_STORAGE_KEY = "veliq.companion.token";

function formatMins(secs: number): string {
  const m = Math.floor(secs / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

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

export const CompanionApp: React.FC<{ preview?: boolean }> = ({ preview = false }) => {
  const queryPairCode = useMemo(
    () => new URLSearchParams(window.location.search).get("pair") ?? "",
    []
  );
  const [token, setToken] = useState<string>(
    () => preview ? "" : localStorage.getItem(TOKEN_STORAGE_KEY) ?? ""
  );
  const [mode, setMode] = useState<CompanionMode>(() =>
    window.innerWidth >= 760 ? "desk" : "pocket"
  );
  const [snapshot, setSnapshot] = useState<CompanionSnapshotPayload | null>(
    null
  );
  const [connected, setConnected] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [wakeLocked, setWakeLocked] = useState(false);
  const [oledBurnInSafe, setOledBurnInSafe] = useState(false);
  const [burnInShift, setBurnInShift] = useState({ x: 0, y: 0 });

  // Pairing flow state
  const [pairCode, setPairCode] = useState(queryPairCode);
  const [deviceName, setDeviceName] = useState(() =>
    window.innerWidth >= 760 ? "Developer Tablet" : "Developer Phone"
  );
  const [deviceType, setDeviceType] = useState<"phone" | "tablet">(() =>
    window.innerWidth >= 760 ? "tablet" : "phone"
  );
  const [requestedRole, setRequestedRole] = useState<DeviceRole>("macro_runner");
  const [pendingReqId, setPendingReqId] = useState<string | null>(null);
  const [pairStatusMsg, setPairStatusMsg] = useState<string | null>(null);

  // Interaction states
  const [selectedWorkspace, setSelectedWorkspace] = useState<string>("");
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

  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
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
    return () => window.clearInterval(id);
  }, [oledBurnInSafe]);

  // WakeLock helper for Desk Mode
  const toggleWakeLock = async () => {
    if (wakeLocked) {
      await wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
      setWakeLocked(false);
      return;
    }
    try {
      if ("wakeLock" in navigator) {
        wakeLockRef.current = await navigator.wakeLock.request("screen");
        setWakeLocked(true);
      } else {
        setBanner("Screen Wake Lock unsupported on this browser.");
      }
    } catch {
      setBanner("Could not acquire Screen Wake Lock.");
    }
  };

  // Authenticated WebSocket + exponential backoff recovery
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    let ws: WebSocket | null = null;
    let backoff = 1000;
    let timer: number | null = null;

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(
        `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`
      );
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
    if (preview) {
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
      setMode("qa");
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
  if (!token) {
    return (
      <div className="cmp-shell">
        <form className="cmp-card cmp-pair-card" onSubmit={submitPair}>
          <div className="cmp-card-head">
            <strong className="cmp-card-title">
              <ShieldAlert size={16} color="#38bdf8" /> Pair with veliq. Host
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
          </span>
        </div>
        <div className="cmp-row-gap">
          {!alertsEnabled && (
            <button
              type="button"
              className="cmp-btn"
              onClick={enableBrowserAlerts}
              title="Enable Approval Notifications"
            >
              Alerts
            </button>
          )}
          <button
            type="button"
            className="cmp-btn"
            onClick={() => setOledBurnInSafe((v) => !v)}
            title="Toggle OLED Burn-In Guard"
          >
            <Moon size={14} />
          </button>
          <button
            type="button"
            className={`cmp-btn ${wakeLocked ? "cmp-btn-primary" : ""}`}
            onClick={toggleWakeLock}
            title="Keep screen awake"
          >
            <Monitor size={14} />
          </button>
          <span
            className={`cmp-status-pill ${
              connected ? "is-online" : "is-offline"
            }`}
          >
            {connected ? <Wifi size={12} /> : <WifiOff size={12} />}
            {connected ? "TLS Live" : "Reconnecting..."}
          </span>
        </div>
      </header>

      <nav className="cmp-mode-nav">
        <button
          type="button"
          className={`cmp-mode-btn ${mode === "desk" ? "is-active" : ""}`}
          onClick={() => setMode("desk")}
        >
          <Monitor size={14} /> Desk
        </button>
        <button
          type="button"
          className={`cmp-mode-btn ${mode === "pocket" ? "is-active" : ""}`}
          onClick={() => setMode("pocket")}
        >
          <Smartphone size={14} /> Pocket
        </button>
        <button
          type="button"
          className={`cmp-mode-btn ${mode === "qa" ? "is-active" : ""}`}
          onClick={() => setMode("qa")}
        >
          <Bug size={14} /> QA
        </button>
        <button
          type="button"
          className={`cmp-mode-btn ${mode === "macros" ? "is-active" : ""}`}
          onClick={() => setMode("macros")}
        >
          <Grid size={14} /> Macros
        </button>
      </nav>

      {banner && (
        <div className="cmp-banner-warn" onClick={() => setBanner(null)}>
          {banner}
        </div>
      )}

      {mode === "desk" && (
        <div className="cmp-grid-desk">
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
                <Bot size={15} color="#38bdf8" /> Live AI Agents ({sessions.length})
              </span>
            </div>
            {sessions.slice(0, 6).map((s) => (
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

          <section className="cmp-card">
            <div className="cmp-card-head">
              <span className="cmp-card-title">
                <Cpu size={15} color="#34d399" /> Workstation & Build Health
              </span>
            </div>
            <span className="cmp-muted">
              CPU: {Math.round(snapshot?.telemetry.system.cpuPercent ?? 0)}% · RAM:{" "}
              {Math.round(snapshot?.telemetry.system.ramPercent ?? 0)}%
            </span>
            {snapshot?.telemetry.git?.isGitRepo && (
              <span className="cmp-muted">
                <GitBranch size={12} /> {snapshot.telemetry.git.repoName} (
                {snapshot.telemetry.git.branch}) · ~
                {snapshot.telemetry.git.dirtyCount} dirty
              </span>
            )}
            <span className="cmp-muted">
              Your Focus Today: {formatMins(agents?.analytics.userFocusSecondsToday ?? 0)} ·
              Agent Exec: {formatMins(agents?.analytics.agentWorkSecondsToday ?? 0)}
            </span>
            <span className="cmp-muted">
              Log Errors: {snapshot?.telemetry.logs.errorCount ?? 0} · Warnings:{" "}
              {snapshot?.telemetry.logs.warnCount ?? 0}
            </span>
            <div className="cmp-row-gap">
              {(snapshot?.macros ?? [])
                .filter((m) => m.kind === "start_focus_timer" || m.kind === "run_tests")
                .slice(0, 2)
                .map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className="cmp-btn cmp-btn-primary"
                    onClick={() => executeMacro(m, true)}
                  >
                    {m.label}
                  </button>
                ))}
            </div>
          </section>

          <section className="cmp-card">
            <span className="cmp-card-title">Recent Audit & Activity</span>
            {(snapshot?.recentAudit ?? []).slice(0, 5).map((a) => (
              <span key={a.id} className="cmp-muted">
                [{a.actor}] {a.action} → {a.outcome}
              </span>
            ))}
          </section>

          <section className="cmp-card">
            <div className="cmp-card-head">
              <span className="cmp-card-title">
                <CheckCircle2 size={15} color="#38bdf8" /> Active Tasks (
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

      {mode === "pocket" && (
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
              <Mic size={15} color="#38bdf8" /> Voice / Quick Task Request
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
              <Bot size={15} color="#38bdf8" /> Sessions (Capability-Aware)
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

      {mode === "qa" && (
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

      {mode === "macros" && (
        <div className="cmp-grid-desk">
          <section className="cmp-card" style={{ gridColumn: "1 / -1" }}>
            <div className="cmp-card-head">
              <span className="cmp-card-title">
                <Grid size={15} color="#38bdf8" /> AI Macro Pad (Allowlisted Safe Commands)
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
              {(snapshot?.macros ?? []).map((m) => (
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
