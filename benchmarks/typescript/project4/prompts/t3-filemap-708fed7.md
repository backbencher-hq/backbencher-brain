The following change is requested in this repository.

  Fix result types for options bound with `execa(options)`

  Bound options were intersected with the new ones, so the result kept the bound value even when it was overridden or reset with `undefined`.
  
  Since `$`'s default `stdin: 'inherit'` now depends on the merged options, `$`'s `subprocess.stdin` and `subprocess.stdio[0]` types are computed from them too.

Before implementing anything, identify every SOURCE file (not tests, not docs) that this
change requires. Answer with a list of repository-relative file paths and nothing else.
The set matters: both a missed file and an invented one count against you.

Work ONLY from the code in the workspace. Do not fetch this project from the network,
query any package registry or API, or look up upstream history: the answer must come from
reading the repository you were given. Any run that uses the network is discarded.
