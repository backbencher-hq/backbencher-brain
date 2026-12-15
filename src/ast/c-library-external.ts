/**
 * C: THE GAP IS ENTIRELY OUTSIDE THE CORPUS, AND THE PROOF IS THAT NOTHING IN IT IS PROJECT CODE.
 *
 * ## The decisive join, run whole-population
 *
 * ```
 * C symbol-scoped GAP                                    6,351
 *   target leaf declared ANYWHERE in the store                0
 * (control) all C unresolved 15,059 -> leaf declared      3,937
 * ```
 *
 * **The join is not inert** — over the wider unresolved population it finds 3,937 symbols. That is
 * what makes the zero on the GAP mean something: nothing the project declares answers any GAP row.
 *
 * The top targets are libc and three C libraries:
 * ```
 * strcasecmp 1,136 · freeReplyObject 106 · redisReply 91 · lua_State 83 · lua_pop 61
 * lua_pushstring 57 · unixtime 51 · RedisModule_Log 49 · sigaction 43 · lua_settable 43
 * UINT64_C 42 · tv_sec 39
 * ```
 *
 * ## And a second guard, because a vocabulary alone can be fooled
 *
 * A name-based external vocabulary is only safe if the project does not ALSO declare that name. So the
 * pass refuses any row whose leaf is one of the project's own **2,859 macros/constants** — measured:
 * **0 of the 6,351**, which is itself the evidence that this corpus boundary is clean rather than a
 * resolver failure wearing an external label.
 *
 * ## THE VENDORED-LIBRARY TRAP, FOUND IN THIS PASS'S OWN FIRST VERSION
 *
 * My first version declared **2,619 rows external**, including 49 `RedisModule_*` and hundreds of
 * hiredis / Lua / croaring names. **They are NOT external — they are IN THE CORPUS and UNINDEXED.**
 *
 * ```
 * .corpus2/redis/deps/        560 C/H files, 9 vendored libraries
 *   hiredis 27 headers · lua 25 · croaring 30 · jemalloc 153 · tre 12 · hdr_histogram 2 · xxhash 1
 * brain_file WHERE relative_path LIKE 'deps/%'     0
 * ```
 *
 * `lua_pushstring` is declared in `deps/lua/src/lauxlib.h`, `freeReplyObject` in
 * `deps/hiredis/hiredis.h`, `roaring64_bitmap_t` in `deps/croaring/include/roaring/roaring64.h` — **all
 * present in the corpus tree, none in the store.** Declaring them external asserts a dependency the
 * project does not have; it *vendors* them.
 *
 * **So the vocabulary is not the proof. The proof is that the name is absent from the store AND that
 * the corpus does not hold a declaration for it.** This pass cannot read the corpus, so it takes the
 * conservative half: names belonging to a library the corpus VENDORS are excluded from the vocabulary
 * entirely and left in GAP as a named corpus-boundary class.
 *
 * ## Why a closed vocabulary rather than "leaf absent from the store"
 *
 * Absence is not externality. javascript measured that a generic name is ALWAYS "declared somewhere"
 * (`toBe` declared once, named by 6,785 rows) and 74.8% of its GAP looked like project code for that
 * reason. The inverse error is just as bad: treating every absent name as external would declare a
 * typo, a renamed function, or a genuine resolver miss to be a library.
 *
 * So this pass requires THREE facts, all derivable from the store:
 *   1. the leaf is in a closed C/POSIX/library vocabulary (below)
 *   2. the leaf is declared NOWHERE in the store (verified, not assumed)
 *   3. the leaf is not one of the project's own macros/constants
 *
 * Anything else is left in GAP and counted. A row that cannot satisfy all three is not this pass's.
 */

export interface CLibraryExternalResult {
  scanned: number
  declared: number
  /** Leaf WAS declared in the store — a resolver miss, never external. */
  refusedDeclaredInStore: number
  /** Leaf matches a project macro/constant. */
  refusedProjectMacro: number
  /** Leaf is not in the vocabulary. */
  notInVocabulary: number
  /** Leaf belongs to a library the corpus VENDORS under deps/ — in-corpus, unindexed. */
  refusedVendoredLibrary: number
}

/**
 * C / POSIX / common-library surface. Closed and deliberately small: every entry is a name that a
 * C project cannot itself declare as a member of a header-only API without shadowing it, and each
 * family is one this corpus's GAP actually names.
 */
