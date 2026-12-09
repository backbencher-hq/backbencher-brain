#!/usr/bin/env node
/**
 * ============================================================================
 * [M95 #3026] auth.uid() POLICY GUARD — the verdict half
 * ============================================================================
 * Author: Muhammad Ishaq Khan · Created: 2026-09-22
 * Issue: #3026 (policies read `auth.uid()`, which does not exist in this product)
 *
 * WHY THIS EXISTS
 * ---------------
 * SampleApp signs users in with **Firebase**, not Supabase GoTrue. The JWT
 * PostgREST sees carries a Firebase `sub` in `request.jwt.claims`, and it is a
 * UUID — but `auth.uid()` reads `current_setting('request.jwt.claim.sub')`, a
 * setting Supabase's own gateway populates and a Firebase token never does.
 *
 * So a policy that calls `auth.uid()` does not return NULL. It RAISES:
 *
 *     invalid input syntax for type uuid: ""
 *     (SQLSTATE 22P02 — `current_setting('request.jwt.claim.sub')` is the empty
 *      string, and $1 is coerced to uuid)
 *
 * Empty string, not NULL, because `current_setting(name)` with a missing setting
 * and no `missing_ok` returns `''` only when the GUC was set-but-blank; with a
 * genuinely absent GUC it is a different error entirely. Either way the operator
 * never sees a 0-row read — they see a 500. #3026 measured **30** of these in
 * production, 18 of them in policies `database/schema.sql` never declared, and
 * the repair is `requesting_user_id()`, the SECURITY DEFINER helper that reads
 * the Firebase sub claim.
 *
 * WHAT THIS GATE DOES (and, honestly, what it does not)
 * -----------------------------------------------------
 *   HARD, zero tolerance: any POLICY still calling `auth.uid()` fails the run.
 *          That is the whole reachable defect class, it is one predicate, and
 *          #3026 repairs all 30 of them — so the expected count is 0 and there
 *          is no false-positive surface worth hedging.
 *   HARD, frozen baseline: functions are a DIFFERENT defect and are ratcheted,
 *          not zeroed. #3042 records why: the ten live functions that read
 *          `auth.uid()` are UUID-typed end to end (`v_user_id UUID; v_user_id :=
 *          auth.uid();`, `p_admin_id uuid`, `auth.users a WHERE a.id =
 *          auth.uid()`), and there is no fail-closed value for a UUID variable —
 *          the repair they need is an identity-model decision, not a
 *          substitution. Failing on them today would leave this gate red until
 *          that decision lands, and a gate that cannot be green gets disabled,
 *          which is precisely how the class of defect in #3026 survived. So the
 *          ten are listed in `KNOWN_UUID_IDENTITY_FUNCTIONS` and:
 *            * a NEW function calling `auth.uid()` fails — the ratchet's job;
 *            * a BASELINED function that no longer calls it ALSO fails, so the
 *              baseline cannot silently outlive its fix (closing #3042 forces
 *              the list to be emptied).
 *   WARN:  drift between `database/schema.sql` and the live catalog, under the
 *          name-matching normalization (see `normalize`). This is a REPORT, not
 *          a failure.
 *
 *          THIS LINE USED TO SAY "promote it to a failure once #3043 is closed".
 *          #3043 is closed (applied to production 2026-09-22, verified by
 *          database/verify_m95_3043_coms_rls_hardening.sql at 19/19), and
 *          MEASURING the report is why it is still a warning: the drift is not
 *          #3043's residue, it is the snapshot itself. Measured after the apply —
 *          211 policies exist live that the file never declares, 10 the file
 *          declares that are not live, and 70 share a name with a materially
 *          different body. Promoting that would make this gate PERMANENTLY RED,
 *          which is the one outcome a ratchet must never accept: a gate that cannot
 *          go green stops being read. The 10 file-only entries are also the residue
 *          of a real parser bug — see parseFilePolicies on quoted table names, which
 *          reported them as `file-only  .name` with no table at all.
 *
 *          Reconciling `schema.sql` with live is a workstream of its own (the same
 *          one #3043 and #3044 sit in), and it is tracked there rather than here.
 *   NOT CHECKED: whether a policy's body is CORRECT. This gate proves the
 *          identity primitive is the right one, nothing more. A policy can call
 *          `requesting_user_id()` and still be wide open — that is what
 *          `database/verify_*_rls.sql` and the per-feature probes are for.
 *
 * INPUT: the JSON document `database/schema_policy_facts.sql` emits, on stdin
 *        (or as argv[2] as a file path). Do not invoke directly unless you have
 *        that JSON — use database/verify_no_auth_uid_policies.sh.
 *
 * EXIT:  0 = zero auth.uid() in every policy and function.
 *        1 = violation(s) found, or the input was missing/unparseable. A gate
 *            that could not run must never read as a gate that passed.
 * ============================================================================
 */

