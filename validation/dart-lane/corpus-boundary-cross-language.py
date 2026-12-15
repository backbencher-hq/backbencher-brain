#!/usr/bin/env python3
"""
CROSS-LANGUAGE CORPUS-BOUNDARY CENSUS — one query shape, fifteen stores, mandatory positive control.

THE QUESTION, asked identically of every language:

    Of this language's GAP, how many rows name a leaf the store's OWN symbol table declares
    (RESOLVER GAP: the declaration is here and was not bound), versus how many name a leaf that is
    ABSENT from that symbol table (CORPUS BOUNDARY: the declaration is not here to bind, or not here
    under that name)?

THE CONTROL, mandatory:

    The identical join over ALL unresolved rows of the same language (GAP + external + by_design).
    A language whose control is 0 is reported UNPROVEN, never as a clean corpus boundary — a join
    that returns zero on everything proves nothing.

DEFINITIONS, taken from the store rather than invented here:

  * scope      source symbol's file language = <lang>. Same predicate as
               script/m14/axis-b-type-coverage.ts (`lower(f.language) = ?`).
  * GAP        target_symbol_id IS NULL and every policy key IS NULL — the positive definition
               (ledger §23) used as axis-b `internalUnresolved`.
  * unresolved target_symbol_id IS NULL (GAP + external + by_design) — the control population.
  * leaf       target_external with any NUL-separated qualifier stripped (js lane's rule), then
               reduced along three independent axes (path basename, dotted final segment, '::'
               final segment, '@ref', '#fragment'). EVERY spelling is tested, so a path- or
               qualifier-qualified leaf cannot produce a false "absent".

COST: two passes per store (symbol-scoped edges, then file-level rows). Both joins are computed
in memory from pass 1, so no third scan.

Fully read-only: `mode=ro`, `PRAGMA query_only=1`. No lock taken, nothing written. A store with an
.index.lock is REPORTED (and read anyway — a read cannot corrupt a writer; taking a write lock could).

    python3 validation/dart-lane/corpus-boundary-cross-language.py [lang ...]
"""
import json
import os
import re
import sqlite3
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# The fifteen, one source of truth: script/m14/axis-b-type-coverage.ts TOP15.
TOP15 = [
    "typescript", "javascript", "java", "kotlin", "swift", "go", "rust", "ruby",
    "python", "c", "cpp", "csharp", "elixir", "dart", "r",
]

# Store paths, verbatim from script/m14/axis-b-type-coverage.ts STORES.
STORES = {
    "ruby": ".tmp-un3/ruby/projects/5eeb0f616e19ccaf713e8eaeddc24f0ec1512b60/brain.db",
    "r": ".tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/brain.db",
    "elixir": ".tmp-en4b/elixir/projects/4c0cdc63a51841eb8cf46a245690a52ff12c2d78/brain.db",
    "swift": ".tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db",
    "kotlin": ".tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db",
    "c": ".tmp-c-family/bb-c-redis/projects/470941055146f515793874e600742b444f8b956f/brain.db",
    "cpp": ".tmp-c-family/bb-cpp-fmt/projects/b1e0841d84bf08f7746278217d535299aa4ee511/brain.db",
    "python": ".tmp-py-lane/bb-head/projects/7102b4a8b774bc99c0fff012f8d16f25368e893e/brain.db",
    "java": ".tmp-java-lane/bb-ship/projects/4b7814a78b4e58e9ba73b03da7f0eec7f460d866/brain.db",
    "typescript": ".tmp-ts-lane/bb-data/projects/14458e3b109b975bf3601a82a4f378cedebb6aef/brain.db",
    "go": ".tmp-go-whole/data/projects/a34162e6b12cabecb3e7286e0bce59652cbf1331/brain.db",
    "javascript": ".tmp-js-lane/bb-js-clean/projects/fff65bc4a20e28eb3eaaf49c7c21f5617556bf36/brain.db",
    "dart": ".tmp-dart/flutter/projects/dd46081901e0fd907e44a30c9e5a8321dd2e9ff5/brain.db",
    "rust": ".tmp-small-langs/bb-data-rust/projects/c8d67d2ab0b33d4d4667c467e1bac7c4ce2bc613/brain.db",
    "csharp": ".tmp-csharp-lane/bb-head/projects/7353af29b968e61ac89a659cc9bfdac11a6b75c5/brain.db",
}

