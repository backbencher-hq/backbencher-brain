#!/usr/bin/env python3
"""WHICH SCOPE does the census actually measure, and does it miss any dart row?

The census joins `brain_symbol ss ON ss.id = r.source_symbol_id`, an INNER JOIN. Rows written in
the FILE-LEVEL id form (`<proj>:rel:file:<path>:<target>:<type>:<line>`) have NO source_symbol_id,
so they are invisible to it. If any of those is a dart row, the census undercounts and the quotable
number needs a scope qualifier or a fix. This measures it rather than assuming either way.
"""
import sqlite3, sys
D = sys.argv[1] if len(sys.argv) > 1 else (
    ".tmp-dart/flutter/projects/dd46081901e0fd907e44a30c9e5a8321dd2e9ff5/brain.db")
db = sqlite3.connect(f"file:{D}?mode=ro", uri=True); db.execute("PRAGMA query_only=1")
pid = db.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]

total = db.execute("SELECT COUNT(*) FROM brain_relationship WHERE project_id=?", (pid,)).fetchone()[0]
null_src = db.execute("SELECT COUNT(*) FROM brain_relationship WHERE project_id=? AND source_symbol_id IS NULL", (pid,)).fetchone()[0]
print(f"store rows {total:,}  |  NULL source_symbol_id {null_src:,}  |  symbol-joined {total-null_src:,}\n")

# parse the emitting path out of the file-level row id and resolve its language
stmt = f"substr(r.id, length(r.project_id) + 11, instr(substr(r.id, length(r.project_id) + 11), ':') - 1)"
by_lang = db.execute(f"""
  SELECT COALESCE(f.language,'(unresolved-path)') lang, COUNT(*)
    FROM brain_relationship r
    LEFT JOIN brain_file f ON f.project_id = r.project_id AND f.relative_path = {stmt}
   WHERE r.project_id=? AND r.source_symbol_id IS NULL
   GROUP BY 1 ORDER BY 2 DESC""", (pid,)).fetchall()
print("NULL-source rows by emitting-file language:")
for lang, c in by_lang:
    print(f"  {lang:<22}{c:>7,}")

dart_null = sum(c for lang, c in by_lang if lang == "dart")
print(f"\nDART rows with NULL source_symbol_id: {dart_null:,}")
if dart_null == 0:
    print("=> the symbol-joined census covers EVERY dart row. Scope is complete, not a subset.")
else:
    print("=> the census MISSES dart rows; a file-level arm is required before quoting.")

# and the definition of the census scope, stated as SQL so the doc can quote it
print("\nCENSUS SCOPE (exact):")
print("  dart relationship rows whose SOURCE is a stored SYMBOL in a dart file")
print("  JOIN brain_symbol ss ON ss.id = r.source_symbol_id")
print("  JOIN brain_file   f  ON f.id  = ss.file_id  WHERE lower(f.language)='dart'")
