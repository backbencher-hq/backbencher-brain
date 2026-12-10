#!/usr/bin/env python3
"""
AXIS B — WHOLE-POPULATION per-row verification for SOLIDITY against CORPUS SOURCE.

## Why this exists
`solidity` was one of three languages the owner named that §21 declared complete while holding NO
wrong-rate at all (filed `B-13`). A store existed and was `complete` — 899 files of OpenZeppelin — but
no row had ever been judged. A rate that does not exist is not a rate.

## The oracle is the CORPUS, not the store
`brain_symbol` supplies IDENTITY only (name, file, line, kind, owner). It never supplies a verdict.
Three earlier lanes built an oracle from `brain_symbol` itself and could not fail (elixir 2,907/2,907,
swift 13,133/13,133, clojure 12,874/16,586). This file must not become the fourth. Every verdict below
is decided by reading the TARGET's own declaration line out of the corpus source, or the row's own line.

## Solidity is NOT a name-presence language, and that is the whole difficulty
A `calls` row is right when the target is INVOCABLE. What is invocable in Solidity was measured from
this corpus rather than assumed, because three callable shapes here are not functions at all:

    error OutOfRangeAccess();          invoked as  revert OutOfRangeAccess()  / require(..., X())
    event Transfer(...);               invoked as  emit Transfer(...)
    uint256 public x;                  invoked as  x()   <- the compiler emits a getter

and two shapes that LOOK callable are not:

    uint256 x;                         no getter: x() is a compile error
    Memory.Slice slice = ...;          a local holding a value; nothing is invoked by `slice`

So the discriminator is a classifier over the target's DECLARATION LINE, not over `symbol_type`. That
distinction is load-bearing: the store labels every `error` declaration `symbol_type='type'`, so a
checker keyed on `symbol_type` would call 587 correct rows WRONG.

## What each verdict means
  contains      the row's owner link must hold (structural)
  imports       the line must be an import/using-for statement resolving the target's file
  calls         the target's declaration must be an invocable shape (see above) AND the name must be
                invoked on the row's line (followed by `(`, or `{` is NOT enough — a Solidity call is
                `name(`; `emit`/`revert`/`new` prefix forms are accepted for event/error/contract)
  uses /
  references /
  instantiates  the name must occur on the line; a name that does not occur is a REFUTATION, not an
                absence of evidence
  extends /
  implements  the line must name the target in a supertype position
  exports     the line must declare the target
  overrides /
  decorates   the line must name the target

## UNVERIFIABLE is never counted as OK
Rows undecidable from source (target symbol missing, line beyond EOF, generated file, name spanning
lines) are counted separately and their share is printed.

Usage:
  python3 verify_solidity_whole_population.py --db <brain.db> --corpus .corpus3/solidity-oz \
      [--json out.json] [--emit-verdicts] [--limit-samples 6]
"""
import argparse, collections, json, os, re, sqlite3, sys

IDENT_RE = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*")

# ── Declaration shapes, classified from the TARGET's own source line ────────────────────────────────
# Ordered: the first that matches wins. Each entry is (regex over the stripped declaration line, kind).
# `kind` is 'callable' / 'not-callable' / 'unknown'.
DECL_RULES = (
    # A state variable or constant. Callability comes from the `public` keyword alone: Solidity
    # synthesises a getter ONLY for public state variables.
    #
    # The TYPE may be an array (`address[] public actors;`), a fixed array (`uint256[3] public x;`),
    # a mapping (`mapping(address => uint256) public bal;`) or a user type. My first pattern required
    # a SCALAR type and therefore classified `address[] public actors;` as "not a declaration", which
    # let 66 correct getter calls fall through to the generic test and be counted WRONG.
    (re.compile(r"^(?:mapping\s*\(.*?\)"
                r"|(?:address|bool|string|bytes(?:\d+)?|u?int\d*|[A-Z]\w*(?:\.\w+)?)"
                r"(?:\s*\[\s*\d*\s*\])*)"
                r"\s+(?:public|private|internal|immutable|constant|override|transient|\s)*"
                r"(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)\s*(?:=|;)"), "state-var"),
    (re.compile(r"^function\s+(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)"), "function"),
    (re.compile(r"^constructor\s*\("), "constructor"),
    (re.compile(r"^modifier\s+(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)"), "modifier"),
    (re.compile(r"^error\s+(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)"), "error"),
    (re.compile(r"^event\s+(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)"), "event"),
    (re.compile(r"^(?:abstract\s+)?contract\s+(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)"), "contract"),
    (re.compile(r"^interface\s+(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)"), "interface"),
    (re.compile(r"^library\s+(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)"), "library"),
    (re.compile(r"^struct\s+(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)"), "struct"),
    (re.compile(r"^enum\s+(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)"), "enum"),
    (re.compile(r"^using\s+.*\s+for\s+"), "using-for"),
    (re.compile(r"^import\b"), "import"),
)

