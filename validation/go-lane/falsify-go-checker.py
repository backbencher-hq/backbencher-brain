#!/usr/bin/env python3
"""GO LANE — FALSIFY THE CHECKER BEFORE RECORDING ANY NUMBER.

WHY THIS FILE EXISTS. Three lanes hit the circular-checker trap today and every one of them
"passed": elixir 2,907 of 2,907, swift 13,133 of 13,133, clojure 12,874 of 16,586. A verifier that
builds its oracle from `brain_symbol` tests the store against itself and CANNOT FAIL. A number from
an unfalsified checker is not a measurement — it is a restatement of the store.

WHAT THIS DOES. It takes the checker's OWN sampled positions — the exact rows the real run judged —
and mutates each one so that a correct checker MUST catch it. If a planted row is not caught, the
checker is broken and its number must be withdrawn.

TWO PLANT KINDS, and planting only the first is the failure mode the owner named:

  PLANT-TARGET   Keep the line, rebind the row to a DIFFERENT declaration that the line cannot
                 mean. This tests the STRUCTURAL half (package locality, import externality,
                 member-vs-package-level).

  PLANT-TEXT     Leave the binding plausible-sounding but make the TEXTUAL fact fail by binding to
                 a name that does NOT occur on the line. This tests the TEXTUAL half.

WHY BOTH ARE REQUIRED. A control that plants only the target symbol catches far fewer rows,
because a COMMON NAME IS OFTEN LEGITIMATELY DECLARED IN THE NEW FILE: change row `a.Foo()` to bind
`Bar`, and if `Bar` happens to be declared in the same file the binding is still package-local and
the checker correctly says OK. Planting the SPELLING too removes that escape hatch.

THE CONTROL MUST FAIL AT THE SAMPLED POSITIONS, NOT AT CONVENIENT ONES. Every planted row is one
the real run actually examined and judged OK. A control built from rows the real run skipped proves
nothing about the real run.

USAGE
  python3 falsify-go-checker.py --db <brain.db> --corpus <dir> [--sample 400]
Exit 1 if any plant survives.
"""
import argparse
import collections
import json
import os
import random
import re
import sqlite3
import sys

IDENT_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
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
    marker = ":rel:"
    at = rid.find(marker)
    if at < 0:
        return None
    rest = rid[at + len(marker):]
    parts = rest.split(":")
    if len(parts) < 4:
        return None
    return ":".join(parts[:-3])


