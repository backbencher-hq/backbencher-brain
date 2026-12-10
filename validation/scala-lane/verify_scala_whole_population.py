#!/usr/bin/env python3
"""
AXIS B — WHOLE-POPULATION per-row verification for SCALA against CORPUS SOURCE.

## Why this exists
`scala` was one of three languages the owner named that §21 declared complete while holding NO
wrong-rate at all (filed `B-12`). A 5,712-line analyzer existed and no row had ever been judged.

## The oracle is the CORPUS, not the store
`brain_symbol` supplies IDENTITY only (name, file, line, kind, owner). It never supplies a verdict.
Three earlier lanes built an oracle from `brain_symbol` itself and could not fail (elixir 2,907/2,907,
swift 13,133/13,133, clojure 12,874/16,586). This file must not become the fourth.

## SCALA DIFFERS FROM SOLIDITY ON EVERY SEMANTIC AXIS, AND THE RULES WERE MEASURED

Measured on this store (scalatra, 281 files / 4,695 symbols / 19,874 relationships):

| type | what the target IS here | how the row is decided |
|---|---|---|
| `overrides` | **a METHOD** (94 method, 3 property, 1 constant) | the line must carry `override` AND name the target |
| `extends` | a **TYPE** (73 interface, 21 class, 5 module) | the target must be named in the `extends`/`with` clause |
| `calls` | mostly method/function, but 88 resolve to a `val` | a Scala `val` of function type, and any `Map`-like, is invoked as `v(...)` via `apply`; so `name(` is a real call for a val too |
| `imports` | never resolved (0 of 374) | nothing to judge — reported as 0 |
| `mixes_in` | a trait | the target must be named in a `with` clause |

**The `overrides` direction is the exact OPPOSITE of Solidity's, and copying the Solidity rule here
would refuse all 94 correct rows.** In Solidity an override names its supertype's contract; in Scala
an override names the overridden METHOD. This is the fourth time this campaign has had to measure a
rule per language instead of reusing it.

## What each verdict means
  contains      the row's owner link must hold (structural)
  calls         the target name must occur on the line AND be invoked: followed by `(` or `[`
  uses /
  references /
  instantiates  the name must occur on the line; a name that does not occur is a REFUTATION
  extends /
  mixes_in      the target must be named in a supertype position on the declaration
  overrides     the line must carry `override` and name the target
  exports     the line must declare the target

## UNVERIFIABLE is never counted as OK
Rows undecidable from source are counted separately and their share is printed.

Usage:
  python3 verify_scala_whole_population.py --db <brain.db> --corpus .corpus3/scala-scalatra \
      [--json out.json] [--emit-verdicts] [--limit-samples 6]
"""
import argparse, collections, json, os, re, sqlite3, sys

IDENT_RE = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*")


def bare_name(name):
    """Strip a signature suffix (`f()` / `f(A,B)`); the SOURCE never spells it that way."""
    if name.endswith("()"):
        return name[:-2]
    i = name.find("(")
    return name[:i] if i > 0 else name


