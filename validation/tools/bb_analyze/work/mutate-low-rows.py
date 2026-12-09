#!/usr/bin/env python3
"""mutate-low-rows.py — plant/revert the pre-fix shape of ANLZ-004/005/006.

Each mutant restores exactly the shipped defect so the verifier must go RED on it:

  anlz006  the not-found summary loses `unvalidatedLinks`/`unvalidatedByReason`
  anlz005  `includeTests` is removed from `allowed` again (dead parameter: the
           engine still implements it, but validation rejects it before the
           handler can pass it through)
  anlz004  the unused run-history import is restored

Usage: mutate-low-rows.py <anlz004|anlz005|anlz006> <apply|revert>
Every action verifies the file actually changed on `apply` — a mutator that
reports success while mutating nothing is the false-green these gates exist to
catch (that bug bit the ANLZ-001 mutator twice).
"""
import sys, pathlib

HANDLER = pathlib.Path("src/mcp/tools/bb_analyze/handler.ts")
INTEL = pathlib.Path("src/intelligence/testing/test-intel.ts")

MUTANTS = {
    "anlz006": (
        INTEL,
        "depthCap, unvalidatedLinks: 0, unvalidatedByReason: {} },",
        "depthCap },",
    ),
    "anlz005": (
        HANDLER,
        'const allowed = new Set(["mode", "target", "filePath", "limit", "includeTests"])',
        'const allowed = new Set(["mode", "target", "filePath", "limit"])',
    ),
    # Keyed on the UNIQUE anchor line the dead import used to sit above, not on
    # `makeProvenance` — that string appears in handler bodies too, so a revert
    # anchored on it re-inserted the import at the wrong site and left a second
    # copy behind. The anchor is the line the import was adjacent to.
    "anlz004": (
        HANDLER,
        'import { generateDocumentation',
        'import { getAnalysisHistory, executeAnalysis } from "../../../intelligence/analysis/run-history"\nimport { generateDocumentation',
    ),
}

def main():
    if len(sys.argv) < 3:
        print("usage: mutate-low-rows.py <anlz004|anlz005|anlz006> <apply|revert>")
        return 2
    name, action = sys.argv[1], sys.argv[2]
    if name not in MUTANTS:
        print(f"unknown mutant {name}"); return 2
    path, fixed, planted = MUTANTS[name]
    s = path.read_text()
    if action == "apply":
        if planted in s:
            print(f"{name}: already planted"); return 0
        if fixed not in s:
            print(f"{name}: FAIL — fixed form not found in {path}"); return 1
        after = s.replace(fixed, planted, 1)
        msg = f"{name}: planted (pre-fix shape restored)"
    else:
        # Check the PLANTED form FIRST. The `fixed` anchor for anlz004 is a
        # substring that is present whether or not the mutant is applied, so
        # testing `fixed in s` first reported "already reverted" while the dead
        # import was still in the file — a mutator that lies about its own state,
        # which is how a second copy of the import survived two reverts.
        if planted not in s:
            print(f"{name}: already reverted"); return 0
        if fixed not in s:
            print(f"{name}: FAIL — fixed anchor not found in {path}"); return 1
        after = s.replace(planted, fixed, 1)
        msg = f"{name}: reverted (fix restored)"
    if after == s:
        print(f"{name}: FAIL — mutation changed nothing"); return 1
    path.write_text(after)
    print(msg)
    return 0

sys.exit(main())
