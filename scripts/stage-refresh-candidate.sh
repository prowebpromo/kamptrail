#!/usr/bin/env bash
# Call only after the existing source-specific checks and local data commit.
# This helper never pushes main, opens a PR, approves checks or deploys.
set -euo pipefail
case "$#" in
  0) publish=false ;;
  1) [[ $1 == --publish-candidate ]] || exit 2
     publish=true ;;
  *) exit 2 ;;
esac

base=$(git ls-remote --exit-code origin refs/heads/main | cut -f1)
head=$(git rev-parse --verify HEAD)
[[ -n $base && -n $head ]] || exit 1
if [[ -n $(git status --porcelain --untracked-files=no) ]]; then
  echo "Tracked changes remain outside the candidate." >&2
  exit 1
fi
if [[ $head == "$base" ]]; then
  echo "No refresh commit to submit."
  exit 0
fi
if [[ $(git show -s --format=%P "$head") != "$base" ]]; then
  echo "Expected one commit on current main. Rebuild and revalidate." >&2
  exit 1
fi

# Reject empty commits, non-regular files and changes outside refresh paths.
manifest=$(mktemp)
trap 'rm -f "$manifest"' EXIT
git diff --raw --no-renames -z "$base" "$head" > "$manifest"
[[ -s $manifest ]] || exit 1
while IFS= read -r -d '' record && IFS= read -r -d '' path; do
  read -r old new _ <<< "$record"
  [[ $old == :100644 || $old == :000000 ]] || exit 1
  [[ $new == 100644 || $new == 000000 ]] || exit 1
  case "$path" in
    data/campsites/*|data/sources/*|data/services/*|data/clearances/*|data/rest-areas/*|data/opencampingmap/*|data/health.json|data/poi_dump_water_propane.geojson|docs/REST_AREAS_PILOT_2.15.json) ;;
    *) echo "Unexpected refresh path. Review required." >&2; exit 1 ;;
  esac
done < "$manifest"

branch="refresh/review-$head"
printf 'Candidate %s for main at %s\n' "$branch" "$base"
if [[ $publish == true ]]; then
  git push origin "$head:refs/heads/$branch"
  [[ $(git ls-remote --exit-code origin "refs/heads/$branch" | cut -f1) == "$head" ]]
  [[ $(git ls-remote --exit-code origin refs/heads/main | cut -f1) == "$base" ]] || {
    echo "Main moved. Do not promote this candidate." >&2
    exit 1
  }
  echo "Open a PR from $branch to main. Require all checks on the current candidate."
fi
