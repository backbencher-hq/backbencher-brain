%% D-3 — a FUNCTION VALUE reference spells its arity, because the source already did.
%%
%% `fun lists:map/2` writes the arity IN THE SOURCE. The analyzer published the bare
%% `lists:map` while the declaration side (Q-B) publishes `lists:map/2`, so every qualified fun
%% value named a string nothing answers and the reference could never bind.
%%
%% The three cases are the control set:
%%   qualified() `fun lists:map/2`      -> references -> lists:map/2   (D-3)
%%   local()     `fun helper/1`         -> references -> helper        (CONTROL: local fun values
%%                                      are resolved against the file's own declarations, so the
%%                                      BARE name is the correct spelling there — see below)
%%   self()      `fun ?MODULE:helper/1` -> references -> fun_value_arity_d3:helper/1  (D-3, ?MODULE)
%%
%% WHY local() KEEPS THE BARE NAME, and it is the reason this fixture exists rather than three
%% identical rows: a LOCAL fun value is not a cross-file identity question. The name model binds
%% it inside the file, where `helper/1` and `helper/2` are already distinguished by the
%% declaration's own arity, and respelling it `helper/1` would be a second, disagreeing key for a
%% fact the file already states. A QUALIFIED fun value must cross a module boundary, which is
%% exactly the join that needs the arity in the string.
-module(fun_value_arity_d3).

-export([qualified/0, local/0, self/0]).

helper(X) -> X.

qualified() -> fun lists:map/2.

local() -> fun helper/1.

self() -> fun ?MODULE:helper/1.
