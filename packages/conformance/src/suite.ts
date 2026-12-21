/**
 * Check whether an agent implementation conforms to the Liquid Interfaces
 * Protocol.
 *
 * A specification only becomes a standard when a second implementation can be
 * built from it and shown to interoperate. Until then "LIP-compliant" is an
 * assertion nobody can check.
 *
 * The suite drives a candidate agent over a real WebSocket and reports, per
 * requirement, whether it behaved as the specification says it must. It
 * speaks only the protocol, so the agent under test can be written in any
 * language. Payloads are judged against the published JSON Schemas.
 *
 * Requirements are graded. A MUST failure means the implementation is not
 * conformant; a SHOULD failure is reported but does not fail the run.
 */

import type { Envelope } from "liquid-interfaces";
import { LocalBus, sleep, until } from "liquid-interfaces/testing";

import { ConformanceReport, type CheckResult } from "./report.js";
import { requirementById, REQUIREMENTS } from "./requirements.js";
import { loadSchemas, type SchemaSet } from "./schemas.js";

export interface SuiteOptions {
  /** How long to allow each protocol exchange. Default: 10 seconds. */
  timeoutMs?: number;
  /** The schemas to judge payloads by. Default: the bundled, published ones. */
  schemas?: SchemaSet;
}

/** What the lifecycle checks need answered before they can run. */
const LIFECYCLE = ["LIP-REG-001", "LIP-REG-002", "LIP-REG-003", "LIP-INT-001",
  "LIP-EXE-001", "LIP-EXE-002", "LIP-DIS-001"];

const inSession = (bus: LocalBus, sessionId: string): Envelope[] =>
  bus.messages.filter((e) => e.session_id === sessionId);

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

/** Registration checks. Returns false when nothing registered at all. */
function checkRegistration(bus: LocalBus, report: ConformanceReport): boolean {
  const first = bus.messages[0];
  if (!first) {
    report.record("LIP-REG-001", false, "the agent sent no messages");
    return false;
  }

  // LIP-REG-001 — register must come before anything else.
  report.record(
    "LIP-REG-001",
    first.message_type === "register",
    `first message was '${String(first.message_type)}', expected 'register'`,
  );

  const register = bus.of("register")[0];
  if (!register) {
    report.record("LIP-REG-002", false, "no register message was sent");
    report.skip("LIP-REG-003", "no registration to inspect");
    return false;
  }

  const payload = (register.payload ?? {}) as Record<string, unknown>;
  const agentId = typeof payload.agent_id === "string" ? payload.agent_id : "";
  report.agentId = agentId;
  report.record("LIP-REG-002", agentId !== "", "register payload carried no agent_id");

  const capabilities = Array.isArray(payload.capabilities) ? payload.capabilities : [];
  report.record(
    "LIP-REG-003",
    capabilities.length > 0,
    "registered with no capabilities, so nothing can ever be routed to it",
  );
  return true;
}

/** Drive intent → execute → complete and observe. */
async function checkLifecycle(
  bus: LocalBus,
  report: ConformanceReport,
  timeoutMs: number,
): Promise<void> {
  // LIP-INT-001 — an intent should draw an offer.
  const session = "conformance-lifecycle";
  bus.send("intent", session, {
    intent_text: "conformance probe: describe what you can do",
    context: {},
  });
  const offered = await until(
    () => inSession(bus, session).some((e) => e.message_type === "offer"),
    timeoutMs,
  );
  report.record(
    "LIP-INT-001",
    offered,
    "no offer was made for an intent (acceptable if no capability matched)",
  );

  // LIP-EXE-001 — nothing may complete before an execute is sent.
  const premature = inSession(bus, session).some((e) => e.message_type === "complete");
  report.record("LIP-EXE-001", !premature, "emitted 'complete' before receiving 'execute'");

  // LIP-EXE-002 — execution must end in a complete.
  if (!bus.connected) {
    report.skip("LIP-EXE-002", "agent unreachable: the connection closed");
    return;
  }
  const execSession = "conformance-execute";
  bus.send("execute", execSession, {
    execution_plan: { probe: true, context: {} },
    authorized_scopes: [],
    capability_id: "",
  });
  const completed = await until(
    () =>
      inSession(bus, execSession).some(
        (e) => e.message_type === "complete" && e.sender?.id === report.agentId,
      ),
    timeoutMs,
  );
  report.record(
    "LIP-EXE-002",
    completed,
    `no 'complete' within ${timeoutMs / 1000}s of 'execute'`,
  );
}