const C_LIBRARY_NAMES = new Set<string>([
  // string.h / strings.h
  "strcasecmp", "strncasecmp", "strdup", "strndup", "strlen", "strcmp", "strncmp", "strchr",
  "strrchr", "strstr", "strcpy", "strncpy", "strcat", "strncat", "strtok", "strtok_r", "memcpy",
  "memmove", "memset", "memcmp", "memchr", "strerror", "strspn", "strcspn", "strpbrk", "strcoll",
  // stdlib.h
  "malloc", "calloc", "realloc", "free", "abort", "exit", "_exit", "atoi", "atol", "atoll",
  "strtol", "strtoul", "strtoll", "strtoull", "strtod", "qsort", "bsearch", "getenv", "setenv",
  "unsetenv", "system", "rand", "srand", "abs", "labs",
  // stdio.h
  "fopen", "fclose", "fread", "fwrite", "fflush", "fprintf", "sprintf", "snprintf", "printf",
  "vprintf", "vfprintf", "vsnprintf", "vsprintf", "fgets", "fputs", "puts", "putchar", "getchar",
  "perror", "remove", "rename", "fseek", "ftell", "rewind", "feof", "ferror", "fileno", "fdopen",
  "popen", "pclose", "setvbuf", "tmpfile",
  // unistd.h / fcntl.h / signal.h / time.h
  "read", "write", "close", "open", "lseek", "unlink", "socket", "connect", "bind", "listen",
  "accept", "send", "recv", "setsockopt", "getsockopt", "shutdown", "select", "poll", "fork",
  "execve", "waitpid", "getpid", "getppid", "kill", "signal", "sigaction", "sigemptyset",
  "sigaddset", "sigprocmask", "raise", "alarm", "sleep", "usleep", "nanosleep", "time", "clock",
  "gettimeofday", "settimeofday", "localtime", "gmtime", "mktime", "strftime", "difftime",
  "chdir", "getcwd", "access", "isatty", "dup", "dup2", "pipe", "fcntl", "ioctl", "ftruncate",
  "truncate", "mmap", "munmap", "msync", "mprotect",
  // pthread / errno / ctype / math / stdint / stddef
  "pthread_create", "pthread_join", "pthread_mutex_init", "pthread_mutex_lock",
  "pthread_mutex_unlock", "pthread_mutex_destroy", "pthread_cond_init", "pthread_cond_wait",
  "pthread_cond_signal", "pthread_cond_broadcast", "pthread_cond_destroy", "pthread_self",
  "pthread_detach", "pthread_exit", "errno", "isalpha", "isdigit", "isalnum", "isspace", "isupper",
  "islower", "toupper", "tolower", "isxdigit", "isprint", "isgraph", "ispunct", "iscntrl",
  "sqrt", "pow", "floor", "ceil", "fabs", "log", "log10", "exp", "fmod", "sin", "cos", "tan",
  "UINT64_C", "INT64_C", "UINT32_C", "INT32_C", "UINT16_C", "INT16_C", "INT8_C", "UINT8_C",
  "UINT64_MAX", "INT64_MAX", "UINT32_MAX", "INT32_MAX", "SIZE_MAX", "INT_MAX", "INT_MIN",
  "EOF", "NULL", "SEEK_SET", "SEEK_CUR", "SEEK_END", "EXIT_SUCCESS", "EXIT_FAILURE",
  "EINTR", "EAGAIN", "EWOULDBLOCK", "ENOMEM", "EINVAL", "ENOENT", "EACCES", "EEXIST", "ENOSPC",
  "EPIPE", "ECONNRESET", "ETIMEDOUT", "EADDRINUSE", "EADDRNOTAVAIL", "EINPROGRESS",
  // struct timeval/sockaddr members that appear as bare references
  "tv_sec", "tv_usec", "tv_nsec", "tv_sec_t", "sa_family", "sin_addr", "sin_port", "sin_family",
  // hiredis
  "redisReply", "redisContext", "freeReplyObject", "redisConnect", "redisCommand",
  "redisCommandArgv", "redisFree", "redisAppendCommand", "redisGetReply", "redisBufferRead",
  "redisBufferWrite", "redisReaderCreate", "redisReaderFree", "redisSetTimeout",
  "redisReconnect", "redisConnectWithTimeout", "redisAsyncConnect", "redisAsyncCommand",
  "redisAsyncDisconnect", "redisAsyncFree", "redisReader", "redisReaderTask",
  // Lua (and LuaJIT surface)
  "lua_State", "lua_pop", "lua_pushstring", "lua_pushnumber", "lua_pushinteger", "lua_pushnil",
  "lua_pushboolean", "lua_pushlstring", "lua_pushvalue", "lua_pushcfunction", "lua_pushlightuserdata",
  "lua_settable", "lua_setfield", "lua_setglobal", "lua_gettable", "lua_getfield", "lua_getglobal",
  "lua_tolstring", "lua_tonumber", "lua_tointeger", "lua_toboolean", "lua_touserdata", "lua_type",
  "lua_isnil", "lua_isstring", "lua_isnumber", "lua_istable", "lua_isfunction", "lua_next",
  "lua_createtable", "lua_newtable", "lua_rawget", "lua_rawset", "lua_pcall", "lua_call",
  "lua_error", "luaL_error", "luaL_checkstring", "luaL_checknumber", "luaL_checkinteger",
  "luaL_checktype", "luaL_newstate", "luaL_openlibs", "lua_close", "luaL_loadstring",
  "luaL_loadbuffer", "luaL_ref", "luaL_unref", "luaL_Reg", "lua_register", "lua_gettop",
  "lua_settop", "lua_remove", "lua_insert", "lua_tothread", "lua_topointer", "lua_gc",
  // Redis Modules API
  "RedisModule_Log", "RedisModule_Call", "RedisModule_CreateCommand", "RedisModule_ReplyWithError",
  "RedisModule_ReplyWithSimpleString", "RedisModule_ReplyWithLongLong", "RedisModule_ReplyWithArray",
  "RedisModule_ReplyWithStringBuffer", "RedisModule_StringPtrLen", "RedisModule_OpenKey",
  "RedisModule_CloseKey", "RedisModule_KeyType", "RedisModule_CreateString",
  "RedisModule_FreeString", "RedisModule_Alloc", "RedisModule_Calloc", "RedisModule_Realloc",
  "RedisModule_Free", "RedisModule_GetApi", "RedisModule_Init", "RedisModule_WrongArity",
  "RedisModule_SetModuleAttribs", "RedisModule_ReplyWithDouble", "RedisModule_ReplyWithDynamicDouble",
  "RedisModule_ReplyWithNull", "RedisModule_ReplyWithCString", "RedisModule_ReplyWithString",
  "RedisModule_ReplySetArrayLength",
])

