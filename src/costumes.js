import { spawn } from "child_process";
import fs from "fs";
import readline from "readline";
import { fileURLToPath } from "url";
import { COSTUMES_FILE, RETRO_REWIND_ROOT } from "./config.js";

// Which costume the player races in. Retro Rewind loads a racer's model from
// Character/<model>-<code>-<costume>.szs when a race starts (la_bike-rs-7.szs is Rosalina's
// 7th costume on the Flame Runner), and the base look from the disc, so the costume is the
// number in the file the game opens for the player's character and vehicle. It keeps the
// number nowhere fixed in memory. Linux only: watchCostumes.py reports the opens.

const WATCHER = fileURLToPath(new URL("./watchCostumes.py", import.meta.url));
const RESTART_DELAY = 10000;
const LOAD_BEFORE_RACE = 20000;   // models load while the race scene is set up...
const LOAD_AFTER_RACE = 5000;     // ...and this reader may notice the race a moment early
const KEEP_LOADS = 64;

let loads = [];                   // { model, code, variant, t (ms) }, newest last
let watching = false;

export function startCostumeWatcher() {
  if (process.platform !== "linux" || !RETRO_REWIND_ROOT) return;
  const child = spawn("python3", ["-I", WATCHER, RETRO_REWIND_ROOT], { stdio: ["ignore", "pipe", "inherit"] });
  watching = true;
  const stop = () => { try { child.kill(); } catch (_) {} };
  process.once("exit", stop);
  readline.createInterface({ input: child.stdout }).on("line", (line) => {
    try {
      const load = JSON.parse(line);
      loads.push({ ...load, t: load.t * 1000 });
      if (loads.length > KEEP_LOADS) loads = loads.slice(-KEEP_LOADS);
    } catch (_) {}
  });
  child.on("error", (e) => { watching = false; console.warn("Costume watcher failed:", e.message); });
  child.on("exit", () => {
    process.removeListener("exit", stop);
    watching = false;
    setTimeout(startCostumeWatcher, RESTART_DELAY);
  });
}

// Vehicle number -> model file prefix. Vehicles come in small/medium/large threes, karts
// then bikes, each three one model: standard (df), then a to e. 23 Flame Runner = la_bike.
export function vehicleModel(vehicle) {
  if (!(vehicle >= 0 && vehicle < 36)) return null;
  const i = vehicle % 18;
  return `${"sml"[i % 3]}${["df", "a", "b", "c", "d", "e"][Math.floor(i / 3)]}_${vehicle < 18 ? "kart" : "bike"}`;
}

/**
 * costumeAt: the costume a racer of this character and vehicle loaded for the race that
 * began at raceStart (ms): its number, 0 for the base look, or null when it can't be known
 * (no watcher, or the race is still loading)
 */
export function costumeAt(code, vehicle, raceStart, now = Date.now()) {
  if (!watching || !code) return null;
  const model = vehicleModel(vehicle);
  const hit = [...loads].reverse().find((l) =>
    l.code === code && (!model || l.model === model) &&
    l.t >= raceStart - LOAD_BEFORE_RACE && l.t <= raceStart + LOAD_AFTER_RACE);
  if (hit) return hit.variant;
  return now > raceStart + LOAD_AFTER_RACE ? 0 : null;
}

// Your own names for costume slots, from costumes.json: { "rs-1": "My Character" }.
// Read again when the file changes, so a rename shows without a restart.
let overrides = {};
let overridesMtime = 0;

export function costumeOverride(code, variant) {
  try {
    const mtime = fs.statSync(COSTUMES_FILE).mtimeMs;
    if (mtime !== overridesMtime) {
      const parsed = JSON.parse(fs.readFileSync(COSTUMES_FILE, "utf8"));
      overrides = Object.fromEntries(Object.entries(parsed)
        .filter(([k, v]) => /^[a-z]+-\d+$/.test(k) && typeof v === "string" && v.trim())
        .map(([k, v]) => [k, v.trim()]));
      overridesMtime = mtime;
    }
  } catch (e) {
    if (e.code !== "ENOENT") console.warn(`${COSTUMES_FILE}: ${e.message}`);
    overrides = {}; overridesMtime = 0;
  }
  return overrides[`${code}-${variant}`] || null;
}
