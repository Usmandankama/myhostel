// Starts everything for local testing in one terminal: Postgres (if it isn't up), the API on :4000
// and this frontend on :3000. Ctrl+C stops the API and the frontend (Postgres keeps running).
//
//   cd frontend
//   bun run dev:all
//
// Override the Postgres paths with PG_BIN, PGDATA and PGPORT if yours differ.

import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

const FRONTEND = import.meta.dir;
const BACKEND = resolve(FRONTEND, "../backend");
const PG_BIN = process.env.PG_BIN ?? "C:\\msys64\\ucrt64\\bin";
const PGDATA = process.env.PGDATA ?? join(process.env.USERPROFILE ?? "", ".myhostel", "pgdata");
const PGPORT = process.env.PGPORT ?? "5433";
const isWindows = process.platform === "win32";

const colour = { api: "\x1b[36m", web: "\x1b[35m", dev: "\x1b[33m", reset: "\x1b[0m" };
const say = (msg: string) => console.log(`${colour.dev}[dev]${colour.reset} ${msg}`);

/** The process listening on a port, if any: "pid 1234 (bun --watch src/index.ts)". */
async function whoListens(port: number): Promise<string | null> {
  if (isWindows) {
    const out = await new Response(
      Bun.spawn(["powershell", "-NoProfile", "-Command",
        `$c = Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1;` +
        `if ($c) { $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)"; "pid $($c.OwningProcess) ($($p.CommandLine))" }`,
      ], { stdout: "pipe", stderr: "ignore" }).stdout,
    ).text();
    return out.trim() || null;
  }
  const out = await new Response(Bun.spawn(["lsof", "-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], { stdout: "pipe", stderr: "ignore" }).stdout).text();
  return out.trim() ? `pid ${out.trim().split("\n")[0]}` : null;
}

async function pgReady() {
  const exe = join(PG_BIN, isWindows ? "pg_isready.exe" : "pg_isready");
  const bin = existsSync(exe) ? exe : "pg_isready";
  const p = Bun.spawn([bin, "-h", "localhost", "-p", PGPORT, "-q"], { stdout: "ignore", stderr: "ignore" });
  return (await p.exited) === 0;
}

async function startPostgres() {
  if (await pgReady()) {
    say(`Postgres is already up on port ${PGPORT}.`);
    return;
  }
  if (!existsSync(PGDATA)) {
    say(`Postgres isn't answering on ${PGPORT} and there's no data folder at ${PGDATA}. Start it yourself, or set PGDATA.`);
    process.exit(1);
  }
  say(`Starting Postgres from ${PGDATA}...`);
  const pgCtl = join(PG_BIN, isWindows ? "pg_ctl.exe" : "pg_ctl");
  // stdio ignored: Postgres outlives pg_ctl and would otherwise hold our pipes open
  Bun.spawn([existsSync(pgCtl) ? pgCtl : "pg_ctl", "-D", PGDATA, "-l", join(PGDATA, "..", "postgres.log"), "start"], {
    stdio: ["ignore", "ignore", "ignore"],
  }).unref();
  for (let i = 0; i < 30; i++) {
    if (await pgReady()) {
      say("Postgres is up.");
      return;
    }
    await Bun.sleep(500);
  }
  say(`Postgres didn't come up. See ${join(PGDATA, "..", "postgres.log")}.`);
  process.exit(1);
}

/** Runs a command and prefixes each line of its output with a coloured tag. */
function run(tag: "api" | "web", cmd: string[], cwd: string) {
  const child = Bun.spawn(cmd, { cwd, stdout: "pipe", stderr: "pipe", stdin: "ignore", env: { ...process.env, FORCE_COLOR: "1" } });
  const pump = async (stream: ReadableStream<Uint8Array>) => {
    const decoder = new TextDecoder();
    let buffered = "";
    const reader = stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffered += decoder.decode(value, { stream: true });
      const lines = buffered.split(/\r?\n/);
      buffered = lines.pop() ?? "";
      for (const line of lines) console.log(`${colour[tag]}[${tag}]${colour.reset} ${line}`);
    }
    if (buffered) console.log(`${colour[tag]}[${tag}]${colour.reset} ${buffered}`);
  };
  pump(child.stdout);
  pump(child.stderr);
  return child;
}

/** Stops a process and everything it started (Next and bun --watch start children). */
function stopTree(pid: number) {
  if (isWindows) Bun.spawnSync(["taskkill", "/PID", String(pid), "/T", "/F"], { stdout: "ignore", stderr: "ignore" });
  else {
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      try {
        process.kill(pid, "SIGTERM");
      } catch {}
    }
  }
}

// ---------- Go ----------

/** An API already answering on :4000 (say, `bun run dev` in another terminal) is used as it is. */
const apiAlreadyUp = await fetch("http://localhost:4000/health", { signal: AbortSignal.timeout(1500) })
  .then((r) => r.ok)
  .catch(() => false);

const busy = await Promise.all([
  apiAlreadyUp ? null : whoListens(4000).then((who) => who && `Port 4000 (API) is already in use by ${who}.`),
  whoListens(3000).then((who) => who && `Port 3000 (frontend) is already in use by ${who}.`),
]);
const problems = busy.filter(Boolean);
if (problems.length) {
  for (const p of problems) say(p!);
  say(isWindows ? "Stop it (Ctrl+C in its terminal, or: Stop-Process -Id <pid>) and run this again." : "Stop it and run this again.");
  process.exit(1);
}

if (!existsSync(join(FRONTEND, "node_modules"))) {
  say("Installing frontend packages...");
  Bun.spawnSync(["bun", "install"], { cwd: FRONTEND, stdout: "inherit", stderr: "inherit" });
}

await startPostgres();

const children: { name: string; proc: ReturnType<typeof run> }[] = [];
if (apiAlreadyUp) {
  say("An API is already running on :4000; using it (stop it yourself, Ctrl+C here leaves it alone).");
} else {
  say("Applying any new migrations...");
  const migrate = Bun.spawnSync(["bun", "run", "db:migrate"], { cwd: BACKEND, stdout: "inherit", stderr: "inherit" });
  if (migrate.exitCode !== 0) {
    say("Migrations failed; fix that first.");
    process.exit(1);
  }
  children.push({ name: "The API", proc: run("api", ["bun", "run", "dev"], BACKEND) });
}
children.push({ name: "The frontend", proc: run("web", ["bun", "run", "dev"], FRONTEND) });

let stopping = false;
function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  say("Stopping the API and the frontend...");
  for (const { proc } of children) if (proc.exitCode === null) stopTree(proc.pid);
  setTimeout(() => process.exit(code), 300);
}

process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));
for (const { name, proc } of children) {
  proc.exited.then((code) => {
    if (stopping) return;
    say(`${name} exited (code ${code}).`);
    stopAll(code || 1);
  });
}

say("API -> http://localhost:4000 (docs at /openapi) | Frontend -> http://localhost:3000 | Ctrl+C to stop what this started");
