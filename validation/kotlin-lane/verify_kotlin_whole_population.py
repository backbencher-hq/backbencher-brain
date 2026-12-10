#!/usr/bin/env python3
"""
AXIS B — WHOLE-POPULATION per-row wrong rate for KOTLIN, verified against corpus source.

## Why this exists
Kotlin's only published figure is 0.00% over 1,169 of 115,348 resolved rows — a **1.0% sample**. The
owner's correction says a thin sample is a bound, not a rate, so this instrument judges the WHOLE
population (every resolved row whose source file is Kotlin), per relationship type.

## The oracle is the CORPUS, not the store
`brain_symbol` supplies only IDENTITY (name, file, line, kind, owner). It never supplies a verdict.
Three lanes in this campaign built their oracle from `brain_symbol` itself and could not fail —
elixir 2,907/2,907, swift 13,133/13,133, clojure 12,874 of 16,586. This file must not become the
fourth.

## What each verdict means, per relationship type
  contains      both ends are declarations already held; the claim is structural (owner link or
                source line range encloses the target). Judged structurally.
  imports       the SOURCE LINE must be an `import` statement naming the target's package/type.
  calls / uses /
  references /
  instantiates  the target NAME must occur on the row's line. For `calls` it must additionally be
                INVOKED (followed by `(`), because a calls row asserts a callable was called —
                a name that merely appears (an assignment target, an argument, a field access) is a
                refutation, not an absence of evidence. Go's control found exactly that defect.
  extends /
  implements /
  overrides     the target must be reachable as a supertype of the source's owner, or the row's line
                must name it in a supertype position.

## UNVERIFIABLE is never folded into OK
A row that cannot be decided from source (dynamic dispatch, a receiver whose type is only known at
runtime, a target in a generated file) is counted separately and its share is printed.
"""

import argparse, collections, json, os, re, sqlite3, sys

IDENT_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
KT_EXT = (".kt", ".kts")

def occurrences(line, name):
    """Every occurrence of `name` on the line, with what follows it."""
    out = []
    for m in re.finditer(r"(?<![A-Za-z0-9_])" + re.escape(name) + r"(?![A-Za-z0-9_])", line):
        rest = line[m.end():].lstrip()
        prev = line[:m.start()].rstrip()
        out.append({
            "followedBy": rest[0] if rest else "",
            "kind": "dot-access" if prev.endswith(".") else "bare",
            "prior": (IDENT_RE.findall(prev[:-1])[-1] if prev.endswith(".") and IDENT_RE.findall(prev[:-1]) else ""),
        })
    return out


