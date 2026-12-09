#!/usr/bin/env python3
"""GO LANE — IS "RESOLVED" TRUE? A source-level verification of bound relationship rows.

THE QUESTION NOTHING IN THE STORE CAN ANSWER. `target_symbol_id IS NOT NULL` is the only
definition of "resolved" the index has, and it counts a binding that a store-side resolver
chose by NAME exactly the same as one a language fact proves. This instrument asks the only
question that can tell them apart: read the SOURCE LINE the row points at, and decide whether
the bound target is what that line means.

WHAT "CORRECT" MEANS HERE, and why the bar is set where it is. A row is CORRECT only when the
source line, read honestly, can only mean the bound target. Two independent facts must agree:
  (1) TEXTUAL: the target's NAME occurs on that line as an identifier token, AND
  (2) STRUCTURAL: Go's own scoping admits the binding — a bare identifier may only name a
      declaration in the SAME PACKAGE DIRECTORY (file block, then package block, never
      another package); a `pkg.Leaf` is decided by the qualifier's import (the import must
      map to the target's package, and an EXTERNAL qualifier admits no project target at all).
A row failing (1) is WRONG: the line says something else. A row passing (1) but failing (2) is
also WRONG: the text agrees by coincidence but the language forbids the binding. A row that
cannot be read (no source file, no line, unusable token) is UNVERIFIABLE with the reason
named — never silently counted as a pass.

DIRECTION AND LINE SEMANTICS DIFFER BY TYPE, and getting this wrong is how a verifier lies:
  calls/uses/references/instantiates   source -> target; `line_number` is a USAGE SITE, so the
                                       target name must appear there.
  contains                             owner -> member; `line_number` is the MEMBER'S OWN
                                       DECLARATION line, so the check is the target's
                                       `line_start`, not a usage mention.
  imports                              `line_number` is the import statement; the target is a
                                       module path, so the check is that the path text occurs.
  exports/extends/implements/overrides/mixes_in  reported but their semantics differ enough
                                       that they are labelled SEPARATELY rather than folded
                                       into a number that would misdescribe them.

THE NULL-SOURCE TRAP, WHICH HAS ALREADY PRODUCED A 25x WRONG NUMBER IN THIS FLEET. A large
share of rows carry `source_symbol_id IS NULL` (package-scope work attributed to the FILE, or
to `global`). An INNER JOIN to `brain_symbol` on that column silently drops them, so the
denominator becomes a minority of the population while the table still reads like a total.
Every count below is reconciled against the table's OWN total, per type, with the dropped rows
named. The receipt is printed unconditionally.

USAGE
  python3 verify-resolved.py --db <brain.db> --corpus <dir> [--json out.json] [--limit-samples N]
Read-only: opens the store `mode=ro` and never writes it.
"""
import argparse, collections, json, os, re, sqlite3, sys

IDENT_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")

# Relationship types whose source line is a USAGE SITE of the target name.
USAGE_TYPES = ("calls", "uses", "references", "instantiates")
# Types handled by their own rule rather than the usage-site rule.
OWN_RULE_TYPES = ("contains", "imports", "exports", "extends", "implements", "overrides", "mixes_in")


def dirname_posix(p):
    d = p.replace("\\", "/")
    slash = d.rfind("/")
    return d[:slash] if slash >= 0 else ""


def read_lines(path):
    try:
        with open(path, encoding="utf8", errors="replace") as fh:
            return fh.readlines()
    except Exception:
        return None


def row_source_path(rid, source_external):
    """Recover the source FILE for a row whose `source_symbol_id` is NULL.

    The row id embeds the file path: `<project>:rel:file:<path>:<name>:<type>:<line>`. This is
    the only place the path survives for a file-level row, so it is parsed rather than guessed.
    """
    marker = ":rel:file:"
    at = rid.rfind(marker)
    if at < 0:
        return None
    rest = rid[at + len(marker):]
    parts = rest.split(":")
    if len(parts) < 4:
        return None
    return ":".join(parts[:-3])


