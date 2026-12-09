#!/usr/bin/env python3
"""mutate-anlz003.py — plant/revert the pre-fix test_quality answer (ANLZ-003).

`apply` removes the scope echo and the scopeEmpty declaration from the quality
engine, restoring exactly the shipped shape: an empty scoped answer that says
nothing about which path it searched.

The two operations are keyed on the FIELD BLOCK itself, not on surrounding
comment text, and every action is idempotent and verifies the file changed.
Earlier revisions of this mutator anchored on a neighbouring statement, missed
(the comment sat between them), and appended the block a second and third time
instead of restoring it — a mutator that corrupts a source file is worse than no
mutator, so this one asserts the block count before and after.
"""
import sys, pathlib

Q = pathlib.Path("src/intelligence/testing/quality.ts")
BLOCK = """      scope: normalizedScope,
      scopeEmpty: normalizedScope !== null && files.length === 0,
"""
ANCHOR = "field is always present and its absence never has to be inferred.\n"

def main():
    action = sys.argv[1] if len(sys.argv) > 1 else "apply"
    s = Q.read_text()
    present = s.count(BLOCK)
    if action == "apply":
        if present == 0:
            print("already planted"); return 0
        if present != 1:
            print(f"FAIL: expected exactly 1 field block, found {present} — refusing to corrupt the file"); return 1
        Q.write_text(s.replace(BLOCK, "", 1))
        print("planted: test_quality no longer echoes its scope")
    else:
        if present == 1:
            print("already reverted"); return 0
        if present != 0:
            print(f"FAIL: expected 0 field blocks while planted, found {present}"); return 1
        if ANCHOR not in s:
            print("FAIL: anchor comment not found — cannot restore the block safely"); return 1
        Q.write_text(s.replace(ANCHOR, ANCHOR + BLOCK, 1))
        print("reverted: scope echoed again")
    after = Q.read_text().count(BLOCK)
    expected = 0 if action == "apply" else 1
    if after != expected:
        print(f"FAIL: post-condition violated — block count {after}, expected {expected}"); return 1
    return 0

sys.exit(main())
