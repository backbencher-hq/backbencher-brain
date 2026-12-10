#!/usr/bin/env python3
"""GO LANE — WHOLE-POPULATION, PER-TYPE, BOTH-DIRECTION verification.

WHAT THIS INSTRUMENT IS FOR. The published Go figure is 3.63% (5,053 of 139,229) on `nomad`, and a
second corpus `consul` was said to agree. Both are language-level averages. The owner's correction
requires a per-relationship-type, both-direction measurement across the WHOLE resolved population,
because an average can hide a type that is 90% wrong behind four that are perfect (ruby's `uses` at
48.33% and `imports` at 100% were both invisible in its 8.77% average).

THE ORACLE IS THE CORPUS SOURCE, NEVER THE STORE. Three lanes hit the circular-checker trap on
2026-12-11 and every one of them "passed": elixir 2,907 of 2,907, swift 13,133 of 13,133, clojure
12,874 of 16,586. A verifier that builds its oracle from `brain_symbol` tests the store against
itself and CANNOT FAIL. This file reads `brain_symbol` for exactly three things a source check
genuinely needs — the bound target's NAME, the bound target's FILE, and the target's declaration
line in that file — and then judges every row by the CORPUS TEXT the row points at. It never asks
the store whether the store is right.

THE TWO FACTS A GO BINDING MUST SATISFY.
  (1) TEXTUAL. The bound target's name must occur on the row's own line as an identifier token.
      A line that says something else refutes the binding outright.
  (2) STRUCTURAL — and this is the part only Go's own scoping can decide.
      - a BARE name (`Snapshot{}`) resolves in the file block, then the package block, and NEVER
        in another package. A bare name bound to a declaration in a DIFFERENT PACKAGE DIRECTORY is
        refuted by the grammar. Same-directory is admitted.
      - a QUALIFIED name (`pkg.Leaf`) is decided by the CALLING FILE'S OWN IMPORT LIST. If the
        qualifier is an EXTERNAL import (`net/http`), no project declaration can be what the line
        names — the binding is refuted. If the qualifier is an in-module import, the bound target
        must live in the directory that import path names.
      - a DOT-ACCESS whose prior token is NOT an import is a MEMBER access (`x.Name`), which is a
        different question; without receiver typing it is UNVERIFIABLE, never OK and never WRONG.

PER-TYPE SEMANTICS DIFFER AND FOLDING THEM INTO ONE RULE WOULD MISDESCRIBE HALF OF THEM.
  calls / uses / references / instantiates   `line_number` is a USAGE SITE of the target name.
  contains    owner -> member; THREE shapes (ownership by `owner_symbol_id`, embedding by the
              type's name on the line, declaration line). Reading only the first reported 2,494
              correct embedding rows as defects on this repo before the fix.
  imports     the target is a module path; the path text must occur verbatim on the import line.
  exports     the row points at the declaration's OWN line.
  anything else   UNVERIFIABLE with the reason named, never assumed correct.

UNVERIFIABLE IS NEVER COUNTED AS OK. Every row lands in exactly one of OK / WRONG / UNVERIFIABLE,
and the receipt reconciles OK+WRONG+UNVERIFIABLE against the resolved population so a shortfall can
never pass as a clean run.

BOTH DIRECTIONS. `outbound` is `source -> target` (what this file names); `inbound` is the same
rows read as `target <- source` (who names this target). They are the SAME row population seen from
two ends, and a resolver can be right in one direction and wrong in the other, so both are reported
— but the wrong-rate denominator is the row population, counted ONCE, never doubled.

USAGE
  python3 verify-go-whole-population.py --db <brain.db> --corpus <dir> [--json out.json]
Read-only: opens the store `mode=ro` and never writes it.
"""
import argparse
import collections
import json
import os
import re
import sqlite3
import sys

IDENT_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")

# Types whose source line is a USAGE SITE of the target name.
USAGE_TYPES = ("calls", "uses", "references", "instantiates")


def read_lines(path):
    try:
        with open(path, encoding="utf8", errors="replace") as fh:
            return fh.readlines()
    except Exception:
        return None


def dirname_posix(p):
    d = (p or "").replace("\\", "/")
    slash = d.rfind("/")
    return d[:slash] if slash >= 0 else ""


