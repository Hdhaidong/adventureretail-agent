// Adventure Retail agent - durable MULTI-AGENT task graph (pattern-4, keyless-testable)
// Verified against installed pi-durable 1.10.0 typings (2026-12-13):
//   tx.createTask(task, input, { ownership: { kind: "task", taskId } })   -> child tasks owned by orchestrator
//   NextTaskState waiting { status:"waiting", phase, on: TaskId[], policy: "allSettled" }  -> graph join
//   runtime.ownedTasks() / runtime.outcomes(ids) / runtime.waitForTask(id)
//
// Topology: Orchestrator ("ar.orchestrator") spawns N Workers ("ar.worker");
//   each worker reads a repo file and writes a summary to runs\multi-agent\<name>.md;
//   orchestrator parks on allSettled, then aggregates into runs\multi-agent\_report.md.
// Workers here do deterministic FILE work (keyless). LLM reasoning slots in at the same
// phase once a model channel exists (submit to the worker's conversation / agent()).
//
// Usage:
//   node multi-agent.mjs                 (spawns 2 workers, joins, writes report, exits)
//   node multi-agent.mjs --db x.sqlite   (custom storage)

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { createRegistry, defineTask, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

function arg(name, fallback) {
  const i = process.argv.indexOf("--" + name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const repo = "C:\\Users\\HD\\adventure-retail";
const outDir = join(repo, "runs", "multi-agent");
mkdirSync(outDir, { recursive: true });

const dbPath = arg("db", "./ar-multi.sqlite");
const flag = (name) => process.argv.includes("--" + name);

// Worker: reads one repo file, writes a summary file, terminal with a one-line result.
const WorkerTask = defineTask({
  name: "ar.worker",
  version: 1,
  initial: () => ({ phase: "run" }),
  phases: {
    run: async (task, runtime, context) => {
      const { name, file } = task.input;
      const lines = readFileSync(file, "utf8").split(/\r?\n/);
      const summary = [
        `# worker ${name}`,
        `file: ${file}`,
        `lines: ${lines.length}`,
        `head: ${lines.slice(0, 3).join(" / ").slice(0, 200)}`,
      ].join("\n");
      writeFileSync(join(outDir, `${name}.md`), summary, "utf8");
      console.log(`[worker ${name}] done -> ${name}.md (${lines.length} lines read)`);
      await runtime.commit(
        () => ({ status: "terminal", outcome: { status: "completed", result: `${name}: ${lines.length} lines` } }),
        context,
      );
    },
  },
  abort: (_t, runtime, context) =>
    runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

// Orchestrator: spawns workers (owned by THIS task), parks on allSettled, aggregates.
const OrchestratorTask = defineTask({
  name: "ar.orchestrator",
  version: 1,
  initial: () => ({ phase: "spawn" }),
  phases: {
    spawn: async (task, runtime, context) => {
      console.log(`[orchestrator] spawn phase entered (taskId=${JSON.stringify(runtime.taskId)})`);
      const ids = [];
      try {
        await runtime.commit(
          async (tx) => {
            for (const w of task.input.workers) {
              await tx.createTask(
                WorkerTask,
                { name: w.name, file: w.file },
                { ownership: { kind: "task", taskId: runtime.taskId } },
              );
              console.log(`  created worker ${w.name}`);
            }
            // park THIS task on the children: durable join (allSettled) — checkpoint S is REQUIRED
            return { status: "waiting", phase: "join", checkpoint: { phase: "join" }, on: ids, policy: "allSettled" };
          },
          context,
        );
        console.log(`[orchestrator] spawned workers, parked on allSettled`);
      } catch (e) {
        console.error(`[orchestrator] spawn FAILED: ${e.message}`);
        throw e;
      }
    },
    join: async (task, runtime, context) => {
      console.log(`[orchestrator] join phase entered (wake delivered)`);
      try {
        const parts = [];
        for (const w of task.input.workers) {
          const f = join(outDir, `${w.name}.md`);
          const ok = readFileSync(f, "utf8");
          parts.push(`- ${w.name}: ${ok.split("\n")[0]}`);
        }
        const report = [
          "# Multi-agent run report",
          `orchestrator: ${JSON.stringify(runtime.taskId)}`,
          `workers joined: ${parts.length}/${task.input.workers.length}`,
          ...parts,
        ].join("\n");
        writeFileSync(join(outDir, "_report.md"), report, "utf8");
        console.log(`[orchestrator] joined ${parts.length} workers -> _report.md`);
        await runtime.commit(
          () => ({ status: "terminal", outcome: { status: "completed", result: "report written" } }),
          context,
        );
        console.log(`[orchestrator] terminal committed`);
      } catch (e) {
        console.error(`[orchestrator] join FAILED: ${e.message}`);
        throw e;
      }
    },
  },
  abort: (_t, runtime, context) =>
    runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

const context = BACKGROUND_CONTEXT;
process.on("unhandledRejection", (e) => console.error("[unhandledRejection]", e?.message ?? e));
const models = createModels();
models.setProvider(openaiProvider()); // no model call in keyless graph test

const registry = createRegistry();
registry.install({ name: "ar-multi", tasks: [WorkerTask, OrchestratorTask] });

const storage = await openNodeSqliteStorage(arg("db", "./ar-multi.sqlite"));
const harness = await Harness.open(
  storage,
  {
    models,
    registry,
    onReport: (r) => console.error(`[durable report] kind=${r.kind} ${r.extension ?? ""} ${JSON.stringify(r.task ?? null)} ${(r.error && r.error.message) || ""}`),
  },
  context,
);
const root = await harness.root(context, {
  agent: { model: { provider: "openai", modelId: process.env.MODEL_ID || "gpt-4.1-mini" } },
});

const workers = [
  { name: "kernel-readme", file: join(repo, "routes", "pi", "kernel-README.md") },
  { name: "version", file: join(repo, "VERSION") },
];

if (!flag("resume")) {
  await root.commit(
    (tx) =>
      tx.createTask(
        OrchestratorTask,
        { workers },
        { ownership: { kind: "conversation" } },
      ),
    context,
  );
  console.log("[main] orchestrator task created");
} else {
  console.log("[main] --resume: reopening existing storage (crash recovery)");
}
harness.resume(); // start the task scheduler (commit alone does not wake it)
console.log("[main] durable graph running (keyless)");

// keyless test window: graph should finish in ~1-2s; then close cleanly
setTimeout(() => {
  console.log("[main] window over, closing");
  void harness.close(context).then(() => process.exit(0));
}, 15000);
