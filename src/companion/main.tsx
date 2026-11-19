import React from "react";
import ReactDOM from "react-dom/client";
import { CompanionApp, type CompanionSnapshotPayload } from "./CompanionApp";
import { DEFAULT_TELEMETRY, EMPTY_AGENTS } from "../hooks/useDockState";
import "./companion.css";

function pairedPreview(): CompanionSnapshotPayload {
  const stamp = new Date().toISOString();
  return {
    hostName: "veliq",
    version: "0.2.0",
    device: {
      id: "emulator-phone",
      name: "Emulator phone",
      deviceType: "phone",
      role: "macro_runner",
      createdAt: stamp,
      lastSeenAt: stamp,
      revoked: false,
    },
    agents: {
      ...EMPTY_AGENTS,
      sessions: [
        {
          id: "codex",
          provider: "codex",
          currentTask: "Run the dock test suite",
          projectId: "veliq",
          projectName: "veliq",
          startedAt: stamp,
          lastEventAt: stamp,
          statusConfidence: "confirmed",
          status: "working",
        },
        {
          id: "claude",
          provider: "claude-code",
          currentTask: "Review the companion layout",
          projectId: "veliq",
          projectName: "veliq",
          startedAt: stamp,
          lastEventAt: stamp,
          statusConfidence: "confirmed",
          status: "needs_approval",
        },
      ],
      projects: [
        {
          id: "veliq",
          name: "veliq",
          workspacePath: "Desktop/Projects/veliq",
          lastActiveAt: stamp,
        },
      ],
      analytics: { ...EMPTY_AGENTS.analytics, workingCount: 1, needsApprovalCount: 1 },
    },
    telemetry: {
      ...DEFAULT_TELEMETRY,
      git: {
        workspacePath: "Desktop/Projects/veliq",
        repoName: "veliq",
        branch: "main",
        dirtyCount: 1,
        ahead: 0,
        behind: 0,
        lastCommit: "Dock hover chrome",
        isGitRepo: true,
      },
    },
    macros: [
      { id: "tests", label: "Run tests", kind: "run_tests", requiresConfirm: true, sortOrder: 0 },
      { id: "status", label: "Git status", kind: "git_status", requiresConfirm: false, sortOrder: 1 },
      { id: "focus", label: "Focus timer", kind: "start_focus_timer", requiresConfirm: false, sortOrder: 2 },
    ],
    recentAudit: [
      {
        id: 1,
        timestamp: stamp,
        actor: "emulator-phone",
        deviceId: "emulator-phone",
        action: "pair_accepted",
        outcome: "ok",
      },
    ],
  };
}

const showPaired = new URLSearchParams(window.location.search).has("demo");

ReactDOM.createRoot(document.getElementById("companion-root")!).render(
  <React.StrictMode>
    <CompanionApp demoSnapshot={showPaired ? pairedPreview() : undefined} />
  </React.StrictMode>
);
