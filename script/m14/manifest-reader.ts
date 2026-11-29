/**
 * THE MANIFEST READERS — the dependency names a project declares, per directory.
 *
 * EXTRACTED 2026-10-21 (Lead) from `script/m14/incoming-gate.ts` into this module, for ONE REASON:
 * the gate is a SCRIPT that runs its whole body on import, so nothing could import its manifest
 * reader without running the gate's arm. The package-scope claim is the fleet's biggest lever — the
 * dart lane priced 84.9 % of its 16,395 unresolved `uses` rows as "members of types the project does
 * not declare", and the C++ lane's bucket D (122,227 of 614,081) is the same class — and the ONLY
 * true statement available for those rows is "this name belongs to a package this project depends
 * on". The arbiter's verifier (`verifyPackageScopeClaim` in `incoming-rule.ts`) was already built,
 * and the readers were already here, but every lane that wanted to price its residual had to
 * re-implement the manifest reading — and could answer a DIFFERENT question from the one the arbiter
 * answers.
 *
 * THE MOVE IS VERBATIM. The body is the gate's own, unchanged, so the arbiter and every lane read
 * the SAME manifests with the SAME rules. `script/m14/package-scope-claim.ts` is the shared,
 * lane-usable entry point over exactly these readers and the same nearest-ancestor walk.
 */

/**
 * THE MANIFEST IN ONE DIRECTORY, and the dependency names it declares.
 *
 * `null` means NO MANIFEST IS HERE — which is different from "a manifest that declares nothing", and the
 * difference decides a claim: the first leaves the claim UNVERIFIABLE, the second REFUTES it. The
 * nearest-ancestor walk below depends on telling them apart.
 *
 * EXPORTED 2026-10-21 (Lead). The package-scope claim is the fleet's biggest lever — the dart lane
 * priced 84.9 % of its 16,395 unresolved `uses` rows as "members of types the project does not
 * declare", and the C++ lane's bucket D (122,227 of 614,081) is the same class — and the ONLY true
 * statement available for those rows is "this name belongs to a package this project depends on".
 * The arbiter's verifier (`verifyPackageScopeClaim` in `incoming-rule.ts`) was already built, and the
 * readers were already here, but every LANE had to reach them through this gate's own private
 * plumbing. `script/m14/package-scope-claim.ts` is the shared, lane-usable entry point over exactly
 * this function and the same nearest-ancestor walk, so a lane does not have to re-implement the
 * manifest reading, and cannot answer a DIFFERENT question from the one the arbiter answers.
 */

import { readFileSync, readdirSync } from "node:fs"
import * as path from "node:path"