/** LIP-DIS-001 — dissolve ends work for its session. */
async function checkDissolution(
  bus: LocalBus,
  report: ConformanceReport,
  timeoutMs: number,
): Promise<void> {
  if (!bus.connected) {
    report.skip("LIP-DIS-001", "agent unreachable: the connection closed");
    return;
  }
  const session = "conformance-dissolve";
  bus.send("execute", session, {
    execution_plan: { probe: "long", context: {} },
    authorized_scopes: [],
  });
  await sleep(200);

  const before = inSession(bus, session).length;
  bus.send("dissolve", session, { reason: "conformance check" });
  await sleep(Math.min(timeoutMs, 2_000));
  const continued = inSession(bus, session).length - before;

  // A message already in flight when the dissolve was sent is not a
  // violation, so only sustained activity counts — this separates "finished
  // just in time" from "ignored the dissolve".
  report.record(
    "LIP-DIS-001",
    continued <= 1,
    `${continued} message(s) arrived for the session after 'dissolve'`,
  );
}

/** Structural checks over everything the agent sent. */
function checkMessages(bus: LocalBus, report: ConformanceReport, schemas: SchemaSet): void {
  // LIP-MSG-001 — frames that were not JSON, and JSON that is not an envelope.
  const invalid = bus.messages
    .map((e) => schemas.checkEnvelope(e))
    .filter((problem): problem is string => problem !== null);
  const problems = [
    ...(bus.malformed.length
      ? [`${bus.malformed.length} frame(s) were not JSON: ${bus.malformed[0]!.slice(0, 120)}`]
      : []),
    ...(invalid.length
      ? [`${invalid.length} message(s) were not valid envelopes: ${invalid[0]}`]
      : []),
  ];
  report.record("LIP-MSG-001", problems.length === 0, problems.join("; "));

  // LIP-MSG-003 — the set of performatives is closed.
  const known = new Set(schemas.messageTypes);
  const unknown = [...new Set(bus.messages.map((e) => String(e.message_type)))]
    .filter((t) => !known.has(t))
    .sort();
  report.record("LIP-MSG-003", unknown.length === 0, `undefined performatives: ${unknown.join(", ")}`);

  // LIP-VER-001 — a version on every message. A message without one is read
  // as 0.1.0, so an agent claiming a later version must send the field.
  const unversioned = bus.messages.filter((e) => !e.protocol_version).length;
  report.record("LIP-VER-001", unversioned === 0, `${unversioned} message(s) carried no protocol_version`);

  // LIP-MSG-002 — payloads match the schema for their type.
  const payloadErrors = bus.messages
    .filter((e) => known.has(String(e.message_type)))
    .map((e) => {
      const problem = schemas.checkPayload(String(e.message_type), e.payload ?? {});
      return problem && `${String(e.message_type)}: ${problem}`;
    })
    .filter((problem): problem is string => Boolean(problem));
  report.record("LIP-MSG-002", payloadErrors.length === 0, payloadErrors.slice(0, 3).join("; "));
}

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

/**
 * Run every check against whatever agent has registered on `bus`.
 *
 * The bus is supplied rather than created here so the caller decides how the
 * agent got there — started in-process, or connected from another process in
 * another language.
 */
export async function runAgentConformance(
  bus: LocalBus,
  options: SuiteOptions = {},
): Promise<ConformanceReport> {
  const schemas = options.schemas ?? loadSchemas();
  const timeoutMs = options.timeoutMs ?? 10_000;
  const report = new ConformanceReport(schemas.version);

  if (checkRegistration(bus, report)) {
    await checkLifecycle(bus, report, timeoutMs);
    await checkDissolution(bus, report, timeoutMs);
  } else {
    for (const id of LIFECYCLE) {
      if (!report.has(id)) report.skip(id, "the agent never registered");
    }
  }

  // Structural checks run last, over everything the agent sent while the
  // lifecycle checks were driving it.
  checkMessages(bus, report, schemas);

  // LIP-ACK-001 needs a bus that never acknowledges, so its own connection;
  // see checkSurvivesMissingAcknowledgement.
  if (!report.has("LIP-ACK-001")) report.skip("LIP-ACK-001", "not exercised in this run");

  return report;
}

/** Something the suite can start and stop: an agent under test. */
export interface StartedAgent {
  stop(): void | Promise<void>;
}

/**
 * LIP-ACK-001, which needs a coordinator that never answers `register`.
 *
 * A coordinator implementing LIP 0.1.0 does not send `registered` at all, so
 * an agent that refuses to run without one cannot talk to it. Give it a
 * function that starts your agent against the URI it is handed.
 */
export async function checkSurvivesMissingAcknowledgement(
  startAgent: (uri: string) => StartedAgent | Promise<StartedAgent>,
  options: { timeoutMs?: number } = {},
): Promise<CheckResult> {
  const bus = new LocalBus();
  bus.answerRegistrations = false;
  await bus.start();
  const agent = await startAgent(bus.uri);
  try {
    const registered = await until(() => bus.of("register").length > 0, options.timeoutMs ?? 5_000);
    return {
      requirement: requirementById("LIP-ACK-001"),
      passed: registered,
      skipped: false,
      detail: registered ? "" : "the agent did not register against an unacknowledging bus",
    };
  } finally {
    await agent.stop();
    await bus.stop();
  }
}

export { REQUIREMENTS };
