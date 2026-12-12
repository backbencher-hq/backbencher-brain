#!/usr/bin/env python3
# ─────────────────────────────────────────────────────────────────────────────
# Author: Muhammad Ishaq Khan
#
# WHAT THIS FILE IS — the ANLZ-016 planted mutant. It re-adds `callers` to the
#   executable mode set WITHOUT the retirement guard, i.e. it restores exactly the
#   pre-cut state the row removed.
# WHICH TOOL IT SERVES — bb_analyze.
# WHY IT EXISTS — §0.2 gate 4: a per-tool gate must be shown RED on a planted
#   mutant BEFORE it is accepted GREEN. A matrix that only ever grew with the
#   contract would have gone on proving the 11-mode surface forever, which is the
#   state this row was filed to end. This mutant makes the gate fail, proving the
#   gate reads the contract rather than a copy of it that happens to agree.
#
# THE PLANT: append `"callers"` to ANALYZE_MODES in contract.ts. Nothing else.
#   The retirement entry for `callers` STAYS, so the mutant is the specific
#   inconsistency the campaign keeps finding — a mode in the executable set that
#   the contract simultaneously declares retired. The matrix must catch it on
#   `no retired mode is still in the contract` and on the 7-mode count.
#
# Usage:
#   python3 work/mutate-anlz016.py apply     # plant it
#   python3 work/mutate-anlz016.py revert    # put it back
#   python3 work/mutate-anlz016.py status    # which state are we in
# ─────────────────────────────────────────────────────────────────────────────
import sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parents[4]
CONTRACT = ROOT / "src/mcp/tools/bb_analyze/contract.ts"
MARKER = '  "callers",\n  "dependencies",'  # planted form
CLEAN = '  "dependencies",'                  # shipped form
# The mode's LIMIT rule goes back too, so the plant type-checks and the matriX
# actually RUNS against an 8-mode contract. A mutant that cannot compile proves
# nothing about the gate — `tsc` would be the thing going red, not the matrix.
LIMIT_SHIPPED = '  dependencies: { applies: true, unit: "files", defaultLimit: 20, ceiling: 2_000 },'
LIMIT_PLANTED = ('  callers: { applies: true, unit: "edges per direction", defaultLimit: 25, ceiling: 5_000 },\n'
                 '  dependencies: { applies: true, unit: "files", defaultLimit: 20, ceiling: 2_000 },')


def status(text: str) -> str:
    return "MUTATED" if MARKER in text else "CLEAN"


def main() -> int:
    action = sys.argv[1] if len(sys.argv) > 1 else "status"
    text = CONTRACT.read_text()
    current = status(text)

    if action == "status":
        print(f"ANLZ-016 mutant: {current}")
        return 0

    if action == "apply":
        if current == "MUTATED":
            print("ANLZ-016 mutant: ALREADY MUTATED (no change)")
            return 0
        if CLEAN not in text:
            print("ANLZ-016 mutant: CANNOT PLANT — the shipped form was not found", file=sys.stderr)
            return 2
        if LIMIT_SHIPPED not in text:
            print("ANLZ-016 mutant: CANNOT PLANT — the limit rule anchor was not found", file=sys.stderr)
            return 2
        text = text.replace(CLEAN, MARKER, 1).replace(LIMIT_SHIPPED, LIMIT_PLANTED, 1)
        CONTRACT.write_text(text)
        print("ANLZ-016 mutant: APPLIED — 'callers' is back in ANALYZE_MODES (with a limit rule) while RETIRED_MODES still names it")
        return 0

    if action == "revert":
        if current == "CLEAN":
            print("ANLZ-016 mutant: ALREADY CLEAN (no change)")
            return 0
        text = text.replace(MARKER, CLEAN, 1).replace(LIMIT_PLANTED, LIMIT_SHIPPED, 1)
        CONTRACT.write_text(text)
        print("ANLZ-016 mutant: REVERTED — 'callers' is out of the executable set again")
        return 0

    print(f"unknown action {action!r}; expected apply|revert|status", file=sys.stderr)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
