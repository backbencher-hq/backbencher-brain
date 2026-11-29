# E12 — THE PACKAGE-SCOPE CITATION: a name the PROJECT'S OWN MANIFEST can check.
#
# 271 non-resolved rows in the admitted corpus name a dependency the project declares
# (Plug 174, :telemetry 43, Phoenix.View 12, Decimal 11, Mint 8, ...), and no claim could verify any of
# them because the gate had no dependency set for an Elixir project at all. The claim is
# `packageScope: {package, name}` and its evidence is the governing mix.exs — a CHECKOUT fact, not a
# lane-maintained vocabulary.
#
# THE DECOYS ARE THE POINT:
#   * a module root the manifest does NOT declare (Acme.Unknown) -> no claim, stays unresolved;
#   * a package that exists only as a COMMENTED dep (ghost_pkg) -> no claim;
#   * a `{:name, "..."}` tuple that is NOT in the deps body (the dialyzer `plt_file: {:no_warn, ...}`)
#     -> no claim, because the reader is restricted to the `deps` function.
defmodule PackageScopeDep do
  def post(id), do: Acme.Ledger.post(id)
  def plan(id), do: Acme.Ledger.plan(id)
  def opts(schema), do: NimbleOptions.validate(schema)
  def superlative(x), do: WarningsAsErrors.run(x)

  # DECOY: the manifest declares no such root.
  def unknown(id), do: Acme.Unknown.fetch(id)

  # DECOY: a commented-out dependency is not a dependency.
  def ghost(x), do: GhostPkg.run(x)

  # DECOY: `no_warn` is a dialyzer OPTION value, not a dependency.
  def warn(x), do: No.Warn.check(x)
end
