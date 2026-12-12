#!/usr/bin/env python3
"""DOC-013 mutant: restore the pre-fix UTF-16 measurement in the handler."""
import sys, os, shutil
TARGET = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../../../src/mcp/tools/bb_doc/handler.ts"))
ORIG = TARGET + ".doc013.orig"
FIXED = 'const bytesOf = (payload: string): number => Buffer.byteLength(payload, "utf8")'
MUTANT = 'const bytesOf = (payload: string): number => payload.length'
action = sys.argv[1] if len(sys.argv) > 1 else "apply"
if action == "apply":
    shutil.copyfile(TARGET, ORIG)
    src = open(TARGET).read()
    if FIXED not in src:
        print("MUTANT: fixed shape not found"); sys.exit(2)
    open(TARGET, "w").write(src.replace(FIXED, MUTANT, 1))
    print("MUTANT APPLIED (UTF-16 length restored as the measurement)")
elif action == "revert":
    if not os.path.exists(ORIG):
        print("MUTANT: nothing to restore"); sys.exit(2)
    shutil.copyfile(ORIG, TARGET); os.remove(ORIG)
    print("MUTANT REVERTED (byte measurement restored)")
else:
    print("usage: apply-mutant-doc013.py apply|revert"); sys.exit(2)