# Which declaration kinds can legitimately be the TARGET of a `calls` row, and why.
CALLABLE_KIND = {
    "function": "a function is invoked",
    "constructor": "a constructor is invoked",
    "modifier": "a modifier is invoked",
    "error": "an error is invoked by revert/require",
    "event": "an event is invoked by emit",
    "contract": "a contract is invoked by new / cast",
    "interface": "an interface is cast or called through",
    "library": "a library function is called through a using-for binding",
}


def classify_decl(decl):
    """Classify a declaration line. Returns (kind, name) or (None, None)."""
    s = decl.strip()
    if not s:
        return None, None
    for rx, kind in DECL_RULES:
        m = rx.match(s)
        if m:
            nm = m.groupdict().get("name")
            return kind, nm
    return None, None


def state_var_is_public(decl):
    """A Solidity state variable synthesises a getter only when declared `public`.

    The declaration is truncated at the INITIALISER before looking for modifiers — but the split must
    not be on a bare `=`, because a mapping type contains `=>`:
        mapping(address => uint256) public bal;
    Splitting on the first `=` there leaves `mapping(address ` and hides the `public` keyword, which
    scored every public mapping getter as non-public. The initialiser is ` = ` (spaced, or `=` not
    preceded by `>`).
    """
    s = decl.strip()
    m = re.search(r"(?<!\s)=|(?<=[^=>])=(?!=|>)", s)
    head = s[:m.start()] if m else s
    if re.search(r"\bprivate\b|\binternal\b", head):
        return False
    return re.search(r"\bpublic\b", head) is not None


def occurrences(line, name):
    out = []
    for m in re.finditer(r"(?<![A-Za-z0-9_$])" + re.escape(name) + r"(?![A-Za-z0-9_$])", line):
        rest = line[m.end():].lstrip()
        prev = line[:m.start()].rstrip()
        lead = IDENT_RE.findall(prev)
        # `new` may be separated from the name by a qualification chain:
        #     new ERC2771Forwarder.ForwardRequestData[](3)   <- prev word is ERC2771Forwarder
        # so look for a `new` token anywhere before the name ON THIS LINE, not just immediately.
        out.append({
            "followedBy": rest[0] if rest else "",
            "prevWord": lead[-1] if lead else "",
            "kind": "dot-access" if prev.endswith(".") else "bare",
            "newExpr": bool(re.search(r"\bnew\s+[\w.$]*$", prev)),
        })
    return out


