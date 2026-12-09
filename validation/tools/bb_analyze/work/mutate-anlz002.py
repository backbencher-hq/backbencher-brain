#!/usr/bin/env python3
"""mutate-anlz002.py — plant/revert the pre-fix hardcoded walk depth (ANLZ-002).

`apply` restores the shipped shape: the call-graph walk depth is the literal 3,
the default, and `maxDepth` is not an accepted option. The verifier must go RED.
"""
import sys, pathlib

H = pathlib.Path("src/mcp/tools/bb_analyze/handler.ts")
FIXED_CALL = "          maxDepth: walkDepth,"
PLANTED_CALL = "          maxDepth: 3,"
FIXED_ALLOWED = 'const allowed = new Set(["mode", "target", "filePath", "limit", "includeTests", "maxDepth"])'
PLANTED_ALLOWED = 'const allowed = new Set(["mode", "target", "filePath", "limit", "includeTests"])'

def swap(s, a, b):
    if a not in s:
        return None
    return s.replace(a, b, 1)

def main():
    action = sys.argv[1] if len(sys.argv) > 1 else "apply"
    s = H.read_text()
    if action == "apply":
        if PLANTED_CALL in s and PLANTED_ALLOWED in s:
            print("already planted"); return 0
        after = swap(s, FIXED_CALL, PLANTED_CALL)
        if after is None:
            print("FAIL: depth call site not found"); return 1
        after = swap(after, FIXED_ALLOWED, PLANTED_ALLOWED)
        if after is None:
            print("FAIL: allowed set not found"); return 1
        msg = "planted: walk depth hardcoded to 3 and maxDepth not accepted"
    else:
        if FIXED_CALL in s and FIXED_ALLOWED in s:
            print("already reverted"); return 0
        after = swap(s, PLANTED_CALL, FIXED_CALL)
        if after is None:
            print("FAIL: planted call site not found"); return 1
        after = swap(after, PLANTED_ALLOWED, FIXED_ALLOWED)
        if after is None:
            print("FAIL: planted allowed set not found"); return 1
        msg = "reverted: depth declared and parameterised"
    if after == s:
        print("FAIL: mutation changed nothing"); return 1
    H.write_text(after)
    print(msg)
    return 0

sys.exit(main())
