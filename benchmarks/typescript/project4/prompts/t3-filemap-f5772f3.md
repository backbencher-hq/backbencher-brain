The following change is requested in this repository.

  Fix `result` types for fd-specific and union options

  `result.all`, `result.stdout` and `result.stderr` were resolved from the union of the options as a whole. Also, `result.all` included the output modes of the descriptors which are not buffered.

Before implementing anything, identify every SOURCE file (not tests, not docs) that this
change requires. Answer with a list of repository-relative file paths and nothing else.
The set matters: both a missed file and an invented one count against you.
