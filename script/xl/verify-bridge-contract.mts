// verify-bridge-contract.mts — the cross-language BRIDGE CONTRACT gate.
//
// Proves the two-plane model end to end on a real fixture stack:
//   - Dart MethodChannel invoke ↔ Kotlin setMethodCallHandler (same channel+method)
//   - Dart MethodChannel invoke ↔ Swift setMethodCallHandler (same channel+method)
//   - TypeScript fetch ↔ Python Flask route (method + normalized path)
//   - C# DllImport ↔ C native function (ABI name, cross-language)
//   - TypeScript spawn literal → Python script (file-level, cross-language)
//
// Each pairing is a link in `brain_bridge_link` derived from facts in
// `brain_bridge_fact`; NO synthetic `uses` row is created on brain_relationship.
// It also asserts the negative: a comment or string that looks like a route or
// a spawn produces NO fact (AST extraction, not regex/text), and a same-name
// collision with no mechanism produces NO link.
//
// Run: npx tsx script/xl/verify-bridge-contract.mts

import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { execFileSync } from "node:child_process"

const ROOT = resolve(import.meta.dirname, "..", "..")
const FIXTURE = join(ROOT, "validation/cross-language-fixtures/bridge-contract")

let checks = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) console.log(`  ok: ${label}`)
  else {
    failures.push(detail ? `${label} — ${detail}` : label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

async function main(): Promise<void> {
  const work = mkdtempSync(join(tmpdir(), "bb-bridge-contract-"))
  const dataDir = join(work, ".bbdata")
  const proj = join(work, "proj")
  mkdirSync(dataDir, { recursive: true })
  cpSync(FIXTURE, proj, { recursive: true })

  try {
    execFileSync(join(ROOT, "node_modules/.bin/tsx"), [join(ROOT, "src/cli/index.ts"), "index", proj, "--force"], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, BB_DATA_DIR: dataDir, BB_EMBEDDING_DISABLED: "1", BB_NO_AUTO_REFRESH: "1" },
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 300_000,
    })
  } catch (e: any) {
    check("indexing the fixture stack succeeded", false, String(e?.stderr ?? e?.message ?? e).slice(0, 400))
  }

  // Locate the store the CLI wrote.
  const { readdirSync } = await import("node:fs")
  let dbPath = ""
  try {
    const projectsDir = join(dataDir, "projects")
    const id = readdirSync(projectsDir)[0]!
    dbPath = join(projectsDir, id, "brain.db")
  } catch {}
  check("the fixture produced a store", dbPath !== "" && existsSync(dbPath), dbPath)

  if (!dbPath) {
    report()
    return
  }
  const Database = (await import("better-sqlite3")).default
  const db = new Database(dbPath, { readonly: true })

  const tables = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as Array<{ name: string }>).map((t) => t.name)
  check("brain_bridge_fact table exists", tables.includes("brain_bridge_fact"))
  check("brain_bridge_link table exists", tables.includes("brain_bridge_link"))

  const factCount = (db.prepare(`SELECT COUNT(*) AS c FROM brain_bridge_fact`).get() as any).c as number
  check("analyzer-emitted bridge facts were stored", factCount >= 6, `got ${factCount}`)

  const links = db.prepare(`SELECT mechanism, contract_key, define_language, request_language, cardinality FROM brain_bridge_link`).all() as Array<{
    mechanism: string; contract_key: string | null; define_language: string | null; request_language: string | null; cardinality: string
  }>

  const has = (mech: string, from: string, to: string): boolean =>
    links.some((l) => l.mechanism === mech && l.define_language === from && l.request_language === to)

  check("Dart ↔ Kotlin platform channel links", has("platform-channel", "kotlin", "dart"), JSON.stringify(links))
  check("Dart ↔ Swift platform channel links", has("platform-channel", "swift", "dart"), JSON.stringify(links))
  check("TypeScript ↔ Python HTTP links", has("http-contract", "python", "typescript"), JSON.stringify(links))
  check("Kotlin Spring route ↔ TypeScript client link", has("http-contract", "kotlin", "typescript"), JSON.stringify(links))
  check("C# ↔ C FFI link", has("ffi", "csharp", "c") || has("ffi", "c", "csharp"), JSON.stringify(links))
  check("TypeScript → Python subprocess link", has("subprocess", "typescript", "python"), JSON.stringify(links))
  // JAVA lane (round-2): a Java Spring `@GetMapping("/api/orders/{id}")` ↔ TS fetch, and a Java
  // `native` method ↔ its mangled C JNI export. Both pair through the two-plane contract.
  check("Java Spring route ↔ TypeScript client link", has("http-contract", "java", "typescript"), JSON.stringify(links))
  // JAVA-W5-X-08/X-14: an annotation ARRAY value lists every route, and `method = {...}` every verb.
  {
    const facts = db.prepare(`SELECT contract_key AS k FROM brain_bridge_fact WHERE mechanism='http-contract' AND source_language='java' AND role='defines'`).all() as Array<{ k: string }>
    const keys = facts.map((f) => f.k)
    check("array route value emits every literal (GET /api/a and GET /api/b)", keys.includes("GET /api/a") && keys.includes("GET /api/b"), JSON.stringify(keys))
    check("array verb emits every verb (GET /api/c and POST /api/c)", keys.includes("GET /api/c") && keys.includes("POST /api/c"), JSON.stringify(keys))
  }
  check("Java JNI native ↔ C mangled export link", has("ffi", "c", "java") || has("ffi", "java", "c"), JSON.stringify(links))
  // TypeScript native addon: a `require('./addon.node')` specifier contributes an `ffi` fact
  // keyed on the .node stem; the C side declares the same ABI name. The two-plane model pairs
  // them by contract key (never by a name-collision heuristic).
  check("TypeScript .node addon ↔ C FFI link", has("ffi", "typescript", "c") || has("ffi", "c", "typescript"), JSON.stringify(links))
  // Generated artifact: a TS file whose comment banner names the .proto schema contributes a
  // generated-code fact; the payload type is inferred from the target extension (protobuf).
  check("TypeScript generated artifact ↔ protobuf schema link",
    has("generated-code", "typescript", "protobuf") || has("generated-code", "protobuf", "typescript"),
    JSON.stringify(links))
  // Flutter MethodChannel on Android: Dart `invokeMethod('getUser')` ↔ Java `setMethodCallHandler`
  // handling `getUser` on the same channel name.
  check("Dart ↔ Java platform channel link", has("platform-channel", "java", "dart"), JSON.stringify(links))
  // RUST lane: axum/actix route ↔ TS fetch, #[no_mangle] ↔ C, Command::new ↔ Python script.
  check("Rust ↔ TypeScript HTTP link", has("http-contract", "rust", "typescript"), JSON.stringify(links))
  check("Rust ↔ C FFI link", has("ffi", "c", "rust") || has("ffi", "rust", "c"), JSON.stringify(links))
  check("Rust → Python subprocess link", has("subprocess", "rust", "python"), JSON.stringify(links))

  // Wave 5 (RUST-W5-X-02): a proto gRPC route definition pairs a Rust tonic request through the
  // bounded qualified-vs-bare grpcKeyMatches fallback.
  {
    const { pairBridgeFacts } = await import(join(ROOT, "src/ast/bridge-contract.ts"))
    const mk = (id: string, lang: string, role: string, key: string, file: string) => ({ id, language: lang, fact: {
      mechanism: "http-contract", role, evidenceKind: "ast", certainty: "declared",
      from: { kind: role === "defines" ? "file" : "symbol", name: id, file },
      to: { kind: "route", name: key.split(" ")[1], method: key.split(" ")[0], file },
      contractKey: key, sourceLanguage: lang } })
    const grpcPairs = pairBridgeFacts([
      mk("proto", "protobuf", "defines", "POST /acme.v1.Hello/SayHello", "hello.proto"),
      mk("srv", "rust", "defines", "POST /Hello/SayHello", "server.rs"),
      mk("cli", "rust", "requests", "POST /Hello/SayHello", "client.rs"),
    ] as any)
    check("Rust tonic client ↔ proto gRPC link", grpcPairs.some((p: any) => p.defineLanguage === "protobuf" && p.requestLanguage === "rust" && p.contractKey === "POST /acme.v1.Hello/SayHello"), JSON.stringify(grpcPairs))
    // Stored path: the fixture carries proto/hello.proto (package acme.hello.v1) and a Rust tonic
    // server+client; the indexed store must hold the protobuf->rust link (RUST-W5-X-04).
    check("Rust tonic client ↔ proto gRPC link (stored)", links.some((l: any) => l.mechanism === "http-contract" && l.define_language === "protobuf" && l.request_language === "rust" && l.contract_key === "POST /acme.hello.v1.Greeter/SayHello"), JSON.stringify(links))
    // A server define and the proto define are both `defines` — defines×defines does not pair
    // (the client request is the pairing side), so the only Rust↔proto pair is the client.
    check("Rust tonic server define does not pair a proto define", grpcPairs.every((p: any) => !(p.defineLanguage === "rust" && p.requestLanguage === "protobuf")), JSON.stringify(grpcPairs))
  }
  // Java Kafka consumer ↔ Kotlin producer on the same topic key (message-contract).
  check("Java ↔ Kotlin message-contract link (Kafka topic)", has("message-contract", "java", "kotlin") || has("message-contract", "kotlin", "java"), JSON.stringify(links))
  // JAVA-W3-X-004: the Kotlin Spring controller composes its class-level @RequestMapping
  // with the method mapping (`/api/users/{id}`); the TS fetch of `/api/users/5` resolves
  // through the composed route key (not the bare `/users/5`).
  check(
    "Kotlin composed Spring route links the TS fetch of the COMPOSED path",
    links.some(
      (l) =>
        l.mechanism === "http-contract" &&
        l.define_language === "kotlin" &&
        l.request_language === "typescript" &&
        String(l.contract_key ?? "").includes("/api/users/{}"),
    ),
    JSON.stringify(links.filter((l) => l.mechanism === "http-contract")),
  )

  // TS-C5-005: the two columns must agree — a row that claims NO cross-language
  // hand-off (`is_cross_language = 0`) must not keep a `bridge_mechanism` (a
  // refusal such as `refused-non-code-target-language` leaves neither). Measured
  // before the fix on element-plus: 32 file-level `imports`/`exports` rows kept
  // `bridge_mechanism = 'import-path'` with `is_cross_language = 0`.
  const contradictory = db
    .prepare(`SELECT COUNT(*) AS c FROM brain_relationship WHERE COALESCE(is_cross_language, 0) = 0 AND bridge_mechanism IS NOT NULL`)
    .get() as { c: number }
  check(
    "no row carries a bridge mechanism while claiming NOT cross-language",
    Number(contradictory.c) === 0,
    `contradictory rows: ${contradictory.c}`,
  )

  // No link may connect two endpoints in the SAME language family.
  const sameFamily = links.filter((l) => (l.define_language ?? "") === (l.request_language ?? ""))
  check("no same-language-family link", sameFamily.length === 0, JSON.stringify(sameFamily))

  // The two-plane invariant: every link traces to two stored FACTS (never to a
  // synthetic symbol row). The legacy mechanism layer still runs in parallel in
  // this branch and keeps the arithmetic on `brain_relationship`; the link table
  // must not depend on it.
  const factIds = new Set(
    (db.prepare(`SELECT id FROM brain_bridge_fact`).all() as Array<{ id: string }>).map((r) => r.id),
  )
  const dangling = links.length
    ? (db.prepare(`SELECT define_fact_id, request_fact_id FROM brain_bridge_link`).all() as Array<{ define_fact_id: string; request_fact_id: string }>)
        .filter((l) => !factIds.has(l.define_fact_id) || !factIds.has(l.request_fact_id))
    : []
  check("every link points at two stored bridge facts", dangling.length === 0, JSON.stringify(dangling))

  // A name collision with no mechanism must not link: the there is no fixture
  // file with a shared bare name and no bridge; assert the link set is exactly
  // the mechanism-bearing set and contains no `name-resolution` link.
  check("no link is a name-resolution guess", links.every((l) => l.mechanism !== "name-resolution"))

  // Negative: comment/string text must not produce facts.
  const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
  const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
  const tsTree: any = await ASTEngine.parseTree("comment.ts", `// fetch('/api/users/1')\nconst s = "app.get('/api/x', h)";\n`)
  const tsFacts = extractBridgeFacts({ language: "typescript", filePath: "comment.ts", content: "", tree: tsTree.tree.rootNode })
  check("a route/fetch inside a comment or string yields NO fact", tsFacts.length === 0, JSON.stringify(tsFacts))

  // Negative: the extractor does not self-match its own source.
  const selfFacts = extractBridgeFacts({ language: "typescript", filePath: "self.ts", content: "", tree: (await ASTEngine.parseTree("app.ts", `export const s = "ROUTE_REQUESTS";`)).tree.rootNode })
  check("a plain constant string yields NO fact", selfFacts.length === 0, JSON.stringify(selfFacts))

  // Negative (PY-R4-XL02, measured on the requests corpus): a Python HTTP client call with a
  // DYNAMIC first argument (nested call, f-string, variable) is not a static route request;
  // the literal text of an f-string used to be normalized into a key like `GET /"`.
  const pyDynTree: any = await ASTEngine.parseTree("dyn_client.py",
    `r = requests.get(httpbin("/status/204"))\n` +
    `requests.get(f"https://localhost:{port}/", verify=x)\n` +
    `url = "/status/200"\nrequests.get(url)\n` +
    `requests.get("/static/ok")\n`)
  const pyDynFacts: any[] = extractBridgeFacts({ language: "python", filePath: "dyn_client.py", content: "", tree: pyDynTree.tree.rootNode })
  const pyHttpReqs = pyDynFacts.filter((f: any) => f.mechanism === "http-contract" && f.role === "requests")
  check("a Python request with a dynamic/f-string argument yields NO http-contract fact (static literal only)",
    pyHttpReqs.length === 1 && pyHttpReqs[0].contractKey === "GET /static/ok" && !pyHttpReqs.some((f: any) => (f.contractKey ?? "").includes('"') || (f.contractKey ?? "").includes("/status/204")),
    JSON.stringify(pyHttpReqs))

  // PY-R4-XL04: a shell-command spawn (`spawn("sh", ["-c", "python3 tools/x.py"])` and
  // Python `os.system("python3 tools/x.py")`) must resolve the script TOKEN to the file
  // and infer its language, not store the whole command line as the target path.
  const shTree: any = await ASTEngine.parseTree("run.ts",
    `import { spawn } from "node:child_process"\nspawn("sh", ["-c", "python3 tools/x.py"])\n`)
  const shFacts: any[] = extractBridgeFacts({ language: "typescript", filePath: "run.ts", content: "", tree: shTree.tree.rootNode })
  const shSpawn = shFacts.find((f: any) => f.mechanism === "subprocess")
  check("sh -c spawn resolves the script token and infers its language",
    shSpawn?.to?.name === "tools/x.py" && shSpawn?.targetLanguage === "python", JSON.stringify(shSpawn))
  const pyShTree: any = await ASTEngine.parseTree("run.py", `import os\nos.system("python3 tools/x.py")\n`)
  const pyShFacts: any[] = extractBridgeFacts({ language: "python", filePath: "run.py", content: "", tree: pyShTree.tree.rootNode })
  const pyShSpawn = pyShFacts.find((f: any) => f.mechanism === "subprocess")
  check("Python os.system shell command resolves the script token to the file",
    pyShSpawn?.to?.name === "tools/x.py" && pyShSpawn?.targetLanguage === "python", JSON.stringify(pyShSpawn))

  // PY-R4-XL07: CPython extension entry points (PyInit_<module>) and pybind11 modules
  // (PYBIND11_MODULE(<module>, ...) -> PyInit_<module>) are abi-link exports keyed on the
  // generated entry symbol; the macro name itself is not a symbol. Cython .pyx/.pxd stay
  // unrouted (no grammar) — documented limit, not a silent parse.
  const pyExtC: any = await ASTEngine.parseTree("ext.c",
    `#include <Python.h>\nPyMODINIT_FUNC PyInit_native(void) { return PyModule_Create(&m); }\n`)
  const pyExtCFacts: any[] = extractBridgeFacts({ language: "c", filePath: "ext.c", content: "", tree: pyExtC.tree.rootNode })
  check("C PyInit_native is an abi-link export",
    pyExtCFacts.some((f: any) => f.mechanism === "abi-link" && f.role === "binds" && f.contractKey === "PyInit_native"),
    JSON.stringify(pyExtCFacts))
  const pyExtCpp: any = await ASTEngine.parseTree("ext.cpp",
    `int add(int a, int b) { return a + b; }\nPYBIND11_MODULE(native, m) {\n  m.def("add", &add);\n}\n`)
  const pyExtCppFacts: any[] = extractBridgeFacts({ language: "cpp", filePath: "ext.cpp", content: "", tree: pyExtCpp.tree.rootNode })
  check("pybind11 PYBIND11_MODULE(native) is abi-link PyInit_native and not a fake macro symbol",
    pyExtCppFacts.some((f: any) => f.mechanism === "abi-link" && f.contractKey === "PyInit_native") &&
      !pyExtCppFacts.some((f: any) => f.contractKey === "PYBIND11_MODULE"),
    JSON.stringify(pyExtCppFacts))
  let pyxUnsupported = false
  try { await ASTEngine.parseTree("mod.pyx", "cdef int x = 1\n") } catch { pyxUnsupported = true }
  check("Cython .pyx is not routed (documented unsupported language)", pyxUnsupported)

  // PY-R5-XL01: Python from-import shapes. `from . import core` (bare dots, the name is the
  // submodule) must be RELATIVE `./core.py`, not the absolute `core.py`; `from .. import util`
  // is `../util.py`; `from . import *` names the importer's own package (`./__init__.py`);
  // multi-name imports (`from pkg import a, b`, `from . import a, b`) name the package/module
  // rather than every member as a submodule; and `importlib.import_module("pkg.sub.mod")` /
  // `from importlib import import_module as im; im("pkg.sub.mod")` emits the literal module.
  const pyImportFacts = async (src: string): Promise<any[]> => {
    const t: any = await ASTEngine.parseTree("pkg/mod.py", src)
    return extractBridgeFacts({ language: "python", filePath: "pkg/mod.py", content: src, tree: t.tree.rootNode })
      .filter((f: any) => f.mechanism === "import-path").map((f: any) => f.to?.name)
  }
  check("from . import core emits ./core.py (relative, not root core.py)",
    (await pyImportFacts("from . import core\n")).includes("./core.py") && !(await pyImportFacts("from . import core\n")).includes("core.py"),
    JSON.stringify(await pyImportFacts("from . import core\n")))
  check("from .. import util emits ../util.py",
    (await pyImportFacts("from .. import util\n")).includes("../util.py"),
    JSON.stringify(await pyImportFacts("from .. import util\n")))
  check("from . import * names the importer's package (./__init__.py)",
    (await pyImportFacts("from . import *\n")).includes("./__init__.py"),
    JSON.stringify(await pyImportFacts("from . import *\n")))
  check("from . import a, b emits both submodules and does not guess members off an absolute package",
    (await pyImportFacts("from . import a, b\n")).includes("./a.py") && (await pyImportFacts("from . import a, b\n")).includes("./b.py"),
    JSON.stringify(await pyImportFacts("from . import a, b\n")))
  // JAVA-W5-X-11: a JVM dotted import names a TYPE; the source-root package rule resolves it to
  // the target file under the sibling language root. Same-language roots are skipped (a
  // same-family fact never links) and the pairing census keeps the candidate that exists.
  const jvmImportFacts = async (filePath: string, lang: string, src: string): Promise<any[]> => {
    const t: any = await ASTEngine.parseTree(filePath, src)
    return extractBridgeFacts({ language: lang, filePath, content: src, tree: t.tree.rootNode })
      .filter((f: any) => f.mechanism === "import-path").map((f: any) => f.to?.name)
  }
  const jvmKt = await jvmImportFacts("src/main/kotlin/com/acme/Main.kt", "kotlin",
    "package com.acme\nimport com.acme.util.Helper\nfun main() {}\n")
  check("a Kotlin import emits a src/main/java candidate for the class it names",
    jvmKt.includes("src/main/java/com/acme/util/Helper.java"), JSON.stringify(jvmKt))
  check("a Kotlin import does NOT emit a same-language (kotlin) candidate",
    !jvmKt.some((t) => t.startsWith("src/main/kotlin/")), JSON.stringify(jvmKt))
  const jvmJava = await jvmImportFacts("src/main/java/com/acme/Use.java", "java",
    "package com.acme;\nimport com.acme.util.Helper;\nclass Use {}\n")
  check("a Java import emits a sibling-root candidate for a Kotlin class it names",
    jvmJava.includes("src/main/kotlin/com/acme/util/Helper.kt"), JSON.stringify(jvmJava))
  check("a Java import does NOT emit a same-language (java) candidate",
    !jvmJava.some((t) => t.startsWith("src/main/java/")), JSON.stringify(jvmJava))
  const jvmWild = await jvmImportFacts("src/main/java/com/acme/W.java", "java",
    "package com.acme;\nimport com.acme.util.*;\nimport static com.acme.U.help;\nclass W {}\n")
  check("a wildcard import emits NO import-path fact", jvmWild.length === 0, JSON.stringify(jvmWild))
  // JAVA-W5-X-19: a test source root imports MAIN classes (Gradle/Maven put main on the
  // test classpath), and a shared `src/com/acme` root is a real JVM layout.
  const jvmTest = await jvmImportFacts("src/test/kotlin/com/acme/MainTest.kt", "kotlin",
    "package com.acme\nimport com.acme.Service\nclass MainTest {}\n")
  check("a test-root Kotlin import emits a main-root candidate for the class it names",
    jvmTest.includes("src/main/java/com/acme/Service.java"), JSON.stringify(jvmTest))
  const jvmShared = await jvmImportFacts("src/com/acme/Use.kt", "kotlin",
    "package com.acme\nimport com.acme.Helper\nfun use() {}\n")
  check("a shared src/com/acme root import emits a cross-language candidate",
    jvmShared.includes("src/com/acme/Helper.java"), JSON.stringify(jvmShared))
  // JAVA-W5-X-15: `.scala`/`.groovy` targets must infer their language so a self-pair
  // import-path fact to a Scala/Groovy file LINKS (inferLanguageFromFile had no entry and
  // the target resolved to "" — every such link was silently dropped).
  {
    const { pairBridgeFacts } = await import(join(ROOT, "src/ast/bridge-contract.ts"))
    const scalaLink = pairBridgeFacts([{
      id: "kl", language: "kotlin",
      fact: {
        mechanism: "import-path", role: "imports", evidenceKind: "import-row", certainty: "declared",
        from: { kind: "file", name: "src/main/kotlin/com/acme/Main.kt", file: "src/main/kotlin/com/acme/Main.kt" },
        to: { kind: "file", name: "src/main/scala/com/acme/Helper.scala", file: "src/main/scala/com/acme/Helper.scala" },
      },
    }] as any)
    check("an import-path fact to a Scala target links (target language inferred)",
      scalaLink.length === 1 && scalaLink[0]!.requestLanguage === "scala", JSON.stringify(scalaLink))
    const groovyLink = pairBridgeFacts([{
      id: "kg", language: "java",
      fact: {
        mechanism: "import-path", role: "imports", evidenceKind: "import-row", certainty: "declared",
        from: { kind: "file", name: "src/main/java/com/acme/Main.java", file: "src/main/java/com/acme/Main.java" },
        to: { kind: "file", name: "src/main/groovy/com/acme/Helper.groovy", file: "src/main/groovy/com/acme/Helper.groovy" },
      },
    }] as any)
    check("an import-path fact to a Groovy target links (target language inferred)",
      groovyLink.length === 1 && groovyLink[0]!.requestLanguage === "groovy", JSON.stringify(groovyLink))
  }

  const absMulti = await pyImportFacts("from pkg import a, b\n")
  check("from pkg import a, b emits the module pkg.py and NOT pkg/a.py (members are not provably submodules)",
    absMulti.length === 1 && absMulti[0] === "pkg.py",
    JSON.stringify(absMulti))
  const dynAbs = await pyImportFacts("import importlib\nm = importlib.import_module(\"pkg.sub.mod\")\n")
  check("importlib.import_module('pkg.sub.mod') emits pkg/sub/mod.py",
    dynAbs.includes("pkg/sub/mod.py"), JSON.stringify(dynAbs))
  const dynAlias = await pyImportFacts("from importlib import import_module as im\nm = im(\"pkg.sub.mod\")\n")
  check("from importlib import import_module as im; im('pkg.sub.mod') emits pkg/sub/mod.py",
    dynAlias.includes("pkg/sub/mod.py"), JSON.stringify(dynAlias))
  const dynName = await pyImportFacts("import importlib\nm = importlib.import_module(name)\n")
  check("import_module with a NON-literal name emits no target fact",
    !dynName.some((t: string) => t !== "importlib.py"), JSON.stringify(dynName))

  // PY-R5-XL02: same-file router mounting composes route prefixes.
  //   FastAPI: app.include_router(router, prefix="/api/v1") + APIRouter(prefix="/users")
  //            -> GET /api/v1/users/{}.
  //   Flask:   app.register_blueprint(bp, url_prefix="/api") OVERRIDES the blueprint's own
  //            url_prefix="/orders" (Flask registration semantics) -> GET /api/list.
  //   Flask:   a blueprint registered with no url_prefix keeps its own -> GET /orders/list.
  const routeKeys = async (src: string): Promise<string[]> => {
    const t: any = await ASTEngine.parseTree("web.py", src)
    return extractBridgeFacts({ language: "python", filePath: "web.py", content: src, tree: t.tree.rootNode })
      .filter((f: any) => f.mechanism === "http-contract" && f.role === "defines").map((f: any) => f.contractKey)
  }
  const faKeys = await routeKeys(`from fastapi import FastAPI, APIRouter\nrouter = APIRouter(prefix="/users")\n@router.get("/{id}")\ndef get_user(id): ...\napp = FastAPI()\napp.include_router(router, prefix="/api/v1")\n`)
  check("FastAPI include_router(prefix=) composes with APIRouter(prefix=)",
    faKeys.includes("GET /api/v1/users/{}"), JSON.stringify(faKeys))
  const flOverride = await routeKeys(`from flask import Flask, Blueprint\nbp = Blueprint("bp", __name__, url_prefix="/orders")\n@bp.route("/list", methods=["GET"])\ndef list_orders(): ...\napp = Flask(__name__)\napp.register_blueprint(bp, url_prefix="/api")\n`)
  check("Flask register_blueprint(url_prefix=) overrides the blueprint's own url_prefix",
    flOverride.includes("GET /api/list") && !flOverride.includes("GET /orders/list"), JSON.stringify(flOverride))
  const flOwn = await routeKeys(`from flask import Flask, Blueprint\nbp = Blueprint("bp", __name__, url_prefix="/orders")\n@bp.route("/list", methods=["GET"])\ndef list_orders(): ...\napp = Flask(__name__)\napp.register_blueprint(bp)\n`)
  check("Flask register_blueprint without url_prefix keeps the blueprint's own prefix",
    flOwn.includes("GET /orders/list"), JSON.stringify(flOwn))

  // PY-R5-XL03: Python HTTP client receivers beyond `requests.get`: a session object bound
  // from a client constructor (`s = requests.Session()`, `with requests.Session() as s:`,
  // `c = httpx.Client()`) still issues an http-contract request with a static path.
  const pySessionFacts = async (src: string): Promise<any[]> => {
    const t: any = await ASTEngine.parseTree("s.py", src)
    return extractBridgeFacts({ language: "python", filePath: "s.py", content: src, tree: t.tree.rootNode })
      .filter((f: any) => f.mechanism === "http-contract" && f.role === "requests")
  }
  const sessReq = await pySessionFacts(`import requests\ns = requests.Session()\ns.get("/api/items")\nwith requests.Session() as w:\n    w.post("/api/orders")\n`)
  check("requests.Session() receivers (assignment and with-block) issue static requests",
    sessReq.some((f: any) => f.contractKey === "GET /api/items") && sessReq.some((f: any) => f.contractKey === "POST /api/orders"),
    JSON.stringify(sessReq.map((f: any) => f.contractKey)))
  const notClient = await pySessionFacts(`obj.get("/api/not-http")\ndef helper(x): pass\nhelper.get("/api/x")\n`)
  check("an arbitrary receiver's .get('/...') is NOT a Python HTTP request",
    notClient.length === 0, JSON.stringify(notClient.map((f: any) => f.contractKey)))

  // PY-R6-XL01: residual Python web-route shapes — Starlette Route/WebSocketRoute, Django
  // path()/urlpatterns, Flask add_url_rule, Django Ninja @router.get + add_router prefix.
  const pyRoutes = async (src: string): Promise<any[]> => {
    const t: any = await ASTEngine.parseTree("web.py", src)
    return extractBridgeFacts({ language: "python", filePath: "web.py", content: src, tree: t.tree.rootNode })
      .filter((f: any) => f.mechanism === "http-contract" && f.role === "defines")
  }
  const starKeys = (await pyRoutes(`from starlette.routing import Route, WebSocketRoute\nfrom starlette.applications import Starlette\nroutes = [Route("/", homepage), Route("/users/{id}", user_handler, methods=["GET", "POST"]), WebSocketRoute("/ws", ws)]\n`)).map((f: any) => f.contractKey)
  check("Starlette Route(...) defines GET/POST and WebSocketRoute defines WS",
    starKeys.includes("GET /users/{}") && starKeys.includes("POST /users/{}") && starKeys.includes("WS /ws"), JSON.stringify(starKeys))
  const djKeys = (await pyRoutes(`from django.urls import path, include\nurlpatterns = [path("api/users/", views.user_list), path("api/orders/<int:pk>/", views.order_detail, name="order"), path("blog/", include("blog.urls"))]\n`)).map((f: any) => f.contractKey)
  check("Django path() defines routes with converters normalized and skips include()",
    djKeys.includes("GET /api/users") && djKeys.includes("GET /api/orders/{}") && djKeys.length === 2, JSON.stringify(djKeys))
  const flaskKeys = (await pyRoutes(`from flask import Flask\napp = Flask(__name__)\napp.add_url_rule("/api/items", "items", list_items, methods=["GET", "POST"])\n`)).map((f: any) => f.contractKey)
  check("Flask add_url_rule defines methods from the methods= list", flaskKeys.includes("GET /api/items") && flaskKeys.includes("POST /api/items"), JSON.stringify(flaskKeys))
  const ninjaKeys = (await pyRoutes(`from ninja import NinjaAPI, Router\nrouter = Router()\n@router.get("/users")\ndef list_users(request): ...\napi = NinjaAPI()\napi.add_router("/api/", router)\n`)).map((f: any) => f.contractKey)
  check("Django Ninja add_router(prefix, router) composes the router's route",
    ninjaKeys.includes("GET /api/users"), JSON.stringify(ninjaKeys))
  const aioKeys = (await pyRoutes(`from aiohttp import web\nroutes = web.RouteTableDef()\n@routes.get("/api/items")\nasync def items(request): ...\n`)).map((f: any) => f.contractKey)
  check("aiohttp RouteTableDef @routes.get defines the route", aioKeys.includes("GET /api/items"), JSON.stringify(aioKeys))
  const rePathKeys = (await pyRoutes(`from django.urls import re_path\nurlpatterns = [re_path(r"^api/(?P<id>\\d+)/$", views.get)]\n`)).map((f: any) => f.contractKey)
  check("Django re_path with regex metacharacters emits no fabricated route", rePathKeys.length === 0, JSON.stringify(rePathKeys))

  // PY-R6-XL02/03: os.popen / os.exec* / os.spawn* script literals and Python gRPC stub requests.
  const osSpawn = (await (async () => {
    const t: any = await ASTEngine.parseTree("s.py", `import os\nos.popen("python3 tools/b.py")\nos.execv("/usr/bin/python3", ["python3", "tools/run.py"])\nos.spawnv(os.P_WAIT, "python3", ["python3", "tools/a.py"])\n`)
    return extractBridgeFacts({ language: "python", filePath: "s.py", content: "", tree: t.tree.rootNode }).filter((f: any) => f.mechanism === "subprocess").map((f: any) => f.to?.name)
  })())
  check("os.popen / os.execv / os.spawnv script literals are subprocess facts",
    osSpawn.includes("tools/b.py") && osSpawn.includes("tools/run.py") && osSpawn.includes("tools/a.py"), JSON.stringify(osSpawn))
  const grpcReq = (await (async () => {
    const t: any = await ASTEngine.parseTree("c.py", `import grpc\nfrom pkg import user_pb2, user_pb2_grpc\ndef call():\n    ch = grpc.insecure_channel("localhost:50051")\n    stub = user_pb2_grpc.UserServiceStub(ch)\n    return stub.GetUser(user_pb2.GetUserRequest())\n`)
    return extractBridgeFacts({ language: "python", filePath: "c.py", content: "", tree: t.tree.rootNode }).filter((f: any) => f.mechanism === "http-contract" && f.role === "requests").map((f: any) => f.contractKey)
  })())
  check("a generated *Stub(channel) variable's RPC call is a gRPC request (bare /Service/Rpc)",
    grpcReq.includes("POST /UserService/GetUser"), JSON.stringify(grpcReq))
  const grpcBad = (await (async () => {
    const t: any = await ASTEngine.parseTree("c.py", `some_obj.GetUser()\n`)
    return extractBridgeFacts({ language: "python", filePath: "c.py", content: "", tree: t.tree.rootNode }).filter((f: any) => f.mechanism === "http-contract")
  })())
  check("a non-stub receiver's .GetUser() is NOT a gRPC request", grpcBad.length === 0, JSON.stringify(grpcBad))

  // PY-R7-XL01: a shell command string with quoted command after -c
  // (`sh -c 'python3 tools/x.py'` / `exec('sh -c "python3 tools/x.py"')`) strips the quote
  // and resolves the script token + language.
  const shQuote = (await (async () => {
    const t: any = await ASTEngine.parseTree("run.ts", `import { exec } from "node:child_process"\nexec("sh -c 'python3 tools/z.py'")\nexec('sh -c "python3 tools/y.py"')\n`)
    return extractBridgeFacts({ language: "typescript", filePath: "run.ts", content: "", tree: t.tree.rootNode }).filter((f: any) => f.mechanism === "subprocess")
  })())
  check("quoted sh -c command resolves the script token without the quote and infers python",
    shQuote.length === 2 && shQuote.every((f: any) => f.targetLanguage === "python") &&
      shQuote.map((f: any) => f.to?.name).sort().join(",") === "tools/y.py,tools/z.py",
    JSON.stringify(shQuote.map((f: any) => [f.to?.name, f.targetLanguage])))

  // PY-R7-XL03: JS `spawn("python3", ["-m", "pkg.mod"])` — a module invocation, not a script.
  const jsMod = (await (async () => {
    const t: any = await ASTEngine.parseTree("run.ts", `import { spawn } from "node:child_process"\nspawn("python3", ["-m", "pkg.mod"])\n`)
    return extractBridgeFacts({ language: "typescript", filePath: "run.ts", content: "", tree: t.tree.rootNode }).filter((f: any) => f.mechanism === "subprocess")
  })())
  check("JS spawn python -m pkg.mod resolves to pkg/mod.py with python language",
    jsMod.some((f: any) => f.to?.name === "pkg/mod.py" && f.targetLanguage === "python"), JSON.stringify(jsMod.map((f: any) => [f.to?.name, f.targetLanguage])))

  // PY-R7-XL04: ctypes `cdll.LoadLibrary` / `windll.LoadLibrary` dotted-LoadLibrary spellings.
  const ctypesDots = (await (async () => {
    const t: any = await ASTEngine.parseTree("ffi.py", `import ctypes\nlib = ctypes.cdll.LoadLibrary("libfoo.so")\nfn = lib.foo\nk = ctypes.windll.LoadLibrary("kernel32.dll")\nfn2 = k.GetProcAddress\n`)
    return extractBridgeFacts({ language: "python", filePath: "ffi.py", content: "", tree: t.tree.rootNode }).filter((f: any) => f.mechanism === "ffi")
  })())
  check("ctypes.cdll.LoadLibrary / windll.LoadLibrary bind the native symbol",
    ctypesDots.some((f: any) => f.contractKey === "foo") && ctypesDots.some((f: any) => f.contractKey === "GetProcAddress"),
    JSON.stringify(ctypesDots.map((f: any) => f.contractKey)))
  const ctypesFind = (await (async () => {
    const t: any = await ASTEngine.parseTree("ffi.py", `import ctypes\n_LIBC = ctypes.cdll.LoadLibrary(ctypes.util.find_library('c'))\nval = _LIBC.getspnam(b"x")\n`)
    return extractBridgeFacts({ language: "python", filePath: "ffi.py", content: "", tree: t.tree.rootNode }).filter((f: any) => f.mechanism === "ffi")
  })())
  check("ctypes.cdll.LoadLibrary(find_library('c')) binds getspnam",
    ctypesFind.some((f: any) => f.contractKey === "getspnam"), JSON.stringify(ctypesFind.map((f: any) => f.contractKey)))

  // PY-R7-XL02: Django include() literal module names are file-level import-path dependencies
  // (blog.urls -> blog/urls.py) while include() itself is still not a route path; a plain
  // non-module name is refused.
  const djInc = (await (async () => {
    const t: any = await ASTEngine.parseTree("urls.py", `from django.urls import path, include\nurlpatterns = [path("blog/", include("blog.urls")), path("api/", include(("api.urls", "api"), namespace="api")), path("x/", include("plainname"))]\n`)
    return extractBridgeFacts({ language: "python", filePath: "urls.py", content: "", tree: t.tree.rootNode }).filter((f: any) => f.mechanism === "import-path").map((f: any) => f.to?.name)
  })())
  check("Django include('blog.urls') / include(('api.urls','api')) emit import-path module targets and refuse a bare name",
    djInc.includes("blog/urls.py") && djInc.includes("api/urls.py") && !djInc.some((n: string) => n === "plainname.py"),
    JSON.stringify(djInc))

  // Negative (TypeScript lane, TS-B3-001 class): a CLIENT call `api.get('/x')` is a request,
  // never a route DEFINITION — a definition needs a handler argument (`app.get('/x', h)`).
  // A definition fact here would register the client function as the server side and make a
  // foreign client bridge to another client across families.
  const apiTree: any = await ASTEngine.parseTree("api.ts", `async function loadB(){ return api.get('/api/b') }\napp.get('/api/a', h)\nexport function h(){}\n`)
  const apiFacts: any[] = extractBridgeFacts({ language: "typescript", filePath: "api.ts", content: "", tree: apiTree.tree.rootNode })
  const apiClientAsDef = apiFacts.filter((f: any) => f.role === "defines" && (f.from?.name === "/api/b"))
  const apiClientReq = apiFacts.filter((f: any) => f.role === "requests" && (f.to?.name === "/api/b"))
  check("a client api.get('/x') is a request, not a route definition", apiClientAsDef.length === 0 && apiClientReq.length === 1, JSON.stringify(apiFacts))
  check("a server app.get('/x', handler) still defines a route", apiFacts.some((f: any) => f.role === "defines" && f.from?.name === "/api/a"), JSON.stringify(apiFacts))

  // TypeScript NestJS decorator routes and CommonJS require facts (lead round-3 add-on).
  const nestTree: any = await ASTEngine.parseTree("users.controller.ts",
    `@Controller('users')\nexport class UsersController {\n  @Get(':id')\n  findOne() {}\n}\nconst tool = require('./tool.py')\n`)
  const nestFacts: any[] = extractBridgeFacts({ language: "typescript", filePath: "users.controller.ts", content: "", tree: nestTree.tree.rootNode })
  check("a NestJS @Controller/@Get decorator pair defines a composed route",
    nestFacts.some((f: any) => f.mechanism === "http-contract" && f.role === "defines" && f.contractKey === "GET /users/{}" && f.to?.name === "findOne"),
    JSON.stringify(nestFacts))
  check("a CommonJS require('./tool.py') yields an import-path fact",
    nestFacts.some((f: any) => f.mechanism === "import-path" && f.role === "imports" && f.to?.name === "./tool.py"),
    JSON.stringify(nestFacts))

  // Dynamic import() and `export ... from` re-exports load a project module the same way an
  // import does; both must contribute an import-path fact (XL-C-003).
  const dynTree: any = await ASTEngine.parseTree("dyn.ts",
    `export async function load(){ const m = await import('./tool.py'); return m }\n`)
  const dynFacts: any[] = extractBridgeFacts({ language: "typescript", filePath: "dyn.ts", content: "", tree: dynTree.tree.rootNode })
  check("a dynamic import('./tool.py') yields an import-path fact",
    dynFacts.some((f: any) => f.mechanism === "import-path" && f.to?.name === "./tool.py"), JSON.stringify(dynFacts))
  const reexpTree: any = await ASTEngine.parseTree("reexp.ts",
    `export { x } from './util'\nexport * from './util2'\n`)
  const reexpFacts: any[] = extractBridgeFacts({ language: "typescript", filePath: "reexp.ts", content: "", tree: reexpTree.tree.rootNode })
  check("an export { x } from './util' re-export yields an import-path fact",
    reexpFacts.some((f: any) => f.mechanism === "import-path" && f.to?.name === "./util"), JSON.stringify(reexpFacts))

  // Framework route-file conventions (TS-C4-002): SvelteKit `+server.ts` exports per-verb
  // handlers like Next.js app-router `route.ts`; only EXPORTED handlers are routes (an
  // unexported helper named GET inside the same file is not an HTTP handler).
  const svelteTree: any = await ASTEngine.parseTree("src/routes/api/users/[id]/+server.ts",
    `export async function GET({ params }) { return json({}) }\n` +
      `export const POST = async (event) => new Response("ok")\n` +
      `function DELETE() { return new Response(null) }\n`)
  const svelteFacts: any[] = extractBridgeFacts({ language: "typescript", filePath: "src/routes/api/users/[id]/+server.ts", content: "", tree: svelteTree.tree.rootNode })
  check("a SvelteKit +server.ts exported GET/POST defines the composed route",
    svelteFacts.some((f: any) => f.mechanism === "http-contract" && f.role === "defines" && f.contractKey === "GET /api/users/{}" && f.to?.name === "GET") &&
      svelteFacts.some((f: any) => f.contractKey === "POST /api/users/{}"),
    JSON.stringify(svelteFacts))
  check("a SvelteKit unexported helper named DELETE is NOT a route",
    !svelteFacts.some((f: any) => f.contractKey === "DELETE /api/users/{}"), JSON.stringify(svelteFacts))

  // A wildcard route method (Express app.all / NestJS @All) answers every verb and must pair
  // with a specific-method request — the key must normalize to the `*` wildcard, not `ALL`.
  const { routeContractKey, routeKeyMatches, normalizeBridgeMethod } = await import(join(ROOT, "src/ast/bridge-contract.ts"))
  const allKey = routeContractKey("all", "/api/x")
  const getKey = routeContractKey("GET", "/api/x")
  check("app.all/@All normalizes to the wildcard and matches a GET request",
    normalizeBridgeMethod("ALL") === null && allKey === "* /api/x" && getKey === "GET /api/x" &&
      routeKeyMatches(allKey!, getKey!),
    `ALL=${normalizeBridgeMethod("ALL")} all=${allKey} get=${getKey}`)

  // XL-C-001: a `candidate` fact must NEVER pair — the contract says "If the only evidence is
  // a shared name, the fact must be `candidate` and must not pair." Proves BOTH pairing paths
  // (the cross-family defines×requests join and the self-pairing file facts) refuse a candidate.
  const { pairBridgeFacts } = await import(join(ROOT, "src/ast/bridge-contract.ts"))
  const candidatePair = pairBridgeFacts([
    { id: "c1", language: "typescript", fact: { mechanism: "http-contract", role: "defines", evidenceKind: "ast", certainty: "candidate", from: { kind: "route", name: "/api/x", method: "GET", file: "a.ts" }, to: { kind: "symbol", name: "h", file: "a.ts" }, contractKey: "GET /api/x" } },
    { id: "c2", language: "python", fact: { mechanism: "http-contract", role: "requests", evidenceKind: "ast", certainty: "candidate", from: { kind: "symbol", name: "c", file: "b.py" }, to: { kind: "route", name: "/api/x", method: "GET", file: "b.py" }, contractKey: "GET /api/x" } },
  ] as any)
  check("a candidate-certainty fact never pairs (http-contract)", candidatePair.length === 0, JSON.stringify(candidatePair))
  const candidateSelf = pairBridgeFacts([
    { id: "c3", language: "typescript", fact: { mechanism: "subprocess", role: "spawns", evidenceKind: "ast", certainty: "candidate", from: { kind: "symbol", name: "run", file: "a.ts" }, to: { kind: "file", name: "tool.py", file: "tool.py" }, targetLanguage: "python" } },
  ] as any)
  check("a candidate-certainty fact never self-pairs (subprocess)", candidateSelf.length === 0, JSON.stringify(candidateSelf))

  // TS-C4-006: a self-pair names a target FILE, and when the project file census is
  // supplied the target must exist in it. An import specifier for an external package
  // (`dayjs/plugin/localeData.js`) or an unresolved glob in a config must not become a
  // cross-language `import-path` link to a file the project does not contain.
  const importToExternal = pairBridgeFacts([
    { id: "i1", language: "typescript", fact: { mechanism: "import-path", role: "imports", evidenceKind: "import-row", certainty: "declared", from: { kind: "file", name: "src/a.ts", file: "src/a.ts" }, to: { kind: "file", name: "dayjs/plugin/localeData.js", file: "dayjs/plugin/localeData.js" } } },
  ] as any, { knownFiles: new Set(["src/a.ts", "src/b.js"]) })
  check("an import-path fact to a file absent from the census does not link", importToExternal.length === 0, JSON.stringify(importToExternal))
  const importToPresent = pairBridgeFacts([
    { id: "i2", language: "typescript", fact: { mechanism: "import-path", role: "imports", evidenceKind: "import-row", certainty: "declared", from: { kind: "file", name: "src/a.ts", file: "src/a.ts" }, to: { kind: "file", name: "src/b.py", file: "src/b.py" } } },
  ] as any, { knownFiles: new Set(["src/a.ts", "src/b.py"]) })
  check("an import-path fact to a file present in the census still links (cross-family)", importToPresent.length === 1 && importToPresent[0]?.mechanism === "import-path", JSON.stringify(importToPresent))
  const importRelativePresent = pairBridgeFacts([
    { id: "i3", language: "typescript", fact: { mechanism: "import-path", role: "imports", evidenceKind: "import-row", certainty: "declared", from: { kind: "file", name: "src/a.ts", file: "src/a.ts" }, to: { kind: "file", name: "./b.py", file: "./b.py" } } },
  ] as any, { knownFiles: new Set(["src/a.ts", "src/b.py"]) })
  check("a relative import-path target resolves against the importer's directory for the census", importRelativePresent.length === 1, JSON.stringify(importRelativePresent))

  // TS-C5-002: an extensionless import specifier names a project file through the ordinary
  // extension/index resolution (`.ts` before `.vue`, directory `index.*` last). Before this,
  // only an exact path or a relative path linked, so a Vue SFC importing a TS composable as
  // `./constants` produced NO link (measured element-plus: 2 of 597 vue→typescript imports).
  const censusExt = new Set(["src/Comp.vue", "src/constants.ts", "src/util.ts", "src/index.ts", "src/alert.ts", "src/alert.vue", "src/dir/index.ts"])
  const extFacts = (id: string, fromFile: string, toName: string, lang = "vue") => ({
    id,
    language: lang,
    fact: { mechanism: "import-path", role: "imports", evidenceKind: "import-row", certainty: "declared", from: { kind: "file", name: fromFile, file: fromFile }, to: { kind: "file", name: toName, file: toName } },
  })
  const extResolved = pairBridgeFacts([extFacts("e1", "src/Comp.vue", "./constants")] as any, { knownFiles: censusExt })
  check("an extensionless Vue→TS import resolves to the target file and links (TS-C5-002)", extResolved.length === 1 && extResolved[0]?.requestLanguage === "typescript", JSON.stringify(extResolved))
  const extAmbig = pairBridgeFacts([extFacts("e2", "src/Comp.vue", "./alert")] as any, { knownFiles: censusExt })
  check("an ambiguous stem resolves in the declared order (.ts before .vue): alert -> alert.ts (cross-family link)", extAmbig.length === 1 && extAmbig[0]?.requestLanguage === "typescript", JSON.stringify(extAmbig))
  const extIndex = pairBridgeFacts([extFacts("e3", "src/Comp.vue", "./dir")] as any, { knownFiles: censusExt })
  check("a directory import resolves to its index file and links", extIndex.length === 1 && extIndex[0]?.requestLanguage === "typescript", JSON.stringify(extIndex))
  const extMissing = pairBridgeFacts([extFacts("e4", "src/Comp.vue", "./does-not-exist")] as any, { knownFiles: censusExt })
  check("an extensionless specifier with no candidate file still produces no link", extMissing.length === 0, JSON.stringify(extMissing))
  const extVueOnly = pairBridgeFacts([extFacts("e5", "src/index.ts", "./Comp", "typescript")] as any, { knownFiles: censusExt })
  check("an extensionless same-family target (ts -> Comp.vue is cross-family, ok; ts -> util is same-family) links only cross-family", extVueOnly.length === 1 && extVueOnly[0]?.requestLanguage === "vue", JSON.stringify(extVueOnly))

  // TS-C5-006: a code file importing a JSON/YAML data file is a real import row naming a
  // real project file; the target's language must infer so the self-pair forms.
  const { inferLanguageFromFile } = await import(join(ROOT, "src/ast/bridge-contract.ts"))
  check("inferLanguageFromFile maps json and yaml targets", inferLanguageFromFile("package.json") === "json" && inferLanguageFromFile("x.yml") === "yaml")
  const jsonImport = pairBridgeFacts(
    [extFacts("j1", "scripts/gen-version.ts", "../packages/element-plus/package.json", "typescript")] as any,
    { knownFiles: new Set(["scripts/gen-version.ts", "packages/element-plus/package.json"]) },
  )
  check("a TS import of a JSON data file links (typescript -> json)", jsonImport.length === 1 && jsonImport[0]?.requestLanguage === "json", JSON.stringify(jsonImport))

  db.close()
  report()
  rmSync(work, { recursive: true, force: true })
}

function report(): void {
  console.log(`\n${checks - failures.length}/${checks} passed`)
  if (failures.length > 0) {
    console.log(`FAILURES:\n  ${failures.join("\n  ")}`)
    process.exit(1)
  }
}

await main()
