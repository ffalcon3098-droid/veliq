import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tauriDir = path.join(rootDir, "src-tauri");

execSync(
  `cargo build --manifest-path "${path.join(tauriDir, "Cargo.toml")}" --release --bin dockctl`,
  {
    stdio: "inherit",
    env: { ...process.env, RUSTUP_TOOLCHAIN: "stable-x86_64-pc-windows-msvc" },
  }
);
