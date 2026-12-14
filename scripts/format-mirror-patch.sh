#!/usr/bin/env bash
# Regenerate scripts/omnicast-mirror.patch from the modified scrcpy tree.
#
# The patch is the single source of truth for the native changes: the engine
# build applies it to a pristine checkout of the pinned upstream revision. The
# modified tree lives outside the repository (it is built and tested on its
# own), so the patch has to be produced from a comparison of that tree with
# the pinned revision.
#
# The source tree is given by OMNICAST_MIRROR_SOURCE. When it is not set, the
# tree that the engine build caches is used, and, as a last resort, the
# scratchpad tree.
#
# Usage:
#   scripts/format-mirror-patch.sh [source-tree]
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
upstream="$root/third_party/scrcpy"
# The revision is read from the index rather than from HEAD, because the index
# is what the next commit records, and the patch has to match that. A commit
# that has not been made yet would otherwise produce a patch against the
# revision that is being replaced.
revision=$(git -C "$root" ls-files -s third_party/scrcpy | awk '{print $2}')
patch_file="$root/scripts/omnicast-mirror.patch"

if [[ $# -ge 1 ]]; then
  source_tree=$(cd "$1" && pwd)
elif [[ -n "${OMNICAST_MIRROR_SOURCE:-}" ]]; then
  source_tree=$(cd "$OMNICAST_MIRROR_SOURCE" && pwd)
elif [[ -d "$root/.cache/mirror-source" ]]; then
  source_tree=$(cd "$root/.cache/mirror-source" && pwd)
else
  echo 'Set OMNICAST_MIRROR_SOURCE or pass the modified tree as the first argument.' >&2
  exit 1
fi

if [[ ! -f "$source_tree/app/src/main.c" ]]; then
  echo "$source_tree does not look like a scrcpy checkout." >&2
  exit 1
fi

git -C "$upstream" cat-file -e "$revision:app/src/main.c" || {
  echo "The pinned revision $revision is not in third_party/scrcpy." >&2
  exit 1
}

work=$(mktemp -d /tmp/omnicast-patch.XXXXXXXX)
trap 'rm -rf "$work"' EXIT

# The base is the pinned revision, taken straight from the submodule, so the
# patch applies to exactly what the engine build unpacks.
base="$work/base"
mkdir -p "$base"
git -C "$upstream" archive "$revision" | tar -xf - -C "$base"

# The patch is produced by a throwaway repository: the base is committed, the
# modifications are committed on top, and the difference is the patch.
#
# The base is committed first, and the modified tree is copied over it
# afterwards, so that the deletions of the files upstream has and the modified
# tree does not are part of the patch too.
work_tree="$work/tree"
cp -R "$base/." "$work_tree/"
cd "$work_tree"
git init --quiet --initial-branch=main .
git config user.email 'build@omnicast.local'
git config user.name 'OmniCast build'
git add -A .
git commit --quiet -m 'upstream scrcpy'
base_commit=$(git rev-parse HEAD)

rsync -a --delete --exclude '.git/' "$source_tree/" "$work_tree/"
git add -A .
git commit --quiet -m 'OmniCast native changes' || true

git diff --binary --no-color "$base_commit" HEAD > "$work/omnicast-mirror.patch"

# The patch is only useful if it applies cleanly to the pinned revision, so it
# is checked before it replaces the one in the repository.
check="$work/check"
mkdir -p "$check"
git -C "$upstream" archive "$revision" | tar -xf - -C "$check"
patch -s -d "$check" -p1 --dry-run < "$work/omnicast-mirror.patch"

changed=$(git diff --name-only "$base_commit" HEAD | wc -l | tr -d ' ')
cp "$work/omnicast-mirror.patch" "$patch_file"

echo "Wrote $patch_file"
echo "  revision $revision"
echo "  $changed files changed"
