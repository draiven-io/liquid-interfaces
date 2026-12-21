#!/usr/bin/env node
/**
 * lip-conformance — grade an agent, in any language, against the LIP
 * specification.
 *
 *   lip-conformance --port 9100
 *
 * then point the agent at the printed URI. Exits 0 when the agent is
 * conformant, 1 when it is not or when no agent connects in time.
 */

import { parseArgs } from "node:util";

import { LocalBus, sleep, until } from "liquid-interfaces/testing";

import { loadSchemas } from "./schemas.js";
import { runAgentConformance } from "./suite.js";

const HELP = `Usage: lip-conformance [options]

Listens as a coordinator, waits for an agent to connect and register, drives
it through the protocol lifecycle, and reports per requirement whether it
behaved as the specification says.

Options:
  --port <n>       Port to listen on (default: pick a free one)
  --host <addr>    Bind address (default: 127.0.0.1)
  --wait <s>       Seconds to wait for an agent to connect (default: 60)
  --timeout <s>    Seconds to allow for each protocol exchange (default: 10)
  --json           Emit the report as JSON
  --schemas <dir>  Judge payloads by the schemas in <dir> instead of the
                   bundled, published ones
  -h, --help       Show this help
`;

function seconds(value: string, flag: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) {
    process.stderr.write(`lip-conformance: ${flag} must be a number of seconds, got '${value}'\n`);
    process.exit(2);
  }
  return n;
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      port: { type: "string", default: "0" },
      host: { type: "string", default: "127.0.0.1" },
      wait: { type: "string", default: "60" },
      timeout: { type: "string", default: "10" },
      json: { type: "boolean", default: false },
      schemas: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    process.stdout.write(HELP);
    return 0;
  }

  const waitMs = seconds(values.wait, "--wait") * 1000;
  const timeoutMs = seconds(values.timeout, "--timeout") * 1000;
  const schemas = loadSchemas(values.schemas);

  const bus = await new LocalBus().start({ port: Number(values.port), host: values.host });
  try {
    if (!values.json) {
      process.stdout.write(
        `\n  LIP conformance suite (LIP ${schemas.version})\n` +
          `  Listening on ${bus.uri}\n` +
          "  Point your agent at that URI. Waiting…\n\n",
      );
    }

    if (!(await until(() => bus.of("register").length > 0, waitMs))) {
      process.stderr.write(`  ✗ Error: no agent connected within ${values.wait}s\n`);
      return 1;
    }

    // Let registration settle before driving the lifecycle.
    await sleep(300);
    const report = await runAgentConformance(bus, { timeoutMs, schemas });

    process.stdout.write(
      values.json ? `${JSON.stringify(report.toJSON(), null, 2)}\n` : `${report.render()}\n`,
    );
    return report.isConformant ? 0 : 1;
  } finally {
    await bus.stop();
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    process.stderr.write(`lip-conformance: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(2);
  },
);
