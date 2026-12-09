#!/usr/bin/env python3
"""mutate-sys010.py — plant/revert the pre-fix ambiguity REMEDIATION defect.

`apply` removes `file` from the accepted options again, restoring the shipped
contradiction: the answer tells the caller to "Re-ask with `file` to name another
copy" and the tool then refuses that exact argument.
"""
import sys, pathlib

H = pathlib.Path("src/mcp/tools/bb_analyze/handler.ts")
FIXED = 'const allowed = new Set(["mode", "target", "filePath", "limit", "includeTests", "maxDepth", "file"])'
PLANTED = 'const allowed = new Set(["mode", "target", "filePath", "limit", "includeTests", "maxDepth"])'

def main():
    action = sys.argv[1] if len(sys.argv) > 1 else "apply"
    s = H.read_text()
    if action == "apply":
        if PLANTED in s:
            print("already planted"); return 0
        if FIXED not in s:
            print("FAIL: allowed set not found"); return 1
        H.write_text(s.replace(FIXED, PLANTED, 1))
        print("planted: `file` refused again, so the remediation is unhonourable")
    else:
        if FIXED in s:
            print("already reverted"); return 0
        if PLANTED not in s:
            print("FAIL: planted allowed set not found"); return 1
        H.write_text(s.replace(PLANTED, FIXED, 1))
        print("reverted: `file` accepted")
    return 0

sys.exit(main())
