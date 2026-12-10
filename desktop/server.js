/**
 * Lumivane desktop — supervised server launcher.
 *
 * Starts the Lumivane server and supervises it: if the Electron app that spawned this process dies
 * (crash, task manager kill, OS shutdown), the server is stopped as well. That guarantees Lumivane
 * never leaves an orphaned server holding a port after the desktop app is gone.
 *
 * Usage: node server.js <serverRoot> <port> <parentPid> [standalone|dev]
 *
 *  • standalone — the packaged app: the Next.js standalone server in <serverRoot>
 *  • dev        — the repository: `next start` from the project root
 */
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

const root = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const port = process.argv[3] || "3217";
const parentPid = Number(process.argv[4] || 0);
const mode = process.argv[5] === "dev" ? "dev" : "standalone";

let bin;
let args;
let cwd;
if (mode === "standalone") {
  const entry = path.join(root, "server.js");
  if (!fs.existsSync(entry)) {
    console.error("[lumivane] the packaged server is missing:", entry);
    process.exit(1);
  }
  bin = process.execPath;
  args = [entry];
  cwd = root;
} else {
  bin = process.execPath;
  args = [path.join(root, "node_modules", "next", "dist", "bin", "next"), "start", "-p", port];
  cwd = root;
}

const child = spawn(bin, args, {
  cwd,
  env: {
    ...process.env,
    NODE_ENV: "production",
    PORT: port,
    HOSTNAME: "127.0.0.1",
  },
  stdio: "inherit",
});

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

let stopping = false;
function stop(signal) {
  if (stopping) return;
  stopping = true;
  try {
    child.kill(signal || "SIGTERM");
  } catch {
    /* already gone */
  }
  setTimeout(() => process.exit(0), 300);
}

child.on("exit", (code) => process.exit(code == null ? 0 : code));
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => stop(sig));

// watchdog: the Electron parent disappeared → take the server down with it
if (parentPid > 0) {
  const timer = setInterval(() => {
    if (!alive(parentPid)) {
      console.log("[lumivane] parent app closed — stopping the Lumivane server");
      stop("SIGTERM");
      clearInterval(timer);
    }
  }, 2000);
  timer.unref?.();
}
