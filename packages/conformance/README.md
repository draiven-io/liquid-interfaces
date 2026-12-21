# LIP conformance kit

Grades an agent against the Liquid Interfaces Protocol: it listens as a
coordinator, waits for the agent to connect and register, drives it through
the lifecycle, and reports per requirement whether it behaved as the
[specification](../../spec/lip/README.md) says.

It speaks only the protocol, so the agent can be written in any language.
Payloads are judged against the published [JSON Schemas](../../spec/lip/schemas/),
which the build copies next to the compiled kit.

## Running it

From the repository root:

```bash
npm install && npm run build
npm run conformance -- --port 9100
```

Then point your agent at `ws://127.0.0.1:9100`. The kit exits `0` when the
agent is conformant and `1` when it is not, or when no agent connects in time.

| Option | Default | |
|---|---|---|
| `--port <n>` | a free port | Port to listen on |
| `--host <addr>` | `127.0.0.1` | Bind address |
| `--wait <s>` | `60` | Seconds to wait for an agent to connect |
| `--timeout <s>` | `10` | Seconds to allow for each protocol exchange |
| `--json` | | Emit the report as JSON |
| `--schemas <dir>` | the bundled ones | Judge payloads by another set of schemas |

## Requirements

A **MUST** failure makes the implementation non-conformant. A **SHOULD**
failure is reported but does not fail the run.

| Id | Level | Requirement |
|---|---|---|
| `LIP-REG-001` | MUST | Sends `register` as the first message on a connection |
| `LIP-REG-002` | MUST | The register payload carries an agent_id and validates |
| `LIP-REG-003` | SHOULD | Declares at least one capability when registering |
| `LIP-VER-001` | MUST | Every message carries a protocol_version |
| `LIP-MSG-001` | MUST | Every message is a valid envelope |
| `LIP-MSG-002` | MUST | Each payload matches the schema for its message type |
| `LIP-MSG-003` | MUST | Uses only performatives defined by the protocol |
| `LIP-INT-001` | SHOULD | Responds to a matching `intent` with an `offer` |
| `LIP-EXE-001` | MUST | Does not execute before receiving `execute` |
| `LIP-EXE-002` | MUST | Emits `complete` when execution ends |
| `LIP-DIS-001` | MUST | Stops work for a session on `dissolve` |
| `LIP-ACK-001` | SHOULD | Keeps serving when `registered` never arrives |

`LIP-ACK-001` needs a coordinator that never acknowledges, so the command line
reports it as skipped. In-process, `checkSurvivesMissingAcknowledgement` runs
it against an agent you start.

## In tests

```js
import { LocalBus } from "liquid-interfaces/testing";
import { runAgentConformance } from "liquid-interfaces-conformance";

const bus = await new LocalBus().start();
// start your agent against bus.uri, then:
await bus.waitFor("register");
const report = await runAgentConformance(bus, { timeoutMs: 2_000 });
console.log(report.render());
```

`report.toJSON()` has the same shape as the `--json` output: `protocol_version`,
`agent_id`, `conformant`, and one `results` entry per requirement with its
`status` (`PASS`, `FAIL` or `SKIP`) and, when it did not pass, a `detail`.
