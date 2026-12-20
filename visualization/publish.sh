#!/bin/sh
# Publish an already reviewed export. Upload the matching dataset first.
set -eu
site=${1:?Usage: sh visualization/publish.sh /path/to/export/site}
repo=https://github.com/Livioni/Fast-RUA.git
cd "$site"
test -f .nojekyll && test -f data/episodes.json && grep -q 'data-hf-dataset=' index.html || {
  echo "Expected the site directory produced by visualization/export.py" >&2
  exit 1
}
if find . \( -iname '*.mp4' -o -name .git -o -type l \) -print | grep -q .; then
  echo "The site must not contain MP4 files, Git metadata or symlinks" >&2
  exit 1
fi
# Use a separate Git index. The source checkout and its remotes stay untouched.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git init -q -b gh-pages "$tmp"
export GIT_DIR="$tmp/.git" GIT_WORK_TREE="$PWD"
pages_git() {
  git -c credential.helper= -c 'credential.helper=!gh auth git-credential' "$@"
}
head=$(pages_git ls-remote --heads "$repo" refs/heads/gh-pages)
if [ -n "$head" ]; then
  pages_git fetch -q --depth=1 "$repo" refs/heads/gh-pages
  git update-ref refs/heads/gh-pages FETCH_HEAD
  git read-tree HEAD
fi
git add -A -- .nojekyll LICENSE NOTICE index.html data media js styles vendor
if git diff --cached --quiet; then
  echo "Site is already up to date."
  exit 0
fi
git -c user.name=Livioni -c user.email=52649461+Livioni@users.noreply.github.com commit -qm "Publish Fast-RUA replay viewer and sanitized episode data"
pages_git push "$repo" HEAD:refs/heads/gh-pages
