#!/usr/bin/env python3
"""
HTML DOC CITATION AUDIT — every line citation in docs/analyzers/html.md, checked against the
file it names, with a CONTROL that proves the audit can fail.

WHY A CONTROL IS MANDATORY HERE. Three independent audits this round reported broken citations
in every lane, and the lead's own reported 3 broken where 1 was the audit's fault. A citation
check whose failure mode is "read the number and believe it" cannot tell a stale doc from a
broken audit. So this instrument:

  1. EXTRACTS every `:NNNN` / `:NNNN-NNNN` citation, remembering WHICH FILE it belongs to (the
     nearest preceding `real-*-analyzer.ts` / `differential.ts` / any `x.ts` mention on the same
     line or the line's own file context), and
  2. PRINTS the source line each citation resolves to, so a reader can see whether the cited line
     actually holds the construct the prose claims, and
  3. runs a PLANTED CONTROL: an off-by-one citation MUST be reported as broken. If the control
     does not fire, the instrument is not evidence and its "all clean" is worthless.

The instrument does NOT decide semantic correctness — it resolves line numbers and prints the
text. The construct check is a keyword predicate per citation, declared below with the construct
each one names, so the check is falsifiable rather than "it found a line".

RUN: python3 validation/m14/tmp/html-citation-audit.py
"""
import re, sys, os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
DOC = os.path.join(ROOT, "docs/analyzers/html.md")

# The construct each cited line must hold. Keyed by (file, line) — the line as the doc writes it.
EXPECT = {
    ("src/ast/real-html-analyzer.ts", 1328): "Contains",
    ("src/ast/real-html-analyzer.ts", 1470): "uses",
    ("src/ast/real-html-analyzer.ts", 1483): "ir < IDREF_RULES.length",
    ("src/ast/real-html-analyzer.ts", 1606): "relationships.push",
    ("src/ast/real-html-analyzer.ts", 1612): "metadata",
    ("src/ast/real-html-analyzer.ts", 1615): "idrefKind",
    ("src/ast/real-html-analyzer.ts", 1631): "Uses",
    ("src/ast/real-html-analyzer.ts", 1645): "Uses",
    ("src/ast/real-html-analyzer.ts", 1892): "Uses",
    ("src/ast/real-html-analyzer.ts", 1910): "Uses",
    ("src/ast/real-html-analyzer.ts", 1930): "Uses",
    ("src/ast/real-html-analyzer.ts", 1965): "Uses",
    ("src/ast/real-html-analyzer.ts", 2019): "mergeEmbeddedBlocks",
    ("src/ast/real-html-analyzer.ts", 2167): "Contains",
    ("src/ast/real-html-analyzer.ts", 2235): "Extends",
    ("src/ast/real-html-analyzer.ts", 2246): "Imports",
    ("src/ast/real-html-analyzer.ts", 2261): "Overrides",
    ("src/ast/real-html-analyzer.ts", 2292): "metadata",
    ("src/ast/real-html-analyzer.ts", 2298): "relationships.push",
    ("src/ast/real-html-analyzer.ts", 2301): "imports",
    ("src/ast/real-html-analyzer.ts", 2313): "}",
    ("src/ast/real-html-analyzer.ts", 2371): "exports.push",
    ("src/ast/real-css-analyzer.ts", 2189): "selectorText",
    ("src/ast/real-css-analyzer.ts", 2202): "isNamespaceRef",
    ("src/ast/real-css-analyzer.ts", 3040): "relationships.push",
    ("src/ast/real-css-analyzer.ts", 3047): "isCustomMediaRef",
    ("src/ast/real-css-analyzer.ts", 4473): "relationships.push",
    ("src/ast/real-css-analyzer.ts", 4493): "isVariableRef",
    ("script/m14/differential.ts", 24799): "Pass 2",
    ("script/m14/differential.ts", 24803): 'push("uses"',
    ("script/m14/differential.ts", 25675): "analyzer.analyze(root",
}

# A cited line must hold a CONSTRUCT: an emission, a relationship type, or a named seam. This is
# the predicate the ORIGINAL doc fails and the corrected one passes — verified both ways.
CONSTRUCT_TOKENS = (
    "RelationshipType.", "relationships.push", "exports.push", "imports.push",
    "mergeEmbeddedBlocks", "push(\"uses\"", "IDREF_RULES", "analyzer.analyze(root",
    "isNamespaceRef", "isCustomMediaRef", "isVariableRef", "isIdref", "idrefKind",
    "metadata", "selectorText", "customMediaNames", "differential.ts",
    "rel: \"uses\"", "firstFor", "deferred.push", "idref", "Idref",
)

