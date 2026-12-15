// Adventure Retail agent - durable scheduler (durable signals route, keyless-testable)
// Self-re-arming cron built on pi-durable defineTask + sleepUntil + tx.createTask (verified against
// installed 1.10.0 typings types.d.ts/tasks.d.ts/harness\types.d.ts, 2026-12-13).
//
// Keyless selftest:  node scheduler.mjs --in-ms 8000 --next-ms 86400000 --once
//   -> schedules a fire at +8s, fires (logs), schedules nothing more (--once), exits cleanly.
// Production (weekly, model-gated work happens in fire phase via conversation submit):
//   node scheduler.mjs --label weekly-report --in-ms <next Monday 09:00 epoch> --next-ms 604800000
//
// The fire phase here only LOGS (keyless). Real work (L1/L2 brief generation) is submitted to a
// conversation at fire time in v1.1 (needs model channel) - marked TODO below.

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { createRegistry, defineTask, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";

function arg(name, fallback) {
  const i = process.argv.indexOf("--" + name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const flag = (name) => process.argv.includes("--" + name);

const inMs = Number(arg("in-ms", "15000"));
const nextMs = Number(arg("next-ms", "604800000")); // default: weekly
const once = flag("once");
const label = arg("label", "ar-cron-selftest");
const dbPath = arg("db", "./ar-cron.sqlite");

// ArCron: sleeps until `input.at`, fires (logs + schedules next occurrence unless once), then terminal.
// defineTask takes ONE definition object (generics are TS-level only) - verified against 1.10.0 tasks.d.ts.
const ArCron = defineTask({
  name: "ar.cron",
  version: 1,
  initial: () => ({ phase: "wait" }),
  phases: {
    wait: (task, runtime, context) =>
      runtime.sleepUntil(task.input.at, { phase: "fire" }, context),
    fire: async (task, runtime, context) => {
      console.log("[AR-CRON FIRED]", task.input.label, "at", new Date().toISOString());
      // TODO(v1.1, needs model channel): submit work to the agent conversation here
      // (e.g. weekly brief via root conversation), then schedule next occurrence.
      if (!once) {
        await runtime.commit(
          (tx) => {
            void tx.createTask(
              ArCron,
              { at: Date.now() + nextMs, label: task.input.label },
              { ownership: { kind: "conversation" } },
            );
            return { status: "terminal", outcome: { status: "completed", result: null } };
          },
          context,
        );
        return;
      }
      await runtime.commit(
        () => ({ status: "terminal", outcome: { status: "completed", result: null } }),
        context,
      );
    },
  },
  abort: (_task, runtime, context) =>
    runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

const context = BACKGROUND_CONTEXT;
const models = createModels();
models.setProvider(openaiProvider()); // no call made in keyless selftest

const registry = createRegistry();
registry.install({ name: "ar-cron", tasks: [ArCron] });

const storage = await openNodeSqliteStorage(dbPath);
const harness = await Harness.open(storage, { models, registry }, context);
const root = await harness.root(context, {
  agent: { model: { provider: "openai", modelId: process.env.MODEL_ID || "gpt-4.1-mini" } },
});

const firstAt = Date.now() + inMs;
await root.commit(
  (tx) => tx.createTask(ArCron, { at: firstAt, label }, { ownership: { kind: "conversation" } }),
  context,
);
console.log("[AR-CRON SCHEDULED]", label, "fires at", new Date(firstAt).toISOString());
if (once) console.log("[AR-CRON] --once: no re-arm after fire");
harness.resume(); // durable timers keep the process alive until the wake

if (once) {
  const waitMs = inMs + 10000;
  setTimeout(() => {
    console.log("[AR-CRON] selftest window over, closing cleanly");
    void harness.close(context).then(() => process.exit(0));
  }, waitMs);
}
