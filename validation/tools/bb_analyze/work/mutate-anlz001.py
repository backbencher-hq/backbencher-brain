#!/usr/bin/env python3
"""mutate-anlz001.py — plant / revert the pre-fix published example (ANLZ-001).

`apply` restores exactly the shipped defect: an example that names `limit` on a
mode whose LIMIT_RULES entry says it takes none. It edits ONLY the live example
array entry — identified by its indentation and trailing comma — never the
comment above it that quotes the old example.

THAT DISTINCTION IS THE WHOLE POINT AND IT BIT TWICE. Two earlier versions of
this mutator matched the quoted example inside the explanatory comment, printed
"planted", and changed nothing: the gate then reported GREEN and looked like a
failed fix rather than a broken mutator. A mutator that reports success while
mutating nothing is the same false-green the gate exists to catch, so it now
verifies the file actually changed.

The gate must be RED under `apply` and GREEN under `revert`.
"""
import sys, pathlib

P = pathlib.Path("src/mcp/tools/bb_analyze/descriptor.ts")
LIVE_FIXED = '    { mode: "impact", target: "handleRequest" },\n'
LIVE_PLANTED = '    { mode: "impact", target: "handleRequest", limit: 50 },\n'

def main():
    action = sys.argv[1] if len(sys.argv) > 1 else "apply"
    before = P.read_text()
    if action == "apply":
        if LIVE_PLANTED in before:
            print("already planted"); return 0
        if LIVE_FIXED not in before:
            print("FAIL: live example line not found"); return 1
        after = before.replace(LIVE_FIXED, LIVE_PLANTED, 1)
        message = "planted: impact example carries limit:50 again"
    else:
        if LIVE_FIXED in before:
            print("already reverted"); return 0
        if LIVE_PLANTED not in before:
            print("FAIL: planted example line not found"); return 1
        after = before.replace(LIVE_PLANTED, LIVE_FIXED, 1)
        message = "reverted: example derived from LIMIT_RULES"
    if after == before:
        print("FAIL: mutation changed nothing"); return 1
    P.write_text(after)
    print(message)
    return 0

sys.exit(main())
