#!/usr/bin/env bash
# Lints the CI under ci/ and .github/: actionlint and shellcheck block, zizmor
# reports without blocking until its findings are triaged.
#
# Runs the same way in CI and on a contributor's machine, from any directory of
# the repository. actionlint and zizmor are release binaries pinned by version
# and SHA-256 and cached under $CHECK_CI_CACHE; shellcheck is the root
# devDependency, whose binary release is pinned below.
#
# Renovate reads the `# renovate:` comments and bumps the versions; a bump
# fails here until its checksums are updated beside it.
set -euo pipefail

# renovate: datasource=github-releases depName=rhysd/actionlint
ACTIONLINT_VERSION="1.7.12"
# renovate: datasource=github-releases depName=zizmorcore/zizmor
ZIZMOR_VERSION="1.32.0"

# The binary the shellcheck devDependency downloads; it fetches the latest
# release when this is unset.
# renovate: datasource=github-releases depName=koalaman/shellcheck
SHELLCHECK_VERSION="0.11.0"

root="$(git rev-parse --show-toplevel)"
cd "$root"
cache="${CHECK_CI_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/pragma-check-ci}"

# The SHA-256 of each release archive, per platform, for the versions above.
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64)
    platform="linux_amd64"
    actionlint_sha="8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8"
    zizmor_target="x86_64-unknown-linux-gnu"
    zizmor_sha="bb110cc765eca9cd7efb2e284a956be5974c60027b0970f16397d86208a9957b"
    ;;
  Linux-aarch64 | Linux-arm64)
    platform="linux_arm64"
    actionlint_sha="325e971b6ba9bfa504672e29be93c24981eeb1c07576d730e9f7c8805afff0c6"
    zizmor_target="aarch64-unknown-linux-gnu"
    zizmor_sha="cb152b207f815116d7fa1c1ee4614f61578803351395052908095e79adfd9fd0"
    ;;
  Darwin-x86_64)
    platform="darwin_amd64"
    actionlint_sha="5b44c3bc2255115c9b69e30efc0fecdf498fdb63c5d58e17084fd5f16324c644"
    zizmor_target="x86_64-apple-darwin"
    zizmor_sha="6983143c719ada6845a69cc4dd2bacc215f971662fecd8bbd2678388e5ce5969"
    ;;
  Darwin-arm64)
    platform="darwin_arm64"
    actionlint_sha="aba9ced2dee8d27fecca3dc7feb1a7f9a52caefa1eb46f3271ea66b6e0e6953f"
    zizmor_target="aarch64-apple-darwin"
    zizmor_sha="6efed18c4539a663fd3c851a2be9533fd8456c4e646d9416206da059154a0d3c"
    ;;
  *)
    echo "check-ci: unsupported platform $(uname -s)-$(uname -m)" >&2
    exit 1
    ;;
esac
sha256_of() {
  if command -v sha256sum > /dev/null; then
    sha256sum "$1" | cut -d ' ' -f 1
  else
    shasum -a 256 "$1" | cut -d ' ' -f 1
  fi
}

# Downloads a release archive once, checks its SHA-256 and unpacks it into its
# own versioned folder. Prints the folder.
fetch() {
  local name="$1" url="$2" expected="$3"
  local dir="$cache/$name"
  if [ ! -f "$dir/.verified" ]; then
    rm -rf "$dir"
    mkdir -p "$dir"
    curl -fsSL --retry 3 -o "$dir/archive.tar.gz" "$url"
    local actual
    actual="$(sha256_of "$dir/archive.tar.gz")"
    if [ "$actual" != "$expected" ]; then
      echo "check-ci: $name checksum mismatch: expected $expected, got $actual" >&2
      rm -rf "$dir"
      exit 1
    fi
    tar -xzf "$dir/archive.tar.gz" -C "$dir"
    rm "$dir/archive.tar.gz"
    touch "$dir/.verified"
  fi
  echo "$dir"
}

actionlint_dir="$(fetch "actionlint-$ACTIONLINT_VERSION" \
  "https://github.com/rhysd/actionlint/releases/download/v$ACTIONLINT_VERSION/actionlint_${ACTIONLINT_VERSION}_${platform}.tar.gz" \
  "$actionlint_sha")"
zizmor_dir="$(fetch "zizmor-$ZIZMOR_VERSION" \
  "https://github.com/zizmorcore/zizmor/releases/download/v$ZIZMOR_VERSION/zizmor-${zizmor_target}.tar.gz" \
  "$zizmor_sha")"

export SHELLCHECKJS_RELEASE="v$SHELLCHECK_VERSION"
shellcheck="$root/node_modules/.bin/shellcheck"
if [ ! -x "$shellcheck" ]; then
  echo "check-ci: $shellcheck not found; run bun install" >&2
  exit 1
fi
# The wrapper downloads its binary on first use and logs that to stdout, which
# actionlint would read as shellcheck's JSON output; fetch it before linting.
"$shellcheck" --version > /dev/null

mapfile -t scripts < <(find ci .github -type f -name '*.sh' | sort)
mapfile -t actions < <(find ci .github -type f -name 'action.yml' | sort)
status=0

echo "::group::actionlint $ACTIONLINT_VERSION (blocking)"
"$actionlint_dir/actionlint" -shellcheck="$shellcheck" || status=1
echo "::endgroup::"

echo "::group::shellcheck $SHELLCHECK_VERSION (blocking), ${#scripts[@]} scripts"
"$shellcheck" "${scripts[@]}" || status=1
echo "::endgroup::"

echo "::group::zizmor $ZIZMOR_VERSION (report only)"
"$zizmor_dir/zizmor" --offline --no-progress .github/workflows "${actions[@]}" ||
  echo "check-ci: zizmor reported findings (exit $?); they do not fail this check yet"
echo "::endgroup::"

exit "$status"