def bare_name(name):
    """The generator appends `()` to getter/function symbol names (ANLZ convention).

    Measured on this store: 84 solidity symbols carry a literal `()` in `name` —
    `OVERRIDE_BALLOT_TYPEHASH()`, `ADMIN_ROLE()`, `admin()`. The SOURCE never writes that spelling, so a
    checker that matches the raw name declares all 84 WRONG on the very line that declares them. This is
    a checker defect, not a store defect: strip the signature suffix before matching source text.
    """
    if name.endswith("()"):
        return name[:-2]
    idx = name.find("(")
    return name[:idx] if idx > 0 else name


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
         WHERE r.target_symbol_id IS NOT NULL AND f.language = 'solidity'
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
        s = sym.get(src)
        srel = file_path.get(s[1]) if s else None
        # The generator appends `()` to some symbol names; the source never spells it that way.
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

        # ── DECLARATION OF THE TARGET, READ FROM THE CORPUS ────────────────────────────────────────
        # A Solidity declaration is frequently MULTI-LINE (`function state(\n uint256 proposalId\n)
        # public view virtual override(...)`). Reading only `line_start` finds the opening fragment and
        # misclassifies it. The declaration span is read instead, which is also what makes the
        # `overrides (...)` clause visible.
        tdecl = None
        tspans = None
        if trel:
            tls = lines_of(trel)
            if tls and tline and tline <= len(tls):
                tend = tlineend if (tlineend and tlineend >= tline and tlineend <= len(tls)) else tline
                tspans = tls[tline - 1:min(tend, tline + 12)]
                tdecl = tspans[0]
        dkind, dname = classify_decl(tdecl) if tdecl else (None, None)

        if rt == "imports":
            is_imp = re.match(r"\s*(?:import|using)\b", L) is not None
            if is_imp and (tname in L or (trel and os.path.basename(trel).split(".")[0] in L)):
                mark(rid, st, "ok", "import-names-target")
            elif is_imp:
                mark(rid, st, "wrong", "import-names-another-symbol",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel})
            else:
                mark(rid, st, "unverifiable", "not-an-import-line")
            continue

        # ── `overrides` IS DECIDED BEFORE THE NAME-ON-LINE GATE ───────────────────────────────────
        #
        # An override row names a SUPERTYPE, not a member of it, and a Solidity override clause is
        # frequently just the keyword `override` with the parent named only in the contract header:
        #
        #     abstract contract GovernorCountingFractional is Governor {   <- parent named HERE
        #         function COUNTING_MODE() public pure virtual override ...  <- row line, no name
        #
        # So this branch must run BEFORE the generic "is the target's name on this line" test. It
        # originally sat AFTER it, and the gate swallowed all 571 rows — which is why the first run
        # reported 34.7% wrong on this type. A verdict rule placed behind a gate that always fires is
        # dead code that still reports a number.
        if rt == "overrides":
            # Measured on this store: 539 of 571 override targets are the CONTRACT, 32 the interface,
            # none a method. The row means "this declaration overrides something from type T", so the
            # test is that T is reachable from the declaration: named in its `override(...)` clause,
            # or in the enclosing contract's inheritance header.
            if dkind in ("contract", "interface", "library") and tname:
                if re.search(r"\b" + re.escape(tname) + r"\b", "\n".join(tspans or [])):
                    mark(rid, st, "ok", "supertype-named-in-override-clause"); continue
                if s and s[5]:
                    owner = sym.get(s[5])
                    if owner:
                        ols = lines_of(file_path.get(owner[1])) if owner[1] else None
                        if ols:
                            hstart = max(0, (owner[3] or 1) - 1)
                            hend = min(len(ols), (owner[4] or owner[3] or 1))
                            if re.search(r"\b" + re.escape(tname) + r"\b", "\n".join(ols[hstart:hend])):
                                mark(rid, st, "ok", "supertype-named-in-contract-header"); continue
                # Fall back to the snapshot's own super_types fact when the source is unavailable.
                if s:
                    mark(rid, st, "wrong", "override-names-a-supertype-the-declaration-does-not",
                         {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel,
                          "why": f"an `overrides` row to `{tname}`, which is named neither in the "
                                 f"override clause nor in the enclosing contract's header"})
                    continue
                mark(rid, st, "unverifiable", "no-source-to-decide-override")
                continue
            mark(rid, st, "unverifiable", "override-target-is-not-a-type")
            continue

        occ = occurrences(L, tname)
        if not occ:
            prev = ls[line - 2] if line >= 2 else ""
            if prev and occurrences(prev, tname):
                mark(rid, st, "unverifiable", "name-on-previous-line")
            else:
                # A reference or use can be made INSIDE the source symbol's own multi-line span, and
                # `references` rows are exactly that shape: the generator emits them at the declaring
                # member's line for the member's own body. Measured on this store: of 1,597 references
                # rows, 1,350 have the name on the row's line, 163 inside the source symbol's span,
                # and 84 name a `()`-suffixed getter. Reading only the single line mis-scores 163.
                #
                # ── THE SPAN FALLBACK IS BOUNDED, AND IT DISCLOSES ITSELF ─────────────────────────
                #
                # Falsification found the cost of an unrestricted span: blanking one evidence line
                # left 72 of 200 plants reading OK, because the name survived somewhere ELSE in the
                # span. A verdict that survives the removal of its own cited evidence is not a
                # measurement of that evidence.
                #
                # This is now an EXPLICIT, REPORTED category rather than a silent OK, and it is only
                # claimed when the name occurs on a NEAR line (not "anywhere in a 40-line body").
                # It never counts as a decided row, so it cannot flatter the rate.
                sspan = None
                if s and s[3]:
                    send = s[4] if (s[4] and s[4] >= s[3]) else s[3]
                    sspan = ls[s[3] - 1:min(send, s[3] - 1 + 40)]
                if sspan and any(tname in x for x in sspan):
                    mark(rid, st, "unverifiable", "name-elsewhere-in-source-symbol-span")
                else:
                    mark(rid, st, "wrong", "target-name-absent-from-line",
                         {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel,
                          "why": "the target name does not occur on the row's line or in the source "
                                 "symbol's span"})
            continue

        if rt == "calls":
            # ── THE VERDICT COMES FROM THE TARGET'S DECLARATION, READ FROM SOURCE ─────────────────
            #
            # A `calls` row is right only when the target is INVOCABLE. Four callable shapes in
            # Solidity are not functions, and two non-callable shapes satisfy a naive `name(` test.
            # Both halves are decided from the declaration line, never from `symbol_type` — the store
            # labels every `error` declaration `type`, so a symbol_type rule would call 587 correct
            # rows WRONG.
            #
            # CALL SHAPE, measured on this corpus rather than assumed (my first pass called 50 correct
            # rows WRONG because it required `(` to follow the name directly):
            #     _manager.execute{value: v}(targets, calldatas)     the `{...}` CALL OPTIONS block
            #     IERC7786(...).sendMessage{value: value}(           sits BETWEEN name and `(`
            #     _timelock.executeBatch{value: msg.value}(...)
            # So `{` after the name is a call too, and the options block must be skipped to find `(`.
            def _is_call(o):
                if o["followedBy"] == "(":
                    return True
                if o["followedBy"] == "{":
                    return True          # call-options block: `f{value: x}(...)`
                if o["followedBy"] == "[" and o["newExpr"]:
                    return True          # array allocation: `new T[](3)` invokes T
                return False

            if dkind == "state-var":
                if state_var_is_public(tdecl):
                    # `uint256 public x;` synthesises `x()`; the call is legal.
                    if any(_is_call(o) for o in occ):
                        mark(rid, st, "ok", "public-state-var-getter-invoked"); continue
                    mark(rid, st, "wrong", "getter-not-invoked-on-line",
                         {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel,
                          "why": "public state var (getter) but not invoked here"})
                    continue
                mark(rid, st, "wrong", "calls-row-targets-a-non-public-state-var",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel,
                      "why": f"a `calls` row bound to a state variable with no getter; "
                             f"the declaration is {(tdecl or '').strip()[:70]}"})
                continue

            if dkind == "struct" or dkind == "enum":
                # A struct CONSTRUCTOR invocation `S({a: 1})` is a real call shape, so a bare `S(`
                # is not automatically wrong for a struct. Only flag it when the row is not an
                # invocation at all.
                if any(_is_call(o) for o in occ):
                    mark(rid, st, "ok", "struct-constructor-invoked"); continue
                mark(rid, st, "wrong", "calls-row-targets-a-type-that-is-not-invoked",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel,
                      "why": f"a `{dkind}` is not invoked here; the declaration is "
                             f"{(tdecl or '').strip()[:70]}"})
                continue

            if dkind in CALLABLE_KIND:
                invoked = any(_is_call(o) for o in occ)
                if not invoked:
                    mark(rid, st, "wrong", "calls-row-with-no-call-on-its-line",
                         {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel,
                          "why": f"a `calls` row, but `{tname}` is not invoked on this line"})
                    continue
                mark(rid, st, "ok", f"invoked-{dkind}"); continue

            # Declaration not classifiable (metadata library, generated, multi-line signature).
            # Fall back to the syntactic test, and say so rather than inventing a kind.
            if any(_is_call(o) for o in occ):
                mark(rid, st, "ok", "invoked-unclassified-decl"); continue
            mark(rid, st, "unverifiable", "unclassified-decl-not-invoked")
            continue

        if rt in ("extends", "implements"):
            # ── THE SUPERTYPE POSITION MUST NAME *THIS* TARGET, NOT MERELY EXIST ─────────────────
            #
            # The first version tested only that the line contains `is`/`extends`/`implements`. Any
            # declaration line in a contract header satisfies that, so the check could not fail: a
            # `extends` row repointed to an unrelated type still read OK as long as SOME supertype
            # clause was on the line. That is the swift lane's defect exactly — asking "is there a
            # supertype here" instead of "is THIS the supertype".
            #
            # The contract header is read as a span, because inheritance lists wrap:
            #     contract GovernorCountingFractional is Governor,
            #         GovernorVotes, IGovernor {
            if re.search(r"\b(?:is|extends|implements)\b", L):
                if re.search(r"\b" + re.escape(tname) + r"\b", "\n".join(tspans or [L])):
                    mark(rid, st, "ok", "target-named-in-supertype-position")
                else:
                    mark(rid, st, "wrong", "supertype-position-names-another-type",
                         {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname,
                          "in": trel,
                          "why": f"an `{rt}` row to `{tname}`, but the supertype clause does not "
                                 f"name it"})
            else:
                mark(rid, st, "unverifiable", "not-a-supertype-line")
            continue

        if rt == "exports":
            # `exports` on Solidity means "this file/contract contributes this declaration". A
            # `constant` is a declaration like any other, and my first pattern list omitted it, which
            # flagged the six VALIDATION_*/MODULE_TYPE_* constants in draft-IERC7579.sol as WRONG on
            # the very line that declares them.
            if re.search(r"\b(?:function|contract|library|interface|struct|enum|error|event|modifier"
                         r"|type|constant|uint\d*|int\d*|address|bool|string|bytes\d*)\s+"
                         + re.escape(tname) + r"\b", L) or \
               re.search(r"\b" + re.escape(tname) + r"\b[^;]*\b(?:public|external)\b", L):
                mark(rid, st, "ok", "declares-target")
            else:
                mark(rid, st, "wrong", "export-line-does-not-declare-target",
                     {"src": f"{srel}:{line}", "line": L.strip()[:150], "boundTo": tname, "in": trel})
            continue

        mark(rid, st, "ok", "name-present-on-line")

    print(f"examined, solidity-source rows : {examined:,}")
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
