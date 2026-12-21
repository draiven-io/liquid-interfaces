/**
 * The suite, tested against agents whose verdict is known in advance: the
 * SDK's own agent, which must pass, and hand-written ones that break one rule
 * each, which must be caught by exactly that rule.
 *
 * These run against `dist/`, so what is tested is what the CLI runs —
 * including the schemas copied next to it.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { after, describe, it } from "node:test";

import { LipAgent, SILENT_LOGGER } from "liquid-interfaces";
import { LocalBus, sleep } from "liquid-interfaces/testing";
import WebSocket from "ws";

import {
  checkSurvivesMissingAcknowledgement,
  loadSchemas,
  REQUIREMENTS,
  runAgentConformance,
} from "../dist/index.js";

const FAST = { timeoutMs: 1_000 };

/** The SDK's agent with one capability: the conforming baseline. */
function sdkAgent(uri, agentId = "conformance-test-agent") {
  return new LipAgent(
    { agentId, coordinatorUri: uri, logger: SILENT_LOGGER },
    {
      capabilities: () => [{ capability_id: "forecast", description: "Weather forecast" }],
      async executeTask(_plan, _context, signal) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, 50);
          signal.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new Error("aborted"));
          });
        });
        return { forecast: "sunny" };
      },
    },
  );
}

/** A hand-written agent that sends exactly these frames and nothing else. */
async function rawAgent(uri, frames) {
  const ws = new WebSocket(uri);
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  for (const frame of frames) ws.send(typeof frame === "string" ? frame : JSON.stringify(frame));
  await sleep(100);
  return ws;
}

let sequence = 0;
const envelope = (message_type, payload, overrides = {}) => ({
  protocol_version: "0.3.0",
  message_id: `raw-${(sequence += 1)}`,
  session_id: "",
  message_type,
  timestamp: new Date().toISOString(),
  sender: { kind: "agent", id: "raw-agent" },
  trace: { trace_id: "", span_id: "" },
  payload,
  ...overrides,
});

const statuses = (report) =>
  Object.fromEntries(report.toJSON().results.map((r) => [r.id, r.status]));

/** Run the suite against whatever `connect` puts on a fresh bus. */
async function grade(connect) {
  const bus = await new LocalBus().start();
  const agent = await connect(bus.uri);
  try {
    await sleep(150);
    return await runAgentConformance(bus, FAST);
  } finally {
    await (agent.stop?.() ?? agent.close?.());
    await bus.stop();
  }
}

describe("a conforming agent", () => {
  it("passes every requirement the run exercises", async () => {
    const report = await grade((uri) => {
      const agent = sdkAgent(uri);
      void agent.runForever();
      return agent;
    });

    assert.equal(report.agentId, "conformance-test-agent");
    assert.equal(report.isConformant, true, report.render());
    const expected = Object.fromEntries(REQUIREMENTS.map((r) => [r.id, "PASS"]));
    expected["LIP-ACK-001"] = "SKIP";
    assert.deepEqual(statuses(report), expected);
  });

  it("keeps serving when `registered` never arrives (LIP-ACK-001)", async () => {
    const result = await checkSurvivesMissingAcknowledgement((uri) => {
      const agent = sdkAgent(uri, "ack-probe");
      void agent.runForever();
      return agent;
    });
    assert.equal(result.passed, true, result.detail);
  });
});

