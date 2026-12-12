#!/usr/bin/env python3
"""DOC-015 mutant: restore the pre-fix resolver, whose `of()` never resolved a
file that was not in the constructor seed, so analysis-finding citations carried
`unknown` instead of the file's real verdict."""
import sys, os, shutil
TARGET = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../../../src/intelligence/documentation/doc-engine.ts"))
ORIG = TARGET + ".doc015.orig"
FIXED = """    const known = this.statuses.get(fileId)
    if (known !== undefined) return known
    this.resolve([fileId])
    return this.statuses.get(fileId) ?? "unknown\""""
MUTANT = """    return this.statuses.get(fileId) ?? "unknown\""""
action = sys.argv[1] if len(sys.argv) > 1 else "apply"
if action == "apply":
    shutil.copyfile(TARGET, ORIG)
    src = open(TARGET).read()
    if FIXED not in src:
        print("MUTANT: fixed shape not found"); sys.exit(2)
    open(TARGET, "w").write(src.replace(FIXED, MUTANT, 1))
    print("MUTANT APPLIED (seed-only resolver restored)")
elif action == "revert":
    if not os.path.exists(ORIG):
        print("MUTANT: nothing to restore"); sys.exit(2)
    shutil.copyfile(ORIG, TARGET); os.remove(ORIG)
    print("MUTANT REVERTED (on-demand resolve restored)")
else:
    print("usage: apply-mutant-doc015.py apply|revert"); sys.exit(2)
