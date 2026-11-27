# Provider availability — the real constraint on measurement

This page exists because a large share of the last two days was not benchmarking. It was
waiting for, retrying, or (worse) mislabelling a provider that was not there.

## The two distinct failure modes

They are different conditions and they cost different things.

| condition | code | what it means | what to do |
|---|---|---|---|
| FreePi bar not visible | `FREEPI_ADS_REQUIRED` | the provider refuses **every** session until a human opens the window | stop; a human must act |
| connection dropped | `TRANSPORT` | the provider was reachable and then was not | retry with backoff |

## Measured history

`FREEPI_ADS_REQUIRED`, over 140 recorded probe runs:

```
11-25 22:53    44 consecutive OK       (owner present)
11-27 01:45    23 consecutive FAILED   (owner asleep)
11-27 03:04     6 consecutive OK       (owner back)
```

One diagnosis wave spent **24 of its 25 cells** on this and produced no measurement. The
failures were not scattered — they cluster exactly where the owner was away, which is why the
provider gate now stops a wave instead of discovering it 25 cells later.

`TRANSPORT`, by hour of day:

```
hour   valid   transport
  10      41         1
  14       1         2
  15       0         8
  16       0        12
  21      17         0
```

**Hours 15–16 produced zero valid cells and twenty consecutive TRANSPORT failures.** That is a
sustained outage, not flakiness: retrying inside a cell cannot outlast it. Over the last six
hours the valid rate is 42/57 = **74%**, and inside the outage window it is **0%**.

## What this means for the benchmark

**A cell measured during an outage does not exist.** It must never be read as an arm performing
badly, and never as a zero. Every count in this campaign excludes `infra_error` for that reason.

The second-order damage is worse and is why this page is being written: outages generate
*reasons* that look like findings. One verifier reported `probe-empty` — "bb's index is empty on
this repository" — for a run whose probe turn had died on `TRANSPORT` before making a single
call. That claim was about the **product**, manufactured entirely by the provider being down.
It was caught and fixed (`probe-empty` now applies only to records claiming to be valid), but
it is the archetype of every wrong conclusion in this campaign.

## Practical rule

1. **Check the gate before a wave.** It costs one call and tells you whether to start.
2. **During an outage, stop.** A wave that will produce six infra_errors should produce none.
3. **Never convert an infra failure into a finding.** If a number depends on a run that did not
   complete, there is no number.
4. **Do not plan around availability.** The productive windows are unpredictable and short;
   work that needs a run should be small, resumable, and restartable.

## TRANSPORT is random, not duration-related

A tempting hypothesis was that long turns get dropped. Measured over 26 TRANSPORT failures, the
elapsed turn time when the failure hit:

```
min 6s   median 49s   max 1806s
22 of 26 under 300s
```

So it is **not** a timeout on sustained work. It is an intermittent drop that can hit at any
point, including 6 seconds in. The practical consequence: shortening turns or splitting waves
does not help, and a run in progress is always at risk.

## What is still owed

The hard-task A-vs-C comparison (`0a7b4f8`, `2633abb`, `74b854a`) has **one** valid cell:
arm A on `0a7b4f8` at f1 0.571. The remaining five are unmeasured because every attempt landed
inside an outage. A wave resumed after the provider returns will reuse that cell and fill the
rest.
