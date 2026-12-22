import { spawn } from "node:child_process";

const isWindows = process.platform === "win32";
const children = [];
let shuttingDown = false;

function startProcess(label, command, args) {
  const child = spawn(command, args, {
    stdio: "inherit",
    shell: isWindows,
  });

  child.on("error", (error) => {
    console.error(`[${label}] Gagal menjalankan proses:`, error.message);
    shutdown(1);
  });

  child.on("exit", (code) => {
    if (!shuttingDown && code && code !== 0) {
      console.error(`[${label}] Berhenti dengan kode ${code}.`);
      shutdown(code);
    }
  });

  children.push(child);
  return child;
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;

  for (const child of children) {
    if (child.pid && !child.killed) {
      if (isWindows) {
        spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
          stdio: "ignore",
        });
      } else {
        child.kill("SIGTERM");
      }
    }
  }

  process.exit(exitCode);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

console.log("Menjalankan BugarHub Backend (Laravel :8000) & Frontend (Vite :5173)...");
console.log("Tekan Ctrl+C untuk menghentikan keduanya.\n");

startProcess("laravel", "php", [
  "backend/artisan",
  "serve",
  "--host=127.0.0.1",
  "--port=8000",
]);
startProcess("vite", "npm", ["run", "dev"]);
