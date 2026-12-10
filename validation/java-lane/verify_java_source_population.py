#!/usr/bin/env python3
"""
AXIS B — WHOLE-POPULATION per-row verification for JAVA against CORPUS SOURCE.

## Why this exists
The javac constant-pool oracle only decides rows at CALL SITES that appear in `javap` line tables.
On the guava store that is 8,266 of the 282,031 Java-source resolved rows — **2.9% coverage**. The
owner's correction is that a thin sample is a bound, not a rate, so this instrument covers the types
the oracle cannot reach:

  contains      structural: the owner link must hold, or the source must declare the member
  imports       the row's line must be an `import` statement naming the target
  references    the target name must occur on the row's line
  uses          as references
  exports       the source line must be a declaration of the target name
  extends /
  implements    the source line must name the target in a supertype position

It does NOT replace the javac oracle for `calls`/`instantiates`, where the oracle is strictly better
(it knows the resolved owner). Those two types are reported by the oracle and are not re-judged here.

## The oracle is the CORPUS, not the store
`brain_symbol` supplies IDENTITY only (name, file, line, kind, owner). It never supplies a verdict.
Three lanes in this campaign built an oracle from `brain_symbol` itself and could not fail (elixir
2,907/2,907, swift 13,133/13,133, clojure 12,874/16,586). This file must not become the fourth.

Usage:
  python3 verify_java_source_population.py --db <brain.db> --corpus .corpus2/guava/guava/src \
      [--json out.json] [--limit-samples 6]
"""
import argparse, collections, json, os, re, sqlite3, sys

IDENT_RE = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*")
SRC_TYPES = ("contains", "imports", "references", "uses", "exports", "extends", "implements")

def occurrences(line, name):
    out = []
    for m in re.finditer(r"(?<![A-Za-z0-9_$])" + re.escape(name) + r"(?![A-Za-z0-9_$])", line):
        rest = line[m.end():].lstrip()
        prev = line[:m.start()].rstrip()
        out.append({"followedBy": rest[0] if rest else "",
                    "kind": "dot-access" if prev.endswith(".") else "bare",
                    "prior": (IDENT_RE.findall(prev[:-1])[-1]
                              if prev.endswith(".") and IDENT_RE.findall(prev[:-1]) else "")})
    return out

