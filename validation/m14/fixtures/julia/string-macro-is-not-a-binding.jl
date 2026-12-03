# `var"…"` IS a binding name; any OTHER prefixed string is a string MACRO and names no binding.
#
# MEASURED 2026-12-02 (pass 3): `fieldPath` returned `node.text.trim()` for EVERY prefixed
# string, so a string-macro construction was published as a callee name:
#
#     calls  term -> MIME"text/plain"     (julia stdlib/Markdown/src/render/terminal/render.jl:210)
#
# A target carrying a quote character cannot be an identifier. This was the ONLY unexplained
# edge left in julia's whole 3,797-row differential, and the ORACLE had the rule right — the
# analyzer was the side fabricating. The same file already stated the correct rule 80 lines
# earlier (`:2999`), so one branch applied narrowly what another applied to every prefix.

mutable struct Sink
    seen::Vector{Any}
end

# A string macro used as a TYPE (the real corpus shape). The tree supports a `references`
# row to the type base `MIME`; it does NOT support a `calls` row to `MIME"text/plain"`.
showit(io, x) = show(io, MIME"text/plain"(), x)

# A `var"…"` binding genuinely IS a name, with quotes and all — it must still be published.
function var"#oddly-named#"(x)
    x
end

const MIMEREF = MIME"text/plain"

function run()
    var"#oddly-named#"(1)
    showit(nothing, 1)
end
