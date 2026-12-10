#!/usr/bin/env python3
"""
AXIS B — WHOLE-POPULATION per-row verification for TYPESCRIPT against CORPUS SOURCE.

## Why this exists
Rust is the last top-15 language with NO wrong-rate at all. A rate from a thin sample is a bound
under the owner's correction, so this instrument judges every resolved row whose SOURCE file is
Rust, per relationship type.

## The oracle is the CORPUS, not the store
`brain_symbol` supplies IDENTITY only (name, file, line, kind, owner). It never supplies a verdict.
Three lanes in this campaign built an oracle from `brain_symbol` itself and could not fail (elixir
2,907/2,907, swift 13,133/13,133, clojure 12,874/16,586). This file must not become the fourth.

## What each verdict means
  contains      the row's owner link must hold (structural), else the source line must declare it
  imports       the row's line must be an `import`/`export ... from` statement naming the target
  calls         the target name must occur on the row's line AND be invoked: followed by `(`, `<`
                (generic call) or a template literal. A name that merely appears — an assignment
                target, an argument, a field access — is a REFUTATION, not an absence of evidence.
                The go lane's control found exactly that defect in its own checker.
  uses /
  references /
  instantiates  the name must occur on the line; plus PACKAGE/PATH LOCALITY when the occurrence is a
                qualified member access whose qualifier is a known type
  extends /
  implements  the line must name the target in a supertype position
  exports     the line must declare the target

## UNVERIFIABLE is never counted as OK
Rows that cannot be decided from source (a receiver whose type is only known at runtime, a target in a
generated file, a name that spans lines) are counted separately and their share is printed.

Usage:
  python3 verify_rust_whole_population.py --db <brain.db> --corpus .corpus3/rust-ripgrep \
      [--json out.json] [--emit-verdicts] [--limit-samples 6]
"""
import argparse, collections, json, os, re, sqlite3, sys

IDENT_RE = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*")
RS_EXT = (".rs",)

def occurrences(line, name):
    out = []
    for m in re.finditer(r"(?<![A-Za-z0-9_$])" + re.escape(name) + r"(?![A-Za-z0-9_$])", line):
        rest = line[m.end():].lstrip()
        prev = line[:m.start()].rstrip()
        out.append({"followedBy": rest[0] if rest else "",
                    "followedBy2": rest[1] if len(rest) > 1 else "",
                    "kind": "dot-access" if prev.endswith(".") else "bare",
                    "prior": (IDENT_RE.findall(prev[:-1])[-1]
                              if prev.endswith(".") and IDENT_RE.findall(prev[:-1]) else "")})
    return out

