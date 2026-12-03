-- ─────────────────────────────────────────────────────────────────────────────
-- Cross-language validation — raw SQL
--
-- Every statement is READ-ONLY and must be run against one repo's isolated index:
--   DB=/tmp/xl-<name>/projects/*/brain.db
--   sqlite3 "file:${DB}?mode=ro"
-- Never point these at ~/.bb/projects/... (the main index) — it is 10 GB and the
-- lead owns it.
--
-- The language-family CASE below is copied VERBATIM from
--   src/ast/cross-language-evidence.ts:708-709
-- so a count here is the same population bb's own phase is supposed to mark.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 0. THE HEADLINE: edges whose endpoints are in different language families ──
-- This is the population a cross-language feature has to work on. If it is 0,
-- every mechanism downstream is annotating an empty set.
SELECT COUNT(*) AS cross_language_population
  FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_file   sf ON sf.id  = ss.file_id
  JOIN brain_symbol ts ON ts.id  = r.target_symbol_id
  JOIN brain_file   tf ON tf.id  = ts.file_id
 WHERE r.project_id = (SELECT project_id FROM brain_file LIMIT 1)
   AND COALESCE(sf.language, '') <> ''
   AND COALESCE(tf.language, '') <> ''
   AND (CASE lower(sf.language) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript'
        WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript'
        WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript'
        ELSE lower(sf.language) END)
    <> (CASE lower(tf.language) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript'
        WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript'
        WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript'
        ELSE lower(tf.language) END);

-- ── 1. Scale: files / symbols / edges / imports ──
SELECT 'files'         AS t, COUNT(*) FROM brain_file
UNION ALL SELECT 'symbols',       COUNT(*) FROM brain_symbol
UNION ALL SELECT 'relationships', COUNT(*) FROM brain_relationship
UNION ALL SELECT 'imports',       COUNT(*) FROM brain_import;

-- ── 2. Language distribution (files) ──
SELECT language, COUNT(*) AS files
  FROM brain_file GROUP BY 1 ORDER BY 2 DESC;

-- ── 3. Edge resolution: how many edges even have a bound target ──
-- Cross-language edges require BOTH endpoints bound. This is the gate.
SELECT relationship_type, COUNT(*) AS total,
       SUM(CASE WHEN target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS resolved,
       SUM(CASE WHEN target_symbol_id IS NULL     THEN 1 ELSE 0 END) AS unresolved
  FROM brain_relationship GROUP BY 1 ORDER BY 2 DESC;

-- ── 4. is_cross_language / bridge_mechanism distribution ──
SELECT is_cross_language, COALESCE(bridge_mechanism, '(none)') AS mechanism, COUNT(*)
  FROM brain_relationship GROUP BY 1, 2 ORDER BY 3 DESC;

-- ── 5. The invariant: never flag 1 without a mechanism, never a mechanism
--       without the flag (cross-language-evidence.ts step 4) ──
SELECT
  (SELECT COUNT(*) FROM brain_relationship
    WHERE is_cross_language = 1
      AND (bridge_mechanism IS NULL OR bridge_mechanism = ''))     AS flagged_no_mechanism,
  (SELECT COUNT(*) FROM brain_relationship
    WHERE is_cross_language = 0 AND bridge_mechanism IS NOT NULL)  AS mechanism_not_flagged;

-- ── 6. Cross-language edges by (source_lang, target_lang) — the pair table ──
SELECT (CASE lower(sf.language) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript'
         WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript'
         WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript'
         ELSE lower(sf.language) END) AS source_lang,
       (CASE lower(tf.language) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript'
         WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript'
         WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript'
         ELSE lower(tf.language) END) AS target_lang,
       COUNT(*) AS n
  FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_file   sf ON sf.id  = ss.file_id
  JOIN brain_symbol ts ON ts.id  = r.target_symbol_id
  JOIN brain_file   tf ON tf.id  = ts.file_id
 WHERE COALESCE(sf.language, '') <> '' AND COALESCE(tf.language, '') <> ''
 GROUP BY 1, 2 HAVING source_lang <> target_lang ORDER BY n DESC;

-- ── 7. Cross-language edges by (source_lang, target_lang, relationship_type) ──
SELECT (CASE lower(sf.language) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript'
         WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript'
         WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript'
         ELSE lower(sf.language) END) AS source_lang,
       (CASE lower(tf.language) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript'
         WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript'
         WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript'
         ELSE lower(tf.language) END) AS target_lang,
       r.relationship_type, COUNT(*) AS n
  FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_file   sf ON sf.id  = ss.file_id
  JOIN brain_symbol ts ON ts.id  = r.target_symbol_id
  JOIN brain_file   tf ON tf.id  = ts.file_id
 WHERE COALESCE(sf.language, '') <> '' AND COALESCE(tf.language, '') <> ''
 GROUP BY 1, 2, 3 HAVING source_lang <> target_lang ORDER BY n DESC;

-- ── 8. Imports per language (raw material for the import-path bridge) ──
SELECT COALESCE(f.language, '(null)') AS language, COUNT(*) AS imports
  FROM brain_import i JOIN brain_file f ON f.id = i.file_id
 GROUP BY 1 ORDER BY 2 DESC;

-- ── 9. THE RECALL TEST: in-repo imports that name a real directory but do not
--       bind. `is_external = 0` means the specifier names something in-project.
--       A resolved_symbol_id of NULL on such a row is a missed hand-off. ──
SELECT import_path, COUNT(*) AS imports,
       SUM(CASE WHEN resolved_symbol_id IS NOT NULL AND resolved_symbol_id <> ''
                THEN 1 ELSE 0 END) AS resolved
  FROM brain_import
 WHERE is_external = 0
 GROUP BY 1 ORDER BY 2 DESC;

-- ── 10. Same, as one ratio ──
SELECT COUNT(*) AS in_repo_imports,
       SUM(CASE WHEN resolved_symbol_id IS NOT NULL AND resolved_symbol_id <> ''
                THEN 1 ELSE 0 END) AS resolved
  FROM brain_import WHERE is_external = 0;

-- ── 11. Does the language resolve AT ALL in its own family? Distinguishes
--        "cross-language is broken" from "resolution is broken".
--        A non-zero result here with a zero in query 0 is the finding. ──
SELECT sf.language, tf.language, COUNT(*) AS cross_file_edges
  FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_file   sf ON sf.id  = ss.file_id
  JOIN brain_symbol ts ON ts.id  = r.target_symbol_id
  JOIN brain_file   tf ON tf.id  = ts.file_id
 WHERE sf.id <> tf.id AND sf.language = tf.language
 GROUP BY 1, 2 ORDER BY 3 DESC;

-- ── 12. Shape of import specifiers: are they relative paths, module paths, or
--        bare basenames? This is what proves the resolveSpecifierCandidates()
--        mechanism — only relative specifiers (./x, ../x) can ever match. ──
SELECT CASE
         WHEN import_path LIKE './%' OR import_path LIKE '../%' THEN 'relative'
         WHEN instr(import_path, '/') = 0                         THEN 'bare-basename'
         ELSE 'module-path'
       END AS specifier_shape,
       COUNT(*) AS n
  FROM brain_import
 WHERE import_path IS NOT NULL AND import_path <> ''
 GROUP BY 1 ORDER BY 2 DESC;

-- ── 13. C/C++ bare-basename includes (cause #2), per language ──
SELECT f.language,
       COUNT(*) AS imports,
       SUM(CASE WHEN instr(i.import_path, '/') = 0 THEN 1 ELSE 0 END) AS bare_basename
  FROM brain_import i JOIN brain_file f ON f.id = i.file_id
 WHERE f.language IN ('c', 'cpp', 'objective-c', 'c++')
 GROUP BY 1 ORDER BY 2 DESC;

-- ── 14. Did the cross-language phase actually RUN? Without this row a zero is
--        "could not compute", not "none exist". ──
SELECT key, value FROM brain_project_meta WHERE key = 'last_cross_language_phase';

-- ── 15. Index completeness — a "partial" status means every count above
--        describes only the part that was written. ──
SELECT project_id, status, total_files, indexed_files, indexing_errors
  FROM brain_index_status WHERE project_id <> '__schema__';

-- ── 16. HAND-CHECK SAMPLE: the 40 cross-language edges with both endpoints'
--        file, line and name, for reading the actual source lines. Returns
--        nothing when query 0 returns 0 — which is itself the result. ──
SELECT r.id, r.relationship_type, r.line_number, r.is_cross_language,
       r.bridge_mechanism,
       sf.relative_path AS source_file, ss.name AS source_sym, ss.line_start AS source_line,
       sf.language      AS source_lang,
       tf.relative_path AS target_file, ts.name AS target_sym, ts.line_start AS target_line,
       tf.language      AS target_lang
  FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_file   sf ON sf.id  = ss.file_id
  JOIN brain_symbol ts ON ts.id  = r.target_symbol_id
  JOIN brain_file   tf ON tf.id  = ts.file_id
 WHERE COALESCE(sf.language, '') <> '' AND COALESCE(tf.language, '') <> ''
   AND lower(sf.language) <> lower(tf.language)
 ORDER BY r.relationship_type, r.id
 LIMIT 40;