def occurrences(line, name):
    out = []
    for m in re.finditer(r"(?<![A-Za-z0-9_$])" + re.escape(name) + r"(?![A-Za-z0-9_$])", line):
        rest = line[m.end():].lstrip()
        prev = line[:m.start()].rstrip()
        lead = IDENT_RE.findall(prev)
        out.append({
            "followedBy": rest[0] if rest else "",
            "prevWord": lead[-1] if lead else "",
            "kind": "dot-access" if prev.endswith(".") else "bare",
        })
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--json")
    ap.add_argument("--emit-verdicts", action="store_true")
    ap.add_argument("--limit-samples", type=int, default=8)
    a = ap.parse_args()
    if not os.path.isdir(a.corpus):
        print(f"REFUSED — corpus root is not a directory: {a.corpus}")
        return 2

    db = sqlite3.connect("file:" + a.db + "?mode=ro", uri=True)
    c = db.cursor()
    file_path = {r[0]: r[1] for r in c.execute("SELECT id, relative_path FROM brain_file")}
    sym = {}
    for i, fid, name, stype, ls, le, own in c.execute(
            "SELECT id, file_id, name, symbol_type, line_start, line_end, owner_symbol_id FROM brain_symbol"):
        sym[i] = (name, fid, stype, ls, le, own)

    tot = c.execute("SELECT COUNT(*), SUM(target_symbol_id IS NOT NULL) FROM brain_relationship").fetchone()
    print(f"store   : {a.db}")
    print(f"corpus  : {a.corpus}")
    print(f"edges {tot[0]:,} · resolved {tot[1]:,}")

    rows = c.execute("""
        SELECT r.id, r.relationship_type, r.target_symbol_id, r.line_number, r.source_symbol_id
          FROM brain_relationship r
          JOIN brain_symbol ss ON ss.id = r.source_symbol_id
          JOIN brain_file  f  ON f.id  = ss.file_id
         WHERE r.target_symbol_id IS NOT NULL AND f.language = 'scala'
    """).fetchall()

    _lines = {}

    def lines_of(rel):
        if rel not in _lines:
            try:
                with open(os.path.join(a.corpus, rel), encoding="utf-8", errors="replace") as fh:
                    _lines[rel] = fh.read().splitlines()
            except OSError:
                _lines[rel] = None
        return _lines[rel]

    per = collections.defaultdict(lambda: {
        "resolved": 0, "ok": 0, "wrong": 0, "unverifiable": 0,
        "reasons": {"ok": collections.Counter(), "wrong": collections.Counter(),
                    "unverifiable": collections.Counter()},
        "wrong_samples": []})
    verdicts = {}
    examined = 0

    def mark(rid, st, verdict, reason, sample=None):
        st[verdict] += 1
        st["reasons"][verdict][reason] += 1
        verdicts[rid] = verdict
        if sample and verdict == "wrong" and len(st["wrong_samples"]) < a.limit_samples:
            st["wrong_samples"].append(sample)

    for rid, rt, tgt, line, src in rows:
        st = per[rt]; st["resolved"] += 1; examined += 1
        t = sym.get(tgt)
        if not t:
            mark(rid, st, "unverifiable", "target-symbol-missing"); continue
        tname, tfid, tkind, tline, tlineend, towner = t
        trel = file_path.get(tfid)
        tname = bare_name(tname)
        s = sym.get(src)
        srel = file_path.get(s[1]) if s else None
        if not tname:
            mark(rid, st, "unverifiable", "empty-target-name"); continue

        if rt == "contains":
            if src and towner == src:
                mark(rid, st, "ok", "owner-link"); continue
            mark(rid, st, "unverifiable", "no-owner-link"); continue

        if not line or not srel:
            mark(rid, st, "unverifiable", "no-line-or-source"); continue
        ls = lines_of(srel)
        if ls is None:
            mark(rid, st, "unverifiable", "source-unreadable"); continue
        if line > len(ls):
            mark(rid, st, "unverifiable", "line-beyond-eof"); continue
        L = ls[line - 1]
        if not L.strip():
            mark(rid, st, "unverifiable", "blank-line"); continue

        # ── `overrides` DECIDED FIRST: A SCALA OVERRIDE NAMES THE OVERRIDDEN METHOD ──────────────
        #
        # Measured: 94 of 98 override targets are METHODS, not types. That is the opposite of
        # Solidity, where an override names the supertype's contract. Copying Solidity's rule here
        # would refuse all 94 correct rows.
        #
        # A Scala override is `override def name(...)` and the row's line is the declaring line, so
        # the test is: the line declares the target AND carries the `override` modifier. Scala also
        # allows `override val` / `override lazy val`.
        if rt == "overrides":
            if re.search(r"\boverride\b", L):
                if occurrences(L, tname):
                    mark(rid, st, "ok", "override-modifier-declares-target")
                else:
                    # `override def foo` on a multi-line signature names the target on line_start,
                    # which is the row's line by construction; a miss here is a real mismatch.
                    mark(rid, st, "wrong", "override-does-not-declare-its-target",
                         {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname,
                          "in": trel,
                          "why": f"an `overrides` row to `{tname}`, but the line declares another name"})
            else:
                mark(rid, st, "unverifiable", "no-override-modifier-on-line")
            continue

        # ── `extends` / `mixes_in` NAME A TYPE IN A SUPERTYPE POSITION ──────────────────────────
        #
        # A supertype clause wraps, so the declaration span is read:
        #     class Foo extends Bar
        #         with Baz
        #         with Qux {
        # and the target must be named in it. Testing only for the KEYWORD would be the swift defect.
        #
        # ── THE SPAN MUST BE THE *SOURCE* SYMBOL'S, NOT THE TARGET'S ─────────────────────────────
        #
        # My first version took the span from `tline` — the TARGET's declaration line — while reading
        # `ls`, which holds the SOURCE file. On this store the row's `line_number` is the SOURCE's
        # declaring line (measured: 201 of 222 supertype rows cite the source, 3 cite the target), so
        # using the target's line pointed at the wrong declaration and made 49 correct rows
        # UNVERIFIABLE. Verified against `HttpMethod.scala`, where every `case object X extends
        # HttpMethod` row was being read at HttpMethod's own trait line.
        if rt in ("extends", "mixes_in", "implements"):
            if s and s[3]:
                send = s[4] if (s[4] and s[4] >= s[3]) else s[3]
                span = ls[s[3] - 1:min(send, s[3] - 1 + 8)]
            else:
                span = [L]
            span = span or [L]
            head = "\n".join(span)
            if re.search(r"\b(?:extends|with|mixes)\b", head or L):
                if re.search(r"\b" + re.escape(tname) + r"\b", head):
                    mark(rid, st, "ok", "target-named-in-supertype-clause")
                else:
                    mark(rid, st, "wrong", "supertype-clause-names-another-type",
                         {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname,
                          "in": trel,
                          "why": f"an `{rt}` row to `{tname}`, but the supertype clause does not name it"})
            else:
                mark(rid, st, "unverifiable", "not-a-supertype-line")
            continue

        occ = occurrences(L, tname)
        if not occ:
            prev = ls[line - 2] if line >= 2 else ""
            if prev and occurrences(prev, tname):
                mark(rid, st, "unverifiable", "name-on-previous-line")
            else:
                mark(rid, st, "wrong", "target-name-absent-from-line",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel,
                      "why": "the target name does not occur on the row's line"})
            continue

        if rt == "calls":
            # SCALA CALL SHAPES, measured rather than assumed.
            #
            # A Scala call is `f(...)`, but ALSO:
            #   f[...](...)        explicit type argument
            #   f { ... }          BRACE LAMBDA — the single most common Scala call form
            #   v(...)             a `val` of function type, or any value with `apply`
            #
            # The brace-lambda form is what the Kotlin lane hit one round earlier (`f { }`) and it is
            # the FIRST thing this checker got wrong: 24 of 25 WRONG rows were `onCompleted { _ =>`,
            # `wrapped.foreach { case ... =>`, `postExample {`. Every one is a real call. A checker
            # that only accepts `(` mis-scores idiomatic Scala.
            #
            # The val-as-callee form matters too: 88 of this store's resolved `calls` rows target a
            # `val`/`constant`/`property`, and every sampled one is a real `apply` call —
            # `parser(requestPath)` where `parser` is `private val parser = ...`.
            def _is_call(o):
                return o["followedBy"] in ("(", "[", "{")
            if not any(_is_call(o) for o in occ):
                mark(rid, st, "wrong", "calls-row-with-no-call-on-its-line",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel,
                      "why": f"a `calls` row, but `{tname}` is not invoked on this line"})
                continue
            mark(rid, st, "ok", "invoked-on-line"); continue

        if rt == "imports":
            is_imp = re.match(r"\s*import\b", L) is not None
            if is_imp and tname in L:
                mark(rid, st, "ok", "import-names-target")
            elif is_imp:
                mark(rid, st, "wrong", "import-names-another-symbol",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel})
            else:
                mark(rid, st, "unverifiable", "not-an-import-line")
            continue

        if rt == "exports":
            if re.search(r"\b(?:def|val|var|class|trait|object|type|case\s+class|case\s+object)\s+"
                         + re.escape(tname) + r"\b", L):
                mark(rid, st, "ok", "declares-target")
            else:
                mark(rid, st, "wrong", "export-line-does-not-declare-target",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel})
            continue

        mark(rid, st, "ok", "name-present-on-line")

    print(f"examined, scala-source rows : {examined:,}")
    print()
    print(f"{'type':14s}{'resolved':>10s}{'OK':>9s}{'WRONG':>8s}{'UNVER':>9s}{'decided':>10s}{'rate':>10s}")
    T = {"resolved": 0, "ok": 0, "wrong": 0, "unverifiable": 0}
    for rt in sorted(per, key=lambda k: -per[k]["resolved"]):
        st = per[rt]; dec = st["ok"] + st["wrong"]
        rate = (st["wrong"] / dec * 100) if dec else None
        rs = f"{rate:9.3f}%" if rate is not None else "       n/a"
        print(f"{rt:14s}{st['resolved']:10d}{st['ok']:9d}{st['wrong']:8d}{st['unverifiable']:9d}{dec:10d}{rs}")
        for k in T: T[k] += st[k]
    dec = T["ok"] + T["wrong"]
    rs = f"{T['wrong']/dec*100:9.3f}%" if dec else "       n/a"
    print("-" * 80)
    print(f"{'TOTAL':14s}{T['resolved']:10d}{T['ok']:9d}{T['wrong']:8d}{T['unverifiable']:9d}{dec:10d}{rs}")
    if T["resolved"]:
        print(f"\nUNVERIFIABLE share: {T['unverifiable']/T['resolved']*100:.2f}% — never counted as OK")

    print("\nWRONG by reason:")
    wr = collections.Counter()
    for rt, st in per.items():
        for k, v in st["reasons"]["wrong"].items():
            wr[k] += v
    for k, v in wr.most_common():
        print(f"  {v:6d}  {k}")

    if a.limit_samples:
        print("\nWRONG samples:")
        n = 0
        for rt in sorted(per, key=lambda k: -per[k]["resolved"]):
            for smp in per[rt]["wrong_samples"]:
                if n >= a.limit_samples:
                    break
                print(f"  [{rt}] {smp.get('src')}  bound={smp.get('boundTo')}")
                print(f"      {smp.get('line')}")
                if smp.get("why"):
                    print(f"      why: {smp['why']}")
                n += 1

    if a.json:
        out = {"store": a.db, "corpus": a.corpus, "examined": examined,
               "verdicts": verdicts if a.emit_verdicts else None,
               "totals": {**T, "decided": dec,
                          "wrongRateOfDecided": (T["wrong"] / dec) if dec else None},
               "perType": {k: {kk: (dict(vv) if isinstance(vv, collections.Counter) else vv)
                               for kk, vv in v.items()} for k, v in per.items()}}
        with open(a.json, "w") as fh:
            json.dump(out, fh, indent=1)
        print(f"\njson -> {a.json}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