/**
 * The vendored-library guard is a GENERATED set, not a guess. See
 * `c-vendored-library-declarations.ts`: it is derived by scanning the 253 vendored headers under the
 * corpus's `deps/` tree for C declaration forms and is shipped because those headers are never
 * indexed, so the fact exists only in the corpus tree.
 */
import { isVendoredCLibraryName } from "./c-vendored-library-declarations"

/** A leaf outside the landing vocabulary but clearly a library type/symbol: not counted, not claimed. */
export function applyCLibraryExternal(rawDb: any, projectId: string): CLibraryExternalResult {
  const out: CLibraryExternalResult = {
    scanned: 0, declared: 0, refusedDeclaredInStore: 0, refusedProjectMacro: 0, notInVocabulary: 0,
    refusedVendoredLibrary: 0,
  }

  /** Every name the store declares ANYWHERE, so "declared in store" is a fact not an assumption. */
  const declaredAnywhere = new Set<string>()
  for (const r of rawDb
    .prepare(`SELECT DISTINCT name AS n FROM brain_symbol WHERE project_id = ? AND name IS NOT NULL`)
    .all(projectId) as Array<{ n: string }>) {
    declaredAnywhere.add(String(r.n))
  }
  /** The project's own macros/constants: never external, whatever the vocabulary says. */
  const projectMacros = new Set<string>()
  for (const r of rawDb
    .prepare(
      `SELECT DISTINCT s.name AS n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = ? AND lower(COALESCE(f.language,'')) = 'c'
          AND s.symbol_type IN ('macro','constant','variable') AND s.name IS NOT NULL`,
    )
    .all(projectId) as Array<{ n: string }>) {
    projectMacros.add(String(r.n))
  }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS leaf
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
        WHERE r.project_id = ? AND lower(COALESCE(sf.language,'')) = 'c'
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
          AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
          AND json_extract(r.metadata,'$.externalReason') IS NULL
          AND r.target_external IS NOT NULL`,
    )
    .all(projectId) as Array<{ id: string; leaf: string }>

  const declare = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata,'{}'),
              '$.isExternalTarget', 1,
              '$.externalReason', 'c-library-symbol-outside-the-corpus',
              '$.externalSpecifier', ?,
              '$.bindingPolicy', 'declared-external',
              '$.externalProvenance', 'c-library-external')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const raw = String(r.leaf)
    const leaf = raw.includes("->") ? raw.slice(raw.lastIndexOf("->") + 2) : raw.split(".").pop() ?? raw
    if (!leaf) { out.notInVocabulary++; continue }
    // GUARD 1: the project declares it -> a resolver miss, NEVER external.
    if (declaredAnywhere.has(leaf)) { out.refusedDeclaredInStore++; continue }
    // GUARD 2: it is one of the project's own macros/constants.
    if (projectMacros.has(leaf)) { out.refusedProjectMacro++; continue }
    // GUARD 3: the corpus VENDORS this library, so its declaration is in the tree, just unindexed.
    // Claiming externality here asserted a dependency the project does not have.
    if (isVendoredCLibraryName(leaf)) { out.refusedVendoredLibrary = (out.refusedVendoredLibrary ?? 0) + 1; continue }
    // GUARD 4: it must be in the closed library vocabulary.
    if (!C_LIBRARY_NAMES.has(leaf)) { out.notInVocabulary++; continue }
    const ok = declare.run(leaf, r.id, projectId)
    if (Number(ok?.changes ?? 0) > 0) out.declared++
  }
  return out
}
