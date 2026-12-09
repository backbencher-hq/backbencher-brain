#!/usr/bin/env python3
"""DOC-002 planted mutant: restore the shipped `callSiteKnown` fallback so a
symbol-less source end borrows the DOCUMENTED symbol's file and keeps the edge's
line number, producing a citation to a blank line. The gate MUST go RED."""
import sys, pathlib
target = pathlib.Path("src/intelligence/documentation/doc-engine.ts")
GREEN_ANCHOR = "      const callSiteKnown = Boolean(relationship.source_path)\n"
RED_ANCHOR = "      const callSiteKnown = Boolean(relationship.source_path) || !relationship.source_symbol_id\n"
s = target.read_text()
action = sys.argv[1] if len(sys.argv) > 1 else "apply"
if action == "apply":
    if GREEN_ANCHOR not in s:
        print("FAIL: green anchor not found"); sys.exit(2)
    target.write_text(s.replace(GREEN_ANCHOR, RED_ANCHOR, 1)); print("mutant APPLIED (pre-fix fallback restored)")
elif action == "revert":
    if RED_ANCHOR not in s:
        print("already green" if GREEN_ANCHOR in s else "FAIL: no anchor"); sys.exit(0 if GREEN_ANCHOR in s else 2)
    target.write_text(s.replace(RED_ANCHOR, GREEN_ANCHOR, 1)); print("mutant REVERTED (fix restored)")
else:
    print("usage: apply-mutant-doc002.py apply|revert"); sys.exit(2)
