# E12 fixture manifest — the `packageScope` claim's evidence. The dependency names are chosen so no
# OTHER fixture's target can collide with them: a fixture mix.exs lives at the fixture root, and the
# analyzer walks up from every file to its governing manifest (that IS the production rule).
defmodule FixtureVector.MixProject do
  use Mix.Project

  def project do
    [app: :fixture_vector, version: "0.1.0", deps: deps()]
  end

  defp deps do
    [
      {:acme_ledger, "~> 1.2"},
      # A COMMENTED DEPENDENCY IS NOT A DEPENDENCY. The reader must not publish `ghost_pkg`.
      # {:ghost_pkg, "~> 9.9"},
      {:nimble_options, "~> 1.0", optional: true},
      {:warnings_as_errors, path: "../local_tool"}
    ]
  end

  # NOT A DEPENDENCY: a dialyzer option value shaped like a dep tuple. The reader is restricted to the
  # `deps` body for exactly this reason (absinthe's own mix.exs carries one).
  defp dialyzer do
    [plt_file: {:no_warn, "priv/plts/project.plt"}]
  end
end
