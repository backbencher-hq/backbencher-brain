%% D-2 — a REMOTE record names the RECORD, not the module.
%%
%% `#mod:rec{}` is OTP 28's remote-record syntax. The pinned grammar has no production for it:
%% it parses `record_name "#mod"` followed by an `ERROR ":rec"`, so an analyzer that reads the
%% record_name's atom publishes `instantiates -> mod` — the MODULE as the instantiated type —
%% while the record's own name never reaches the graph.
%%
%% The three cases below are the control set:
%%   local()    `#item{}`  -> instantiates -> item        (the LOCAL control: unchanged)
%%   remote()   `#other:item{}` -> instantiates -> other:item  (the D-2 fix)
%%   remoteRead `R#other:item.id` -> uses -> other:item   (the same fix on the READ path)
-module(remote_record_d2).

-export([local/0, remote/0, remote_read/1]).

-record(item, {id, name}).

local() -> #item{id = 1}.

remote() -> #other:item{id = 1}.

remote_read(R) -> R#other:item.id.