describe("a non-conforming agent", () => {
  it("is caught when it does not register first, or registers with no agent_id", async () => {
    const report = await grade((uri) =>
      rawAgent(uri, [envelope("event", { event_type: "hello" }), envelope("register", {})]),
    );
    const status = statuses(report);

    assert.equal(report.isConformant, false);
    assert.equal(status["LIP-REG-001"], "FAIL");
    assert.equal(status["LIP-REG-002"], "FAIL");
    assert.equal(status["LIP-MSG-002"], "FAIL", "the schema requires agent_id");
    assert.equal(status["LIP-EXE-002"], "FAIL", "it never answers execute");
  });

  it("is caught sending frames that are not envelopes, or made-up performatives", async () => {
    const report = await grade((uri) =>
      rawAgent(uri, [
        envelope("register", { agent_id: "raw-agent" }),
        "not json at all",
        envelope("teleport", {}),
      ]),
    );
    const results = Object.fromEntries(report.toJSON().results.map((r) => [r.id, r]));

    assert.equal(results["LIP-MSG-001"].status, "FAIL");
    assert.match(results["LIP-MSG-001"].detail, /not JSON/);
    assert.match(results["LIP-MSG-001"].detail, /not valid envelopes/);
    assert.equal(results["LIP-MSG-003"].status, "FAIL");
    assert.match(results["LIP-MSG-003"].detail, /teleport/);
    assert.equal(results["LIP-REG-003"].status, "FAIL", "no capabilities declared");
  });

  it("is caught sending messages without a protocol_version", async () => {
    const unversioned = envelope("register", { agent_id: "raw-agent" });
    delete unversioned.protocol_version;
    const report = await grade((uri) => rawAgent(uri, [unversioned]));

    assert.equal(statuses(report)["LIP-VER-001"], "FAIL");
  });

  it("that never registers gets exactly one result per requirement", async () => {
    const report = await grade((uri) => rawAgent(uri, []));
    const ids = report.toJSON().results.map((r) => r.id);

    assert.deepEqual([...ids].sort(), REQUIREMENTS.map((r) => r.id).sort());
    assert.equal(statuses(report)["LIP-REG-001"], "FAIL");
    assert.equal(statuses(report)["LIP-EXE-002"], "SKIP");
  });
});

describe("the bundled schemas", () => {
  it("are the published ones, byte for byte", () => {
    const published = new URL("../../../spec/lip/schemas/", import.meta.url);
    const bundled = new URL("../dist/schemas/", import.meta.url);
    const names = readdirSync(published).filter((n) => n.endsWith(".json"));

    assert.ok(names.length > 0);
    for (const name of names) {
      assert.equal(
        readFileSync(new URL(name, bundled), "utf8"),
        readFileSync(new URL(name, published), "utf8"),
        `${name} differs from spec/lip/schemas`,
      );
    }
  });

  it("define the performatives and version the report states", () => {
    const index = JSON.parse(
      readFileSync(new URL("../../../spec/lip/schemas/index.json", import.meta.url), "utf8"),
    );
    const schemas = loadSchemas();

    assert.equal(schemas.version, index["x-lip-version"]);
    assert.deepEqual([...schemas.messageTypes].sort(), Object.keys(index.payloads).sort());
  });
});

describe("the CLI", () => {
  const cli = new URL("../dist/cli.js", import.meta.url).pathname;

  function run(args) {
    const child = spawn(process.execPath, [cli, ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    const exited = new Promise((resolve) => child.on("exit", (code) => resolve(code)));
    return { child, exited, out: () => stdout, err: () => stderr };
  }

  it("grades an agent that connects to the URI it prints", async () => {
    const proc = run(["--wait", "10", "--timeout", "2"]);
    let uri;
    for (let i = 0; i < 100 && !uri; i += 1) {
      uri = proc.out().match(/Listening on (ws:\/\/\S+)/)?.[1];
      await sleep(50);
    }
    assert.ok(uri, `no URI printed: ${proc.out()}`);

    const agent = sdkAgent(uri, "cli-probe");
    void agent.runForever();
    try {
      assert.equal(await proc.exited, 0, proc.out() + proc.err());
      assert.match(proc.out(), /CONFORMANT/);
      assert.match(proc.out(), /agent cli-probe/);
    } finally {
      await agent.stop();
    }
  });

  it("fails when no agent connects in time", async () => {
    const proc = run(["--wait", "0.5"]);
    assert.equal(await proc.exited, 1);
    assert.match(proc.err(), /no agent connected within 0\.5s/);
  });
});

after(async () => {
  // node:test keeps the process alive if a stray timer survives a failure.
  await sleep(50);
});
