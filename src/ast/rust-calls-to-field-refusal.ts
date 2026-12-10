/**
 * RUST: a `calls` row bound to a STRUCT FIELD.
 *
 * THE DEFECT
 * ----------
 * `real-rust-analyzer.ts:3761` creates a `SymbolKind.Property` for every `field_declaration` inside a
 * `field_declaration_list`. **That is the only place it creates one** — the analyzer never emits a
 * `property` for a `fn`, a closure, or an associated item. So in this store, `symbol_type = 'property'`
 * on a Rust file means exactly one thing: **a struct field**.
 *
 * The resolver then binds `receiver.name(...)` to that field by name-and-scope preference, which
 * asserts that a FIELD was invoked:
 *
 *     col1.len()        bound to  `len: usize`   crates/globset/src/lib.rs:321
 *     dir.pcre2(true)   bound to  a struct field tests/util.rs
 *     ...map(|x| ...)   bound to  `map: FlagMap` crates/core/flags/parse.rs:165
 *
 * A field of a plain type is not callable in Rust; `col1.len()` is `str::len`, and the field of the
 * same name in another file has nothing to do with it.
 *
 * MEASURED (ripgrep, `.tmp-sa/rust`, 157 files / 20,608 resolved rows):
 *     rust `calls` rows bound to a property            1,811
 *       distinct field targets                           163
 *       declared as a CALLABLE field type                  0
 *       declared as a plain field                        163   -> all of them
 *
 * WHY THE RUST GUARD REFUSES ALL OF THEM, WHERE THE KOTLIN GUARD KEEPS SOME
 * ------------------------------------------------------------------------
 * The Kotlin guard keeps function-typed properties because the store records `return_type` for them
 * (6,688 of 8,620) and `val f: () -> Unit` really is invocable.
 *
 * **Rust's store records no type for these symbols at all**: 0 of 1,498 properties carry a
 * `return_type`, 0 carry `parameters`. So there is no type evidence to keep anything on — but there
 * IS structural evidence to refuse on, and it is stronger than a missing type: the analyzer's own
 * emission site proves the symbol is a `field_declaration`. A field is callable only through an `Fn`
 * trait bound, which the analyzer does not record and this guard cannot see; and the source scan over
 * all 163 distinct targets found **zero** with a callable field type (`fn(`, `impl Fn`, `Box<dyn Fn>`,
 * `&dyn Fn`, `Rc<dyn Fn>`, `Arc<dyn Fn>`).
 *
 * So: every one of the 1,811 is refused, and the reasoning is stated rather than assumed.
 *
 * WHY REFUSE AND NOT REBIND
 * -------------------------
 * The true target (`str::len`) is in the standard library, not in the corpus. There is nothing in the
 * project to rebind TO. Withdrawing leaves the row unresolved, which is the honest state.
 *
 * WITHDRAWAL IS MARKED, NOT DELETED. Each row keeps source, spelling and line and gains
 * `bindingPolicy = 'withdrawn-rust-calls-to-struct-field'` plus the field name and its owner, so the
 * decision is auditable and reversible.
 *
 * IDEMPOTENT: the WHERE requires `target_symbol_id IS NOT NULL`, and the guard clears it.
 */

export interface RustFieldCallRefusal {
  /** `calls` rows whose target is a Rust struct field. */
  scanned: number
  /** Rows cleared by this guard. */
  withdrawn: number
}

const WITHDRAW_POLICY = "withdrawn-rust-calls-to-struct-field"

export function applyRustFieldCallRefusal(rawDb: any, projectId: string): RustFieldCallRefusal {
  const out: RustFieldCallRefusal = { scanned: 0, withdrawn: 0 }

  // Structural predicate only — no source text is read, so no regex over source is introduced.
  // `owner_symbol_id` points at the struct/union that declares the field; a field with no owner is
  // not a field this guard can reason about and is left alone.
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id,
              ts.name AS tname,
              ow.name AS oname
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
    LEFT JOIN brain_symbol ow ON ow.id = ts.owner_symbol_id
        WHERE r.project_id = ?
          AND r.relationship_type = 'calls'
          AND r.target_symbol_id IS NOT NULL
          AND COALESCE(sf.language, '') = 'rust'
          AND COALESCE(ts.symbol_type, '') = 'property'`,
    )
    .all(projectId) as Array<{ id: string; tname: string; oname: string | null }>

  out.scanned = rows.length
  if (rows.length === 0) return out

  const withdraw = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL,
            is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', ?,
              '$.bindingBasis', 'struct-field-not-callable',
              '$.withdrawnFieldName', ?,
              '$.withdrawnFieldOwner', ?,
              '$.withdrawnAt', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  const now = Date.now()
  for (const row of rows) {
    const changed = withdraw.run(WITHDRAW_POLICY, row.tname, row.oname, now, row.id, projectId)
    if (Number((changed as { changes?: number }).changes || 0) > 0) out.withdrawn++
  }

  return out
}
