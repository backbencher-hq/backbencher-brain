#!/usr/bin/env python3
"""DOC-001 planted mutant: restore the pre-fix citation shape (id encodes the span,
structured fields carry start only), so the gate MUST go RED. apply|revert."""
import sys, pathlib
target = pathlib.Path("src/intelligence/documentation/doc-engine.ts")
GREEN = """      lineEnd: end && end !== start ? end : undefined,
"""
RED = ""
s = target.read_text()
action = sys.argv[1] if len(sys.argv) > 1 else "apply"
if action == "apply":
    if GREEN not in s:
        print("FAIL: green anchor not found — file already mutated?"); sys.exit(2)
    target.write_text(s.replace(GREEN, RED, 1)); print("mutant APPLIED (pre-fix shape restored)")
elif action == "revert":
    anchor = "      evidence: `Public ${symbol.symbol_type} ${symbol.name}`, fileId: String(symbol.source_file_id ?? \"\"),"
    if GREEN in s:
        print("already green"); sys.exit(0)
    if anchor not in s:
        print("FAIL: revert anchor not found"); sys.exit(2)
    target.write_text(s.replace(anchor, GREEN + anchor, 1)); print("mutant REVERTED (fix restored)")
else:
    print("usage: apply-mutant-doc001.py apply|revert"); sys.exit(2)
