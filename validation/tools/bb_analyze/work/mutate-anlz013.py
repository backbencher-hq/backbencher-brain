#!/usr/bin/env python3
"""mutate-anlz013.py — plant/revert the pre-fix unbounded IN clause.

`apply` sets the batch size to an effectively-infinite value, which reproduces
the shipped defect exactly: one statement carrying every id, and SQLite throwing
`too many SQL variables` on a broad scope. Reverting restores the real ceiling.
"""
import sys, pathlib

C = pathlib.Path("src/intelligence/analysis/complexity.ts")
FIXED = "const SQL_PLACEHOLDER_CEILING = 32_766"
PLANTED = "const SQL_PLACEHOLDER_CEILING = 100_000_000"

def main():
    action = sys.argv[1] if len(sys.argv) > 1 else "apply"
    s = C.read_text()
    if action == "apply":
        if PLANTED in s:
            print("already planted"); return 0
        if FIXED not in s:
            print("FAIL: ceiling constant not found"); return 1
        C.write_text(s.replace(FIXED, PLANTED, 1))
        print("planted: one unbounded IN clause (pre-fix shape)")
    else:
        if FIXED in s:
            print("already reverted"); return 0
        if PLANTED not in s:
            print("FAIL: planted constant not found"); return 1
        C.write_text(s.replace(PLANTED, FIXED, 1))
        print("reverted: batching restored")
    return 0

sys.exit(main())
