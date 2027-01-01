# Sourced by the hooks that judge the commit being made, and by the pre-push hook for each task that it has reviewed. It writes the
# files in git's index out to a directory of its own and makes that directory git's working tree, so that the checks read only
# what the commit holds. For a commit, the index is what is staged. The pre-push hook first reads the pushed commit into an index
# of its own. This script also places in that directory what git ignores outside specs/, which git also ignores there.
# The checks get a copy of the index as well. A command such as `git diff` records in the index the timestamps of the files that
# it has compared. In git's own index, the timestamps of the files in that directory would make git treat every file in the
# working tree as changed, and `git merge --abort` would fail after a hook has refused a merge commit.
root=$(git rev-parse --show-toplevel) || exit 1
case "${GIT_INDEX_FILE:-}" in
  "" | /* | [A-Za-z]:*) ;;
  *) GIT_INDEX_FILE="$root/$GIT_INDEX_FILE"; export GIT_INDEX_FILE ;;
esac
# The copy's physical path. The SpecSheriff tools compare their working directory with SPECSHERIFF_GUIDELINES_REPO, set below.
# A path through a symbolic link, such as that of a temporary folder on macOS, would not match it.
staged=$(mktemp -d) && staged=$(cd "$staged" && pwd -P) || exit 1
index=$(mktemp) || exit 1
trap 'rm -rf "$staged" "$index"' EXIT
cp "$(git rev-parse --git-path index)" "$index" || exit 1
GIT_INDEX_FILE="$index"
export GIT_INDEX_FILE
git checkout-index -a --prefix="$staged/" || exit 1
# What git ignores outside specs/, such as the libraries installed for the project, which the project's own generators
# and checks may need (s-6xq3kzr8wfm2n7p).
node "$tools/dist/place-ignored.js" "$root" "$staged"
# The repository where the SpecSheriff guidelines are written is recognized by the path to its root in
# SPECSHERIFF_GUIDELINES_REPO (s-zefk589ykh37b8u); the directory written out here stands for that root.
if [ -n "${SPECSHERIFF_GUIDELINES_REPO:-}" ] &&
  [ "$(cd "$SPECSHERIFF_GUIDELINES_REPO" 2>/dev/null && pwd -P)" = "$(cd "$root" && pwd -P)" ]; then
  SPECSHERIFF_GUIDELINES_REPO="$staged"
  export SPECSHERIFF_GUIDELINES_REPO
fi
GIT_DIR=$(git rev-parse --absolute-git-dir) || exit 1
export GIT_DIR
GIT_WORK_TREE="$staged"
export GIT_WORK_TREE
