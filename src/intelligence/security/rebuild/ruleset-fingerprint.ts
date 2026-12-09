// The RULESET FINGERPRINT (SEC-009).
//
// `ENGINE_VERSION` is a hand-maintained string: it only changes when somebody
// remembers to bump it, so it cannot answer "was this stored lead produced by the
// rules I am running now?". That is the question a reader actually has after
// editing a rule. This derives the answer from the rules themselves, so a change
// to ANY source, sink, sanitizer or limit changes the fingerprint without anyone
// having to remember.
//
// Deliberately hashes the DECLARATION (ids, patterns, selectors, severities,
// tier) and not the implementation: a refactor that does not change what is
// matched must not invalidate every stored row.
//
// A cheap 32-bit FNV-1a is enough here — this is a change DETECTOR, not a
// security primitive. Collisions only mean a stale row is not flagged, never
// that a fresh row is.
import type { LanguageSecuritySpec } from "./spec-types"
import { ALL_LANGUAGE_SPECS } from "./specs/index"

/** Bump the PREFIX when the fingerprint's own input format changes. */
const FINGERPRINT_PREFIX = "m72-rules/v1"

function fnv1a(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    // hash *= 16777619, in 32-bit arithmetic
    hash = (hash + ((hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24))) >>> 0
  }
  return hash.toString(16).padStart(8, "0")
}

/** The canonical text of one spec's BEHAVIOUR: everything that decides a lead. */
function specFingerprintText(spec: LanguageSecuritySpec): string {
  const parts: string[] = [spec.language, spec.tier]
  for (const source of spec.sources ?? []) parts.push(`s:${source.id}:${source.pattern?.source ?? ""}`)
  for (const sink of spec.sinks ?? []) {
    parts.push(
      `k:${sink.id}:${sink.pattern?.source ?? ""}:${sink.argument}:${sink.vulnerability}:${sink.severity}`,
    )
  }
  for (const sanitizer of spec.sanitizers ?? []) {
    // A structural sanitizer has no pattern to hash, so its IDENTITY is what
    // changes when its behaviour changes.
    const shape = typeof sanitizer.argumentTest === "function" ? `test:${sanitizer.id}` : `pat:${sanitizer.pattern?.source ?? ""}`
    parts.push(`z:${sanitizer.id}:${sanitizer.vulnerability}:${shape}`)
  }
  return parts.join("\u0000")
}

/** Fingerprint of one spec, stable across a non-behavioural refactor. */
export function specFingerprint(spec: LanguageSecuritySpec): string {
  return fnv1a(specFingerprintText(spec))
}

/**
 * Fingerprint of EVERY registered spec, sorted by language so the value does not
 * depend on module load order.
 */
export function rulesetFingerprint(specs: readonly LanguageSecuritySpec[] = ALL_LANGUAGE_SPECS): string {
  const perLanguage = [...specs]
    .sort((a, b) => a.language.localeCompare(b.language))
    .map((spec) => `${spec.language}=${specFingerprint(spec)}`)
  return `${FINGERPRINT_PREFIX}:${fnv1a(perLanguage.join("\u0001"))}`
}
