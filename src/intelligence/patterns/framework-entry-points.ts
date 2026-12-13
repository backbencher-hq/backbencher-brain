// ─────────────────────────────────────────────────────────────────────────────
// Framework entry-point conventions — a DECLARED TABLE, not a heuristic.
//
// WHAT THIS FILE IS — the list of file/position conventions by which a framework,
// not the repository, invokes a declaration. A Next.js `app/**/page.tsx` is
// rendered because of its PATH; an Express middleware is invoked because of its
// POSITION in a registration chain. Neither can emit a repository edge, so an
// "orphan = no inbound edge" census reports them as dead code. Measured on
// SampleApp: 33 of 120 disputed candidates were reachable-but-unreferenced entry
// points (PATT-011 / PATT-023).
//
// WHY A TABLE AND NOT A REGEX. A pattern cannot say WHY a name is invoked, so it
// cannot be reviewed, and a false suppression is a defect that hides real dead
// code. Every entry here carries the reason it is framework-invoked, and the
// engine reports each suppression by convention id, so a reader can audit the
// rule that hid a finding rather than trusting an opaque pattern.
//
// SHAPE. Deliberately the same shape the security engine uses for its
// per-language sinks (`src/intelligence/security/rebuild/specs/`): a frozen
// declaration per framework, each rule an id + the evidence + the reason.
//
// CONTRACTS THIS MUST NOT BREAK.
//   • NEVER suppress on a name alone. A convention is `framework + pathSegment(s)`
//     and, where the framework requires it, a file BASENAME. `page.tsx` anywhere is
//     not a Next.js route; it is a route only when its parent directory holds a
//     Next.js app-root marker (`app/` or `pages/`) — otherwise a component file
//     merely named `page.tsx` would be hidden.
//   • A convention suppresses a FILE candidate and the SYMBOLS DECLARED IN that
//     file (the default-exported component is what the framework renders), and
//     nothing else.
//   • The suppression is COUNTED and NAMED (`frameworkEntryPoint` in the engine's
//     `suppressedByReason`, plus a per-convention tally in
//     `summary.frameworkEntryPoints`), never silent.
//   • Superseded by evidence: if the file IS referenced by a stored edge, the
//     reference wins and nothing is suppressed — the caller clears it normally.
// ─────────────────────────────────────────────────────────────────────────────

/** One framework's file-invocation conventions. */
export interface FrameworkConvention {
  /** Stable id, used in the answer's tally and in tests. Never reused. */
  readonly id: string
  /** Human name of the framework this convention belongs to. */
  readonly framework: string
  /**
   * Directory segment(s) that must appear on the path for this convention to
   * apply at all. Empty = the convention is path-independent (basename only).
   */
  readonly requiringSegments: readonly string[]
  /**
   * File basenames (extension already stripped, lower-cased by the caller) that
   * the framework invokes by name. Compared case-insensitively.
   */
  readonly basenames: readonly string[]
  /**
   * A file is invoked when it is ANY one of these basenames. Kept as a separate
   * list from `basenames` only so a convention can require an exact basename set
   * — see `mode`.
   */
  readonly mode: "any-basename" | "exact-basename-set"
  /** WHY the framework invokes this file. Rendered in the answer; required. */
  readonly reason: string
}

/**
 * Next.js App Router and Pages Router conventions.
 *
 * App Router files are resolved by the router from the directory tree; the file
 * is never imported by project code, so no edge can name it. `layout.tsx` wraps
 * children, `page.tsx` is a route, `route.ts` is an HTTP handler, `error.tsx` and
 * `not-found.tsx` are rendered on router state, `loading.tsx` on suspense,
 * `template.tsx` on navigation, `default.tsx` on parallel-route fallback.
 *
 * Pages Router equivalence: `pages/**` files are routes by PATH, so EVERY basename
 * under `pages/` is invoked — that is modelled as a path-only convention below
 * rather than as a basename list.
 */
const NEXT_APP_ROUTER: FrameworkConvention = {
  id: "nextjs.app-router",
  framework: "Next.js (App Router)",
  requiringSegments: ["app"],
  basenames: [
    "page",
    "layout",
    "error",
    "not-found",
    "loading",
    "route",
    "template",
    "default",
    "global-error",
  ],
  mode: "any-basename",
  reason:
    "The App Router resolves these files from the directory tree and renders or invokes them itself; " +
    "project code never imports them, so an inbound-edge census cannot see the invocation.",
}

const NEXT_PAGES_ROUTER: FrameworkConvention = {
  id: "nextjs.pages-router",
  framework: "Next.js (Pages Router)",
  requiringSegments: ["pages"],
  basenames: [],
  mode: "any-basename",
  reason:
    "Every file under `pages/` is a route keyed by its path — the router imports it by filename, " +
    "so the file has no project-level importer even though it is always reachable.",
}

/**
 * A convention matched by a file inside a special directory where the framework
 * loads the whole directory rather than naming members.
 */
export interface DirectoryConvention {
  readonly id: string
  readonly framework: string
  /** Segment whose presence means every file under it is framework-loaded. */
  readonly segment: string
  /**
   * File extensions this framework loads from that directory. REQUIRED, and the
   * reason is a measured defect: without it, `app/**` matched a Rails controller
   * (`app/controllers/users_controller.rb`) and a Flask route (`app/routes.py`),
   * `routes/**` matched a Laravel route (`routes/web.php`), and `pages/**` matched
   * an Astro page — so four undeclared frameworks were silently suppressed as if
   * they were Next.js or SvelteKit. A false suppression HIDES real dead code, which
   * is the unsafe direction for this tool, so the segment alone is not enough
   * evidence: the file must also be in a language the framework can serve.
   */
  readonly extensions: readonly string[]
  readonly reason: string
}

