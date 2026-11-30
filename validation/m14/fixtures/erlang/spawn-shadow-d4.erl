%% D-4 — a NAME alone must not decide whether an edge exists.
%%
%% The analyzer tested the SPELLING `spawn`/`spawn_link`/`spawn_monitor` and returned BEFORE any
%% edge was emitted. A module that DECLARES its own `spawn/1` and calls it therefore got no call
%% edge at all -- the analyzer published `spawn/1` as a symbol and then contradicted itself at the
%% call site within the same file.
%%
%% This is the same defect class the fleet found four times this round: powershell's `f`/`r`
%% operator aliases refusing a function named `F`, bash's `typeset -f` spelling test publishing a
%% fabrication, fsharp's builtin-leaf test dropping a declared `Equals`. The rule that resolves all
%% of them is the one below: A DECLARATION OUTRANKS A VOCABULARY.
%%
%% THE DISCRIMINATOR IS ARITY, NOT SPELLING, and this fixture exists because my FIRST version of it
%% got that wrong: it asserted that `spawn(fun() -> ok end)` must emit no edge, but that call is
%% `spawn/1` -- the very arity this file declares -- so a call edge is CORRECT there. The BIF case
%% needs an arity the file does not declare. Getting the control wrong is how a fixture passes for
%% the wrong reason, so the corrected control is `spawn/3`.
%%
%% Control set:
%%   local() -> spawn(worker)      spawn/1 is DECLARED  -> calls -> spawn   (the fix)
%%   bif()   -> spawn(M, F, A)     spawn/3 is NOT declared -> no edge, patterns only (the real BIF)
-module(spawn_shadow_d4).

-export([local/0, bif/2, spawn/1]).

local() -> spawn(worker).

bif(M, F) -> spawn(M, F, []).

spawn(W) -> W.