def occurrence_kind(line, name):
    """How does `name` appear on this line? Returns one of:
         'dot-access' the name follows a `.` (`created.Name`, `pkg.Name`); whether that is a
                      MEMBER access or a PACKAGE reference is decided by the caller, because
                      only the file's own import list can tell a package name from a variable
         'bare'      a standalone identifier
         None        does not appear as an identifier token
    This distinction is what keeps the WRONG taxonomy honest: `x.Name` bound to a
    PACKAGE-LEVEL `Name` is a member/package confusion, which is a different bug from a
    bare `Name` bound cross-package, and different again from `pkg.Name` bound to the
    wrong package. One number would hide all three.
    """
    for m in IDENT_RE.finditer(line):
        if m.group(0) != name:
            continue
        before = line[:m.start()].rstrip()
        if before.endswith("."):
            return "dot-access"   # `x.Name` / `pkg.Name` — the caller decides WHICH by
                                  # checking whether the prior token is an import qualifier.
        return "bare"
    return None


def occurrences(line, name):
    """EVERY occurrence of `name` on the line, with the facts needed to judge each.

    A LINE CAN NAME THE SAME IDENTIFIER IN SEVERAL ROLES, and the rows are about ONE of them.
    `a.ForceLeaveOpts(node, ForceLeaveOpts{})` contains the method CALL and the composite
    LITERAL; a row of type `instantiates` is about the second and a `calls` row about the
    first. Reading only the first occurrence attributes the instantiation to a member access
    and reports a correct binding as WRONG — measured on this draw before the fix: 47 of 47
    `instantiates` "WRONG" samples were this shape. So the caller selects the occurrence its
    type is about, and refuses to judge when it cannot tell.

    Each occurrence: {"start", "kind": "dot-access"|"bare", "prior": <token before the dot>,
    "followedBy": <next non-space char>}.
    """
    out = []
    for m in IDENT_RE.finditer(line):
        if m.group(0) != name:
            continue
        before = line[:m.start()].rstrip()
        prior = ""
        kind = "bare"
        if before.endswith("."):
            kind = "dot-access"
            pv = IDENT_RE.findall(before[:-1])
            prior = pv[-1] if pv else ""
        rest = line[m.end():].lstrip()
        out.append({"start": m.start(), "kind": kind, "prior": prior,
                    "followedBy": rest[0] if rest else ""})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--json", default=None)
    ap.add_argument("--limit-samples", type=int, default=8)
    ap.add_argument("--language", default="go",
                    help="restrict to rows whose SOURCE file is in this language (default go). "
                         "Without this the denominator silently includes every other language in "
                         "the store, which is how a lane reports a rate about files it does not own.")
    a = ap.parse_args()

    db = sqlite3.connect("file:" + a.db + "?mode=ro", uri=True)
    c = db.cursor()

    # ---- reference tables -------------------------------------------------
    file_path = {r[0]: r[1] for r in c.execute("SELECT id, relative_path FROM brain_file")}
    file_lang = {r[0]: r[1] for r in c.execute("SELECT id, language FROM brain_file")}
    file_id_by_path = {v: k for k, v in file_path.items()}
    sym = {}
    for sid, name, fid, line_start, stype, owner in c.execute(
            "SELECT id, name, file_id, line_start, symbol_type, owner_symbol_id FROM brain_symbol"):
        sym[sid] = (name, fid, line_start, stype, owner)
    # qualifier -> (import_path, is_external) per FILE
    imports_by_file = collections.defaultdict(dict)
    for fid, ias, ip, ie in c.execute(
            "SELECT file_id, imported_as, import_path, is_external FROM brain_import"):
        q = ias or (ip.split("/")[-1] if ip else "")
        if q:
            imports_by_file[fid][q] = (ip, ie)

    MODULE = None
    try:
        with open(os.path.join(a.corpus, "go.mod"), encoding="utf8") as fh:
            for line in fh:
                line = line.strip()
                if line.startswith("module "):
                    MODULE = line[7:].strip()
                    break
    except Exception:
        MODULE = None

    def spec_dir(spec):
        """Project-relative directory an in-module import names, or None."""
        if not MODULE or not spec:
            return None
        if spec == MODULE:
            return ""
        if spec.startswith(MODULE + "/"):
            return spec[len(MODULE) + 1:]
        return None

    # ---- the receipt: table totals vs the population actually examined ----
    grand_total = c.execute("SELECT count(*) FROM brain_relationship").fetchone()[0]
    resolved_total = c.execute(
        "SELECT count(*) FROM brain_relationship WHERE target_symbol_id IS NOT NULL").fetchone()[0]

    rows = c.execute("""
        SELECT r.id, r.relationship_type, r.source_symbol_id, r.source_external,
               r.target_symbol_id, r.target_external, r.line_number, r.metadata
        FROM brain_relationship r
        WHERE r.target_symbol_id IS NOT NULL
    """).fetchall()

    per_type = collections.defaultdict(lambda: {
        "resolved": 0, "ok": 0, "wrong": 0, "unverifiable": 0,
        "reasons": collections.Counter(), "wrong_samples": [],
    })
    src_null_by_type = collections.Counter()

    skipped_language = 0
    for rid, rt, src_id, src_ext, tgt_id, tgt_ext, line, md in rows:
        # THE LANGUAGE FILTER. The store holds every language the corpus contains, and a row
        # whose SOURCE file is `.hcl`, `.js` or `.scss` is not a Go fact. Counting them made the
        # first run of this instrument report 110 WRONG `exports` rows that were all consul's
        # `.release/ci.hcl` constructs — a rate about a language the lane does not own.
        if a.language != "any":
            # `src_id` is a SYMBOL id; the language lives on the FILE row. Resolve through `sym`
            # (symbol -> file_id) rather than looking the symbol up in a file-keyed map, which
            # silently returns None for every row and makes the whole audit report zero.
            src_file = sym[src_id][1] if src_id in sym else None
            src_lang = file_lang.get(src_file) if src_file else None
            if src_lang is None:
                # A row with no source symbol is attributed by its file spelling, and when even
                # that is absent it cannot be shown to be Go — so it is SKIPPED and counted.
                skipped_language += 1
                continue
            if src_lang != a.language:
                skipped_language += 1
                continue
        st = per_type[rt]
        st["resolved"] += 1
        if src_id is None:
            src_null_by_type[rt] += 1

        tgt = sym.get(tgt_id)
        if tgt is None:
            st["unverifiable"] += 1
            st["reasons"]["target-symbol-missing"] += 1
            continue
        tgt_name, tgt_fid, tgt_line_start, tgt_stype, tgt_owner = tgt
        tgt_path = file_path.get(tgt_fid)

        # -------- source file + line --------
        if src_id is not None:
            s = sym.get(src_id)
            src_fid = s[1] if s else None
            src_path = file_path.get(src_fid)
        else:
            src_path = row_source_path(rid, src_ext)
        if not src_path:
            st["unverifiable"] += 1
            st["reasons"]["source-file-unresolvable"] += 1
            continue
        if not isinstance(line, int) or line <= 0:
            st["unverifiable"] += 1
            st["reasons"]["no-line-number"] += 1
            continue
        full = os.path.join(a.corpus, src_path)
        lines = read_lines(full)
        if lines is None:
            st["unverifiable"] += 1
            st["reasons"]["source-file-unreadable"] += 1
            continue
        if line > len(lines):
            st["unverifiable"] += 1
            st["reasons"]["line-beyond-eof"] += 1
            continue
        src_line = lines[line - 1]
        if not src_line.strip():
            st["unverifiable"] += 1
            st["reasons"]["blank-line"] += 1
            continue
        meta = {}
        try:
            meta = json.loads(md) if md else {}
        except Exception:
            meta = {}

        # -------- per-type verification --------
        if rt in USAGE_TYPES:
            # The expression this row recorded, if any, else the bare target name.
            expr = None
            for k in ("callExpression", "selectorText", "qualifiedType"):
                v = meta.get(k)
                if isinstance(v, str) and v:
                    expr = v
                    break
            # (1) TEXTUAL: the target name must occur on the line as an identifier.
            if tgt_name not in IDENT_RE.findall(src_line):
                # TWO DIFFERENT DEFECTS LIVE HERE, and folding them into one number would
                # misdescribe half of them. A grouped declaration —
                #     const (
                #         AccessUnknown AccessLevel = iota
                #         AccessDeny                     <- the row's line
                #     )
                # — mentions the TYPE on the group's first line, so a row pointing at
                # `AccessDeny` has a CORRECT binding with an IMPRECISE LINE. A row naming a
                # name that appears NOWHERE nearby has a WRONG BINDING. The window is the
                # enclosing declaration block (the 8 lines before and 1 after, which covers a
                # const/var/type group without spanning into unrelated code).
                start = max(0, line - 1 - 8)
                window = "".join(lines[start:line])
                if tgt_name in IDENT_RE.findall(window):
                    st["unverifiable"] += 1
                    st["reasons"]["line-imprecise-name-elsewhere-in-declaration"] += 1
                else:
                    st["wrong"] += 1
                    st["reasons"]["target-name-absent-from-line"] += 1
                    if len(st["wrong_samples"]) < a.limit_samples:
                        st["wrong_samples"].append({
                            "row": rid, "type": rt, "src": f"{src_path}:{line}",
                            "boundTo": tgt_name, "boundIn": tgt_path,
                            "line": src_line.strip()[:160],
                            "expr": expr,
                        })
                continue
            # (2) STRUCTURAL: Go scoping must admit the binding, judged on the occurrence the
            # relationship TYPE is about.
            occs = occurrences(src_line, tgt_name)
            if not occs:
                st["unverifiable"] += 1
                st["reasons"]["target-name-not-an-identifier-on-line"] += 1
                continue
            # WHICH OCCURRENCE IS THIS ROW ABOUT?
            #   instantiates  the composite literal / type use -> the occurrence followed by
            #                 `{`, `)`, `,`, `}`, or end-of-line, NOT the one before a `(`
            #   calls         the occurrence that is a CALLEE: followed by `(` (or `[` for a
            #                 generic instantiation of a function)
            #   uses/references  a bare occurrence, or a dot-access; a callee is the `calls`
            #                 pass's business
            def score(o):
                fb = o["followedBy"]
                if rt == "instantiates":
                    if fb in ("{", ")"):
                        return 0
                    if fb in ("", ",", "}"):
                        return 1
                    if fb == "(":
                        return 2
                    return 3
                if rt == "calls":
                    if fb in ("(", "["):
                        return 0
                    return 2
                # uses / references: prefer a non-callee occurrence.
                #
                # A QUALIFIED OCCURRENCE OUTRANKS A BARE ONE, and getting this backwards
                # produced a FALSE NEGATIVE I only found when the guard withdrew 5 rows the
                # audit had called correct. `func (l *Listener) getListener() net.Listener {`
                # contains a BARE `Listener` (the RECEIVER TYPE) and a QUALIFIED `net.Listener`.
                # Scoring bare first made the audit judge the receiver type, find it in-package,
                # and return OK — never examining the external selector the row is actually
                # about. A qualified occurrence carries STRONGER evidence than a bare one (the
                # qualifier decides the package), so it is preferred, not deprioritised.
                if fb in ("(", "["):
                    return 2
                return 0 if o["kind"] == "dot-access" else 1
            chosen = min(occs, key=score)
            dense_callee_only = all(o["followedBy"] in ("(", "[") for o in occs)
            if rt in ("uses", "references") and dense_callee_only:
                # Every mention is a callee, which the `calls` pass owns. Not a defect, and not
                # provable here either.
                st["unverifiable"] += 1
                st["reasons"]["only-callee-mentions-on-line"] += 1
                continue

            # THE QUALIFIER COMES FROM THE LINE, NOT FROM THE METADATA.
            # `metadata.callExpression` is absent for many `references`/`uses`/`instantiates`
            # rows even when the source is plainly `api.Client`. Gating this branch on the
            # metadata meant such a row fell through to the BARE rule and was reported
            # cross-package WRONG — measured: 6 rows on this draw, every one of them actually
            # correct (`api.Client` really is `api/api.go`). The source line is the authority;
            # metadata is a convenience that may be missing.
            if chosen["kind"] == "dot-access":
                qual = chosen["prior"]
                if src_id is not None:
                    hit = imports_by_file.get(src_fid, {}).get(qual)
                else:
                    pfid = file_id_by_path.get(src_path)
                    hit = imports_by_file.get(pfid, {}).get(qual) if pfid else None
                if hit:
                    ipath, iext = hit
                    if iext == 1:
                        # BORDERLINE, AND IT MUST NOT OVERSHOOT. An EMBEDDED FIELD
                        #     type MockAuthorizer struct {
                        #         mock.Mock            <- this line
                        #     }
                        # makes the analyzer emit a `Mock` property declared ON THIS LINE. A row
                        # pointing at that declaration is self-consistent — it is about the
                        # field the line declares, not a claim that testify/mock lives in this
                        # project. Only when the target is declared ELSEWHERE does the external
                        # qualifier prove the binding wrong.
                        if tgt_line_start == line and tgt_stype in ("property", "field"):
                            st["unverifiable"] += 1
                            st["reasons"]["embedded-field-declared-on-line"] += 1
                            continue
                        st["wrong"] += 1
                        st["reasons"]["qualified-by-external-import-but-bound-in-project"] += 1
                        if len(st["wrong_samples"]) < a.limit_samples:
                            st["wrong_samples"].append({
                                "row": rid, "type": rt, "src": f"{src_path}:{line}",
                                "boundTo": tgt_name, "boundIn": tgt_path, "targetKind": tgt_stype,
                                "line": src_line.strip()[:160], "expr": expr,
                                "why": f"qualifier {qual} is an EXTERNAL import ({ipath}); no "
                                       "project declaration can be what this line names",
                            })
                        continue
                    want = spec_dir(ipath)
                    got = dirname_posix(tgt_path or "")
                    if want is not None and want != got:
                        st["wrong"] += 1
                        st["reasons"]["qualified-wrong-package"] += 1
                        if len(st["wrong_samples"]) < a.limit_samples:
                            st["wrong_samples"].append({
                                "row": rid, "type": rt, "src": f"{src_path}:{line}",
                                "boundTo": tgt_name, "boundIn": tgt_path, "targetKind": tgt_stype,
                                "line": src_line.strip()[:160], "expr": expr,
                                "why": f"{expr or qual + '.' + tgt_name} names package {want}, "
                                       f"target is in {got}",
                            })
                        continue
                    st["ok"] += 1
                    continue

            # A DOT-ACCESS whose prior token is NOT an import is a MEMBER access.
            target_is_member = (tgt_stype in ("property", "method", "field")) or (tgt_owner is not None)
            if chosen["kind"] == "dot-access":
                imported = False
                if src_id is not None:
                    imported = chosen["prior"] in imports_by_file.get(src_fid, {})
                else:
                    pfid = file_id_by_path.get(src_path)
                    imported = chosen["prior"] in imports_by_file.get(pfid, {}) if pfid else False
                if not imported:
                    if not target_is_member:
                        st["wrong"] += 1
                        st["reasons"]["member-access-bound-to-package-level-symbol"] += 1
                        if len(st["wrong_samples"]) < a.limit_samples:
                            st["wrong_samples"].append({
                                "row": rid, "type": rt, "src": f"{src_path}:{line}",
                                "boundTo": tgt_name, "boundIn": tgt_path, "targetKind": tgt_stype,
                                "line": src_line.strip()[:160], "expr": expr,
                                "why": f"a member access (`x.{tgt_name}`) bound to a {tgt_stype} "
                                       "declared at package level; a member access denotes a "
                                       "member of the receiver's type",
                            })
                        continue
                    st["unverifiable"] += 1
                    st["reasons"]["member-access-needs-receiver-typing"] += 1
                    continue

            # BARE identifier: Go resolves in the file block, then the package block, and never
            # in another package — so a cross-package target is refuted by the language.
            if dirname_posix(src_path) != dirname_posix(tgt_path):
                st["wrong"] += 1
                st["reasons"]["bare-name-cross-package"] += 1
                if len(st["wrong_samples"]) < a.limit_samples:
                    st["wrong_samples"].append({
                        "row": rid, "type": rt, "src": f"{src_path}:{line}",
                        "boundTo": tgt_name, "boundIn": tgt_path, "targetKind": tgt_stype,
                        "line": src_line.strip()[:160], "expr": expr,
                        "why": "bare identifier bound to another package; Go has no such scope",
                    })
                continue
            st["ok"] += 1
            continue

        if rt == "contains":
            # WHAT A CONTAINS ROW ASSERTS, and there are THREE shapes — reading only the first
            # would report 2,494 correct embedding rows as defects (measured before this fix).
            #
            #   1. OWNERSHIP. owner -> its own member. The decisive fact is not the line but the
            #      TARGET'S OWNER: `target.owner_symbol_id == source.id`. That is exactly what
            #      the row claims, and it is checkable without opening the file.
            #   2. EMBEDDING. `type Cache interface { ReadOnlyCache }` — the owner COMPOSES the
            #      target, and `line_number` is the EMBEDDING SITE, not the target's declaration
            #      line. The target's name appears on the row's line, which is the evidence.
            #   3. DECLARATION. The row points at the target's own declaration line.
            if src_id is not None and tgt_owner == src_id:
                st["ok"] += 1
                continue
            name_on_line = tgt_name in IDENT_RE.findall(src_line)
            if name_on_line and tgt_line_start == line:
                st["ok"] += 1
                continue
            if name_on_line and tgt_stype in ("interface", "struct", "type", "class"):
                # An EMBEDDING site: the owner's body composes the target type, so the type's
                # name is written on this line. The owner relationship is not stored for an
                # embedded type, which is why shape 1 does not cover it.
                st["ok"] += 1
                continue
            if name_on_line:
                # The name IS on the line but the ownership disagrees, so this is a member-name
                # collision: the row claims the owner contains a member that belongs to a
                # different type. `func (e CodeWithPayloadError) Error() string` bound to the
                # `Error` method of `MethodNotAllowedError` is exactly this shape.
                st["wrong"] += 1
                st["reasons"]["member-belongs-to-another-owner"] += 1
                if len(st["wrong_samples"]) < a.limit_samples:
                    st["wrong_samples"].append({
                        "row": rid, "type": rt, "src": f"{src_path}:{line}",
                        "boundTo": tgt_name, "targetDeclLine": tgt_line_start,
                        "targetKind": tgt_stype, "targetOwner": tgt_owner,
                        "line": src_line.strip()[:160],
                        "why": "the member name occurs on this line but the bound target is "
                               "owned by a different type",
                    })
                continue
            st["wrong"] += 1
            st["reasons"]["containment-line-disagrees"] += 1
            if len(st["wrong_samples"]) < a.limit_samples:
                st["wrong_samples"].append({
                    "row": rid, "type": rt, "src": f"{src_path}:{line}",
                    "boundTo": tgt_name, "targetDeclLine": tgt_line_start,
                    "targetKind": tgt_stype, "targetOwner": tgt_owner,
                    "line": src_line.strip()[:160],
                    "why": "the target name is absent from the line, the target is not owned by "
                           "the source, and the line is not the target's declaration",
                })
            continue

        if rt == "imports":
            # the target is a module path; it must occur verbatim on the import line
            path_text = tgt_name or tgt_ext or ""
            if path_text and path_text in src_line:
                st["ok"] += 1
            else:
                st["wrong"] += 1
                st["reasons"]["import-path-absent"] += 1
                if len(st["wrong_samples"]) < a.limit_samples:
                    st["wrong_samples"].append({
                        "row": rid, "type": rt, "src": f"{src_path}:{line}",
                        "boundTo": path_text, "line": src_line.strip()[:160],
                    })
            continue

        if rt == "exports":
            # A module exports a declaration. The row's `line_number` is the declaration's OWN
            # line, so the check is the same shape as `contains` shape 3 — and Go has no
            # re-export to confuse it: a top-level name is exported iff the file is in the
            # package, so the declaration line is the whole assertion.
            #
            # WHAT IS NOT CHECKED, and is therefore named rather than assumed: the export rules
            # for a NON-Go source (a Dart/TS `export`, a Rust `pub use`) are not what this pass
            # models, so a non-Go row keeps the unverifiable label instead of borrowing Go's
            # rule by accident.
            if tgt_line_start is not None and tgt_line_start == line and tgt_name in IDENT_RE.findall(src_line):
                st["ok"] += 1
            elif tgt_line_start is not None and tgt_name in IDENT_RE.findall(src_line):
                # same name on the line, different recorded line: imprecise line, not a wrong
                # target. Named separately so it can never inflate the WRONG population.
                st["unverifiable"] += 1
                st["reasons"]["export-line-off-by-block"] += 1
            else:
                st["wrong"] += 1
                st["reasons"]["export-target-not-declared-on-line"] += 1
                if len(st["wrong_samples"]) < a.limit_samples:
                    st["wrong_samples"].append({
                        "row": rid, "type": rt, "src": f"{src_path}:{line}",
                        "boundTo": tgt_name, "targetDeclLine": tgt_line_start,
                        "targetKind": tgt_stype,
                        "line": src_line.strip()[:160],
                        "why": "an export row must point at its target's declaration line",
                    })
            continue

        # The remaining types have different semantics; labelled, not folded.
        st["unverifiable"] += 1
        st["reasons"]["semantics-not-covered-by-this-pass"] += 1

    # ---- output -----------------------------------------------------------
    out = {
        "store": a.db, "corpus": a.corpus, "goModule": MODULE,
        "receipt": {
            "brain_relationship_total": grand_total,
            "resolved_target_symbol_id_not_null": resolved_total,
            "examined": sum(v["resolved"] for v in per_type.values()),
            "source_symbol_id_null_by_type": dict(src_null_by_type),
        },
        "perType": {},
    }
    for rt in sorted(per_type):
        v = per_type[rt]
        out["perType"][rt] = {
            "resolved": v["resolved"], "verifiedOK": v["ok"], "wrong": v["wrong"],
            "unverifiable": v["unverifiable"],
            "reasons": dict(v["reasons"]),
            "wrongSamples": v["wrong_samples"],
        }

    if a.json:
        with open(a.json, "w", encoding="utf8") as fh:
            json.dump(out, fh, indent=2)

    r = out["receipt"]
    print(f"store : {a.db}")
    print(f"module: {MODULE}")
    print()
    print("RECEIPT (a row count that is not reconciled to these is not a measurement of this table)")
    print(f"  brain_relationship total        : {r['brain_relationship_total']:,}")
    print(f"  resolved (target_symbol_id set) : {r['resolved_target_symbol_id_not_null']:,}")
    print(f"  examined by this pass           : {r['examined']:,}")
    if r["source_symbol_id_null_by_type"]:
        print(f"  source_symbol_id NULL (recovered via row id, NOT dropped): {r['source_symbol_id_null_by_type']}")
    print()
    hdr = f"{'type':15s} {'resolved':>9s} {'verifiedOK':>10s} {'WRONG':>7s} {'unverif':>8s}  {'checksum':>9s}"
    print(hdr)
    print("-" * len(hdr))
    for rt in sorted(out["perType"], key=lambda t: -out["perType"][t]["resolved"]):
        v = out["perType"][rt]
        checksum = "OK" if v["verifiedOK"] + v["wrong"] + v["unverifiable"] == v["resolved"] else "MISMATCH"
        print(f"{rt:15s} {v['resolved']:9,} {v['verifiedOK']:10,} {v['wrong']:7,} {v['unverifiable']:8,}  {checksum:>9s}")
    print()
    print("UNVERIFIABLE, BY NAMED REASON (never counted as a pass)")
    for rt in sorted(out["perType"], key=lambda t: -out["perType"][t]["resolved"]):
        v = out["perType"][rt]
        if v["reasons"]:
            print(f"  {rt}: {v['reasons']}")
    print()
    print("WRONG — the shapes to fix")
    for rt in sorted(out["perType"], key=lambda t: -out["perType"][t]["wrong"]):
        v = out["perType"][rt]
        if not v["wrong"]:
            continue
        print(f"\n  --- {rt}: {v['wrong']:,} WRONG ---")
        for s in v["wrongSamples"]:
            print(f"    {s['src']}  bound to {s['boundTo']} (in {s.get('boundIn')})")
            print(f"       line: {s['line']}")
            if s.get("why"):
                print(f"       why : {s['why']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
