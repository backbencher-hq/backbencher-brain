#!/usr/bin/env python3
"""Plant / revert the GRPH-007 pre-fix mutant.

A saved copy of the fixed file is not evidence (it duplicates the source and
rots); this script is, because it names exactly the line that was wrong.

The mutation restores the SHIPPED behaviour: the engine still resolves the root
the same way, but the ambiguity declaration is no longer emitted on the payload.
That is the exact defect the row describes — one of N copies answered as if it
were the whole set — so a green prover on the mutant would prove the assertion
vacuous.
"""
import sys, pathlib

ENGINE = pathlib.Path(__file__).resolve().parents[4] / "src/intelligence/graph/graph-engine.ts"
FIXED = "    rootResolution: rootMatch,"
MUTANT = "    rootResolution: undefined as any, // GRPH-007 mutant: declaration suppressed"

def main() -> int:
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    text = ENGINE.read_text()
    if action == "apply":
        old, new = FIXED, MUTANT
    elif action == "revert":
        old, new = MUTANT, FIXED
    else:
        print("usage: apply-mutant-grph007.py apply|revert", file=sys.stderr)
        return 2
    if text.count(old) != 1:
        print(f"refusing: expected exactly one match for the line this patch names, found {text.count(old)}. "
              "The tree is not in the state this patch assumes; nothing written.", file=sys.stderr)
        return 1
    ENGINE.write_text(text.replace(old, new))
    print(f"MUTANT {action.upper()} OK")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