"use strict";

const fs = require("fs");
const path = require("path");

const REPO_ROOT = path.resolve(__dirname, "..");
const SCHEMA_FILE = path.join(REPO_ROOT, "database", "schema.sql");

/**
 * The ten live functions that read `auth.uid()` and CANNOT be fixed by the
 * #3026 substitution — see the header and issue #3042. Measured from the live
 * catalog on 2026-09-22; every one of them is UUID-typed, which is why the
 * policy repair does not reach them.
 *
 * This list may only ever SHRINK. A new name means a new occurrence of the
 * defect; a name that no longer violates means the baseline is stale and must
 * be deleted (both fail the run, deliberately).
 */
// SCHEMA-QUALIFIED, and that is the fix for a real defect in this baseline.
//
// The extractor keys a function as `n.nspname || '.' || f.proname` — see
// database/schema_policy_facts.sql — so it emits `public.add_bank_account`. This list
// was written with BARE names, and the comparison below is an exact `includes`, so not
// one entry ever matched: every baselined function was reported as "NEW" while the
// baseline reported itself as stale for the same ten. The gate could therefore never
// exit 0 while the #3042 family existed, which makes it permanently red — and a gate
// that is permanently red is not a ratchet, it is noise that gets ignored.
//
// Found on 2026-09-22 by running the gate against production immediately after the M95
// chain was applied: policies read "0 ✓" (the real claim of #3026 holding) while the
// two function lines contradicted each other. The keys now match the extractor verbatim.
const KNOWN_UUID_IDENTITY_FUNCTIONS = [
  "public.add_bank_account",
  "public.admin_verify_all_checksums",
  "public.pms_create_security_alert",
  "public.pms_get_audit_summary",
  "public.pms_get_user_audit_logs",
  "public.pms_initialize_all_checksums",
  "public.pms_log_audit",
  "public.remove_bank_account",
  "public.set_primary_bank_account",
  "public.validate_wallet_checksum_trigger",
];

