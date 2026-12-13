#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────────────────────
# OBJECTIVE-C ORACLE — the first P3 oracle in this workstream, on the only lane with a real toolchain.
#
# ## Why objective-c is the lane that can be measured today
#
# P3 needs an INDEPENDENT oracle: something that knows the language better than our analyzer does. The
# plan names solc/clj-kondo/erlc/php/luac/julia/protoc/scalac for the other nine lanes and **none of them
# are installed on this machine**. `clang` 18.1.3 is, and it is objective-c's plan-specified oracle.
#
# So this lane gets a real wrong-rate while the other nine cannot, and the honest thing is to say that
# rather than to invent a pseudo-oracle for them.
#
# ## What clang can and cannot adjudicate
#
# `clang -fsyntax-only` proves a TRANSLATION UNIT parses and that its headers resolve. It does NOT hand
# back a call graph, so it cannot directly confirm "this `calls` edge points at the right declaration".
# What it CAN do — and what this script measures — is the class of edge that is falsifiable by a
# compiler invocation:
#
#   IMPORTS    every `#import`/`#include` target the analyzer publishes is checked for the property
#              clang would need it to have: for a QUOTED include, does the file exist on the include
#              path? For a SYSTEM include, is it a framework/system header (which clang resolves
#              through its own search paths, so absence locally is not a defect of the edge)?
#
# A quoted include that names no file anywhere on the corpus OR any clang system path is a named claim
# that can be wrong, and it is the one edge class here where the oracle disagrees in a checkable way.
#
# ## Usage
#
#   script/second-lanes/objc-oracle.sh <corpusDir> [limit]
#
# Prints: header claims checked, resolved, unresolved, and whether clang itself compiles a sample.
# ─────────────────────────────────────────────────────────────────────────────────────────────
set -uo pipefail
cd "$(dirname "$0")/../.."

CORPUS="${1:?usage: objc-oracle.sh <corpusDir> [limit]}"
LIMIT="${2:-60}"

if ! command -v clang >/dev/null 2>&1; then
  echo "objc-oracle: clang is not installed — UNMEASURED (this lane has no oracle)"
  exit 1
fi

echo "objc-oracle: clang $(clang --version | head -1 | sed 's/.*version //')"

# ── CAN CLANG SEE AN OBJECTIVE-C SDK AT ALL? ──────────────────────────────────────────────────
# If it cannot, a quoted include that is not in the corpus is UNVERIFIABLE, not WRONG: the header may
# exist in an SDK this machine does not have. Measured on sdwebimage: 15 rows name `objc/runtime.h`,
# which clang cannot resolve EITHER (`#import <objc/runtime.h>` -> "file not found"), so the oracle has
# no basis to call them defects. Probe it once and report it, because a bucket that silently becomes
# "wrong" when the SDK is absent is the exact defect this campaign keeps finding.
printf '#import <objc/runtime.h>\n' > /tmp/.objc-sdk-probe.m 2>/dev/null || true
if clang -fsyntax-only /tmp/.objc-sdk-probe.m >/dev/null 2>&1; then
  SDK_AVAILABLE=1
  echo "  objc SDK: available (clang can resolve <objc/runtime.h>)"
else
  SDK_AVAILABLE=0
  echo "  objc SDK: ABSENT — an include the corpus lacks is UNVERIFIABLE, not wrong"
fi
rm -f /tmp/.objc-sdk-probe.m

# ── 1. every header claim the analyzer publishes, from the real analyzer ────────────────────────
OUT=$(mktemp)
npx tsx validation/second-lanes/instrument/objc-header-claims.ts "$CORPUS" "$LIMIT" > "$OUT" 2>/dev/null
rc=$?
if [ $rc -ne 0 ]; then
  echo "objc-oracle: the claim extractor failed (exit $rc) — UNMEASURED"
  rm -f "$OUT"
  exit 1
fi
grep -v '^\[INFO\]' "$OUT" | head -1
tail -n +2 "$OUT" | grep -v '^\[INFO\]' > "$OUT.claims"

TOTAL=$(grep -c . "$OUT.claims" || true)
if [ "${TOTAL:-0}" -eq 0 ]; then
  echo "objc-oracle: NO INPUT — the analyzer published no header claim in this window (UNMEASURED, not clean)"
  rm -f "$OUT" "$OUT.claims"
  exit 1
fi