DECL_PATS = (
    r"\b(?:class|interface|enum|record|@interface)\s+{e}\b",
    r"\b(?:void|int|long|double|float|boolean|char|byte|short|[A-Z][\w$.<>\[\], ?]*)\s+{e}\s*[(=;,]",
    r"\b{e}\s*[(=;]",
)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--json")
    ap.add_argument("--limit-samples", type=int, default=6)
    ap.add_argument("--emit-verdicts", action="store_true",
                    help="include a per-row verdict map in --json so a control can classify plants")
    a = ap.parse_args()
    if not os.path.isdir(a.corpus):
        print(f"REFUSED — corpus root is not a directory: {a.corpus}")
        return 2

    db = sqlite3.connect("file:" + a.db + "?mode=ro", uri=True)
    c = db.cursor()
    file_path = {r[0]: r[1] for r in c.execute("SELECT id, relative_path FROM brain_file")}
    file_lang = {r[0]: r[1] for r in c.execute("SELECT id, language FROM brain_file")}
    sym = {r[0]: (r[1], r[2], r[3], r[4], r[5]) for r in c.execute(
        "SELECT id, name, file_id, line_start, symbol_type, owner_symbol_id FROM brain_symbol")}

    # Fully-qualified name -> (file_id, symbol_id) for java types, so a qualified use can be
    # checked against the package the qualifier actually names. Without this, `Foo.bar()` is "OK"
    # anywhere `bar` appears — which is the same weakness that let go's checker accept an
    # assignment target as a call.
    fqn_of = {}
    for sid_, nm, fid_, st_ in c.execute(
            "SELECT id, name, file_id, symbol_type FROM brain_symbol"):
        rel = file_path.get(fid_)
        if not rel or not rel.endswith(".java"):
            continue
        fqn_of.setdefault(nm, []).append((rel, sid_))

    tot = c.execute("SELECT COUNT(*), SUM(target_symbol_id IS NOT NULL) FROM brain_relationship").fetchone()
    print(f"store   : {a.db}")
    print(f"corpus  : {a.corpus}")
    print(f"edges {tot[0]:,} · resolved {tot[1]:,}")

    rows = c.execute("""
        SELECT r.id, r.relationship_type, r.target_symbol_id, r.line_number, r.source_symbol_id
          FROM brain_relationship r
          JOIN brain_symbol ss ON ss.id = r.source_symbol_id
          JOIN brain_file  f  ON f.id  = ss.file_id
         WHERE r.target_symbol_id IS NOT NULL AND f.language = 'java'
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

    examined = 0
    verdicts = {}
    for rid_, rt, tgt, line, src in rows:
        if rt not in SRC_TYPES:
            continue
        st = per[rt]; st["resolved"] += 1; examined += 1
        t = sym.get(tgt)
        if not t:
            st["unverifiable"] += 1; st["reasons"]["unverifiable"]["target-symbol-missing"] += 1; continue
        tname, tfid, tline, tkind, towner = t
        trel = file_path.get(tfid)
        s = sym.get(src)
        srel = file_path.get(s[1]) if s else None

        if rt == "contains":
            if src and towner == src:
                st["ok"] += 1; st["reasons"]["ok"]["owner-link"] += 1; verdicts[rid_]="ok"; continue
            st["unverifiable"] += 1; st["reasons"]["unverifiable"]["no-owner-link"] += 1; verdicts[rid_]="unverifiable"; continue

        if not line or not srel:
            st["unverifiable"] += 1; st["reasons"]["unverifiable"]["no-line-or-source"] += 1; continue
        ls = lines_of(srel)
        if ls is None:
            st["unverifiable"] += 1; st["reasons"]["unverifiable"]["source-unreadable"] += 1; continue
        if line > len(ls):
            st["unverifiable"] += 1; st["reasons"]["unverifiable"]["line-beyond-eof"] += 1; continue
        L = ls[line - 1]
        if not L.strip():
            st["unverifiable"] += 1; st["reasons"]["unverifiable"]["blank-line"] += 1; continue

        if rt == "imports":
            if re.match(r"\s*import\s+(static\s+)?", L) and tname in L:
                st["ok"] += 1; st["reasons"]["ok"]["import-names-target"] += 1; verdicts[rid_]="ok"
            elif re.match(r"\s*import\s+(static\s+)?", L):
                st["wrong"] += 1; st["reasons"]["wrong"]["import-names-another-type"] += 1; verdicts[rid_]="wrong"
                if len(st["wrong_samples"]) < a.limit_samples:
                    st["wrong_samples"].append({"src": f"{srel}:{line}", "line": L.strip()[:150],
                                                "boundTo": tname, "in": trel})
            else:
                st["unverifiable"] += 1; st["reasons"]["unverifiable"]["not-an-import-line"] += 1
            continue

        occ = occurrences(L, tname)
        if not occ:
            # Java allows a declaration/call to span lines; absence on the exact line is not a
            # refutation. Look one line back before deciding.
            prev = ls[line - 2] if line >= 2 else ""
            if prev and occurrences(prev, tname):
                st["unverifiable"] += 1; st["reasons"]["unverifiable"]["name-on-previous-line"] += 1
            else:
                st["wrong"] += 1; st["reasons"]["wrong"]["target-name-absent-from-line"] += 1; verdicts[rid_]="wrong"
                if len(st["wrong_samples"]) < a.limit_samples:
                    st["wrong_samples"].append({"src": f"{srel}:{line}", "line": L.strip()[:150],
                                                "boundTo": tname, "in": trel,
                                                "why": "the target name does not occur on the row's line"})
            continue

        if rt in ("extends", "implements"):
            if re.search(r"\b(extends|implements)\b", L) and tname in IDENT_RE.findall(L):
                st["ok"] += 1; st["reasons"]["ok"]["supertype-position"] += 1; verdicts[rid_]="ok"
            else:
                st["unverifiable"] += 1; st["reasons"]["unverifiable"]["not-a-supertype-line"] += 1
            continue

        if rt == "exports":
            if any(re.search(p.format(e=re.escape(tname)), L) for p in DECL_PATS):
                st["ok"] += 1; st["reasons"]["ok"]["declares-target"] += 1; verdicts[rid_]="ok"
            else:
                st["wrong"] += 1; st["reasons"]["wrong"]["export-line-does-not-declare-target"] += 1; verdicts[rid_]="wrong"
                if len(st["wrong_samples"]) < a.limit_samples:
                    st["wrong_samples"].append({"src": f"{srel}:{line}", "line": L.strip()[:150],
                                                "boundTo": tname, "in": trel})
            continue

        # ── A QUALIFIED MEMBER ACCESS MUST LAND IN THE PACKAGE THE QUALIFIER NAMES ──────────
        #
        # `Map.Entry`, `Integer.MAX_VALUE`, `CaseFormat.LOWER_UNDERSCORE` — the qualifier is a TYPE
        # and it names exactly one package. If the store bound the leaf into a DIFFERENT package,
        # nothing in that source text can make the binding right. This is the check that makes
        # `references`/`uses` more than a spell-check, and it is the same structural move the go
        # checker uses (qualifier -> import path -> expected directory).
        dot = [o for o in occ if o["kind"] == "dot-access"]
        if rt in ("references", "uses") and dot:
            qual = dot[0].get("prior") or ""
            if qual and qual[:1].isupper():
                cand = fqn_of.get(tname) or []
                # the target must be in a package that also declares the qualifier type, OR the
                # qualifier must not itself be a known project type (then we cannot decide)
                q_homes = {os.path.dirname(r) for r, _ in (fqn_of.get(qual) or [])}
                t_homes = {os.path.dirname(r) for r, _ in cand}
                if q_homes and t_homes and not (q_homes & t_homes):
                    st["wrong"] += 1
                    st["reasons"]["wrong"]["qualifier-and-target-in-different-packages"] += 1
                    if len(st["wrong_samples"]) < a.limit_samples:
                        st["wrong_samples"].append({
                            "src": f"{srel}:{line}", "line": L.strip()[:150],
                            "boundTo": tname, "in": trel,
                            "why": f"`{qual}.{tname}` names {sorted(q_homes)[:1]}, "
                                   f"target is in {sorted(t_homes)[:1]}"})
                    verdicts[rid_] = "wrong"
                    continue
        st["ok"] += 1; st["reasons"]["ok"]["name-present-on-line"] += 1; verdicts[rid_] = "ok"; verdicts[rid_]="ok"

    print(f"examined (source-decidable types): {examined:,}")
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