export function manifestDependenciesIn(dir: string): Set<string> | null {
  const deps = new Set<string>()
  const add = (v: string): void => {
    const t = v.trim()
    if (t.length > 0) deps.add(t)
  }
  /**
   * A MAVEN COORDINATE `group/artifact`, recorded in every spelling a Clojure libspec may use.
   *
   * ADDED 2026-10-20 (the clojure lane's proposal, wired by the Lead). A Clojure dependency is a MAVEN
   * COORDINATE and the libspec a file writes is a NAMESPACE, so the coordinate is recorded as the
   * coordinate itself (`babashka/fs`), the group-with-a-dot form (`babashka.fs`), the namespace form the
   * convention implies (`<last group segment>.artifact` — `io.replikativ/datalog-parser` ->
   * `replikativ.datalog-parser`) and the artifact alone (`fs`, which is what makes
   * `borkdude/missing.test.assertions` -> `missing.test.assertions` match). The arbiter's matcher is
   * EXACT or `/`-boundary and knows nothing about Clojure's group/artifact convention, so the reader
   * must supply every spelling — the same thing the pom.xml reader already does for a maven coordinate.
   */
  const addCoord = (group: string, artifact: string): void => {
    const g = group.trim()
    const a = artifact.trim()
    if (a.length === 0) return
    if (g.length > 0) {
      add(`${g}/${a}`)
      add(`${g}.${a}`)
      add(`${g.split("/").pop()}.${a}`)
    }
    add(a)
  }
  let sawManifest = false
  const read = (name: string): string | null => {
    try { return readFileSync(path.join(dir, name), "utf8") } catch { return null }
  }
  // ── deps.edn (Clojure / tools.deps) — ADDED 2026-10-20 (clojure lane). A Clojure dependency is
  // a MAVEN COORDINATE `group/artifact`, and the libspec a file writes is a NAMESPACE — so a
  // coordinate is recorded in the spellings a Clojure libspec may use (see `addCoord`).
  {
    const text = read("deps.edn")
    if (text !== null) {
      sawManifest = true
      for (const m of text.matchAll(/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)\s*\{/g)) addCoord(m[1]!, m[2]!)
    }
  }
  // ── project.clj (Clojure / Leiningen) — ADDED 2026-10-20 (clojure lane). `:dependencies
  // [[artifact "v"] [group/artifact "v"]]`, AND the PROFILE dependencies: clj-kondo's own
  // `project.clj` puts ring-mock, next-jdbc, schema, compojure, potemkin, expectations, rum and
  // clojure-lsp in the `:test` PROFILE, and the corpus's test fixtures require exactly those. **A READER
  // THAT READ ONLY THE ROOT LIST WOULD REFUTE 977 ROWS THE PROJECT PLAINLY HAS.**
  {
    const text = read("project.clj")
    if (text !== null) {
      sawManifest = true
      for (const m of text.matchAll(/\[\s*([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)?)\s+"/g)) {
        const spec = m[1]!
        const slash = spec.indexOf("/")
        if (slash > 0) addCoord(spec.slice(0, slash), spec.slice(slash + 1))
        else addCoord("", spec)
      }
    }
  }
  // ── go.mod: `require`/`replace` blocks and single-line forms ──────────────────────────────────
  {
    const text = read("go.mod")
    if (text !== null) {
      sawManifest = true
      for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim()
        if (line.length === 0) continue
        if (line.startsWith("require (")) continue
        const m = /^(?:require|replace)\s+([^\s]+)/.exec(line)
        if (m) { add(m[1]); continue }
        const inBlock = /^(?:require|replace)\s+\(([^)]*)\)/.exec(line)
        if (inBlock) { for (const part of inBlock[1].split(/\s+/)) if (part.length > 0) add(part) }
      }
    }
  }
  // ── package.json / composer.json: JSON key reads ───────────────────────────────────────────────
  const jsonManifests: [string, string[]][] = [
    ["package.json", ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]],
    ["composer.json", ["require", "require-dev"]],
  ]
  for (const [name, sections] of jsonManifests) {
    const text = read(name)
    if (text === null) continue
    sawManifest = true
    try {
      const parsed = JSON.parse(text) as Record<string, any>
      for (const sec of sections) {
        const block = parsed?.[sec]
        if (block && typeof block === "object") {
          for (const key of Object.keys(block)) add(key)
        }
      }
    } catch { /* unparseable: the manifest is still a manifest */ }
  }
  // pubspec.yaml: `dependencies:` and `dev_dependencies:` blocks, each `  name:` or `  name: version`
  {
    const text = read("pubspec.yaml")
    if (text !== null) {
      sawManifest = true
      let inBlock = false
      for (const raw of text.split(/\r?\n/)) {
        if (/^(dependencies|dev_dependencies):\s*$/.test(raw)) { inBlock = true; continue }
        if (inBlock && /^\S/.test(raw)) { inBlock = false }   // a new top-level key ends the block
        if (!inBlock) continue
        const m = /^\s{2}([A-Za-z0-9_-]+):/.exec(raw)
        if (m) add(m[1])
      }
    }
  }
  // Cargo.toml: the dependency SECTIONS Cargo defines, and the THREE shapes a crate is declared
  // in. A dependency is a KEY inside `[dependencies]`/`[dev-dependencies]`/`[build-dependencies]`,
  // a SECTION of its own (`[dependencies.serde]`), or a key inside a TARGET-specific section
  // (`[target.'cfg(windows)'.dependencies]`). WIDENED 2026-11-27 (rust lane measurement, see
  // `validation/m14/proposals/rust-manifest-dependency-sections.md` and its applied record in
  // `validation/m14/verification/RUST-STATE.md` §9.6), because the line reader missed the dotted
  // spelling every workspace member uses:
  //
  //   anyhow.workspace = true      <- declares `anyhow`; the old `^([A-Za-z0-9_-]+)\s*=` pattern
  //                                   does not match it (a `.` sits where the `=` must be), so the
  //                                   dependency was invisible to the CHECK while the analyzer
  //                                   could see it in its own reader — the two evidence sources
  //                                   disagreed and every claim on it would have been REFUTED.
  //
  // `[workspace.dependencies]` stays REFUSED: it lists the WORKSPACE's members' dependencies, not
  // the crate's, so a claim citing it could be false about the code.
  {
    const text = read("Cargo.toml")
    if (text !== null) {
      sawManifest = true
      const DEP_SECTIONS = new Set(["dependencies", "dev-dependencies", "build-dependencies"])
      /** Cargo's section rule over one header's segments — the same rule the analyzer implements. */
      const sectionRule = (header: string): { byKey: boolean; name: string | null } => {
        const parts = header.replace(/['"]/g, "").split(".").map((p) => p.trim()).filter((p) => p.length > 0)
        if (parts.length === 0 || parts.includes("workspace")) return { byKey: false, name: null }
        for (let i = 0; i < parts.length; i++) {
          if (!DEP_SECTIONS.has(parts[i])) continue
          const rest = parts.slice(i + 1)
          return rest.length === 0 ? { byKey: true, name: null } : { byKey: false, name: rest[0] }
        }
        return { byKey: false, name: null }
      }
      let depByKey = false
      for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim()
        if (line.length === 0 || line.startsWith("#")) continue
        const sec = /^\[\[?([^\]]+)\]\]?$/.exec(line)
        if (sec) {
          const rule = sectionRule(sec[1])
          depByKey = rule.byKey
          if (rule.name !== null) add(rule.name)
          continue
        }
        if (!depByKey) continue
        const m = /^([A-Za-z0-9_.-]+)\s*=/.exec(line)
        // A DOTTED KEY names its FIRST segment: `anyhow.workspace = true` declares `anyhow`.
        if (m) add(m[1].split(".")[0])
      }
    }
  }
  // pyproject.toml: `[project] dependencies = [ "x", … ]` and `[tool.poetry.dependencies]`
  {
    const text = read("pyproject.toml")
    if (text !== null) {
      sawManifest = true
      const arr = /dependencies\s*=\s*\[([^\]]*)\]/s.exec(text)
      if (arr) {
        for (const q of arr[1].split(",")) {
          const m = /["']([A-Za-z0-9_.-]+)/.exec(q)
          if (m) add(m[1])
        }
      }
      const poetry = /\[tool\.poetry\.dependencies\]([\s\S]*?)(?:\n\[|$)/.exec(text)
      if (poetry) {
        for (const raw of poetry[1].split(/\r?\n/)) {
          const m = /^\s*([A-Za-z0-9_.-]+)\s*=/.exec(raw)
          if (m) add(m[1])
        }
      }
    }
  }
  // requirements*.txt: one distribution per line, `name==1.0` / `name>=1.0` / `name`
  try {
    for (const f of readdirSync(dir)) {
      if (!/^requirements.*\.txt$/.test(f)) continue
      sawManifest = true
      for (const raw of readFileSync(path.join(dir, f), "utf8").split(/\r?\n/)) {
        const line = raw.trim()
        if (line.length === 0 || line.startsWith("#") || line.startsWith("-")) continue
        const m = /^([A-Za-z0-9_.-]+)/.exec(line)
        if (m) add(m[1])
      }
    }
  } catch { /* no requirements: unverifiable */ }
  // ── Gemfile (ruby) — ADDED 2026-10-20. The gate could not read it, so the package-scope claim was
  // STRUCTURALLY UNAVAILABLE for every ruby repo: `facts.packageDependencies` was empty, every claim
  // read UNVERIFIABLE, and a lane could not use the fleet's biggest lever on a language the corpus
  // carries 15 repos of. `gem 'name'` / `gem "name"`.
  {
    const text = read("Gemfile")
    if (text !== null) {
      sawManifest = true
      for (const raw of text.split(/\r?\n/)) {
        const m = /^\s*gem\s+['"]([^'"]+)['"]/.exec(raw)
        if (m) add(m[1])
      }
    }
  }
  // ── *.gemspec (ruby) — ADDED 2026-11-29, IN THE SAME COMMIT AS THE ANALYSIS SIDE THAT READS IT.
  //
  // MEASURED WHY: gql-ruby's Gemfile names NEITHER `rspec` NOR `minitest` (it names `minitest-mock`),
  // while its gemspec declares `minitest` as a DEVELOPMENT dependency — which is where a library
  // corpus puts its test framework. With the Gemfile alone the ruby lane's `packageScope` claim
  // fired on 8,095 rows and the arbiter could verify NONE of them (`ext?  8,095`): unverifiable is
  // the honest third outcome and not a failure, but a claim no manifest can answer is noise, so the
  // reader learns the file the framework lives in. THE RULE IS THE SAME ON BOTH SIDES — the analyzer
  // (`rubyDeclaredGems` in `src/ast/real-ruby-analyzer.ts`) parses the identical three forms, because
  // a claim the arbiter cannot answer and a claim the analyzer cannot state are the same defect seen
  // from two ends.
  for (const entry of (() => { try { return readdirSync(dir) } catch { return [] as string[] } })()) {
    if (!entry.endsWith(".gemspec")) continue
    const text = read(entry)
    if (text === null) continue
    sawManifest = true
    for (const m of text.matchAll(/add_(?:runtime_|development_)?dependency\s*\(?\s*['"]([^'"]+)['"]/g)) add(m[1])
  }
  // ── pom.xml (maven) — ADDED 2026-10-20, same reason. A maven dependency is `group:artifact`, and a
  // claim names the PACKAGE, which is the GROUP (`org.slf4j`), so BOTH spellings are recorded: the
  // coordinate for a coordinate-shaped claim, and the group alone for a package-shaped one.
  {
    const text = read("pom.xml")
    if (text !== null) {
      sawManifest = true
      for (const m of text.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
        const g = /<groupId>([^<]+)<\/groupId>/.exec(m[1])
        const a = /<artifactId>([^<]+)<\/artifactId>/.exec(m[1])
        if (!g || !a) continue
        const group = g[1].trim()
        const artifact = a[1].trim()
        add(`${group}:${artifact}`)
        add(group)
      }
    }
  }
  // ── build.gradle / build.gradle.kts — ADDED 2026-10-20, same reason. A gradle coordinate is
  // `group:artifact:version`, and the claim names the group, so both are recorded.
  for (const name of ["build.gradle", "build.gradle.kts"]) {
    const text = read(name)
    if (text === null) continue
    sawManifest = true
    for (const m of text.matchAll(/(?:api|implementation|compile|compileOnly|runtimeOnly|testImplementation|testCompile|testRuntimeOnly|annotationProcessor|kapt)\s*[( ]\s*['"]([^'"]+)['"]/g)) {
      const parts = m[1].split(":")
      if (parts.length >= 2) { add(`${parts[0]}:${parts[1]}`); add(parts[0]) }
      else if (parts.length === 1 && parts[0].length > 0) add(parts[0])
    }
  }
  // ── Package.swift (swift package manager) — ADDED 2026-10-20, same reason. The package is named by
  // its URL's last path component (`swift-nio`) and, when the manifest spells it, by `name:` — and the
  // MODULE a file imports is the `name:` when there is one, so both are recorded.
  {
    const text = read("Package.swift")
    if (text !== null) {
      sawManifest = true
      for (const m of text.matchAll(/\.package\s*\(\s*(?:name:\s*["']([^"']+)["']\s*,\s*)?url:\s*["']([^"']+)["']/g)) {
        if (m[1]) add(m[1])
        const base = m[2].split("/").pop() ?? ""
        if (base.length > 0) add(base.replace(/\.git$/, ""))
      }
    }
  }
  // ── mix.exs (Elixir) — ADDED 2026-11-29 (elixir lane). A hex dependency is declared as a TUPLE in
  // the `deps` list: `{:plug, "~> 1.14"}`, `{:phoenix_html, "~> 4.0", only: :dev}`. The NAME is the
  // atom's text, and the reader records it in the three spellings a claim may cite, because the
  // arbiter's matcher is EXACT:
  //     `phoenix_html`           the manifest's own spelling
  //     `Phoenix.HTML`           the module root the package conventionally provides (CamelCase of the
  //                              underscored name — Elixir's own convention, and the spelling an
  //                              analyzer sees in `Phoenix.HTML.Form`)
  //     `Phoenix`                the LEADING module segment, which is what a single-word package names
  //                              (`plug` -> `Plug.Cowboy` is `Plug`'s module root, not `plug_cowboy`'s)
  // MEASURED before this reader existed: the elixir lane's non-resolved rows named `Absinthe`,
  // `Plug`, `Ecto`, `Jason`, `Telemetry` … and NO claim could be verified for any of them, because the
  // gate had no dependency set for an Elixir project at all (`packageScope` would have been
  // UNVERIFIABLE on every row — the honest answer then, and a hole now).
  //
  // ⚠ THE OPTIONS ARE NOT NAME SOURCES. A `{:dep, path: "../local"}` or `git:`/`github:` entry is still
  // a dependency NAMED by its first element; the reader does not read the option values, so a path
  // dependency is claimed by name like any other — which is what the manifest itself says.
  {
    const text = read("mix.exs")
    if (text !== null) {
      sawManifest = true
      // `{:name, ...}` at the head of any tuple that also carries a version or option keyword. The
      // first element is an ATOM literal, so the name is `[A-Za-z0-9_?!]+` after the colon; a quoted
      // atom (`:"ex_doc"`) is the same name.
      const seen = new Set<string>()
      // A COMMENTED DEPENDENCY IS NOT A DEPENDENCY, and two decoys proved it on the corpus:
      // `# {:no_warn_undefined, ...}` in absinthe's mix.exs produced a package named `no_warn`, whose
      // CamelCase root `No.Warn` — and, under the leading-segment rule, plain `No` — would have been
      // claimable. Elixir deps are written one per line, so a line whose first non-space character is
      // `#` is dropped before matching.
      // AND ONLY INSIDE THE `deps` FUNCTION. A `{:name, "…"}` TUPLE IS NOT A DEPENDENCY ANYWHERE ELSE:
      // absinthe's mix.exs carries `plt_file: {:no_warn, "priv/plts/project.plt"}` in its dialyzer
      // options, and matching it added the "package" `no_warn` (module roots `No.Warn`/`No`). MEASURED
      // before the restriction: two phantom packages on one corpus repo. The body is taken from the
      // `defp deps`/`def deps` head to the next `end` at the function's own indent.
      const depsHead = /(^|\n)([ \t]*)(defp?\s+deps\s+do)\b/.exec(text)
      let live = text
      if (depsHead) {
        const start = depsHead.index + (depsHead[1] ? 1 : 0)
        const indent = depsHead[2] ?? ""
        const rest = text.slice(start)
        const endMatch = new RegExp(`\\n${indent}end\\b`).exec(rest)
        live = endMatch ? rest.slice(0, endMatch.index) : rest
      }
      live = live.split(/\r?\n/).filter((ln) => { const t = ln.trimStart(); return t.length > 0 && t.charAt(0) !== "#" }).join("\n")
      for (const m of live.matchAll(/\{\s*:("?)([A-Za-z0-9_?!]+)\1\s*,/g)) {
        const name = m[2]
        if (name.length === 0 || seen.has(name)) continue
        seen.add(name)
        add(name)
        // THE TWO CAMELCASE CONVENTIONS A HEX PACKAGE REALLY USES, both recorded because both are real
        // and the claim must not miss half of them: `nimble_options` -> `NimbleOptions` (concatenated, the
        // spelling hex's own `NimbleOptions` uses) and `phoenix_html` -> `Phoenix.Html` (dotted). MEASURED
        // on the first run of this reader: with the dotted form only, `NimbleOptions.validate/1` got NO
        // claim while `Acme.Ledger.post/1` did — one convention is not the language's.
        const parts = name.split("_").filter((p: string) => p.length > 0)
        const concat = parts.map((p: string) => p.charAt(0).toUpperCase() + p.slice(1)).join("")
        const dotted = parts.map((p: string) => p.charAt(0).toUpperCase() + p.slice(1)).join(".")
        add(concat)
        add(dotted)
        // THE LEADING SEGMENT, FOR A SINGLE-WORD PACKAGE ONLY. `plug` -> `Plug.Cowboy` is `Plug`'s module
        // root, so `Plug` must match; but `ex_doc`'s CamelCase root is `Ex.Doc`, and its leading segment
        // `Ex` is ELIXIR'S OWN MODULE — publishing `Ex` as a package root would let the citation claim a
        // stdlib name. One-word names only, measured against the corpus's own roots.
        if (parts.length === 1) add(concat)
      }
    }
  }
  // ── *.csproj (.NET) — ADDED 2026-10-20, same reason. `<PackageReference Include="Newtonsoft.Json" />`
  // — and the claim names the NAMESPACE, which is the Include value.
  try {
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".csproj") && !f.endsWith(".fsproj") && !f.endsWith(".vbproj")) continue
      sawManifest = true
      const text = readFileSync(path.join(dir, f), "utf8")
      for (const m of text.matchAll(/<PackageReference\s+Include="([^"]+)"/g)) add(m[1])
    }
  } catch { /* no project file: unverifiable */ }
  return sawManifest ? deps : null
}