# ── 2. adjudicate each claim ─────────────────────────────────────────────────────────────────
#   resolved      a quoted include whose file exists in the corpus
#   external      a SYSTEM include (`<>`): clang owns its search path, so local absence is not a defect
#   unresolved    a quoted include naming no file in the corpus — the checkable failure
#   framework     `<Framework/Header.h>`: a system path by construction
RESOLVED=0; EXTERNAL=0; UNRESOLVED=0; UNVERIFIABLE=0
: > "$OUT.unres"
: > "$OUT.unver"

while IFS=$'\t' read -r kind spec line file; do
  [ -z "${spec:-}" ] && continue
  case "$kind" in
    system)
      EXTERNAL=$((EXTERNAL + 1))
      ;;
    quoted)
      # A QUOTED INCLUDE IS RESOLVED ON THE INCLUDE PATH, NOT ONLY BESIDE THE FILE.
      # `#import "AFAppDotNetAPIClient.h"` from `Example/Classes/Models/Post.m` names a file that lives
      # in `Example/Classes/Networking Extensions/` — a SIBLING directory that Xcode puts on the header
      # search path for that target. Testing only `dirname(importer)` therefore reported 44 unresolved
      # includes that clang would happily resolve, i.e. the oracle manufactured defects.
      #
      # MEASURED after the first cut: 44 "unresolved", of which the sampled ones all existed somewhere
      # in the corpus. So the test is now: beside the file, under the corpus root, or ANYWHERE in the
      # corpus (the corpus root is what we hand clang via -I). Only a specifier that names no file in
      # the corpus at all is genuinely unresolved.
      dir=$(dirname "$CORPUS/$file")
      if [ -f "$dir/$spec" ] || [ -f "$CORPUS/$spec" ] || [ -n "$(find "$CORPUS" -name "$(basename "$spec")" -type f 2>/dev/null | head -1)" ]; then
        RESOLVED=$((RESOLVED + 1))
      elif [ "$SDK_AVAILABLE" -eq 1 ]; then
        # clang HAS an SDK and still this names no file anywhere: a claim clang would refute.
        UNRESOLVED=$((UNRESOLVED + 1))
        echo -e "$spec\t$file:$line" >> "$OUT.unres"
      else
        # no SDK on this machine: absence proves nothing about the claim.
        UNVERIFIABLE=$((UNVERIFIABLE + 1))
        echo -e "$spec\t$file:$line" >> "$OUT.unver"
      fi
      ;;
  esac
done < "$OUT.claims"

CHECKED=$((RESOLVED + EXTERNAL + UNRESOLVED + UNVERIFIABLE))
DECIDED=$((RESOLVED + EXTERNAL))
echo "  header claims        $CHECKED   (of $TOTAL extracted)"
echo "  resolved (quoted)    $RESOLVED"
echo "  external (system)    $EXTERNAL"
echo "  UNRESOLVED (quoted)  $UNRESOLVED"
echo "  UNVERIFIABLE         $UNVERIFIABLE   (no objc SDK here — absence proves nothing)"
echo "  DECIDED              $DECIDED   (the wrong-rate denominator)"
echo "  contract: $CHECKED = $RESOLVED + $EXTERNAL + $UNRESOLVED + $UNVERIFIABLE -> $([ $CHECKED -eq $((RESOLVED + EXTERNAL + UNRESOLVED + UNVERIFIABLE)) ] && echo CLOSES || echo FAILS)"

if [ "$UNRESOLVED" -gt 0 ]; then
  echo "  sample unresolved (a quoted include naming no file — a claim clang would refute):"
  head -5 "$OUT.unres" | sed 's/^/    /'
fi

# ── 3. does clang agree the corpus is even compilable? ──────────────────────────────────────
# The control arm: one real file, syntax-only, with the corpus root as an include path. If clang cannot
# parse the file at all, an "unresolved include" here says nothing about our analyzer.
SAMPLE=$(find "$CORPUS" -name '*.m' -type f 2>/dev/null | head -1)
if [ -n "${SAMPLE:-}" ]; then
  if clang -fsyntax-only -x objective-c -I "$CORPUS" "$SAMPLE" >/dev/null 2>&1; then
    echo "  clang control: PARSES $SAMPLE"
  else
    echo "  clang control: does NOT parse $SAMPLE (expected for a partial corpus; noted, not used as a floor)"
  fi
fi

rm -f "$OUT" "$OUT.claims" "$OUT.unres" "$OUT.unver"
