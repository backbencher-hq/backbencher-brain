#!/usr/bin/env python3
# ─────────────────────────────────────────────────────────────────────────────
# Author: Muhammad Ishaq Khan
#
# WHAT THIS FILE IS — the ANLZ-018 planted mutant. It breaks the TEST-LINKAGE
#   VALIDATOR, which is the property ANLZ-016 never touched.
# WHICH TOOL IT SERVES — bb_analyze: test_mapping / test_gaps / test_impact.
# WHY IT EXISTS — §0.2 gate 4, and the specific hazard the Lead named: THIRTEEN
#   gates in this campaign were caught unable to fail. ANLZ-016's mutants all
#   aimed at the MODE SET. This one aims at the mode's PRODUCT.
#
# THE PLANT — two variants, because there are two ways the contract can silently
#   stop holding and only one of them is obvious:
#
#   `accept`  — make `validateTestLink` accept an unprovable link. The row is then
#               PUBLISHED as test evidence even though the test cannot reach the
#               target. This is the dangerous direction: the tool would claim
#               "this test exercises that symbol" with nothing behind it.
#   `drop`    — make it reject everything. `unvalidatedLinks` would jump and the
#               published set would empty, i.e. the tool would answer "nothing is
#               tested" — the failure that tells a developer their change is safe.
#
# Usage:
#   python3 work/mutate-anlz018.py accept|drop|revert|status
# ─────────────────────────────────────────────────────────────────────────────
import sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parents[4]
ENGINE = ROOT / "src/intelligence/testing/test-intel.ts"

# The reachability decision, exactly as shipped.
CLEAN = "  const reachable = sameFile || (sameDirectory && PACKAGE_DIRECTORY_LANGUAGES.has(language)) || reachableByImport"

ACCEPT = ("  // ANLZ-018 PLANTED MUTANT (accept): reachability forced true, so an\n"
          "  // unprovable test link is published as though it were evidence.\n"
          "  const reachable = true")
DROP = ("  // ANLZ-018 PLANTED MUTANT (drop): reachability forced false, so EVERY test\n"
        "  // link is rejected and the tool reports that nothing is tested.\n"
        "  const reachable = false")

PLANTS = {"accept": ACCEPT, "drop": DROP}


def status(text: str) -> str:
    if ACCEPT in text:
        return "MUTATED-accept"
    if DROP in text:
        return "MUTATED-drop"
    if CLEAN in text:
        return "CLEAN"
    return "UNKNOWN"


def main() -> int:
    action = sys.argv[1] if len(sys.argv) > 1 else "status"
    text = ENGINE.read_text()
    current = status(text)

    if action == "status":
        print(f"ANLZ-018 mutant: {current}")
        return 0

    if action == "revert":
        if current == "CLEAN":
            print("ANLZ-018 mutant: ALREADY CLEAN (no change)")
            return 0
        if current not in ("MUTATED-accept", "MUTATED-drop"):
            print("ANLZ-018 mutant: CANNOT REVERT — the planted form was not found", file=sys.stderr)
            return 2
        planted = ACCEPT if current == "MUTATED-accept" else DROP
        ENGINE.write_text(text.replace(planted, CLEAN, 1))
        print("ANLZ-018 mutant: REVERTED — reachability is computed again")
        return 0

    if action in PLANTS:
        if CLEAN not in text:
            print(f"ANLZ-018 mutant: CANNOT PLANT — shipped form not found (state {current})", file=sys.stderr)
            return 2
        ENGINE.write_text(text.replace(CLEAN, PLANTS[action], 1))
        print(f"ANLZ-018 mutant: APPLIED ({action}) — the linkage validator can no longer tell a reachable test from an unreachable one")
        return 0

    print(f"unknown action {action!r}; expected accept|drop|revert|status", file=sys.stderr)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
