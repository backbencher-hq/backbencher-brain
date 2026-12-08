#!/usr/bin/env python3
"""GO LANE — WHY IS A `uses` ROW UNVERIFIABLE? The cause census the lead asked for.

THE QUESTION. `uses` has a large unverifiable population in the resolved audit, and the lead has
permanently ruled out receiver typing as a fix (a 26% reachable ceiling; 68.9% of leaves have
multiple declarations). So the question is no longer "can we resolve them" but "is this a
COVERAGE LIMIT to accept and record, or a real GAP to pursue". The number that decides it:

    of the unverifiable `uses` rows, how many name a leaf that has NO project member at all?

A leaf with no project declaration cannot be a member access the project can resolve — there is
nothing to point at, so the row is a genuine coverage limit. A leaf that IS declared somewhere is
a resolution the index could in principle reach, so the row is a gap worth naming.

HOW EACH BUCKET IS DECIDED (all from the source line, plus the project's declaration table):
  only-callee-mention        every occurrence of the leaf on the line is followed by `(` or `[`.
                             The `calls` pass owns that edge; this row is not the `uses` one.
  member-access              the chosen occurrence is `x.Leaf` where `x` is NOT an import of the
                             file. Proving WHICH member requires receiver typing — out of scope
                             by ruling — so the row is examined, then split by what exists:
      no-project-declaration     no symbol anywhere in the project bears this name
      leaf-is-a-member           the name is declared as a property/method/field somewhere, so a
                                 member access on the right receiver WOULD be correct
      leaf-declared-at-package   the name exists ONLY as a package-level function/type/constant,
                                 so a member access cannot denote any of them — the binding is
                                 not merely unproven, it is almost certainly wrong
  bare-resolvable            a bare occurrence the package rule CAN decide (not unverifiable)

Every count is reconciled against the type's own resolved total, because a census that does not
add up to its denominator is a sample wearing a population's clothes.

USAGE  python3 uses-unverifiable-census.py --db <brain.db> --corpus <dir> [--json out.json]
"""
import argparse, collections, json, os, re, sqlite3, sys

IDENT = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
MEMBER_KINDS = ("property", "method", "field")


