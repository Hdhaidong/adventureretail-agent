// Inspect durable task graph states (keyless debugging aid)
import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(process.argv[2] || "./ar-multi.sqlite");
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((r) => r.name);
console.log("tables:", tables.join(","));
const tTable = tables.find((t) => /task/i.test(t) && !/log/i.test(t));
if (tTable) {
  const cols = db.prepare(`PRAGMA table_info(${tTable})`).all().map((c) => c.name);
  console.log(`[${tTable}] cols:`, cols.join(","));
  const rows = db.prepare(`SELECT * FROM ${tTable}`).all();
  for (const r of rows) {
    const pick = {};
    for (const k of ["id", "kind", "name", "phase", "state", "status", "owner"]) {
      if (k in r) pick[k] = typeof r[k] === "string" && r[k].length > 220 ? r[k].slice(0, 220) + "…" : r[k];
    }
    console.log(JSON.stringify(pick));
  }
}
