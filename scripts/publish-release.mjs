import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tauriConf = JSON.parse(
  fs.readFileSync(path.join(rootDir, "src-tauri", "tauri.conf.json"), "utf8"),
);
const version = tauriConf.version;
const tag = `v${version}`;
const releaseRepo = process.env.VELIQ_RELEASE_REPO || "ffalcon3098-droid/veliq-releases";
const keyPath =
  process.env.TAURI_SIGNING_PRIVATE_KEY_PATH ||
  path.join(os.homedir(), ".tauri", "veliq.key");

if (!process.env.TAURI_SIGNING_PRIVATE_KEY && !fs.existsSync(keyPath)) {
  console.error(`Missing signing key at ${keyPath}`);
  process.exit(1);
}

const env = {
  ...process.env,
  RUSTUP_TOOLCHAIN: process.env.RUSTUP_TOOLCHAIN || "stable-x86_64-pc-windows-msvc",
  TAURI_SIGNING_PRIVATE_KEY:
    process.env.TAURI_SIGNING_PRIVATE_KEY || fs.readFileSync(keyPath, "utf8"),
};

console.log(`Building signed VELIQ ${tag}...`);
execFileSync("npm.cmd", ["run", "tauri", "build"], {
  cwd: rootDir,
  stdio: "inherit",
  env,
  shell: true,
});

const nsisDir = path.join(rootDir, "src-tauri", "target", "release", "bundle", "nsis");
const msiDir = path.join(rootDir, "src-tauri", "target", "release", "bundle", "msi");
const exeName = `veliq_${version}_x64-setup.exe`;
const sigName = `${exeName}.sig`;
const msiName = `veliq_${version}_x64_en-US.msi`;

const exePath = path.join(nsisDir, exeName);
const stableExePath = path.join(nsisDir, "veliq-setup.exe");
const sigPath = path.join(nsisDir, sigName);
const msiPath = path.join(msiDir, msiName);
const installScriptPath = path.join(rootDir, "website", "public", "install.ps1");

if (!fs.existsSync(exePath) || !fs.existsSync(sigPath)) {
  console.error("Signed updater artifact (.exe + .exe.sig) not found after build.");
  process.exit(1);
}

fs.copyFileSync(exePath, stableExePath);

const signature = fs.readFileSync(sigPath, "utf8").trim();
const latestJson = {
  version,
  notes: process.env.VELIQ_RELEASE_NOTES || `VELIQ ${tag} Windows release`,
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": {
      signature,
      url: `https://github.com/${releaseRepo}/releases/download/${tag}/${exeName}`,
    },
  },
};

const latestPath = path.join(nsisDir, "latest.json");
fs.writeFileSync(latestPath, JSON.stringify(latestJson, null, 2));

const assets = [exePath, stableExePath, sigPath, latestPath];
if (fs.existsSync(msiPath)) assets.push(msiPath);
if (fs.existsSync(installScriptPath)) assets.push(installScriptPath);

console.log(`Publishing ${tag} to ${releaseRepo}...`);
execFileSync(
  "gh",
  ["release", "create", tag, ...assets, "--repo", releaseRepo, "--title", `VELIQ ${tag}`, "--notes", latestJson.notes],
  { cwd: rootDir, stdio: "inherit" },
);
console.log("Published updater release + latest.json cleanly.");
