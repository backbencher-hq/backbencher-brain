# A `Base` extension is the single most common declaration in real julia: a package adds a method
# to a `Base` generic function that already exists. The declaration is written QUALIFIED — the
# binding's name is `Base.length` — while the call site is BARE — `length(df)` — because `using
# Base` puts the leaf in scope at every call site in the language.
#
# THE DEFECT THIS PINIONS: the analyzer publishes the symbol with the qualified spelling as its
# NAME (`Base.length`), so the project's key space holds `Base.length` and no bare `length`. A bare
# call site then names nothing and the edge cannot resolve, even though the corpus declares the
# binding. Measured over DataFrames.jl: 1,675 of 4,359 unresolved `calls` rows are this shape.
#
# This fixture is deliberately SMALL and single-owner: exactly ONE declaration of each leaf, so a
# bare-lookup answers it without any ambiguity. The multi-method case (seven files each extending
# `Base.length`) is a different class, measured separately and NOT pinned here as resolution.

module LeafExtensions

export MyVec, total

struct MyVec
    xs::Vector{Int}
end

# ── qualified extension, bare call site ────────────────────────────────────────────────────────
# The declaration names `Base.length`. The call below it is `length(...)`, bare.
Base.length(v::MyVec) = length(v.xs)

# A second leaf with a DIFFERENT name, so one fix cannot be credited by a shared spelling.
Base.isempty(v::MyVec) = isempty(v.xs)

# ── the bare call sites that must resolve to the extensions above ──────────────────────────────
function total(v::MyVec)
    return length(v) + length(v.xs)
end

function blank(v::MyVec)
    return isempty(v)
end

# ── a NEGATIVE: a bare name the corpus does NOT declare must stay unresolved ───────────────────
# `throw` is a Base primitive with no extension anywhere in this project. Registering leaves must
# not turn a name that no file declares into a resolution.
function refuse(cond)
    cond || throw(ArgumentError("refused"))
    return nothing
end

end # module LeafExtensions
