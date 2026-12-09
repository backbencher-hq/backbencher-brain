#!/usr/bin/env python3
"""Plant / revert the GRPH-001 pre-fix mutant.

A saved copy of the fixed file is not evidence (it duplicates the source and
rots); this script is, because it names exactly the two lines that were wrong.
"""
import sys, pathlib

ENGINE = pathlib.Path(__file__).resolve().parents[4] / "src/intelligence/graph/graph-engine.ts"
CALLER_FIXED = '        if (children.some((c) => !visitedCallers.has(c))) depthCapped = true'
CALLER_MUTANT = '        if (children.some((c) => !visitedCallers.has(c))) noteReason("caller-depth-cap-reached")'
CALLEE_FIXED = '        if (children.some((c) => !visitedCallees.has(c.id))) depthCapped = true'
CALLEE_MUTANT = '        if (children.some((c) => !visitedCallees.has(c.id))) noteReason("callee-depth-cap-reached")'

def main() -> int:
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    text = ENGINE.read_text()
    if action == "apply":
        pairs = [(CALLER_FIXED, CALLER_MUTANT), (CALLEE_FIXED, CALLEE_MUTANT)]
    elif action == "revert":
        pairs = [(CALLER_MUTANT, CALLER_FIXED), (CALLEE_MUTANT, CALLEE_FIXED)]
    else:
        print("usage: apply-mutant.py apply|revert", file=sys.stderr)
        return 2
    for old, new in pairs:
        if text.count(old) != 1:
            print(f"refusing: expected exactly one match for the line this patch names, found {text.count(old)}. "
                  "The tree is not in the state this patch assumes; nothing written.", file=sys.stderr)
            return 1
        text = text.replace(old, new)
    ENGINE.write_text(text)
    print(f"MUTANT {action.upper()} OK")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
