#!/usr/bin/env python3
"""Check that every entity used by the dashboards exists in a running Home Assistant.

Usage: HA_TOKEN=<long-lived token> tools/check_entities.py http://homeassistant.local:8123

Reads the states only (GET /api/states); disabled entities have no state and are reported as missing.
"""

import json
import os
from pathlib import Path
import re
import sys
import urllib.request

DASHBOARDS = Path(__file__).resolve().parent.parent / "dashboards"
ENTITY = re.compile(r"\b((?:binary_sensor|sensor)\.[a-z0-9_]+)\b")


def dashboard_entities() -> dict[str, set[str]]:
    """Return each entity ID with the dashboard files that use it."""
    found: dict[str, set[str]] = {}
    for path in sorted(DASHBOARDS.rglob("*.yaml")):
        for entity_id in ENTITY.findall(path.read_text(encoding="utf-8")):
            found.setdefault(entity_id, set()).add(str(path.relative_to(DASHBOARDS)))
    return found


def ha_states(url: str, token: str) -> dict[str, str]:
    request = urllib.request.Request(
        f"{url.rstrip('/')}/api/states",
        headers={"Authorization": f"Bearer {token}"},
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        return {item["entity_id"]: item["state"] for item in json.load(response)}


def main() -> int:
    if len(sys.argv) != 2 or not os.environ.get("HA_TOKEN"):
        print(__doc__.strip(), file=sys.stderr)
        return 2
    states = ha_states(sys.argv[1], os.environ["HA_TOKEN"])
    used = dashboard_entities()
    missing = [e for e in sorted(used) if e not in states]
    unavailable = [e for e in sorted(used) if states.get(e) in ("unavailable", "unknown")]
    for entity_id in missing:
        print(f"MISSING      {entity_id}  ({', '.join(sorted(used[entity_id]))})")
    for entity_id in unavailable:
        print(f"UNAVAILABLE  {entity_id}  ({states[entity_id]})")
    print(f"{len(used)} entities, {len(missing)} missing, {len(unavailable)} unavailable")
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
