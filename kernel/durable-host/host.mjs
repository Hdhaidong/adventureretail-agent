// Adventure Retail agent - durable harness host (EXPERIMENTAL scaffold)
// Source of API usage: earendil-works/pi packages/durable/README.md quickstart (read via GitHub blob, 2026-12-13).
// NOT INSTALLED yet: run `npm install` in this directory first (pinned: pi-durable 1.10.0 stack).
// Red line: NO tools registered - conversation-only host (material outputs are written by the L2 CLI route,
// not by this process). This host demonstrates the persistence layer: SQLite conversations, crash recovery.
//
// Usage:
//   node host.mjs --task "your task" [--system path\to\system-prompt.md] [--db .\session.sqlite]
//   Omitting --task resumes/prints state. API key: standard provider env vars (e.g. OPENAI_API_KEY),
//   or point models at your magpie proxy (see README "magpie" section).

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { AssistantEntry, createRegistry, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { readFileSync } from "node:fs";

function arg(name, fallback) {
  const i = process.argv.indexOf("--" + name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const task = arg("task", null);
const systemFile = arg("system", null);
const dbPath = arg("db", "./ar-session.sqlite");

// Key check only gates model calls (with --task). Storage/harness-open selftest runs keyless.
if (task && !process.env.OPENAI_API_KEY) {
  console.error("No OPENAI_API_KEY in env. Set your provider key (or adapt models: see README).");
  process.exit(1);
}

const context = BACKGROUND_CONTEXT;
const models = createModels();
models.setProvider(openaiProvider()); // reads OPENAI_API_KEY; swap for custom provider to use magpie :3425

const registry = createRegistry();
if (systemFile) {
  const sys = readFileSync(systemFile, "utf8");
  registry.register?.({
    name: "ar-agent",
    systemPrompt: sys,
  });
}

const storage = await openNodeSqliteStorage(dbPath);
const harness = await Harness.open(storage, { models, registry }, context);
const root = await harness.root(context, {
  agent: { model: { provider: "openai", modelId: process.env.MODEL_ID || "gpt-4.1-mini" } },
});

if (!task) {
  console.log("Durable host is up. Storage:", dbPath);
  console.log("Conversation id:", root.id);
  console.log("Re-run with --task \"...\" to submit. Crash-safe: state was checkpointed.");
  await harness.close(context);
  process.exit(0);
}

const submission = await root.submit({ type: "input", content: task }, context);
const settled = await submission.wait(context);

if (settled.status === "done" && settled.type === "input") {
  const answer = settled.answer;
  console.log("--- answer ---");
  console.log(answer?.model?.[0] ?? "(no text)");
  await root.commit((tx) => tx.entry(AssistantEntry, settled.answer), context);
} else {
  console.error("run did not answer:", settled.status, settled.unansweredReason ?? "");
}
await harness.close(context);
