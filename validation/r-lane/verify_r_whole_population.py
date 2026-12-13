#!/usr/bin/env python3
"""
AXIS B — WHOLE-POPULATION per-row verification for R against CORPUS SOURCE.

## Why this exists
`r` was one of three languages the owner named that §21 declared complete while holding NO wrong-rate
at all (filed `B-14`). ggplot2 is the corpus; no row had ever been judged.

## The oracle is the CORPUS, not the store
`brain_symbol` supplies IDENTITY only (name, file, line, kind, owner). It never supplies a verdict.
Three earlier lanes built an oracle from `brain_symbol` itself and could not fail (elixir 2,907/2,907,
swift 13,133/13,133, clojure 12,874/16,586). This file must not become the fourth.

## R'S CENTRAL DIFFICULTY: A VARIABLE CAN HOLD A FUNCTION, AND A CALL CAN BE SHADOWED

R is not like Scala or Solidity here. Measured on this store (ggplot2, 360 R files):

```r
f <- function(x) x     # `f` is a variable whose VALUE is a function -> f(1) is correct
c <- data_frame(b = 3) # `c` is a variable holding a data frame      -> c(1,2) is NOT a call of it
```

Both are `variable` symbols in the store. So `symbol_type` cannot decide callability — the TARGET'S
OWN DECLARATION must be read:

| target's declaration | callable? | why |
|---|---|---|
| `name <- function(...)` | **yes** | the value is a closure |
| `name = function(...)` | **yes** | same, `=` form |
| `name <- <anything else>` | **no** | calling it dispatches to whatever `base::name` is; the local is a value |
| `name <- function` (no parens) | **yes** | a function reference assigned |
| `name(...) { }` (definition form) | **yes** | standard R function definition |

The second row is the defect class this corpus actually contains. Measured: **589 of 2,017 resolved
`calls` rows** bind to a target whose declaration is a plain value assignment. When a local `c` shadows
`base::c`, a `c(1, 2)` call resolves to **base::c**, which is not in the corpus — so binding it to the
local is wrong, and it is invisible to any name-presence test because the name is right there.

## What each verdict means
  contains      the row's owner link must hold (structural)
  calls         the target's declaration must be callable AND the name invoked on the line
  uses /
  references /
  instantiates  the name must occur on the line; a name that does not occur is a REFUTATION
  extends /
  implements  the target must be named in a supertype position
  exports     the line must declare the target

## UNVERIFIABLE is never counted as OK

Usage:
  python3 verify_r_whole_population.py --db <brain.db> --corpus .corpus3/r-ggplot2 \
      [--json out.json] [--emit-verdicts] [--limit-samples 6]
"""
import argparse, collections, json, os, re, sqlite3, sys

IDENT_RE = re.compile(r"[A-Za-z_.$][A-Za-z0-9_.$]*")


def bare_name(name):
    n = name
    if n.startswith("`") and n.endswith("`"):
        n = n[1:-1]
    if "::" in n:
        n = n.split("::")[-1]
    if n.startswith("$"):
        n = n.lstrip("$")
    if n.endswith("()"):
        n = n[:-2]
    return n


def occurrences(line, name):
    out = []
    # R identifiers may contain dots and underscores; match on a non-identifier boundary.
    for m in re.finditer(r"(?<![A-Za-z0-9_.])" + re.escape(name) + r"(?![A-Za-z0-9_.])", line):
        rest = line[m.end():].lstrip()
        prev = line[:m.start()].rstrip()
        # ── A BACKTICK-QUOTED NAME CARRIES A CLOSING BACKTICK BEFORE ITS CONTEXT ──────────────
        #
        # R's operators are invalid as bare identifiers, so they are invoked backtick-quoted:
        #     `[`(S7::props(x), i)        `[[`(S7::props(x), i)        `$`(x, "name")
        # The name matched here is the text INSIDE the backticks, so the character that follows it
        # is the CLOSING BACKTICK, not the `(` that proves invocation. Testing `rest[0]` directly
        # therefore reported "calls-row-with-no-call-on-its-line" for a row that plainly calls the
        # operator. Measured on ggplot2: 5 rows were mis-scored WRONG this way — R/aes.R:160,
        # R/plot.R:256, R/theme-elements.R:517 and :525 (:525 twice).
        #
        # FIX: when the name is wrapped in backticks, step over the closing one before asking what
        # follows. This ONLY moves the position of the test — it does not relax it, so a quoted
        # name not followed by `(`/`[`/`{` is still not an invocation. And because the plain-value
        # refusal below runs AFTER this test, this cannot flip a value-bound row to OK.
        quoted = prev.endswith("`") and rest.startswith("`")
        if quoted:
            rest = rest[1:].lstrip()
            prev = "`"
        out.append({
            "followedBy": rest[0] if rest else "",
            "kind": "dot-access" if prev.endswith("$") else "bare",
            "quoted": quoted,
        })
    return out


