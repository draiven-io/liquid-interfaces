# LIP JSON Schemas

The machine-readable wire format of the Liquid Interfaces Protocol,
version **0.3.0**, in JSON Schema draft 2020-12.

| File | Describes |
|------|-----------|
| [`envelope.json`](envelope.json) | The envelope every message travels in |
| `<type>-payload.json` | The `payload` of each message type, from [`register`](register-payload.json) to [`event`](event-payload.json) |
| [`index.json`](index.json) | Maps each `message_type` to its payload schema |

Where the [specification](../README.md) and these schemas disagree, the
schemas are authoritative.

## Identifiers

Each `$id` (`https://liquidinterfaces.org/schemas/0.3.0/<file>`) is the
schema's canonical name, and `x-lip-version` carries the protocol version.
Resolve them from this directory; the URLs are names, not a service you can
rely on fetching.

## Validating a message

Check the message against the envelope, then its `payload` against the
schema `index.json` names for its `message_type`. In Python, with
[`jsonschema`](https://pypi.org/project/jsonschema/):

```python
import json
from pathlib import Path

from jsonschema import Draft202012Validator

SCHEMAS = Path("spec/lip/schemas")
load = lambda name: json.loads((SCHEMAS / name).read_text())
index = load("index.json")

def validate(message: dict) -> None:
    Draft202012Validator(load(index["envelope"])).validate(message)
    payload = load(index["payloads"][message["message_type"]])
    Draft202012Validator(payload).validate(message.get("payload", {}))
```

## Changing them

Through the [RFC process](../../../rfcs/README.md), like any other change to
the protocol. A change to the wire format updates these files in the same
pull request as the prose.
