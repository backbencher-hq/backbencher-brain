# Shared environment for bb_ask probes.
#
#   source validation/tools/bb_ask/work/ask-env.sh
#
# WHY THIS FILE EXISTS: the workspace data dir (validation/tools/bb_ask/bbdata-ro)
# symlinks ~/.bb/projects so the CLI can READ the real indexes, but it deliberately
# has no config.json — copying the provider key into the repo tree would put a
# secret in version control. The embedding provider is therefore resolved from the
# user's own ~/.bb/config.json AT CALL TIME and exported, never printed, never
# written to disk. A shell that does not source this file still verifies every
# lexical property; it simply cannot reach the vector arm (reason=no-query-vector).
#
# SampleApp is READ-ONLY. Never run `bb index` against it.

export REPO="<corpus-root>/mcp/backbencher-brain"
export BB_DATA_DIR="$REPO/validation/tools/bb_ask/bbdata-ro"
export BB_NO_AUTO_REFRESH=1
export SAMPLEAPP="<corpus-root>/SampleApp"
export SAMPLEAPP_ID="7baab08fedaf7aa67a927f3908243a282e890c15"

# The provider settings, read from the user's config, never echoed.
_ask_cfg="$HOME/.bb/config.json"
if [ -f "$_ask_cfg" ]; then
  export BB_EMBEDDING_BASE_URL="$(node -e 'const c=require(process.argv[1]);process.stdout.write(c.embedding_base_url||"")' "$_ask_cfg" 2>/dev/null)"
  export BB_EMBEDDING_MODEL="$(node -e 'const c=require(process.argv[1]);process.stdout.write(c.embedding_model||"")' "$_ask_cfg" 2>/dev/null)"
  export BB_EMBEDDING_API_KEY="$(node -e 'const c=require(process.argv[1]);process.stdout.write(c.embedding_api_key||"")' "$_ask_cfg" 2>/dev/null)"
fi
unset _ask_cfg

ask() { npx tsx "$REPO/src/cli/index.ts" tool bb_ask --dir "${ASK_DIR:-$SAMPLEAPP}" --args "$1"; }

# Read-only SQL against the SampleApp index.
askdb() { sqlite3 "file:$HOME/.bb/projects/$SAMPLEAPP_ID/brain.db?mode=ro" "$1"; }
