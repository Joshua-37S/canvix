#!/bin/bash
set -euo pipefail
umask 077

project=$(cd "$(dirname "$0")/../.." && pwd -P)
volume='/Volumes/Fast Workspace'
internal=/System/Volumes/Data
agents="$HOME/Library/LaunchAgents"
state="$HOME/Library/Application Support/Canvix"
wrapper="$state/canvix-service.sh"
[[ $(/usr/bin/stat -f '%d' "$HOME/Library/Application Support") == "$(/usr/bin/stat -f '%d' "$internal")" ]]
[[ "$project" == "$volume/"* && "$(/usr/bin/stat -f '%d' "$project")" == "$(/usr/bin/stat -f '%d' "$volume")" ]]
uuid=$(/usr/sbin/diskutil info -plist "$volume" | /usr/bin/plutil -extract VolumeUUID raw -o - -)
/bin/bash "$project/scripts/macos/canvix-service.sh" verify "$project" "$volume" "$uuid" "$state"

mkdir -p "$state/backups" "$state/logs" "$agents"
chmod 700 "$state" "$state/backups" "$state/logs"
/usr/bin/install -m 700 "$project/scripts/macos/canvix-service.sh" "$wrapper"
/usr/bin/python3 - "$agents" "$state" "$wrapper" "$project" "$volume" "$uuid" <<'PY'
from pathlib import Path
import plistlib
import sys

agents, state, wrapper, project, volume, uuid = sys.argv[1:]
for action, suffix, schedule in (
    ("serve", "", {"RunAtLoad": True, "KeepAlive": True, "ThrottleInterval": 30}),
    ("backup", ".backup", {"StartCalendarInterval": {"Hour": 3, "Minute": 30}}),
):
    label = "com.ja.canvix" + suffix
    config = {
        "Label": label,
        "ProgramArguments": [wrapper, action, project, volume, uuid, state],
        "StandardOutPath": str(Path(state, "logs", label + ".log")),
        "StandardErrorPath": str(Path(state, "logs", label + ".error.log")),
        **schedule,
    }
    path = Path(agents, label + ".plist")
    pending = path.with_suffix(".pending")
    pending.write_bytes(plistlib.dumps(config))
    pending.replace(path)
    print(path)
PY
