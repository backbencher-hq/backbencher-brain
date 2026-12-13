#!/usr/bin/env python3
"""DOC-016 mutant: stop recomputing the summary after the bounds run, restoring
the pre-fix sentence that described what the generator COLLECTED rather than
what the caller RECEIVES."""
import sys, os, shutil
TARGET = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../../../src/intelligence/documentation/doc-engine.ts"))
ORIG = TARGET + ".doc016.orig"
FIXED = "    result.summary = composeSummary(result)\n"
MUTANT = "    // MUTANT: summary left as the pre-trim sentence\n"
action = sys.argv[1] if len(sys.argv) > 1 else "apply"
if action == "apply":
    shutil.copyfile(TARGET, ORIG)
    src = open(TARGET).read()
    if FIXED not in src:
        print("MUTANT: fixed shape not found"); sys.exit(2)
    open(TARGET, "w").write(src.replace(FIXED, MUTANT, 1))
    print("MUTANT APPLIED (summary no longer recomputed)")
elif action == "revert":
    if not os.path.exists(ORIG):
        print("MUTANT: nothing to restore"); sys.exit(2)
    shutil.copyfile(ORIG, TARGET); os.remove(ORIG)
    print("MUTANT REVERTED (summary recomputed from the payload)")
else:
    print("usage: apply-mutant-doc016.py apply|revert"); sys.exit(2)