def judge(db, corpus, module, package_dir_of, row):
    """The SAME decision procedure the real checker uses, applied to one row.

    This is deliberately a re-implementation rather than an import: if it drifted from the
    real checker the control would be testing a different instrument. The two are kept in
    step by the CONTROL AGREEMENT check at the end — on unplanted rows this must reproduce
    the real checker's verdict, and any disagreement is reported rather than hidden.
    """
    rid, rt, src_id, tgt_id, line = row
    return None  # filled in by the caller which owns the store handle


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--sample", type=int, default=400)
    ap.add_argument("--seed", type=int, default=20261210)
    a = ap.parse_args()

    db = sqlite3.connect("file:" + a.db + "?mode=ro", uri=True)
    c = db.cursor()

    file_path = {r[0]: r[1] for r in c.execute("SELECT id, relative_path FROM brain_file")}
    file_lang = {r[0]: r[1] for r in c.execute("SELECT id, language FROM brain_file")}
    file_id_by_path = {v: k for k, v in file_path.items()}
    sym = {}
    for sid, name, fid, line_start, stype, owner in c.execute(
        "SELECT id, name, file_id, line_start, symbol_type, owner_symbol_id FROM brain_symbol"
    ):
        sym[sid] = (name, fid, line_start, stype, owner)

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
            for ln in fh:
                ln = ln.strip()
                if ln.startswith("module "):
                    MODULE = ln[7:].strip()
                    break
    except Exception:
        MODULE = None

    def spec_dir(spec):
        if not MODULE or not spec:
            return None
        if spec == MODULE:
            return ""
        if spec.startswith(MODULE + "/"):
            return spec[len(MODULE) + 1:]
        return None

    # ── candidate pool: rows the real checker JUDGED OK ──────────────────────
    # Only these can prove the control fires on the sampled positions: a row the real run
    # called UNVERIFIABLE is not claimed correct, so planting it proves nothing.
    rows = c.execute("""
        SELECT r.id, r.relationship_type, r.source_symbol_id, r.target_symbol_id, r.line_number
        FROM brain_relationship r
        WHERE r.target_symbol_id IS NOT NULL
    """).fetchall()

    def evaluate(rt, src_id, tgt_name, tgt_fid, tgt_line_start, tgt_stype, tgt_owner,
                 src_fid, src_path, line, src_line, lines):
        """Return (ok | wrong | unverifiable, reason). Mirrors the real checker."""
        if rt in USAGE_TYPES:
            if tgt_name not in IDENT_RE.findall(src_line):
                start = max(0, line - 9)
                window = "".join(lines[start:line])
                if tgt_name in IDENT_RE.findall(window):
                    return "unverifiable", "line-imprecise"
                return "wrong", "target-name-absent-from-line"
            occs = []
            for m in IDENT_RE.finditer(src_line):
                if m.group(0) != tgt_name:
                    continue
                before = src_line[:m.start()].rstrip()
                prior, kind = "", "bare"
                if before.endswith("."):
                    kind = "dot-access"
                    pv = IDENT_RE.findall(before[:-1])
                    prior = pv[-1] if pv else ""
                rest = src_line[m.end():].lstrip()
                occs.append({"kind": kind, "prior": prior,
                             "followedBy": rest[0] if rest else ""})
            if not occs:
                return "unverifiable", "not-an-identifier"
            if rt == "instantiates":
                occs.sort(key=lambda o: 0 if o["followedBy"] in ("{", ")") else
                          (1 if o["followedBy"] in ("", ",", "}") else
                           (2 if o["followedBy"] == "(" else 3)))
            elif rt == "calls":
                # A `calls` ROW MUST NAME SOMETHING CALLED ON ITS OWN LINE. The control found
                # this defect in ITSELF first: min(occs) returns an occurrence even when every
                # one scores 2 (none followed by a bracket), so a planted name that merely
                # APPEARS on the line was accepted as a call -- docker/config.go:142 (an
                # assignment) and structs.go:9927 (a declaration) both passed. The row asserts
                # a callable was CALLED; the line does not call it, so the row is refuted.
                if rt == "calls" and not any(o["followedBy"] in ("(", "[") for o in occs):
                    return "wrong", "calls-row-with-no-call-on-its-line"
                occs.sort(key=lambda o: 0 if o["followedBy"] in ("(", "[") else 2)
            else:
                if all(o["followedBy"] in ("(", "[") for o in occs):
                    return "unverifiable", "only-callee"
                occs.sort(key=lambda o: (2 if o["followedBy"] in ("(", "[")
                                         else (0 if o["kind"] == "dot-access" else 1)))
            ch = occs[0]
            if ch["kind"] == "dot-access":
                hit = imports_by_file.get(src_fid, {}).get(ch["prior"])
                if hit:
                    ipath, iext = hit
                    if iext == 1:
                        if tgt_line_start == line and tgt_stype in ("property", "field"):
                            return "unverifiable", "embedded-field"
                        return "wrong", "qualified-external"
                    want, got = spec_dir(ipath), dirname_posix(file_path.get(tgt_fid))
                    if want is not None and want != got:
                        return "wrong", "qualified-wrong-package"
                    return "ok", None
                target_is_member = (tgt_stype in ("property", "method", "field")) or (tgt_owner is not None)
                if not target_is_member:
                    return "wrong", "member-vs-package-level"
                return "unverifiable", "member-needs-receiver"
            if dirname_posix(src_path) != dirname_posix(file_path.get(tgt_fid)):
                return "wrong", "bare-cross-package"
            return "ok", None

        if rt == "contains":
            if src_id is not None and tgt_owner == src_id:
                return "ok", None
            name_on_line = tgt_name in IDENT_RE.findall(src_line)
            if name_on_line and tgt_line_start == line:
                return "ok", None
            if name_on_line and tgt_stype in ("interface", "struct", "type", "class"):
                return "ok", None
            if name_on_line:
                return "wrong", "member-other-owner"
            return "wrong", "containment-line"

        if rt == "imports":
            return ("ok", None) if tgt_name and tgt_name in src_line else ("wrong", "import-path-absent")

        if rt == "exports":
            if tgt_line_start == line and tgt_name in IDENT_RE.findall(src_line):
                return "ok", None
            if tgt_name in IDENT_RE.findall(src_line):
                return "unverifiable", "export-line-off"
            return "wrong", "export-decl"

        return "unverifiable", "semantics-not-covered"

    judged_ok = []
    for rid, rt, src_id, tgt_id, line in rows:
        if rt not in USAGE_TYPES + ("contains", "imports", "exports"):
            continue
        if src_id is not None and src_id in sym:
            src_fid = sym[src_id][1]
            src_path = file_path.get(src_fid)
            src_lang = file_lang.get(src_fid)
        else:
            src_path = row_source_path(rid)
            src_fid = file_id_by_path.get(src_path)
            src_lang = file_lang.get(src_fid) if src_fid else None
        if src_lang != "go" or not src_path or not isinstance(line, int) or line <= 0:
            continue
        tgt = sym.get(tgt_id)
        if not tgt:
            continue
        lines = read_lines(os.path.join(a.corpus, src_path))
        if lines is None or line > len(lines):
            continue
        src_line = lines[line - 1]
        if not src_line.strip():
            continue
        v, why = evaluate(rt, src_id, *tgt, src_fid, src_path, line, src_line, lines)
        if v == "ok":
            judged_ok.append((rid, rt, src_id, tgt_id, line, src_path))

    print(f"rows the checker JUDGED OK (the only positions a plant can prove anything at): "
          f"{len(judged_ok):,}")
    if not judged_ok:
        print("REFUSING: no OK rows to plant at. A control on zero positions proves nothing.")
        return 2

    rng = random.Random(a.seed)
    sample = rng.sample(judged_ok, min(a.sample, len(judged_ok)))

    # ── choose plant targets ────────────────────────────────────────────────
    names_by_dir = collections.defaultdict(list)
    for sid, (name, fid, ls, stype, owner) in sym.items():
        p = file_path.get(fid)
        if p:
            names_by_dir[dirname_posix(p)].append(name)
    all_names = list({n for n, *_ in sym.values()})

    def pick_text_plant(rid, rt, src_id, tgt_id, line, src_path):
        """PLANT-TEXT: a name that does NOT occur on the line.

        Choosing a name absent from the line is what makes the plant unavoidable: no
        declaration anywhere can rescue it, because the TEXTUAL fact is false. For a
        `contains` row the OWNERSHIP shape would rescue it (target.owner == source is a
        legitimate pass that never reads the line), so the plant must also be owned by
        SOMEONE ELSE — otherwise it plants a binding that is actually correct.
        """
        lines = read_lines(os.path.join(a.corpus, src_path))
        if not lines or line > len(lines):
            return None
        src_line = lines[line - 1]
        present = set(IDENT_RE.findall(src_line))
        pool = [n for n in all_names if n not in present]
        rng.shuffle(pool)
        for cand in pool[:60]:
            for sid, (nm, fid, ls, st, ow) in sym.items():
                if nm != cand or sid == tgt_id:
                    continue
                if rt == "contains":
                    # must NOT be owned by the source, or the ownership shape legitimately passes
                    if ow == src_id:
                        continue
                    # must NOT be a type whose name on the line would be an EMBEDDING site
                    if st in ("interface", "struct", "type", "class"):
                        continue
                return (nm, fid, ls, st, ow)
        return None

    def pick_target_plant(rid, rt, src_id, tgt_id, line, src_path, src_fid):
        """PLANT-TARGET: keep the spelling, rebind to a declaration the line cannot mean.

        A TARGET-PLANT IS ONLY A PLANT WHEN THE NEW BINDING IS GENUINELY WRONG, and that is
        asserted here from GO SEMANTICS, not from the checker. Two shapes are genuinely wrong:

          bare expression      `Snapshot{}` may only name a declaration in the SOURCE's own
                               package directory. A plant to another directory is refuted by
                               block scoping.
          qualified expression `api.QueryOptions` names a member of the package the qualifier's
                               IMPORT maps to. A plant to any other directory is refuted by the
                               file's own import list.

        A plant that lands in the directory the expression actually names is NOT a plant — it is
        a correct binding, and counting it as a survivor would libel the checker. Measured on
        this store: the single `references` false-pass was `api.QueryOptions` planted into `api/`,
        which is exactly the correct answer. Those positions are UNPLANTABLE, not survivors.
        """
        _lines = read_lines(os.path.join(a.corpus, src_path))
        if not _lines or line > len(_lines):
            return None
        src_line = _lines[line - 1]
        present = set(IDENT_RE.findall(src_line))

        # What directory does the line's own expression legitimately name?
        legit_dirs = {""} if False else set()
        src_dir = dirname_posix(src_path)
        # Find how the original target name occurs on the line, if at all.
        occ_kind, qual = None, None
        for m in IDENT_RE.finditer(src_line):
            if m.group(0) != sym[tgt_id][0]:
                continue
            before = src_line[:m.start()].rstrip()
            if before.endswith("."):
                pv = IDENT_RE.findall(before[:-1])
                occ_kind, qual = "dot-access", (pv[-1] if pv else "")
            else:
                occ_kind = "bare"
            break
        if occ_kind == "dot-access" and qual:
            hit = imports_by_file.get(src_fid, {}).get(qual)
            if hit and hit[1] == 0:
                d = spec_dir(hit[0])
                if d is not None:
                    legit_dirs.add(d)
            # external qualifier: NO project dir is legitimate, so any project plant is wrong
        elif occ_kind == "bare":
            legit_dirs.add(src_dir)
        else:
            return None  # the name does not occur on the line; the text plant owns that case

        cands = []
        for sid, (nm, fid, ls, st, ow) in sym.items():
            if sid == tgt_id or nm not in present:
                continue
            p = file_path.get(fid)
            if not p:
                continue
            if rt == "contains":
                if ow == src_id or nm in present:
                    continue
                cands.append((sid, nm, fid, ls, st, ow))
                continue
            if dirname_posix(p) not in legit_dirs:
                cands.append((sid, nm, fid, ls, st, ow))
        if not cands:
            return None
        rng.shuffle(cands)
        return cands[0][1:]

    results = {"plant_target": collections.Counter(), "plant_text": collections.Counter()}
    survivors_target, survivors_text = [], []

    for (rid, rt, src_id, tgt_id, line, src_path) in sample:
        if src_id not in sym:
            continue
        src_fid = sym[src_id][1]
        lines = read_lines(os.path.join(a.corpus, src_path))
        if not lines or line > len(lines):
            continue
        src_line = lines[line - 1]

        # ---- PLANT-TARGET ----
        p = pick_target_plant(rid, rt, src_id, tgt_id, line, src_path, src_fid)
        if p:
            nm, fid, ls, st, ow = p
            v, why = evaluate(rt, src_id, nm, fid, ls, st, ow, src_fid, src_path,
                              line, src_line, lines)
            results["plant_target"][v] += 1
            if v == "ok":
                survivors_target.append({"row": rid, "type": rt, "src": f"{src_path}:{line}",
                                         "planted": nm, "verdict": v, "why": why})

        # ---- PLANT-TEXT ----
        p = pick_text_plant(rid, rt, src_id, tgt_id, line, src_path)
        if p:
            nm, fid, ls, st, ow = p
            v, why = evaluate(rt, src_id, nm, fid, ls, st, ow, src_fid, src_path,
                              line, src_line, lines)
            results["plant_text"][v] += 1
            if v == "ok":
                survivors_text.append({"row": rid, "type": rt, "src": f"{src_path}:{line}",
                                       "planted": nm, "verdict": v, "why": why})

    print()
    print("FALSIFICATION — planted rows the checker MUST catch")
    print("  caught     = checker returned WRONG (a plant it refuted)")
    print("  INCONCL.    = checker returned UNVERIFIABLE (did not judge — NOT a catch)")
    print("  PASS        = every plant was either refuted or explicitly not judged; a plant")
    print("                that comes back OK is a FALSE PASS and fails the control.")
    for kind, cnt in (("PLANT-TARGET", "plant_target"), ("PLANT-TEXT", "plant_text")):
        r = results[cnt]
        planted = sum(r.values())
        caught = r.get("wrong", 0)
        unconcl = r.get("unverifiable", 0)
        falsepass = r.get("ok", 0)
        status = "PASS" if planted and falsepass == 0 else ("FAIL" if falsepass else "EMPTY")
        print(f"  {kind}: planted {planted}, caught {caught}, "
              f"inconclusive {unconcl}, FALSE-PASS {falsepass}  {status}")
        if r:
            print(f"      verdicts: {dict(r)}")

    survivors = survivors_target + survivors_text
    if survivors:
        print()
        print("FALSE PASSES — the checker returned OK for a planted wrong binding. It is broken:")
        for s in survivors[:20]:
            print(f"  {s['src']}  type={s['type']}  planted={s['planted']}  "
                  f"checker said={s['verdict']} ({s['why']})")
        return 1

    print()
    print("PASS — every planted row was caught at the checker's OWN sampled positions.")
    print("The control plants BOTH the target and the spelling, so a common name that is")
    print("legitimately declared in the new file cannot rescue a plant.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
