The following change is requested in this repository.

  Fix `execaNode()` result types when the `node` option is `undefined`

  `execaNode()` forces the `node` option, but the returned type kept the `undefined` value of the call, which made the result's output types wrong.

Before implementing anything, identify every SOURCE file (not tests, not docs) that this
change requires. Answer with a list of repository-relative file paths and nothing else.
The set matters: both a missed file and an invented one count against you.
