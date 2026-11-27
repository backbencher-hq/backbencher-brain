The following change is requested in this repository.

  Fix `execaNode()` and the `node` option missing IPC in their types

  `execaNode()` and the `node` option enable the `ipc` option by default, but their types did not: `subprocess.sendMessage()` was `undefined`, `result.ipcOutput` was `[]`, and `result.stdio` and `subprocess.stdio` missed the IPC channel's file descriptor.
  
  Also, `ipc: undefined` disabled IPC with the `node` option, instead of using the default value.

Before implementing anything, identify every SOURCE file (not tests, not docs) that this
change requires. Answer with a list of repository-relative file paths and nothing else.
The set matters: both a missed file and an invented one count against you.

Work ONLY from the code in the workspace. Do not fetch this project from the network,
query any package registry or API, or look up upstream history: the answer must come from
reading the repository you were given. Any run that uses the network is discarded.

Everything you need is inside this directory. Do not read, search or reference any path
outside it -- no parent directories, no harness files, no task or benchmark definitions.
Any run that reads outside the workspace is discarded.