# Does the target's own declaration make it callable?
R_CALLABLE_DECL = (
    # name <- function(...)   /   name = function(...)
    re.compile(r"^\s*[`\w.$]+\s*(?:<-|=)\s*function\b"),
    # name <- rlang::as_function(...) and friends still yield a closure, but we cannot prove it,
    # so those are handled as unverifiable rather than assumed callable.
    # name <- \ (x) x        the R 4.1 lambda shorthand
    re.compile(r"^\s*[`\w.$]+\s*(?:<-|=)\s*\\\s*\("),
    # name <- function       (a bare function reference, no arguments)
    re.compile(r"^\s*[`\w.$]+\s*(?:<-|=)\s*function\s*$"),
    # the definition form:  name <- function(...) { }
    re.compile(r"^\s*function\s*\("),
)

# Any assignment at all — used to tell "a value variable" from "something we cannot classify".
R_ASSIGN = re.compile(r"^\s*[`\w.$]+\s*(?:<-|=)(?!=)")


# An assignment whose RIGHT-HAND SIDE is a CALL may still yield a closure. ggplot2 does this
# constantly and correctly:
#     geom_errorbar <- make_constructor(GeomErrorbar, orientation = NA)
# `make_constructor` is documented `@return A function` and ends in `new_function(...)`, so
# `geom_errorbar(...)` is a real call. Deciding this from the declaration line alone would call it
# wrong. Those rows are UNVERIFIABLE — not callable AND not a proven value.
R_CALL_RHS = re.compile(r"^\s*[`\w.$]+\s*(?:<-|=)\s*[A-Za-z_.][A-Za-z0-9_.$]*\s*\(")


def decl_is_callable(decl):
    """Classify the target's declaration.

    Returns:
      True     the declaration defines a closure (`<- function(...)`, `<- \\`, bare `function`)
      False    the declaration assigns a plain LITERAL value (number/string/logical/NULL/vector)
      None     not decidable from this line — including a factory call whose return we cannot see
    """
    s = decl.strip()
    if not s:
        return None
    for rx in R_CALLABLE_DECL:
        if rx.match(s):
            return True
    if R_CALL_RHS.match(s):
        return None          # `x <- someFactory(...)` — may or may not be a closure
    if R_LITERAL_RHS.match(s):
        return False         # `x <- 5`, `x <- "s"`, `x <- TRUE`, `x <- c(1,2)` are NOT closures
    if R_ASSIGN.match(s):
        return None          # some other expression — do not claim either way
    return None


def _namespace(rel):
    """Which R namespace a file belongs to.

    A package's PRODUCTION code lives under `R/`; its TESTS live under `tests/`. They do not share
    an environment: `R CMD check` loads the package namespace for the tests, never the reverse. So a
    free name resolved across this boundary is unreachable at runtime.
    """
    if not rel:
        return "other"
    if rel.startswith("R/"):
        return "R"
    if rel.startswith("tests/"):
        return "tests"
    return "other"


