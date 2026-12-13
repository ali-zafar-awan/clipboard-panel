#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
#
# tools/headless/stop.sh — stop the headless test shell and its private bus,
# then delete the throwaway sandbox. Touches nothing else.

set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=env.sh
source "$HERE/env.sh" 2>/dev/null

pid="$(shellpid || true)"
[ -n "$pid" ] && kill $pid && echo "stopped headless shell $pid"
kpid="$(keyringpid || true)"
[ -n "$kpid" ] && kill "$kpid" && echo "stopped sandbox keyring $kpid"
[ -d "$SB" ] && touch "$SB/stop"
sleep 2
case "$SB" in
    */clipboard-panel-headless) rm -rf -- "$SB" ;;
esac
echo "sandbox removed"