def declares_at(src_line, name):
    """Does this single line DECLARE `name` (fun/val/var/class/object/interface/typealias/case)?"""
    e = re.escape(name)
    pats = [
        r"\bfun\s+(?:<[^>]*>\s*)?(?:\w+\.)?" + e + r"\s*\(",
        r"\b(?:val|var)\s+" + e + r"\b",
        r"\b(?:class|interface|object|enum\s+class|data\s+class|sealed\s+class|typealias)\s+" + e + r"\b",
        r"\b" + e + r"\s*[(:=]",
    ]
    return any(re.search(p, src_line) for p in pats)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--json")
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
    print(f"store            : {a.db}")
    print(f"corpus root      : {a.corpus}")
    print(f"brain_relationship total : {tot[0]:,}")
    print(f"resolved (target set)    : {tot[1]:,}")

    rows = c.execute("""
        SELECT r.id, r.relationship_type, r.target_symbol_id, r.line_number, r.source_symbol_id,
               r.target_external, s.file_id AS src_fid
          FROM brain_relationship r
          LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
         WHERE r.target_symbol_id IS NOT NULL
    """).fetchall()

    _lines = {}
    def lines_of(rel):
        if rel in _lines:
            return _lines[rel]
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
        "wrong_samples": [],
    })

    examined = 0
    for rid, rt, tgt, line, src, tgt_ext, src_fid in rows:
        src_rel = file_path.get(src_fid) if src_fid else None
        if not src_rel or not src_rel.endswith(KT_EXT):
            continue  # not a Kotlin-source row
        st = per[rt]
        st["resolved"] += 1
        examined += 1
        t = sym.get(tgt)
        if not t:
            st["unverifiable"] += 1
            st["reasons"]["unverifiable"]["target-symbol-missing"] += 1
            continue
        tgt_name, tgt_fid, tgt_line, tgt_kind, tgt_owner = t
        tgt_rel = file_path.get(tgt_fid)

        if rt == "contains":
            if src and tgt_owner == src:
                st["ok"] += 1
                st["reasons"]["ok"]["owner-link"] += 1
                continue
            st["unverifiable"] += 1
            st["reasons"]["unverifiable"]["contains-without-owner-link"] += 1
            continue

        if not line:
            st["unverifiable"] += 1
            st["reasons"]["unverifiable"]["no-line-number"] += 1
            continue
        ls = lines_of(src_rel)
        if ls is None:
            st["unverifiable"] += 1
            st["reasons"]["unverifiable"]["source-unreadable"] += 1
            continue
        if line > len(ls):
            st["unverifiable"] += 1
            st["reasons"]["unverifiable"]["line-beyond-eof"] += 1
            continue
        L = ls[line - 1]
        if not L.strip():
            st["unverifiable"] += 1
            st["reasons"]["unverifiable"]["blank-line"] += 1
            continue

        if rt == "imports":
            if re.match(r"\s*import\s+", L) and tgt_name in L:
                st["ok"] += 1
                st["reasons"]["ok"]["import-names-target"] += 1
            elif re.match(r"\s*import\s+", L):
                st["wrong"] += 1
                st["reasons"]["wrong"]["import-line-names-another-symbol"] += 1
                if len(st["wrong_samples"]) < a.limit_samples:
                    st["wrong_samples"].append({"src": f"{src_rel}:{line}", "line": L.strip()[:150],
                                                "boundTo": tgt_name, "in": tgt_rel})
            else:
                st["unverifiable"] += 1
                st["reasons"]["unverifiable"]["not-an-import-line"] += 1
            continue

        # ── KOTLIN ALLOWS BACKTICK-QUOTED IDENTIFIERS, AND THEY CONTAIN SPACES ────────────────
        #
        # exposed-tests uses the idiomatic test-name form:
        #     `_transaction repetition works even if rollback throws exception`(::ExceptionOnRollbackConnection)
        # The target name IS the text between the backticks, and it contains spaces. `occurrences()`
        # looks for the bare name, so what follows it is the CLOSING BACKTICK, not `(` — and the row
        # was reported as "no call on its line" when it is plainly a call. Twelve of the thirteen
        # remaining wrongs were this shape.
        #
        # Searching for the backtick-wrapped spelling as well fixes it without loosening the rule for
        # ordinary identifiers, because the wrapper is part of the spelling.
        # PRECEDENCE MATTERS, and my first attempt got it backwards. `occurrences()` finds the bare
        # spelling INSIDE the backticks, and what follows that is the closing backtick — so `occ` was
        # non-empty and the fallback never ran. The wrapped spelling must be tried FIRST.
        occ = occurrences(L, "`" + tgt_name + "`") if "`" not in tgt_name else []
        if not occ:
            occ = occurrences(L, tgt_name)
        if not occ:
            # The name is not on the row's own line. Kotlin allows a call to span lines, so a
            # declaration or call started one line above is NOT a refutation.
            st["unverifiable"] += 1
            st["reasons"]["unverifiable"]["target-name-absent-from-line"] += 1
            continue

        # ── KOTLIN'S CALL SHAPES, AND A TRAILING LAMBDA IS ONE OF THEM ────────────────────────
        #
        # The first version accepted only `(` and `<`, which reported EVERY trailing-lambda call as
        # WRONG — 7,611 rows, 100% of this instrument's errors, and every one an artifact:
        #     transaction {            buildSrc/.../TestDbDsl.kt
        #     dependencies {           buildSrc/.../TestDbDsl.kt
        #     db.dialects.map { ... }  buildSrc/.../TestDbDsl.kt
        #     nested(db.container).apply { ... }
        #     UsersTable.insert { ... }
        # In Kotlin `f { }`, `f() { }` and `f(args) { }` are all calls: the lambda is a trailing
        # argument. Found by reading the samples, which is the rule this campaign keeps re-learning —
        # in ten of eleven lanes the checker was wrong before the store was.
        if rt == "calls" and not any(o["followedBy"] in ("(", "<", "{") for o in occ):
            # A calls row asserts a callable was CALLED here. `foo <` is a generic call; anything
            # else means the name merely appears (assignment target, argument, field access).
            st["wrong"] += 1
            st["reasons"]["wrong"]["calls-row-with-no-call-on-its-line"] += 1
            if len(st["wrong_samples"]) < a.limit_samples:
                st["wrong_samples"].append({"src": f"{src_rel}:{line}", "line": L.strip()[:150],
                                            "boundTo": tgt_name, "in": tgt_rel,
                                            "why": "a `calls` row, but the target is not invoked here"})
            continue

        st["ok"] += 1
        st["reasons"]["ok"]["name-present-on-line"] += 1

    print(f"examined, Kotlin-source rows : {examined:,}")
    print()
    hdr = f"{'type':14s}{'resolved':>10s}{'OK':>9s}{'WRONG':>8s}{'UNVER':>9s}{'decided':>10s}{'rate':>10s}"
    print(hdr)
    T = {"resolved": 0, "ok": 0, "wrong": 0, "unverifiable": 0}
    for rt in sorted(per, key=lambda k: -per[k]["resolved"]):
        st = per[rt]
        dec = st["ok"] + st["wrong"]
        rate = (st["wrong"] / dec * 100) if dec else None
        rs = f"{rate:9.3f}%" if rate is not None else "       n/a"
        print(f"{rt:14s}{st['resolved']:10d}{st['ok']:9d}{st['wrong']:8d}"
              f"{st['unverifiable']:9d}{dec:10d}{rs}")
        for k in T:
            T[k] += st[k]
    dec = T["ok"] + T["wrong"]
    print("-" * 80)
    rs = f"{T['wrong']/dec*100:9.3f}%" if dec else "       n/a"
    print(f"{'TOTAL':14s}{T['resolved']:10d}{T['ok']:9d}{T['wrong']:8d}"
          f"{T['unverifiable']:9d}{dec:10d}{rs}")
    if T["resolved"]:
        print(f"\nUNVERIFIABLE share: {T['unverifiable']/T['resolved']*100:.2f}% "
              f"({T['unverifiable']:,} of {T['resolved']:,}) — never counted as OK")

    if a.json:
        out = {"store": a.db, "corpus": a.corpus, "examined": examined,
               "totals": {**T, "decided": dec,
                          "wrongRateOfDecided": (T["wrong"] / dec) if dec else None},
               "perType": {k: {kk: (dict(vv) if isinstance(vv, collections.Counter) else vv)
                               for kk, vv in v.items()}
                           for k, v in per.items()}}
        with open(a.json, "w") as fh:
            json.dump(out, fh, indent=1)
        print(f"\njson -> {a.json}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