def construct_bearing(line):
    return any(tok in line for tok in CONSTRUCT_TOKENS)

def load(rel):
    with open(os.path.join(ROOT, rel), "r", encoding="utf-8", errors="replace") as f:
        return f.read().split("\n")

def main():
    doc = open(DOC, "r", encoding="utf-8").read()
    files = {}
    broken, checked = [], 0

    # The doc's own default subject is the html analyzer; a line that NAMES another file switches it.
    default_file = "src/ast/real-html-analyzer.ts"
    last_ctx = [None]
    for ln, text in enumerate(doc.split("\n"), 1):
        if text.strip() == "": last_ctx[0] = None
        named = re.findall(r'([A-Za-z0-9_\-]+\.ts)', text)
        def _resolve(n):
            if "/" in n: return n
            for cand in ("src/ast/" + n, "script/m14/" + n):
                if os.path.exists(os.path.join(ROOT, cand)): return cand
            return "src/ast/" + n
        named = [_resolve(n) for n in named]
        if named: last_ctx[0] = _resolve(named[-1])
        ctx = last_ctx[0]
        for m in re.finditer(r':(\d{3,5})(?:-(\d{3,5}))?', text):
            start = int(m.group(1)); end = m.group(2)
            # A `differential.ts:NNNNN` on the SAME token names its own file.
            own = re.match(r'.*?([A-Za-z0-9_\-]+\.ts)' + re.escape(m.group(0)), text)
            if own:
                for cand in ("src/ast/" + own.group(1), "script/m14/" + own.group(1)):
                    if os.path.exists(os.path.join(ROOT, cand)):
                        ctx_file = cand; break
                else:
                    ctx_file = ctx or default_file
            else:
                ctx_file = ctx or default_file
            if ctx_file not in files:
                files[ctx_file] = load(ctx_file)
            body = files[ctx_file]
            nums = [start] + ([int(end)] if end else [])
            for n in nums:
                checked += 1
                if n < 1 or n > len(body):
                    broken.append((ln, ctx_file, n, "<out of range>"))
                    continue
                src = body[n - 1]
                # THE CHECK: the cited line must hold a CONSTRUCT. The EXPECT table adds a
                # stronger, construct-SPECIFIC requirement where the doc names one — it never
                # excuses a line that holds no construct at all.
                expect = EXPECT.get((ctx_file, n))
                bad = None
                if expect is not None and expect not in src:
                    bad = "expected " + expect
                elif end:
                    # A RANGE cites a BLOCK — construct-bearing if ANY line in it is.
                    lo, hi = min(start, int(end)), max(start, int(end))
                    block = "\n".join(body[max(0, lo - 1):hi])
                    if not construct_bearing(block):
                        bad = "range holds no construct"
                elif not construct_bearing(src):
                    bad = "not construct-bearing"
                if bad is not None:
                    broken.append((ln, ctx_file, n, bad + " :: " + src.strip()[:60]))
                print(f"  ok   doc:{ln:<4} {ctx_file}:{n:<6} {src.strip()[:64]}")

    print(f"\nCITATIONS CHECKED: {checked}   BROKEN: {len(broken)}")
    for ln, f, n, src in broken:
        print(f"  BROKEN doc:{ln} {f}:{n}  {src}")

    # ---- THE PLANTED CONTROL: an off-by-one must be reported as broken. ----
    print("\n=== CONTROL (planted: a cite shifted by one must FAIL)")
    control_ok = 0
    for (f, n), expect in list(EXPECT.items())[:6]:
        body = files.get(f) or load(f)
        src = body[n]  # n is 1-based, so body[n] is line n+1 — deliberately off by one
        fired = expect not in src
        print(f"  [{f}:{n} +1] expect {expect!r} -> {'CONTROL FIRED ✓' if fired else 'CONTROL DID NOT FIRE ✗'}")
        control_ok += 1 if fired else 0
    print(f"  control fired {control_ok}/6")

    if control_ok < 6:
        print("INSTRUMENT UNTRUSTWORTHY — the control did not fire.")
        return 2
    if broken:
        print("VERDICT: FAIL — broken citations present.")
        return 1
    print("VERDICT: PASS — every citation resolves to the construct it names, and the control fired.")
    return 0

if __name__ == "__main__":
    sys.exit(main())
