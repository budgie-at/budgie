#!/bin/bash
# Source mobile-ci's shared simslim helper at the pinned ref (v6.0.0), cached per ref.

MOBILE_CI_REF="${MOBILE_CI_REF:-891f0b9a7f49a121f9eb2b7a28c556affab4b1e9}"
SIMSLIM_PROFILE_REF="${SIMSLIM_PROFILE_REF:-$MOBILE_CI_REF}"
export SIMSLIM_PROFILE_REF

MOBILE_CI_SLIM_HELPER="${MOBILE_CI_SLIM_HELPER:-${TMPDIR:-/tmp}/mobile-ci-slim-simulator-${MOBILE_CI_REF}.sh}"

if [ ! -s "$MOBILE_CI_SLIM_HELPER" ] && ! curl -fsSL \
    "https://raw.githubusercontent.com/rnw-community/mobile-ci/${MOBILE_CI_REF}/scripts/slim-simulator.sh" \
    -o "$MOBILE_CI_SLIM_HELPER"; then
    rm -f "$MOBILE_CI_SLIM_HELPER"
    echo "Could not fetch mobile-ci ${MOBILE_CI_REF} scripts/slim-simulator.sh, and every simulator must run slim. Restore network access, or point MOBILE_CI_SLIM_HELPER at a cached copy." >&2
    exit 1
fi

# shellcheck disable=SC1090
. "$MOBILE_CI_SLIM_HELPER"
