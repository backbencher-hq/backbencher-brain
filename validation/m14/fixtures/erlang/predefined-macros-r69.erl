%% R69 — a predefined macro names NO declaration anywhere, ever.
%%
%% `?FILE` is the source path, `?LINE` the line number, `?MACHINE` the runtime, `?MODULE` the
%% enclosing module atom. epp defines all of them for every compilation unit, so a program can
%% neither declare them nor avoid them. Emitted as a plain `references` edge with no claim, each one
%% landed in the arbiter's `B2_bare_declared_nowhere_in_corpus` class -- "this corpus declares no
%% such name" -- which is a statement about the corpus being made about a name the corpus could
%% never hold. 15,887 such sites over 1,815 files, and it survived a full BOOM because no fixture
%% ever asked what a predefined macro's edge was supposed to SAY.
%%
%% THE CONTROL PAIR, and it is the whole falsifiability of the treatment:
%%   ?FILE   a predefined macro      -> references, WITH the namespace claim
%%   ?MYMAC  a USER macro            -> references, WITHOUT it, classified by the ordinary rules
%% Without the second row this fixture would pass if the analyzer simply claimed every `?THING`.
-module(predefined_macros_r69).

-define(MYMAC, 42).

-export([valued/0, user/0, selfcall/0]).

valued() -> {?FILE, ?LINE, ?MACHINE, ?MODULE_STRING}.

user() -> ?MYMAC.

%% THE INTERNAL HALF: `?MODULE:g()` must still resolve as a real CALL to this module's g/0 --
%% the reference row being claimed must not cost the dependency edge that already worked.
selfcall() -> ?MODULE:g().

g() -> ok.
