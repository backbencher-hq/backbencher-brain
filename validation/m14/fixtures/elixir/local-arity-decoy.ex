# E15 — "DECLARED HERE" MEANS "DECLARED HERE AT THIS ARITY".
#
# Elixir dispatches on name+arity: a module that defines `list/2` does NOT own `list/1`, and qualifying
# the call as `LocalArityDecoy.list/1` names nothing. MEASURED before the arity test existed: 87 rows on
# `Module.Types.DescrTest` alone, every one of them a call the module does not own (it is imported).
defmodule LocalArityDecoy do
  def run(x) do
    # POSITIVE: the module declares list/2 and this call states arity 2.
    list(x, x)
  end

  # NEGATIVE: `list/1` is NOT declared here — the row must keep its bare name (the import/remote path
  # decides it), never be dressed as `LocalArityDecoy.list/1`.
  def other(x), do: list(x)

  defp list(a, b), do: {a, b}
end