const DIRECTORY_CONVENTIONS: readonly DirectoryConvention[] = [
  {
    id: "nextjs.pages-dir",
    framework: "Next.js (Pages Router)",
    segment: "pages",
    extensions: ["js", "jsx", "ts", "tsx", "mjs", "cjs"],
    reason:
      "The Pages Router maps every file under `pages/` to a route by path; " +
      "members are loaded by the framework, never imported by project code.",
  },
  {
    id: "nextjs.app-dir",
    framework: "Next.js (App Router)",
    segment: "app",
    extensions: ["js", "jsx", "ts", "tsx", "mjs", "cjs"],
    reason:
      "Files under the App Router's `app/` tree are resolved by path by the router; " +
      "only the special basenames are separately named, but the tree is framework-owned.",
  },
  {
    id: "sveltekit.routes-dir",
    framework: "SvelteKit",
    segment: "routes",
    extensions: ["svelte", "js", "jsx", "ts", "tsx"],
    reason:
      "SvelteKit maps `routes/**` to URL space and loads every file there by path.",
  },
]

/** The declared table. Adding a row requires a reason and a gate case. */
export const FRAMEWORK_CONVENTIONS: readonly FrameworkConvention[] = [
  NEXT_APP_ROUTER,
  NEXT_PAGES_ROUTER,
]

export const FRAMEWORK_DIRECTORY_CONVENTIONS: readonly DirectoryConvention[] = DIRECTORY_CONVENTIONS

/** Reason a path was classified as a framework entry point, or null. */
export interface FrameworkEntryPointMatch {
  readonly id: string
  readonly framework: string
  readonly reason: string
}

/**
 * Path segments of a repo-relative path, lower-cased. No regex: split on "/".
 * The final element is the basename; callers that need a stem use `stemOf`-style
 * arithmetic themselves so this module stays free of path parsing policy.
 */
function segmentsOf(relativePath: string): string[] {
  return relativePath.split("/").filter((s) => s.length > 0).map((s) => s.toLowerCase())
}

/** Lower-cased extension of a path, without the dot. Index arithmetic only. */
function extensionOf(relativePath: string): string {
  const slash = relativePath.lastIndexOf("/")
  const base = slash >= 0 ? relativePath.slice(slash + 1) : relativePath
  const dot = base.lastIndexOf(".")
  return dot > 0 && dot < base.length - 1 ? base.slice(dot + 1).toLowerCase() : ""
}

/** Basename with the last extension removed, lower-cased. Index arithmetic only. */
function lowerStemOf(relativePath: string): string {
  const slash = relativePath.lastIndexOf("/")
  const base = slash >= 0 ? relativePath.slice(slash + 1) : relativePath
  const dot = base.lastIndexOf(".")
  return (dot > 0 ? base.slice(0, dot) : base).toLowerCase()
}

/**
 * Classify a repo-relative path as a framework-invoked entry point.
 *
 * Returns the matching convention with its reason, or null. Never guesses: a
 * basename with no matching framework segment in its path is NOT an entry point,
 * because any component may be called `page.tsx`.
 *
 * `referenced` is the caller's evidence that the file has a real inbound edge.
 * When it is true this returns null — evidence beats convention, so a genuine
 * reference is never suppressed by a path rule.
 */
export function classifyFrameworkEntryPoint(
  relativePath: string,
  referenced: boolean,
): FrameworkEntryPointMatch | null {
  if (referenced) return null
  const segs = segmentsOf(relativePath)
  if (segs.length === 0) return null
  // Directory conventions first: the whole tree is framework-owned — but only for
  // files in a language that framework serves. The segment alone is not evidence:
  // `app/**` is also Rails' and Flask's directory, and `routes/**` is Laravel's.
  const ext = extensionOf(relativePath)
  for (const conv of FRAMEWORK_DIRECTORY_CONVENTIONS) {
    if (!conv.extensions.includes(ext)) continue
    if (segs.slice(0, -1).includes(conv.segment)) {
      return { id: conv.id, framework: conv.framework, reason: conv.reason }
    }
  }
  const stem = lowerStemOf(relativePath)
  for (const conv of FRAMEWORK_CONVENTIONS) {
    if (conv.requiringSegments.length > 0 && !conv.requiringSegments.some((s) => segs.slice(0, -1).includes(s))) {
      continue
    }
    for (const b of conv.basenames) {
      if (stem === b) return { id: conv.id, framework: conv.framework, reason: conv.reason }
    }
  }
  return null
}

/**
 * The table as the ANSWER renders it: every convention with the reason, so a
 * suppressed finding can always be traced to a stated rule. A reader must never
 * have to read this source file to learn why a finding disappeared.
 */
export function describeFrameworkConventions(): Array<{ id: string; framework: string; reason: string }> {
  return [
    ...FRAMEWORK_CONVENTIONS.map((c) => ({ id: c.id, framework: c.framework, reason: c.reason })),
    ...FRAMEWORK_DIRECTORY_CONVENTIONS.map((c) => ({ id: c.id, framework: c.framework, reason: c.reason })),
  ]
}