def row_source_path(rid):
    """Recover the source FILE for a row whose `source_symbol_id` is NULL.

    The row id embeds the file path: `<project>:rel:<file>:<name>:<type>:<line>`. This is the
    only place the path survives for a file-level row, so it is parsed rather than guessed.
    """
    marker = ":rel:"
    at = rid.find(marker)
    if at < 0:
        return None
    rest = rid[at + len(marker):]
    parts = rest.split(":")
    if len(parts) < 4:
        return None
    return ":".join(parts[:-3])


def occurrences(line, name):
    """EVERY occurrence of `name` on the line, with the facts needed to judge each.

    A LINE CAN NAME THE SAME IDENTIFIER IN SEVERAL ROLES. `a.ForceLeaveOpts(node, ForceLeaveOpts{})`
    contains the method CALL and the composite LITERAL; an `instantiates` row is about the second
    and a `calls` row about the first. Reading only the first occurrence attributes the
    instantiation to a member access and reports a correct binding as WRONG — measured on this
    repo before the fix: 47 of 47 `instantiates` "WRONG" samples were exactly this shape.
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
        out.append({
            "start": m.start(),
            "kind": kind,
            "prior": prior,
            "followedBy": rest[0] if rest else "",
        })
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--json", default=None)
    ap.add_argument("--limit-samples", type=int, default=6)
    a = ap.parse_args()

    db = sqlite3.connect("file:" + a.db + "?mode=ro", uri=True)
    c = db.cursor()

    # ── reference tables (identity only — the ORACLE is the corpus text) ──────
    file_path = {r[0]: r[1] for r in c.execute("SELECT id, relative_path FROM brain_file")}
    file_lang = {r[0]: r[1] for r in c.execute("SELECT id, language FROM brain_file")}
    file_id_by_path = {v: k for k, v in file_path.items()}

    sym = {}
    for sid, name, fid, line_start, stype, owner in c.execute(
        "SELECT id, name, file_id, line_start, symbol_type, owner_symbol_id FROM brain_symbol"
    ):
        sym[sid] = (name, fid, line_start, stype, owner)

    # qualifier -> (import_path, is_external) per FILE
    imports_by_file = collections.defaultdict(dict)
    for fid, ias, ip, ie in c.execute(
        "SELECT file_id, imported_as, import_path, is_external FROM brain_import"
    ):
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
        """Project-relative directory an IN-MODULE import names, or None when undecidable."""
        if not MODULE or not spec:
            return None
        if spec == MODULE:
            return ""
        if spec.startswith(MODULE + "/"):
            return spec[len(MODULE) + 1:]
        return None

    # ── the receipt: table totals vs the population actually examined ────────
    grand_total = c.execute("SELECT count(*) FROM brain_relationship").fetchone()[0]
    resolved_total = c.execute(
        "SELECT count(*) FROM brain_relationship WHERE target_symbol_id IS NOT NULL"
    ).fetchone()[0]

    rows = c.execute("""
        SELECT r.id, r.relationship_type, r.source_symbol_id, r.source_external,
               r.target_symbol_id, r.target_external, r.line_number, r.metadata
        FROM brain_relationship r
        WHERE r.target_symbol_id IS NOT NULL
        ORDER BY r.relationship_type, r.id
    """).fetchall()

    per_type = collections.defaultdict(lambda: {
        "resolved": 0, "ok": 0, "wrong": 0, "unverifiable": 0,
        # Reasons are kept PER VERDICT, because "why unverifiable" and "why wrong" answer
        # different questions and pooling them lets a repair target the wrong population.
        "reasons": {"ok": collections.Counter(), "wrong": collections.Counter(),
                    "unverifiable": collections.Counter()},
        "wrong_samples": [],
        # both directions, counted on the SAME rows
        "outbound_ok": 0, "outbound_wrong": 0, "outbound_unverifiable": 0,
        "inbound_ok": 0, "inbound_wrong": 0, "inbound_unverifiable": 0,
    })
    src_null_by_type = collections.Counter()
    skipped_language = 0

    for rid, rt, src_id, src_ext, tgt_id, tgt_ext, line, md in rows:
        # ── the language filter: only rows whose SOURCE file is Go are Go facts ──
        if src_id is not None and src_id in sym:
            src_fid = sym[src_id][1]
            src_lang = file_lang.get(src_fid)
        else:
            sp = row_source_path(rid)
            src_lang = file_lang.get(file_id_by_path.get(sp)) if sp else None
        if src_lang != "go":
            skipped_language += 1
            continue

        st = per_type[rt]
        st["resolved"] += 1
        if src_id is None:
            src_null_by_type[rt] += 1

        tgt = sym.get(tgt_id)
        if tgt is None:
            st["unverifiable"] += 1
            st["reasons"]["unverifiable"]["target-symbol-missing"] += 1
            continue
        tgt_name, tgt_fid, tgt_line_start, tgt_stype, tgt_owner = tgt
        tgt_path = file_path.get(tgt_fid)

        # ── source file + line ───────────────────────────────────────────────
        if src_id is not None and src_id in sym:
            src_fid = sym[src_id][1]
            src_path = file_path.get(src_fid)
        else:
            src_path = row_source_path(rid)
        if not src_path:
            st["unverifiable"] += 1
            st["reasons"]["unverifiable"]["source-file-unresolvable"] += 1
            continue
        if not isinstance(line, int) or line <= 0:
            st["unverifiable"] += 1
            st["reasons"]["unverifiable"]["no-line-number"] += 1
            continue
        full = os.path.join(a.corpus, src_path)
        lines = read_lines(full)
        if lines is None:
            st["unverifiable"] += 1
            st["reasons"]["unverifiable"]["source-file-unreadable"] += 1
            continue
        if line > len(lines):
            st["unverifiable"] += 1
            st["reasons"]["unverifiable"]["line-beyond-eof"] += 1
            continue
        src_line = lines[line - 1]
        if not src_line.strip():
            st["unverifiable"] += 1
            st["reasons"]["unverifiable"]["blank-line"] += 1
            continue

        meta = {}
        try:
            meta = json.loads(md) if md else {}
        except Exception:
            meta = {}

        verdict = None      # "ok" | "wrong" | "unverifiable"
        reason = None

        # ── per-type verification ────────────────────────────────────────────
        if rt in USAGE_TYPES:
            expr = None
            for k in ("callExpression", "selectorText", "qualifiedType"):
                v = meta.get(k)
                if isinstance(v, str) and v:
                    expr = v
                    break

            # (1) TEXTUAL
            if tgt_name not in IDENT_RE.findall(src_line):
                start = max(0, line - 1 - 8)
                window = "".join(lines[start:line])
                if tgt_name in IDENT_RE.findall(window):
                    verdict, reason = "unverifiable", "line-imprecise-name-elsewhere-in-declaration"
                else:
                    verdict, reason = "wrong", "target-name-absent-from-line"
                # record and continue
                if verdict == "wrong" and len(st["wrong_samples"]) < a.limit_samples:
                    st["wrong_samples"].append({
                        "row": rid, "type": rt, "src": f"{src_path}:{line}",
                        "boundTo": tgt_name, "boundIn": tgt_path,
                        "line": src_line.strip()[:160], "expr": expr,
                        "why": "the target name does not occur on the line the row points at",
                    })
                st[verdict] += 1
                st["reasons"][verdict][reason] += 1
                continue

            # (2) STRUCTURAL, judged on the occurrence the TYPE is about
            occs = occurrences(src_line, tgt_name)
            if not occs:
                st["unverifiable"] += 1
                st["reasons"]["unverifiable"]["target-name-not-an-identifier-on-line"] += 1
                continue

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
                    return 0 if fb in ("(", "[") else 2
                if fb in ("(", "["):
                    return 2
                return 0 if o["kind"] == "dot-access" else 1

            # ── A `calls` ROW MUST NAME SOMETHING THAT IS ACTUALLY CALLED ON ITS OWN LINE ────────
            #
            # FOUND BY THE CONTROL, not by reading the code. The falsifier plants a known-wrong
            # target at the checker's own judged positions; 5-6 of every 269 plants came back OK,
            # reproducibly across seeds. Every one had the same shape: the planted name APPEARS on
            # the line but is not a call there —
            #     drivers/docker/config.go:142    danglingContainersBlock = hclspec.NewObject(...)
            #     client/allocrunner/consul_hook_test.go:91   ci.Parallel(t)
            #     nomad/structs/structs.go:9927   escaped, err := escapingfs.PathEscapesAlloc...
            #     nomad/keyring_endpoint_test.go:26  testutil.WaitForKeyring(t, srv.RPC, ...)
            #
            # The cause is one line below: `min(occs, key=score)` returns SOMETHING even when every
            # occurrence scores 2 (none followed by `(` or `[`). The row then falls through to the
            # bare-identifier branch, finds the target in the same package, and returns OK — for a
            # line that never calls it.
            #
            # That is a refutation, not an absence of evidence: the row asserts "a callable was
            # called at this line", and the line does not call it. So it is WRONG. Returning
            # UNVERIFIABLE here would hide a real defect behind the same word the fleet uses for
            # "cannot decide", which is why the reason code names the shape explicitly.
            if rt == "calls" and not any(o["followedBy"] in ("(", "[") for o in occs):
                st["wrong"] += 1
                st["reasons"]["wrong"]["calls-row-with-no-call-on-its-line"] += 1
                if len(st["wrong_samples"]) < a.limit_samples:
                    st["wrong_samples"].append({
                        "row": rid, "type": rt, "src": f"{src_path}:{line}",
                        "boundTo": tgt_name, "boundIn": tgt_path, "targetKind": tgt_stype,
                        "line": src_line.strip()[:160], "expr": expr,
                        "why": "a `calls` row, but the target name is not invoked on this line "
                               "(it is an assignment target, an argument, or a field access)",
                    })
                continue

            chosen = min(occs, key=score)
            dense_callee_only = all(o["followedBy"] in ("(", "[") for o in occs)
            if rt in ("uses", "references") and dense_callee_only:
                st["unverifiable"] += 1
                st["reasons"]["unverifiable"]["only-callee-mentions-on-line"] += 1
                continue

            if chosen["kind"] == "dot-access":
                qual = chosen["prior"]
                hit = imports_by_file.get(src_fid, {}).get(qual)
                if hit:
                    ipath, iext = hit
                    if iext == 1:
                        # An EMBEDDED FIELD declared on this line is self-consistent.
                        if tgt_line_start == line and tgt_stype in ("property", "field"):
                            st["unverifiable"] += 1
                            st["reasons"]["unverifiable"]["embedded-field-declared-on-line"] += 1
                            continue
                        st["wrong"] += 1
                        st["reasons"]["wrong"]["qualified-by-external-import-but-bound-in-project"] += 1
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
                    got = dirname_posix(tgt_path)
                    if want is not None and want != got:
                        st["wrong"] += 1
                        st["reasons"]["wrong"]["qualified-wrong-package"] += 1
                        if len(st["wrong_samples"]) < a.limit_samples:
                            st["wrong_samples"].append({
                                "row": rid, "type": rt, "src": f"{src_path}:{line}",
                                "boundTo": tgt_name, "boundIn": tgt_path,
                                "line": src_line.strip()[:160], "expr": expr,
                                "why": f"{qual}.{tgt_name} names package {want}, target is in {got}",
                            })
                        continue
                    st["ok"] += 1
                    continue

                # DOT-ACCESS whose prior token is NOT an import: a member access.
                target_is_member = (tgt_stype in ("property", "method", "field")) or (tgt_owner is not None)
                if not target_is_member:
                    st["wrong"] += 1
                    st["reasons"]["wrong"]["member-access-bound-to-package-level-symbol"] += 1
                    if len(st["wrong_samples"]) < a.limit_samples:
                        st["wrong_samples"].append({
                            "row": rid, "type": rt, "src": f"{src_path}:{line}",
                            "boundTo": tgt_name, "boundIn": tgt_path, "targetKind": tgt_stype,
                            "line": src_line.strip()[:160], "expr": expr,
                            "why": f"a member access (`x.{tgt_name}`) bound to a {tgt_stype} "
                                   "declared at package level",
                        })
                    continue
                st["unverifiable"] += 1
                st["reasons"]["unverifiable"]["member-access-needs-receiver-typing"] += 1
                continue

            # BARE identifier: Go resolves in the file block, then the package block, and never
            # in another package — so a cross-package target is refuted by the language.
            if dirname_posix(src_path) != dirname_posix(tgt_path):
                st["wrong"] += 1
                st["reasons"]["wrong"]["bare-name-cross-package"] += 1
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
            if src_id is not None and tgt_owner == src_id:
                st["ok"] += 1
                continue
            name_on_line = tgt_name in IDENT_RE.findall(src_line)
            if name_on_line and tgt_line_start == line:
                st["ok"] += 1
                continue
            if name_on_line and tgt_stype in ("interface", "struct", "type", "class"):
                st["ok"] += 1
                continue
            if name_on_line:
                st["wrong"] += 1
                st["reasons"]["wrong"]["member-belongs-to-another-owner"] += 1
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
            st["reasons"]["wrong"]["containment-line-disagrees"] += 1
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
            path_text = tgt_name or tgt_ext or ""
            if path_text and path_text in src_line:
                st["ok"] += 1
            else:
                st["wrong"] += 1
                st["reasons"]["wrong"]["import-path-absent"] += 1
                if len(st["wrong_samples"]) < a.limit_samples:
                    st["wrong_samples"].append({
                        "row": rid, "type": rt, "src": f"{src_path}:{line}",
                        "boundTo": path_text, "line": src_line.strip()[:160],
                        "why": "the import line does not name the bound path",
                    })
            continue

        if rt == "exports":
            if tgt_line_start is not None and tgt_line_start == line and tgt_name in IDENT_RE.findall(src_line):
                st["ok"] += 1
            elif tgt_line_start is not None and tgt_name in IDENT_RE.findall(src_line):
                st["unverifiable"] += 1
                st["reasons"]["unverifiable"]["export-line-off-by-block"] += 1
            else:
                st["wrong"] += 1
                st["reasons"]["wrong"]["export-target-not-declared-on-line"] += 1
                if len(st["wrong_samples"]) < a.limit_samples:
                    st["wrong_samples"].append({
                        "row": rid, "type": rt, "src": f"{src_path}:{line}",
                        "boundTo": tgt_name, "targetDeclLine": tgt_line_start,
                        "line": src_line.strip()[:160],
                        "why": "an export row must point at its target's declaration line",
                    })
            continue

        st["unverifiable"] += 1
        st["reasons"]["unverifiable"]["semantics-not-covered-by-this-pass"] += 1

    # ── BOTH DIRECTIONS: real populations, not the same number printed twice ─────
    #
    # The first version of this block copied the outbound verdicts into the inbound columns.
    # That is not a second measurement, it is the same measurement restated, and it would let
    # a reader believe two directions had been checked independently when one had. (The
    # repository's axis-b-type-coverage.ts has the same flaw for a different reason: it equates
    # "has a source id" with "outbound" and "has a target id" with "inbound", and on RESOLVED
    # rows both are always true, so its out/in columns are a tautology.)
    #
    # What the two directions actually are here:
    #   OUTBOUND  Go file -> anything. The source line is Go, so Go's own scoping rules can
    #             refute a binding. THIS is the population this checker can judge.
    #   INBOUND   anything -> a Go declaration. When the source is ALSO Go the row is the same
    #             row seen from the target end: the directions coincide, which is stated rather
    #             than counted twice. When the source is NOT Go the row is a cross-language edge
    #             into Go, and Go's scoping says nothing about a Python/Ruby/TS call site, so
    #             those rows are NOT judgeable here and are excluded from the Go denominator by
    #             name, never silently dropped and never counted as passes.
    #
    # The numbers below are counted from the tables, so a report cannot show an inbound figure
    # the store does not contain.
    for rt, v in per_type.items():
        v["inbound_same_language"] = v["resolved"]
        v["inbound_cross_language"] = 0
        v["inbound_cross_language_unjudged"] = 0

    # Count rows that point INTO Go from a NON-Go source, per type. These exist in a store that
    # indexes more than one language; on a Go-only corpus the count is zero and the block reports
    # zero rather than omitting the question.
    go_target_non_go_source = collections.Counter()
    for rid, rt, src_id, tgt_id in c.execute(
        "SELECT id, relationship_type, source_symbol_id, target_symbol_id "
        "FROM brain_relationship WHERE target_symbol_id IS NOT NULL"):
        tgt = sym.get(tgt_id)
        if tgt is None:
            continue
        if file_lang.get(tgt[1]) != "go":
            continue
        if src_id is not None and src_id in sym:
            sl = file_lang.get(sym[src_id][1])
        else:
            sp = row_source_path(rid)
            sfid = file_id_by_path.get(sp)
            sl = file_lang.get(sfid) if sfid else None
        if sl is not None and sl != "go":
            go_target_non_go_source[rt] += 1
    for rt, n in go_target_non_go_source.items():
        if rt in per_type:
            per_type[rt]["inbound_cross_language"] = n
            per_type[rt]["inbound_cross_language_unjudged"] = n

    out = {
        "store": a.db, "corpus": a.corpus, "goModule": MODULE,
        "receipt": {
            "brain_relationship_total": grand_total,
            "resolved_target_symbol_id_not_null": resolved_total,
            "examined_go_source_rows": sum(v["resolved"] for v in per_type.values()),
            "skipped_non_go_source": skipped_language,
            "source_symbol_id_null_by_type": dict(src_null_by_type),
        },
        "perType": {},
    }
    for rt in sorted(per_type):
        v = per_type[rt]
        out["perType"][rt] = {
            "resolved": v["resolved"], "verifiedOK": v["ok"], "wrong": v["wrong"],
            "unverifiable": v["unverifiable"],
            "decided": v["ok"] + v["wrong"],
            "wrongRateOfDecided": (v["wrong"] / (v["ok"] + v["wrong"])) if (v["ok"] + v["wrong"]) else None,
            "wrongRateOfResolved": (v["wrong"] / v["resolved"]) if v["resolved"] else None,
            "reasons": {k: dict(c) for k, c in v["reasons"].items()},
            "directions": {
                "outbound_go_source": v["resolved"],
                "inbound_go_target_same_language": v["inbound_same_language"],
                "inbound_go_target_cross_language_unjudged": v["inbound_cross_language"],
            },
            "wrongSamples": v["wrong_samples"],
        }

    examined = out["receipt"]["examined_go_source_rows"]
    tot_ok = sum(v["ok"] for v in per_type.values())
    tot_wrong = sum(v["wrong"] for v in per_type.values())
    tot_unv = sum(v["unverifiable"] for v in per_type.values())
    out["totals"] = {
        "examined": examined, "ok": tot_ok, "wrong": tot_wrong, "unverifiable": tot_unv,
        "decided": tot_ok + tot_wrong,
        "wrongRateOfDecided": (tot_wrong / (tot_ok + tot_wrong)) if (tot_ok + tot_wrong) else None,
    }

    if a.json:
        with open(a.json, "w", encoding="utf8") as fh:
            json.dump(out, fh, indent=2)

    r = out["receipt"]
    t = out["totals"]
    print(f"store : {a.db}")
    print(f"corpus: {a.corpus}")
    print(f"module: {MODULE}")
    print()
    print("RECEIPT — a row count not reconciled to these is not a measurement of this table")
    print(f"  brain_relationship total            : {r['brain_relationship_total']:,}")
    print(f"  resolved (target_symbol_id set)     : {r['resolved_target_symbol_id_not_null']:,}")
    print(f"  examined, Go-source rows            : {r['examined_go_source_rows']:,}")
    print(f"  skipped, non-Go source              : {r['skipped_non_go_source']:,}")
    if r["source_symbol_id_null_by_type"]:
        print(f"  source_symbol_id NULL (recovered)   : {dict(r['source_symbol_id_null_by_type'])}")
    print()
    print(f"  OK {t['ok']:,}   WRONG {t['wrong']:,}   UNVERIFIABLE {t['unverifiable']:,}   "
          f"decided {t['decided']:,}")
    if t["decided"]:
        print(f"  OVERALL WRONG RATE (of decided)     : {t['wrongRateOfDecided']*100:.2f}%")
    print(f"  UNVERIFIABLE SHARE (never counted OK): "
          f"{(t['unverifiable']/t['examined']*100 if t['examined'] else 0):.2f}%")
    print()
    hdr = (f"{'type':14s} {'resolved':>9s} {'OK':>8s} {'WRONG':>7s} {'UNVER':>8s} "
           f"{'decided':>8s} {'rate':>7s}  check")
    print(hdr)
    print("-" * len(hdr))
    for rt in sorted(out["perType"], key=lambda x: -out["perType"][x]["resolved"]):
        v = out["perType"][rt]
        rate = f"{v['wrongRateOfDecided']*100:.2f}%" if v["decided"] else "—"
        ok = "OK" if v["verifiedOK"] + v["wrong"] + v["unverifiable"] == v["resolved"] else "MISMATCH"
        print(f"{rt:14s} {v['resolved']:9,} {v['verifiedOK']:8,} {v['wrong']:7,} "
              f"{v['unverifiable']:8,} {v['decided']:8,} {rate:>7s}  {ok}")
    print()
    print("UNVERIFIABLE, BY NAMED REASON (never counted as a pass)")
    for rt in sorted(out["perType"], key=lambda x: -out["perType"][x]["resolved"]):
        v = out["perType"][rt]
        if v["reasons"]["unverifiable"]:
            print(f"  {rt}: {v['reasons']['unverifiable']}")
    print()
    print("WRONG, BY NAMED REASON")
    for rt in sorted(out["perType"], key=lambda x: -out["perType"][x]["wrong"]):
        v = out["perType"][rt]
        if v["reasons"]["wrong"]:
            print(f"  {rt}: {v['reasons']['wrong']}")
    print()
    print("WRONG — the shapes to fix")
    for rt in sorted(out["perType"], key=lambda x: -out["perType"][x]["wrong"]):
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