def occurrences(line, name):
    out = []
    for m in IDENT.finditer(line):
        if m.group(0) != name:
            continue
        before = line[: m.start()].rstrip()
        kind, prior = "bare", ""
        if before.endswith("."):
            kind = "dot-access"
            pv = IDENT.findall(before[:-1])
            prior = pv[-1] if pv else ""
        rest = line[m.end():].lstrip()
        out.append({"kind": kind, "prior": prior, "followedBy": rest[0] if rest else ""})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--json", default=None)
    ap.add_argument("--samples", type=int, default=6)
    a = ap.parse_args()

    db = sqlite3.connect("file:" + a.db + "?mode=ro", uri=True)
    c = db.cursor()

    file_path = {r[0]: r[1] for r in c.execute("SELECT id, relative_path FROM brain_file")}
    fid_by_path = {v: k for k, v in file_path.items()}
    sym = {r[0]: (r[1], r[2], r[3], r[4], r[5]) for r in c.execute(
        "SELECT id, name, file_id, line_start, symbol_type, owner_symbol_id FROM brain_symbol")}
    imps = collections.defaultdict(dict)
    for fid, ias, ip, ie in c.execute(
            "SELECT file_id, imported_as, import_path, is_external FROM brain_import"):
        q = ias or (ip.split("/")[-1] if ip else "")
        if q:
            imps[fid][q] = (ip, ie)

    # What the project declares, by name and by kind.
    declared = collections.defaultdict(set)
    for name, stype in c.execute("SELECT name, symbol_type FROM brain_symbol"):
        declared[name].add(stype)

    resolved_total = c.execute("""SELECT count(*) FROM brain_relationship
        WHERE relationship_type='uses' AND target_symbol_id IS NOT NULL""").fetchone()[0]
    unresolved_total = c.execute("""SELECT count(*) FROM brain_relationship
        WHERE relationship_type='uses' AND target_symbol_id IS NULL""").fetchone()[0]

    counts = collections.Counter()
    samples = collections.defaultdict(list)
    unreadable = no_source = 0
    examined = 0

    for rid, src_id, line, tgt_id in c.execute("""
            SELECT id, source_symbol_id, line_number, target_symbol_id
            FROM brain_relationship
            WHERE relationship_type='uses' AND target_symbol_id IS NOT NULL"""):
        examined += 1
        t = sym.get(tgt_id)
        if not t:
            counts["target-symbol-missing"] += 1
            continue
        tn, tfid, tline, tkind, towner = t
        src_path = file_path.get(sym[src_id][1]) if src_id in sym else None
        if not src_path:
            marker = ":rel:file:"
            at = rid.rfind(marker)
            if at >= 0:
                parts = rid[at + len(marker):].split(":")
                if len(parts) >= 4:
                    src_path = ":".join(parts[:-3])
            if not src_path:
                no_source += 1
                counts["source-unresolvable"] += 1
                continue
        fid = fid_by_path.get(src_path)
        try:
            with open(os.path.join(a.corpus, src_path), encoding="utf8", errors="replace") as fh:
                lines = fh.readlines()
        except Exception:
            unreadable += 1
            counts["source-unreadable"] += 1
            continue
        if not isinstance(line, int) or not (0 < line <= len(lines)):
            counts["line-out-of-range"] += 1
            continue
        s = lines[line - 1]
        occ = occurrences(s, tn)
        if not occ:
            counts["name-not-on-line"] += 1
            continue
        if all(o["followedBy"] in ("(", "[") for o in occ):
            counts["only-callee-mention (calls pass owns it)"] += 1
            continue

        def score(o):
            if o["kind"] == "bare" and o["followedBy"] not in ("(", "["):
                return 0
            if o["followedBy"] not in ("(", "["):
                return 1
            return 2

        ch = min(occ, key=score)
        if ch["kind"] != "dot-access":
            counts["bare-resolvable-by-package-rule"] += 1
            continue
        if ch["prior"] in imps.get(fid, {}):
            counts["qualified-by-import"] += 1
            continue

        # ---- member access: the unverifiable core ----
        kinds = declared.get(tn, set())
        if not kinds:
            key = "member-access: leaf has NO project declaration anywhere"
        elif kinds & set(MEMBER_KINDS):
            key = "member-access: leaf IS a member somewhere (could be correct)"
        else:
            key = "member-access: leaf declared ONLY at package level (almost certainly wrong)"
        counts[key] += 1
        if len(samples[key]) < a.samples:
            samples[key].append({
                "src": f"{src_path}:{line}", "leaf": tn, "boundKind": tkind,
                "declaredKinds": sorted(kinds), "line": s.strip()[:120],
            })

    out = {
        "store": a.db, "corpus": a.corpus,
        "usesResolvedTotal": resolved_total,
        "usesUnresolvedTotal": unresolved_total,
        "examined": examined,
        "reconciliation": {
            "sumOfBuckets": sum(counts.values()),
            "matchesResolvedTotal": sum(counts.values()) == resolved_total,
            "unreadable": unreadable, "noSourcePath": no_source,
        },
        "buckets": dict(counts),
        "samples": {k: v for k, v in samples.items()},
    }
    if a.json:
        with open(a.json, "w", encoding="utf8") as fh:
            json.dump(out, fh, indent=2)

    print(f"store : {a.db}")
    print(f"corpus: {a.corpus}")
    print()
    print("RECEIPT")
    print(f"  uses resolved total      : {resolved_total:,}")
    print(f"  rows examined            : {examined:,}")
    print(f"  sum of buckets           : {sum(counts.values()):,}")
    print(f"  reconciles to the total  : {sum(counts.values()) == resolved_total}")
    print(f"  source file unreadable   : {unreadable}")
    print()
    print("CAUSE CENSUS (every row of the type accounted for)")
    for k, v in counts.most_common():
        print(f"  {v:6,}  {k}")
    print()
    core = sum(v for k, v in counts.items() if k.startswith("member-access"))
    none = counts.get("member-access: leaf has NO project declaration anywhere", 0)
    pkgonly = counts.get("member-access: leaf declared ONLY at package level (almost certainly wrong)", 0)
    ismember = counts.get("member-access: leaf IS a member somewhere (could be correct)", 0)
    print("THE DECIDING NUMBER the lead asked for")
    print(f"  member-access rows examined                     : {core:,}")
    print(f"    leaf has NO project declaration anywhere      : {none:,}  <- coverage limit")
    print(f"    leaf IS a member somewhere (could be correct) : {ismember:,}  <- in principle reachable")
    print(f"    leaf declared ONLY at package level           : {pkgonly:,}  <- not merely unproven")
    print()
    if none:
        print("  A member access naming a leaf the project does not declare cannot be a resolution")
        print("  the index could ever reach: it is a COVERAGE LIMIT, to be accepted and recorded.")
    if pkgonly:
        print(f"  {pkgonly:,} rows bind a member access to a name that exists ONLY as a package-level")
        print("  declaration. No member access can denote one, so these are WRONG, not unverifiable.")
    for k, label in (("member-access: leaf declared ONLY at package level (almost certainly wrong)",
                      "DECLARED ONLY AT PACKAGE LEVEL, bound to a member access"),
                     ("member-access: leaf has NO project declaration anywhere",
                      "NO PROJECT DECLARATION ANYWHERE")):
        if samples.get(k):
            print()
            print(f"--- {label} ---")
            for x in samples[k]:
                print(f"   {x['src']}  '{x['leaf']}' bound as {x['boundKind']}, declared as {x['declaredKinds']}")
                print(f"      {x['line']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
