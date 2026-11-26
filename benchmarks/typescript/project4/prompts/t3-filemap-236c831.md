The following change is requested in this repository.

  Fix `subprocess.stdin` and `options.stdin` types when an input source is provided

  A defined `input` or `inputFile` makes stdin use a pipe, even when the `stdin` option is `'inherit'`, a stream or an integer. `'ignore'` cannot be combined with an input source: it throws.

Before implementing anything, identify every SOURCE file (not tests, not docs) that this
change requires. Answer with a list of repository-relative file paths and nothing else.
The set matters: both a missed file and an invented one count against you.
