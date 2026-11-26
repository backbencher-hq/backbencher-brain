The following change is requested in this repository.

  Fix subprocess stream types for option unions

  When the options are a union, each member's own stream presence and direction must be resolved separately. `subprocess.all`, `subprocess.stdout` and `subprocess.stderr` were resolved from the union as a whole.

Before implementing anything, identify every SOURCE file (not tests, not docs) that this
change requires. Answer with a list of repository-relative file paths and nothing else.
The set matters: both a missed file and an invented one count against you.