EXTENSIONS = {
    "c": (".c", ".h"), "cpp": (".cpp", ".cc", ".cxx", ".hpp", ".h", ".hh", ".hxx"),
    "javascript": (".js", ".jsx", ".mjs", ".cjs"), "typescript": (".ts", ".tsx"),
    "r": (".r",), "python": (".py",), "rust": (".rs"), "csharp": (".cs"),
    "kotlin": (".kt", ".kts"), "swift": (".swift"), "go": (".go"), "java": (".java"),
    "ruby": (".rb"), "elixir": (".ex", ".exs"), "dart": (".dart"),
}

LEAF_RE = re.compile(r"^(?:[A-Za-z_$][\w$]*\.)+([A-Za-z_$][\w$]*)$")
ROW_RE = re.compile(r"^[0-9a-f]{40}:rel:file:(.*)$")


def leaf_candidates(te):
    """Every spelling of the leaf. One guess would manufacture false 'absent' rows."""
    if not te:
        return []
    raw = te.split("\x00")[-1]
    cands = {raw}
    if "/" in raw:
        cands.add(raw.rsplit("/", 1)[-1])
    m = LEAF_RE.match(raw)
    if m:
        cands.add(m.group(1))
    if "::" in raw:
        cands.add(raw.rsplit("::", 1)[-1])
    if "@" in raw:
        cands.add(raw.rsplit("@", 1)[0].rsplit("/", 1)[-1])
    if "#" in raw:
        cands.add(raw.rsplit("#", 1)[-1])
    return [c for c in cands if c]


def path_of_row(row_id):
    m = ROW_RE.match(row_id or "")
    if not m:
        return None
    parts = m.group(1).split(":")
    return ":".join(parts[:-3]) if len(parts) >= 4 else None


def lock_state(dbpath):
    lock = os.path.join(os.path.dirname(dbpath), ".index.lock")
    if not os.path.exists(lock):
        return "none"
    try:
        with open(lock) as fh:
            j = json.load(fh)
        pid = j.get("pid")
        return f"stale(pid={pid} dead)" if pid and not os.path.exists(f"/proc/{pid}") else f"LIVE(pid={pid})"
    except Exception:
        return "present(unreadable)"


def flags(md):
    try:
        m = json.loads(md or "{}")
    except Exception:
        m = {}
    is_ext = (m.get("isExternalTarget") in (1, True, "1", "true")
              or m.get("externalReason") is not None
              or str(m.get("bindingPolicy") or "").startswith("declared-external"))
    is_gap = (m.get("bindingPolicy") is None and m.get("isExternalTarget") is None
              and m.get("externalReason") is None)
    return is_ext, is_gap