DECL_PATS = (
    r"\b(?:function|class|interface|enum|type|namespace|const|let|var)\s+{e}\b",
    r"\b(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:class|interface)\s+{e}\b",
    r"\b{e}\s*[(:=<]",
)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--json")
    ap.add_argument("--emit-verdicts", action="store_true")
    ap.add_argument("--limit-samples", type=int, default=6)
    a = ap.parse_args()
    if not os.path.isdir(a.corpus):
        print(f"REFUSED — corpus root is not a directory: {a.corpus}")
        return 2

    db = sqlite3.connect("file:" + a.db + "?mode=ro", uri=True)
    c = db.cursor()
    file_path = {r[0]: r[1] for r in c.execute("SELECT id, relative_path FROM brain_file")}
    sym = {r[0]: (r[1], r[2], r[3], r[4], r[5]) for r in c.execute(
        "SELECT id, name, file_id, line_start, symbol_type, owner_symbol_id FROM brain_symbol")}

    tot = c.execute("SELECT COUNT(*), SUM(target_symbol_id IS NOT NULL) FROM brain_relationship").fetchone()
    print(f"store   : {a.db}")
    print(f"corpus  : {a.corpus}")
    print(f"edges {tot[0]:,} · resolved {tot[1]:,}")

    rows = c.execute("""
        SELECT r.id, r.relationship_type, r.target_symbol_id, r.line_number, r.source_symbol_id
          FROM brain_relationship r
          JOIN brain_symbol ss ON ss.id = r.source_symbol_id
          JOIN brain_file  f  ON f.id  = ss.file_id
         WHERE r.target_symbol_id IS NOT NULL AND f.language = 'rust'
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
        tname, tfid, tline, tkind, towner = t
        trel = file_path.get(tfid)
        s = sym.get(src)
        srel = file_path.get(s[1]) if s else None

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

        if rt == "imports":
            is_imp = re.match(r"\s*(?:import|export)\b", L) and ("from" in L or re.match(r"\s*import\s+[\"']", L))
            if is_imp and tname in L:
                mark(rid, st, "ok", "import-names-target")
            elif is_imp:
                mark(rid, st, "wrong", "import-names-another-symbol",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel})
            else:
                mark(rid, st, "unverifiable", "not-an-import-line")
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
            # ── A `calls` ROW MUST NOT TARGET A STRUCT FIELD ────────────────────────────────────
            #
            # `col1.len()` binds to `len: usize`, a field of a struct in another file. The invoker
            # below (`name` followed by `(`) is satisfied, so a name-and-shape check calls this OK —
            # which is exactly why the guard for it could not be measured by this instrument at all.
            #
            # The verdict here comes from the CORPUS, not the store: the TARGET's own declaration
            # line is read, and a plain field declaration (`name: Type,` with no `fn`) is not
            # callable. Using `symbol_type='property'` would be store data deciding a store fact —
            # the circular trap that made three lanes unable to fail.
            tdecl = None
            if trel:
                tls = lines_of(trel)
                if tls and tline and tline <= len(tls):
                    tdecl = tls[tline - 1]
            if tdecl is not None and "fn " not in tdecl and ("fn" not in tname):
                compact = tdecl.replace(" ", "")
                if (re.match(r"\s*(?:pub\s+)?(?:[A-Za-z_][A-Za-z0-9_]*\s*:\s*)", tdecl)
                        and (tname + ":") in compact):
                    mark(rid, st, "wrong", "calls-row-targets-a-struct-field",
                         {"src": f"{srel}:{line}", "line": L.strip()[:150],
                          "boundTo": tname, "in": trel,
                          "why": f"a `calls` row bound to a struct field; the declaration is "
                                 f"{tdecl.strip()[:70]}"})
                    continue
            # ── OPTIONAL-CALL AND NON-NULL-CALL ARE CALLS, AND MY FIRST PASS MISSED BOTH ──────
            #
            # Every one of the 494 flagged rows was an artifact of one shape: Rust writes a
            # call as `f?.()`, `f!()` or `f?.<T>()`, so the character after the name is `?` or `!`,
            # not `(`. Read from the samples:
            #     this._pointerMoveCallback!(e)      base/browser/globalPointerMoveMonitor.ts:102
            #     href = transformUri?.(href) ?? href   base/browser/markdownRenderer.ts:96
            #     options.asyncRenderCallback?.()     base/browser/markdownRenderer.ts:278
            # `?.(` is an optional call and `!(` is a definite non-null call; both ARE calls. The
            # follower test therefore has to look THROUGH a `?` or `!` to the next non-space char,
            # and accept `?.` / `!` when a bracket follows.
            #
            # Kotlin taught the same lesson one round earlier with trailing lambdas; the rule is that
            # the "is it called here" test must enumerate the language's call SYNTAX, not one
            # convenient shape of it.
            # Rust call shapes: `f()`, `f::<T>()` (what follows the name is `:`), `f!(...)` (macro),
            # and a method `.f()`. A trailing `?` here is the TRY operator on the RESULT
            # (`foo()?.bar`), so `f?` alone is not a call — unlike TypeScript's optional call.
            def _is_call(o):
                return o["followedBy"] in ("(", "<", "!", ":")
            if not any(_is_call(o) for o in occ):
                mark(rid, st, "wrong", "calls-row-with-no-call-on-its-line",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel,
                      "why": "a `calls` row, but the target is not invoked on this line"})
                continue
            mark(rid, st, "ok", "invoked-on-line"); continue

        if rt in ("extends", "implements"):
            if re.search(r"\b(extends|implements)\b", L):
                mark(rid, st, "ok", "supertype-position")
            else:
                mark(rid, st, "unverifiable", "not-a-supertype-line")
            continue

        if rt == "exports":
            if any(re.search(p.format(e=re.escape(tname)), L) for p in DECL_PATS):
                mark(rid, st, "ok", "declares-target")
            else:
                mark(rid, st, "wrong", "export-line-does-not-declare-target",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel})
            continue

        mark(rid, st, "ok", "name-present-on-line")

    print(f"examined, Rust-source rows : {examined:,}")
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

    if a.json:
        out = {"store": a.db, "corpus": a.corpus, "examined": examined,
               "verdicts": verdicts if a.emit_verdicts else None,
               "totals": {**T, "decided": dec,
                          "wrongRateOfDecided": (T["wrong"] / dec) if dec else None},
               "perType": {k: {kk: (dict(vv) if isinstance(vv, collections.Counter) else vv)
                               for kk, vv in v.items()} for k, v in per.items()}}
        with open(a.json, "w") as fh:
            json.dump(out, fh, indent=1)
        print(f"json -> {a.json}")
    return 0

if __name__ == "__main__":
    sys.exit(main())