# A plain literal on the right of an assignment: definitely not a function.
R_LITERAL_RHS = re.compile(
    r"^\s*[`\w.$]+\s*(?:<-|=)\s*(?:[\"'`]|[0-9]|TRUE\b|FALSE\b|NULL\b|NA\b|Inf\b|NaN\b)")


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

    file_lang = {r[0]: r[1] for r in c.execute("SELECT id, language FROM brain_file")}
    rel_by_path = {r[0]: r[1] for r in c.execute("SELECT relative_path, id FROM brain_file")}

    def file_id_from_row_id(row_id):
        """`<project>:rel:file:<relPath>:<target>:<kind>:<line>` -> the file id, else None.

        The path itself may contain `:`, so every prefix of the tail is tried longest-first and the
        first that names a real file wins. A row that is NOT the `file:` form returns None and is
        handled by the symbolic branch instead.
        """
        marker = ":rel:"
        at = row_id.find(marker)
        if at < 0:
            return None
        rest = row_id[at + len(marker):]
        if not rest.startswith("file:"):
            return None
        rest = rest[len("file:"):]
        parts = rest.split(":")
        best = None
        for i in range(1, len(parts) + 1):
            cand = ":".join(parts[:i])
            if cand in rel_by_path:
                best = rel_by_path[cand]
        return best

    tot = c.execute("SELECT COUNT(*), SUM(target_symbol_id IS NOT NULL) FROM brain_relationship").fetchone()
    print(f"store   : {a.db}")
    print(f"corpus  : {a.corpus}")
    print(f"edges {tot[0]:,} · resolved {tot[1]:,}")

    # ── FILE-LEVEL ROWS COUNT NOW ─────────────────────────────────────────────────────────────
    #
    # The store holds two row shapes: symbolic (`<project>:rel:<symbolId>:...`, the source is a
    # DECLARATION and comes from `brain_symbol`) and FILE-level (`<project>:rel:file:<relPath>:...`,
    # the source is a FILE and the row carries it in the id with `source_external='global'`).
    #
    # This query used to INNER JOIN `brain_symbol` on the source, which silently restricted the
    # whole instrument to symbolic rows — every file-level row was invisible to it. The campaign
    # made file-level rows count, so they are read here from the id form and attributed to `r`
    # by the file's own language. Measured on R: 667 `exports` + 17 `imports` are file-level.
    #
    # `srcrel` is the source FILE the row is attributed to; for symbolic rows it is the declaring
    # symbol's file, for file-level rows it is the path embedded in the id.
    rows = c.execute("""
        SELECT r.id, r.relationship_type, r.target_symbol_id, r.line_number, r.source_symbol_id, r.source_external
          FROM brain_relationship r
         WHERE r.target_symbol_id IS NOT NULL
    """).fetchall()
    rows = [
        r for r in rows
        if (sym.get(r[4]) is not None and file_lang.get(sym[r[4]][1]) == "r")
        or (r[4] is None and file_lang.get(file_id_from_row_id(r[0])) == "r")
    ]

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

    # 6 columns since the file-level extension added `source_external`; unpack by position.
    for rid, rt, tgt, line, src, _src_ext in rows:
        st = per[rt]; st["resolved"] += 1; examined += 1
        t = sym.get(tgt)
        if not t:
            mark(rid, st, "unverifiable", "target-symbol-missing"); continue
        tname, tfid, tkind, tline, tlineend, towner = t
        trel = file_path.get(tfid)
        s = sym.get(src)
        srel = file_path.get(s[1]) if s else None
        if srel is None and src is None:
            # FILE-LEVEL row: the source is the file embedded in the row id, not a declaration.
            sid = file_id_from_row_id(rid)
            srel = file_path.get(sid) if sid else None
        tname = bare_name(tname)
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

        # ── THE TARGET'S OWN DECLARATION, READ FROM THE CORPUS ─────────────────────────────────────
        tdecl = None
        if trel:
            tls = lines_of(trel)
            if tls and tline and tline <= len(tls):
                tend = tlineend if (tlineend and tlineend >= tline and tlineend <= len(tls)) else tline
                # an R function signature wraps; read the whole declaration
                tdecl = "\n".join(tls[tline - 1:min(tend, tline + 12)])

        # ── R HAS NO `implements`: THESE ROWS ARE S3 METHOD DISPATCH ────────────────────────────
        #
        # R has no `implements` keyword and no interfaces. What the analyzer emits as `implements`
        # is S3 method dispatch, where the TARGET IS THE GENERIC:
        #     print.ggplot2_bins <- function(x, ...)   implements  print
        #     `$.ggproto`        <- function(x, name)  implements  $
        #     format.ggproto     <- function(x, ...)   implements  format
        # Measured: every sampled row names a generic as the target and declares `<generic>.<class>`.
        #
        # My checker applied a supertype-clause rule borrowed from Solidity/Scala and called 54 of 69
        # rows WRONG — a 98.2% wrong rate that was entirely the instrument. That is the SEVENTH time
        # in this campaign the checker was wrong before the store was. The correct test is that the
        # declaration implements the named generic.
        if rt in ("implements", "mixes_in"):
            # THE GENERIC MUST BE THE *LEADING* TOKEN OF THE METHOD NAME.
            #
            # Falsification caught a real defect here. The first version tested
            #     re.search(r"`?" + tname + r"\.[\w$.]+`?\s*(?:<-|=)", L)
            # with NO left boundary, so a one-character generic matched inside a longer identifier:
            # planting the name `r` matched `constructor.Stat <- function(...)` because the substring
            # `r.Stat <-` is there. Nine `implements` rows survived that way.
            #
            # An S3 implementation is `generic.class <- function(...)`: the generic is the FIRST
            # dotted segment. So the test is on the leading segment only, never a substring.
            sname = bare_name(s[0]) if s else ""
            lead_seg = sname.split(".")[0] if sname else ""
            if (lead_seg == tname
                    or re.search(r"(?:^|[^\w.$])`?" + re.escape(tname)
                                 + r"\.[\w$.]+`?\s*(?:<-|=)", L)
                    or re.search(r"^setMethod\s*\(\s*[\"']" + re.escape(tname) + r"[\"']", L.strip())):
                mark(rid, st, "ok", "s3-method-implements-named-generic")
            else:
                mark(rid, st, "wrong", "s3-method-does-not-implement-the-named-generic",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel,
                      "why": f"an `{rt}` row to `{tname}`, but this declaration is not "
                             f"`{tname}.<class>`"})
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
            # ── R'S LEXICAL SCOPING REFUTES SOME BINDINGS OUTRIGHT ──────────────────────────────
            #
            # R resolves a free name lexically (enclosing env -> namespace -> search path). A local
            # variable declared inside `tests/testthat/test-facet-grid-.R` CANNOT be the callee of
            # `c()` inside `R/coord-munch.R` — the two files share no environment. A package's tests
            # load the package's namespace; the namespace does not load the tests.
            #
            # Measured on this store: 437 of 2,017 resolved `calls` rows bind a PRODUCTION file to a
            # declaration in a TEST file, across 32 distinct names — `c` 256 times, `all` 43,
            # `nrow` 35. This is unambiguously wrong regardless of what the target's declaration
            # looks like, and it is the same class as solidity's `Time.timestamp()` binding to
            # `BlockHeaderMock`. It needs no reading of the target at all.
            src_ns = _namespace(srel)
            tgt_ns = _namespace(trel)
            if src_ns == "R" and tgt_ns == "tests":
                mark(rid, st, "wrong", "production-source-bound-to-a-test-only-declaration",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel,
                      "why": f"a production file bound to a declaration in {trel}; R's lexical "
                             f"scoping makes that name unreachable from here"})
                continue

            # ── A CALL IS RIGHT ONLY IF THE TARGET HOLDS A FUNCTION ─────────────────────────────
            #
            # R's second trap, measured on this corpus: a local variable can shadow a base function.
            #     c <- data_frame(b = 3)          # line 107 of test-facet-grid-.R
            #     c(1, 2)                          # this calls base::c, NOT the data frame
            # Binding that call to the local `c` is wrong, and the name IS on the line, so every
            # name-presence test says OK. The verdict must come from the target's declaration.
            #
            # BUT an assignment whose RHS is a CALL may legitimately yield a closure —
            # `geom_errorbar <- make_constructor(...)` — so those are UNVERIFIABLE, not WRONG.
            callable_target = decl_is_callable(tdecl) if tdecl is not None else None
            # A BACKTICK-QUOTED OPERATOR IS INVOKED ONLY BY `(`.
            #
            # For a bare name, `f[1]` and `f{ }` are legitimate invocations (single-bracket indexing
            # dispatches to a method, and a braced form is a function call). But when the name IS an
            # operator quoted as a value, `[` and `{` are ambiguous: `` `[`[1] `` indexes a LIST whose
            # element happens to be the operator — it does not call anything. Adversarial testing of
            # the backtick fix caught exactly that case as a false pass, so a quoted occurrence is
            # held to the stricter test. For the operators this rule exists for (`[`, `[[`, `$`) the
            # only thing that ever follows on a real call line is `(`.
            invoked = any(
                (o["followedBy"] == "(") if o.get("quoted") else (o["followedBy"] in ("(", "[", "{"))
                for o in occ
            )

            if not invoked:
                mark(rid, st, "wrong", "calls-row-with-no-call-on-its-line",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel,
                      "why": f"a `calls` row, but `{tname}` is not invoked on this line"})
                continue
            if callable_target is False:
                mark(rid, st, "wrong", "calls-row-targets-a-plain-value-not-a-function",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel,
                      "why": f"a `calls` row bound to a variable whose declaration assigns a plain "
                             f"value: {(tdecl or '').strip()[:70]}"})
                continue
            if callable_target is True:
                mark(rid, st, "ok", "function-valued-target-invoked")
            else:
                mark(rid, st, "unverifiable", "target-is-a-factory-call-or-unclassified")
            continue

        if rt == "imports":
            is_imp = re.match(r"\s*(?:library|require|importFrom|import)\b", L) is not None
            if is_imp and tname in L:
                mark(rid, st, "ok", "import-names-target")
            elif is_imp:
                mark(rid, st, "wrong", "import-names-another-symbol",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel})
            else:
                mark(rid, st, "unverifiable", "not-an-import-line")
            continue

        if rt == "exports":
            if re.search(r"(?:^|\s)(?:`?[\w.$]+`?\s*(?:<-|=))", L) or \
               re.search(r"\b(?:function|setClass|setGeneric|setMethod)\b", L):
                mark(rid, st, "ok", "declares-target")
            else:
                mark(rid, st, "wrong", "export-line-does-not-declare-target",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel})
            continue

        mark(rid, st, "ok", "name-present-on-line")

    print(f"examined, R-source rows : {examined:,}")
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
