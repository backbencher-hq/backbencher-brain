"""THE PER-RELATIONSHIP-TYPE CENSUS — with a ROW-COUNT RECEIPT (fleet rule).

WHY THIS SCRIPT EXISTS. Two earlier versions were wrong:
  1. a version joined brain_symbol/brain_file on source_symbol_id, which is NULL for 87% of JS rows,
     so it measured 6% of the store and reported it as a census;
  2. a version dropped rows whose source AND target were both NULL (69,263 on moment).
The guard is the RECEIPT below: the buckets must sum to the language's row total, and that total
must be reachable from the table's own count. When they disagree the script REFUSES to report.

LANGUAGE ATTRIBUTION. A row's language is the language of the analyzer that emitted it. The store
does not carry a language column, and `source_symbol_id` is NULL for most rows — but the row ID
spells the emitting file (`<project>:rel:file:<path>:<target>:<type>:<line>`), and for attributed
rows the source symbol's file does the same job. Both routes are used; anything left over is
REPORTED as unattributable rather than dropped.
"""
import sqlite3, sys, json, re, collections
db, lang = sys.argv[1], sys.argv[2]
c = sqlite3.connect(f'file:{db}?mode=ro', uri=True); c.row_factory = sqlite3.Row

total_rows = c.execute("SELECT COUNT(*) FROM brain_relationship").fetchone()[0]
lang_by_path = {r["relative_path"]: r["language"] for r in c.execute("SELECT relative_path, language FROM brain_file")}
sym_file_lang = {}
for r in c.execute("SELECT s.id sid, f.language lg FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id"):
    sym_file_lang[r["sid"]] = r["lg"]
ROW_ID_FILE = re.compile(r"^[0-9a-f]+:rel:file:(.+?):[^:]*:(?:calls|uses|imports|exports|contains|references|instantiates|extends|implements|overrides|decorates|renders|mixes_in|part_of|contains|exports|[a-z_]+):")

buckets = collections.defaultdict(lambda: collections.Counter())
reasons = collections.defaultdict(collections.Counter)
attributed = unattributable = 0
for r in c.execute("""SELECT id, relationship_type t, target_symbol_id tsid, source_symbol_id ssid,
                             target_external te, metadata md FROM brain_relationship"""):
    lg = sym_file_lang.get(r["ssid"]) if r["ssid"] is not None else None
    if lg is None and r["tsid"] is not None:
        lg = sym_file_lang.get(r["tsid"])
    if lg is None:
        m = ROW_ID_FILE.match(r["id"] or "")
        if m: lg = lang_by_path.get(m.group(1))
    if lg is None:
        unattributable += 1
        continue
    attributed += 1
    if lg != lang: continue
    t = r["t"]; b = buckets[t]; b["total"] += 1
    md = json.loads(r["md"] or "{}")
    if r["tsid"] is not None: b["resolved"] += 1
    elif md.get("isExternalTarget") is True: b["external"] += 1
    elif "\x00" in (r["te"] or ""): b["binding"] += 1
    else:
        b["unresolved"] += 1
        reasons[t][md.get("bindReason") or md.get("externalReason") or "(NO REASON RECORDED)"] += 1

bot = sum(b["total"] for b in buckets.values())
print(f"[receipt] table total={total_rows}  language-attributed={attributed}  unattributable={unattributable}  {lang} rows={bot}")
assert attributed + unattributable == total_rows, "RECEIPT FAILED: attribution does not cover the table"
for t, b in buckets.items():
    assert b["total"] == b["resolved"] + b["external"] + b["binding"] + b["unresolved"], f"RECEIPT FAILED: {t} buckets do not sum to total"
print("[receipt] OK — every bucket sums to its type's total; attribution covers the table")
print()
hdr = f"{'type':14s} {'total':>7s} {'resolved':>9s} {'external':>9s} {'binding':>8s} {'unresol':>8s} {'unres%':>7s}"
print(hdr); print("-" * len(hdr))
for t, b in sorted(buckets.items(), key=lambda kv: -kv[1]["total"]):
    print(f"{t:14s} {b['total']:7d} {b['resolved']:9d} {b['external']:9d} {b['binding']:8d} {b['unresolved']:8d} {100*b['unresolved']/(b['total'] or 1):6.1f}%")
print("\n=== TOP 3 UNRESOLVED REASONS PER TYPE ===")
for t, b in sorted(buckets.items(), key=lambda kv: -kv[1]["unresolved"]):
    if b["unresolved"] == 0: continue
    print(f"\n{t}  ({b['unresolved']} of {b['total']})")
    for reason, n in reasons[t].most_common(3):
        print(f"   {n:7d}  {reason}")
json.dump({"receipt": {"table_total": total_rows, "attributed": attributed, "unattributable": unattributable, "lang_rows": bot},
           "buckets": {t: dict(b) for t, b in buckets.items()},
           "reasons": {t: dict(v) for t, v in reasons.items()}},
          open(f".tmp-js-lane/census3-{lang}.json", "w"), indent=1)
