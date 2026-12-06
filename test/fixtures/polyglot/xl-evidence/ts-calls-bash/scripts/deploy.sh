#!/usr/bin/env bash
# The bash half of the hand-off.
#
# `deploy_target` vs `deployTarget`: the function is named `deployTarget` here because the
# collision has to be on the exact identifier the TypeScript side calls. In shell a function
# name may not contain uppercase-starting camelCase in every dialect, but bash accepts it, and
# the point of this fixture is the NAME MATCH, not shell style.
set -euo pipefail

deployTarget() {
  echo "deploying"
}

deployTarget
