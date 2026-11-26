The following change is requested in this repository.

  Fix IPC types for option unions

  When the options are a union, IPC is now resolved for each member, with its own `buffer` and `serialization` options. `subprocess.sendMessage()`, `result.ipcOutput` and `result.stdio` used the union as a whole instead, so they were typed as if IPC was disabled.
  
  The IPC methods are resolved per member on the subprocess type, not inside `HasIpc`, and `$`'s default stdin type no longer recomputes the `stdin` option. Otherwise, options from a generic type parameter made `$(...).stdin` fail with "Expression produces a union type that is too complex to represent".

Before implementing anything, identify every SOURCE file (not tests, not docs) that this
change requires. Answer with a list of repository-relative file paths and nothing else.
The set matters: both a missed file and an invented one count against you.
