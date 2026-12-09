#!/usr/bin/env python3
"""mutate-matrix.py — plant/revert a defect the MATRIX gate must catch.

`apply` restores a parameter that is accepted and SILENTLY IGNORED: the walk
depth is read but not forwarded to the engine. This is the exact defect class the
matrix exists to find ("a parameter accepted and silently ignored is a defect"),
and it is invisible to any gate that only checks the call succeeds.
"""
import sys, pathlib

H = pathlib.Path("src/mcp/tools/bb_analyze/handler.ts")
FIXED = "          maxDepth: walkDepth,"
PLANTED = "          maxDepth: 3, // planted: accepted and ignored"

def main():
    action = sys.argv[1] if len(sys.argv) > 1 else "apply"
    s = H.read_text()
    if action == "apply":
        if PLANTED in s:
            print("already planted"); return 0
        if FIXED not in s:
            print("FAIL: call site not found"); return 1
        H.write_text(s.replace(FIXED, PLANTED, 1))
        print("planted: maxDepth accepted but silently ignored")
    else:
        if FIXED in s:
            print("already reverted"); return 0
        if PLANTED not in s:
            print("FAIL: planted call site not found"); return 1
        H.write_text(s.replace(PLANTED, FIXED, 1))
        print("reverted: maxDepth forwarded")
    return 0

sys.exit(main())