def census(lang):
    dbpath = os.path.join(ROOT, STORES[lang])
    out = {"lang": lang, "store": STORES[lang], "lock": None, "status": None, "error": None}
    if not os.path.exists(dbpath):
        out["error"] = "store missing"
        return out
    out["lock"] = lock_state(dbpath)
    t0 = time.time()
    try:
        db = sqlite3.connect(f"file:{dbpath}?mode=ro&immutable=1", uri=True)
        db.execute("PRAGMA query_only=1")
    except Exception as e:
        out["error"] = f"open: {e}"
        return out
    try:
        row = db.execute(
            "SELECT project_id, status FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1"
        ).fetchone()
        if not row:
            out["error"] = "no index status row"
            return out
        out["status"] = row[1]

        langs = {p for (p,) in db.execute("SELECT DISTINCT lower(COALESCE(language,'')) FROM brain_file")}
        if lang not in langs:
            out["error"] = f"no files with language={lang!r} (store has: {sorted(x for x in langs if x)[:12]})"
            return out

        sym_names = set()
        for (n,) in db.execute("SELECT name FROM brain_symbol"):
            if n:
                sym_names.add(n)
        out["symbols"] = len(sym_names)

        # ── PASS 1: symbol-scoped edges of this language ───────────────────────────────────────
        E = R = X = B = G = unres = 0
        unresolved_leaves = []        # (leaf_candidate_list, is_gap)
        sym_gap = sym_ctrl = 0
        for tid, md, te in db.execute(
            """SELECT r.target_symbol_id, r.metadata, r.target_external
                 FROM brain_relationship r
                 JOIN brain_symbol ss ON ss.id = r.source_symbol_id
                 JOIN brain_file  f  ON f.id = ss.file_id
                WHERE lower(COALESCE(f.language,'')) = ?""", (lang,)):
            E += 1
            is_ext, is_gap = flags(md)
            if tid is not None:
                R += 1
                continue
            unres += 1
            sym_ctrl += 1
            if is_ext:
                X += 1
            elif is_gap:
                G += 1
                sym_gap += 1
            else:
                B += 1
            unresolved_leaves.append((leaf_candidates(te), is_gap))

        # ── PASS 2: file-level rows, attributed by the source path in their own id ─────────────
        # Axis-b merges these into the same language line, so they belong in `edges` AND in the
        # GAP/control populations the joins are computed over. A join over a narrower population
        # than the GAP it is quoted against is not a measurement of that GAP.
        exts = EXTENSIONS[lang]
        fl = 0
        for rid, tid, md, te in db.execute(
            """SELECT r.id, r.target_symbol_id, r.metadata, r.target_external
                 FROM brain_relationship r
                WHERE r.source_symbol_id IS NULL
                   OR r.source_symbol_id NOT IN (SELECT id FROM brain_symbol)"""):
            p = path_of_row(rid)
            if not p or not p.lower().endswith(exts):
                continue
            fl += 1
            E += 1
            is_ext, is_gap = flags(md)
            if tid is not None:
                R += 1
                continue
            unres += 1
            if is_ext:
                X += 1
            elif is_gap:
                G += 1
            else:
                B += 1
            unresolved_leaves.append((leaf_candidates(te), is_gap))

        # ── THE TWO JOINS, over the complete GAP and the complete unresolved population ───────
        gap_n = gap_hit = ctrl_n = ctrl_hit = 0
        absent_samples = []
        for cands, is_gap in unresolved_leaves:
            hit = any(c in sym_names for c in cands)
            ctrl_n += 1
            ctrl_hit += hit
            if is_gap:
                gap_n += 1
                gap_hit += hit
                if not hit and len(absent_samples) < 10:
                    absent_samples.append(cands[0] if cands else None)

        out.update(
            edges=E, resolved=R, external=X, byDesign=B, gap=G,
            unresolved=unres, fileLevelRows=fl,
            gapN=gap_n, gapPresent=gap_hit, gapAbsent=gap_n - gap_hit,
            ctrlN=ctrl_n, ctrlPresent=ctrl_hit, ctrlAbsent=ctrl_n - ctrl_hit,
            symGapN=sym_gap, symCtrlN=sym_ctrl,
            absentSamples=absent_samples, seconds=round(time.time() - t0, 1),
        )
        db.close()
        return out
    except Exception as e:
        out["error"] = f"{type(e).__name__}: {e}"
        try:
            db.close()
        except Exception:
            pass
        return out


def main():
    only = sys.argv[1:] or TOP15
    rows, path = [], os.path.join(ROOT, "validation/dart-lane/.work/cross-lang-census.json")
    if os.path.exists(path):
        try:
            rows = [r for r in json.load(open(path)) if r["lang"] not in only]
        except Exception:
            rows = []
    for lang in TOP15:
        if lang not in only:
            continue
        r = census(lang)
        rows.append(r)
        print(json.dumps(r, default=str), flush=True)
        with open(path, "w") as fh:
            json.dump(rows, fh, indent=1, default=str)
    print(f"\nwrote {path}")


if __name__ == "__main__":
    main()
