#!/usr/bin/env python3
"""Plant / revert the GRPH-009 pre-fix mutant.

The defect: the walk can stop on its `timeBudgetMs`, publish a SAMPLE of the
edge set, and still report `totalsAreLowerBounds: false` — the one field whose
entire job is to say "a bound fired, so these counts are floors".

The mutant is the SHIPPED (defective) behaviour, so a prover that stays green on
it is proving nothing. It names the single line that decides the fact, so it
cannot silently stop applying when the surrounding code moves.
"""
import sys, pathlib

ENGINE = pathlib.Path(__file__).resolve().parents[4] / "src/intelligence/graph/graph-engine.ts"
FIXED = "  totalsAreLowerBounds = totalsAreLowerBounds || timeBudgetExhausted"
MUTANT = "  totalsAreLowerBounds = totalsAreLowerBounds // GRPH-009 mutant: the clock is not a bound"

def main() -> int:
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    text = ENGINE.read_text()
    if action == "apply":
        old, new = FIXED, MUTANT
    elif action == "revert":
        old, new = MUTANT, FIXED
    else:
        print("usage: apply-mutant-grph009.py apply|revert", file=sys.stderr)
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