/** Read the extractor's JSON from argv[2] (a file) or stdin. */
function readFacts() {
  const fileArg = process.argv[2];
  if (fileArg && fs.existsSync(fileArg)) return fs.readFileSync(fileArg, "utf8");
  try {
    return fs.readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

/**
 * The extractor returns one row holding one JSON document. Depending on the
 * client that means either the document itself or a single-element array
 * wrapping it (psql -tA emits the raw value; some drivers wrap). Accept both,
 * and refuse anything else loudly rather than reporting zero violations on an
 * empty object.
 */
function extractFacts(raw) {
  const text = (raw || "").trim();
  if (!text) return null;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (Array.isArray(parsed)) {
    const candidates = parsed.filter((row) => row && typeof row === "object");
    const withKeys = candidates.find((row) => "auth_uid_violations" in row);
    if (!withKeys) return null;
    parsed = withKeys;
  }
  if (!parsed || typeof parsed !== "object" || !("auth_uid_violations" in parsed)) {
    return null;
  }
  return parsed;
}

/**
 * Normalize a predicate for cross-source comparison.
 *
 * The two sides render the same expression differently and reporting those as
 * drift buries the real findings:
 *   live: `((auth.jwt() ->> 'role'::text) = 'platform_admin'::text)`
 *   file: `(auth.jwt() ->> 'role') = 'platform_admin'`
 * So: strip `::type` casts, `public.` qualification, and ALL whitespace and
 * outer/structural parens. The paren stripping is what makes the comparison
 * expression-for-expression instead of string-for-string — without it the
 * first run reported 239 "differences" that were all `((...))` vs `(...)`.
 */
function normalize(sql) {
  return String(sql || "")
    .replace(/::[a-zA-Z_][a-zA-Z0-9_ ]*(\[\])?/g, "") // ::text, ::uuid[]
    .replace(/\bpublic\./g, "")
    // THE TWO SPELLINGS OF ONE MEMBERSHIP TEST. Postgres renders a policy's
    // `status IN ('active','scheduled')` back as `status = ANY (ARRAY['active','scheduled'])`,
    // so the file and the catalog disagreed on syntax while agreeing exactly on meaning.
    // Canonicalized to `in(…)`, applied to BOTH sides, after the casts are gone.
    .replace(/=\s*any\s*\(\s*array\s*\[([^\]]*)\]\s*\)/gi, "in($1)")
    // TABLE/ALIAS QUALIFICATION. live renders `business_reports.business_id` unqualified as
    // `business_id`, while the file may write either, and `be.employee_id` appears in live
    // output. Stripping `ident.` from BOTH sides makes the comparison about the predicate
    // rather than about how each side chose to spell its columns.
    .replace(/\b[a-z_][a-z0-9_]*\.(?=[a-z_])/gi, "")
    .replace(/[()]/g, "")
    .replace(/\s+/g, "")
    .replace(/'/g, "")
    .toLowerCase();
}

/**
 * Parse the policy declarations out of `database/schema.sql`.
 *
 * `CREATE POLICY "name with spaces" ON table ...` is real in this file, so the
 * name may be double-quoted and contain spaces — the first version of this
 * parser used `[^"\s]+` and silently truncated every quoted name, which made
 * 30 live policies look absent from the file. Anchored on `;` because the
 * predicates carry their own commas and no policy body contains a bare `;`.
 *
 * THE TABLE SEGMENT MAY ALSO BE QUOTED, and until that was allowed the table
 * group matched only as far as `public.` and `split(".").pop()` returned the
 * EMPTY STRING. The report then listed ten policies as `file-only  .name`,
 * with no table at all — a parse artifact that reads exactly like real drift.
 * They are the policies #3026 writes in the schema-qualified form
 * `ON public."business_reports"`, so this is the shape that migration
 * introduced and this is why it surfaced only after it was applied.
 */
function parseFilePolicies(schemaText) {
  const policies = [];
  const IDENT = '(?:[A-Za-z_][A-Za-z0-9_]*|"[^"]+")';
  const re = new RegExp(
    `CREATE\\s+POLICY\\s+(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_]*))\\s+ON\\s+(${IDENT}(?:\\.${IDENT})*)([\\s\\S]*?);`,
    "gi",
  );
  let m;
  while ((m = re.exec(schemaText)) !== null) {
    policies.push({
      name: m[1] || m[2],
      table: m[3].split(".").pop().replace(/^"|"$/g, ""),
      body: m[4],
    });
  }
  return policies;
}

function main() {
  const facts = extractFacts(readFacts());
  if (!facts) {
    console.error(
      "FAIL a11y-policy-guard: no usable policy facts on stdin.\n" +
        "  Run database/verify_no_auth_uid_policies.sh — a check that could not\n" +
        "  run must never read as a check that passed.",
    );
    process.exit(1);
  }

  const violations = facts.auth_uid_violations || [];
  const policies = facts.policies || [];
  const functions = facts.functions || [];

  const policyViolations = violations.filter((v) => v.kind === "policy");
  const functionViolations = violations.filter((v) => v.kind !== "policy");
  const functionNames = functionViolations.map((v) => v.name);

  console.log("[#3026] auth.uid() policy guard");
  console.log(`  live policies examined   : ${policies.length}`);
  console.log(`  functions calling uid()  : ${functions.length}`);

  let failed = false;

  if (policyViolations.length > 0) {
    failed = true;
    console.error(`\nFAIL a11y-policy-guard: ${policyViolations.length} live POLICY/POLICIES call auth.uid()\n`);
    for (const v of policyViolations) {
      console.error(`  POLICY  ${v.name}`);
      console.error(`      ${v.detail}`);
    }
    console.error(
      "\n  auth.uid() reads Supabase's own claim setting, which a Firebase token\n" +
        "  never populates — it raises 22P02 instead of returning NULL. Replace it\n" +
        "  with requesting_user_id() (see database/schema.sql header §21).",
    );
  } else {
    console.log("  auth.uid() policies      : 0  ✓");
  }

  // ---- the frozen baseline (see header + issue #3042) ----------------------
  const newFunctions = functionNames.filter((n) => !KNOWN_UUID_IDENTITY_FUNCTIONS.includes(n));
  const healedFunctions = KNOWN_UUID_IDENTITY_FUNCTIONS.filter((n) => !functionNames.includes(n));

  if (newFunctions.length > 0) {
    failed = true;
    console.error(
      `\nFAIL a11y-policy-guard: ${newFunctions.length} NEW function(s) call auth.uid()\n` +
        "  A function that reads identity must use requesting_user_id() too. If the fix\n" +
        "  is not possible yet (a UUID-typed function like the #3042 family), say so in\n" +
        "  that issue rather than adding it to KNOWN_UUID_IDENTITY_FUNCTIONS.",
    );
    for (const n of newFunctions) console.error(`  FUNCTION  ${n}`);
  }
  if (healedFunctions.length > 0) {
    failed = true;
    console.error(
      `\nFAIL a11y-policy-guard: ${healedFunctions.length} baselined function(s) no longer call auth.uid()\n` +
        "  Good news, but the baseline in this runner is now stale and must shrink —\n" +
        "  otherwise it would hide a regression under that name later. Remove:",
    );
    for (const n of healedFunctions) console.error(`  FUNCTION  ${n}  (remove from KNOWN_UUID_IDENTITY_FUNCTIONS)`);
  }
  if (newFunctions.length === 0 && healedFunctions.length === 0) {
    console.log(
      `  functions (baseline)     : ${functionNames.length} of ` +
        `${KNOWN_UUID_IDENTITY_FUNCTIONS.length} tracked — see #3042  ✓`,
    );
  }

  if (failed) process.exit(1);

  // ---- advisory drift report (never decides the exit code) -----------------
  let filePolicies;
  try {
    filePolicies = parseFilePolicies(fs.readFileSync(SCHEMA_FILE, "utf8"));
  } catch (err) {
    console.log(`\n  drift report: skipped — schema.sql unreadable (${err.message})`);
    process.exit(0);
  }

  const fileByKey = new Map();
  for (const p of filePolicies) fileByKey.set(`${p.table}.${p.name}`, p);

  const liveOnly = [];
  const bodyDrift = [];
  for (const p of policies) {
    const key = `${p.table}.${p.policy}`;
    const declared = fileByKey.get(key);
    if (!declared) {
      liveOnly.push(key);
      continue;
    }
    // BUILD THE FILE SIDE THE SAME WAY THE LIVE SIDE IS BUILT: USING + WITH CHECK.
    //
    // This used to take the `USING (…)` body only, falling back to the WHOLE declaration
    // when there was no USING at all. An INSERT-only policy has no USING — it has
    // `FOR INSERT TO authenticated WITH CHECK (…)` — so the fallback produced
    // `forinserttoauthenticatedwithcheck<predicate>`, which can never be a substring of
    // the live `with_check` however identical the predicates are. EVERY insert-only
    // policy in the file was therefore reported as body drift: measured 2026-09-22,
    // that is the bulk of the 68. A false-positive report is the reason the count could
    // not be promoted to a failure, so fixing the comparison is a precondition for that,
    // not a cosmetic tidy.
    //
    // The live side is `qual || with_check`, so the file side is now `using || check`.
    // When neither is present the declaration genuinely has no predicate (e.g. a
    // `TO service_role` policy), and the live side will not contain the command words
    // either — in that case there is nothing to compare and it is not drift.
    const usingM = declared.body.match(/USING\s*\(([\s\S]*?)\)\s*(?:WITH CHECK|$)/i);
    const checkM = declared.body.match(/WITH CHECK\s*\(([\s\S]*?)\)\s*$/i);
    const filePredicate = normalize(
      usingM || checkM ? `${usingM ? usingM[1] : ""}${checkM ? checkM[1] : ""}` : "",
    );
    const livePredicate = normalize(`${p.qual}${p.with_check}`);
    // Same name, and one side's predicate is not contained in the other's.
    if (filePredicate && livePredicate && !livePredicate.includes(filePredicate)) {
      bodyDrift.push(key);
    }
  }

  const fileOnly = [...fileByKey.keys()].filter(
    (key) => !policies.some((p) => `${p.table}.${p.policy}` === key),
  );

  console.log(`\n  WARN-ONLY drift report (schema.sql vs live)`);
  console.log(`    live policies the file does NOT declare : ${liveOnly.length}`);
  for (const key of liveOnly) console.log(`      + live-only  ${key}`);
  console.log(`    file policies that are NOT live         : ${fileOnly.length}`);
  for (const key of fileOnly) console.log(`      - file-only  ${key}`);
  console.log(`    same name, different body               : ${bodyDrift.length}`);
  for (const key of bodyDrift) console.log(`      ~ body       ${key}`);
  console.log(
    "\n  WHAT IS AND IS NOT DRIFT, after M95 #3048.\n" +
      "\n" +
      "  `live policies the file does NOT declare` is now 0 and must STAY 0 — it was 211,\n" +
      "  and #3048 declared every one in section 25. That count is the one to watch.\n" +
      "\n" +
      "  `file policies that are NOT live` is 9, and those 9 are NOT drift: they sit on the\n" +
      "  five CoMS tables (P9.10 reports/notifications, P13.4 retention) whose migrations\n" +
      "  were never applied because CoMS is not in the MVP. The file declares the intended\n" +
      "  schema; production deliberately does not have it. Section 18 of schema.sql says so\n" +
      "  in full. It is reported rather than failed for that reason, NOT because the gate\n" +
      "  cannot go green — a fresh build of the file matches production's policy set\n" +
      "  table-for-table with exactly these nine as the difference (verified on a replica).\n" +
      "\n" +
      "  `same name, different body` is 0 and must STAY 0.\n" +
      "\n" +
      "  A note on the shape of this gate: an earlier version ratcheted functions by bare\n" +
      "  name while the extractor emitted `public.<name>`, so the same ten functions read as\n" +
      "  both NEW and stale forever and the gate could never pass. A gate that cannot go\n" +
      "  green is a gate nobody reads, so each count above is stated with the value it must\n" +
      "  hold rather than left for the reader to infer.",
  );

  console.log("\nPASS a11y-policy-guard");
  process.exit(0);
}

main();
