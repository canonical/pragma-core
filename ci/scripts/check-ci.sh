#!/usr/bin/env bash
# Lints the CI under ci/ and .github/: actionlint and shellcheck block, zizmor
# reports without blocking until its findings are triaged.
#
# Runs as the check of the @canonical/ci package, so `lerna run check` and
# `nx affected -t check` run it in CI and on a contributor's machine alike.
# The three linters are release binaries pinned by version and SHA-256 and
# cached under $CHECK_CI_CACHE.
#
# Renovate reads the `# renovate:` comments and bumps the versions; a bump
# fails here until its checksums are updated beside it.
set -euo pipefail

# renovate: datasource=github-releases depName=rhysd/actionlint
ACTIONLINT_VERSION="1.7.12"
# renovate: datasource=github-releases depName=koalaman/shellcheck
SHELLCHECK_VERSION="0.11.0"
# renovate: datasource=github-releases depName=zizmorcore/zizmor
ZIZMOR_VERSION="1.32.0"

root="$(git rev-parse --show-toplevel)"
cd "$root"
cache="${CHECK_CI_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/pragma-check-ci}"

# The SHA-256 of each release archive, per platform, for the versions above.
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64)
    actionlint_target="linux_amd64"
    actionlint_sha="8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8"
    shellcheck_target="linux.x86_64"
    shellcheck_sha="b7af85e41cc99489dcc21d66c6d5f3685138f06d34651e6d34b42ec6d54fe6f6"
    zizmor_target="x86_64-unknown-linux-gnu"
    zizmor_sha="bb110cc765eca9cd7efb2e284a956be5974c60027b0970f16397d86208a9957b"
    ;;
  Linux-aarch64 | Linux-arm64)
    actionlint_target="linux_arm64"
    actionlint_sha="325e971b6ba9bfa504672e29be93c24981eeb1c07576d730e9f7c8805afff0c6"
    shellcheck_target="linux.aarch64"
    shellcheck_sha="68a8133197a50beb8803f8d42f9908d1af1c5540d4bb05fdfca8c1fa47decefc"
    zizmor_target="aarch64-unknown-linux-gnu"
    zizmor_sha="cb152b207f815116d7fa1c1ee4614f61578803351395052908095e79adfd9fd0"
    ;;
  Darwin-x86_64)
    actionlint_target="darwin_amd64"
    actionlint_sha="5b44c3bc2255115c9b69e30efc0fecdf498fdb63c5d58e17084fd5f16324c644"
    shellcheck_target="darwin.x86_64"
    shellcheck_sha="c2c15e08df0e8fbc374c335b230a7ee958c313fa5714817a59aa59f1aa594f51"
    zizmor_target="x86_64-apple-darwin"
    zizmor_sha="6983143c719ada6845a69cc4dd2bacc215f971662fecd8bbd2678388e5ce5969"
    ;;
  Darwin-arm64)
    actionlint_target="darwin_arm64"
    actionlint_sha="aba9ced2dee8d27fecca3dc7feb1a7f9a52caefa1eb46f3271ea66b6e0e6953f"
    shellcheck_target="darwin.aarch64"
    shellcheck_sha="339b930feb1ea764467013cc1f72d09cd6b869ebf1013296ba9055ab2ffbd26f"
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
  "https://github.com/rhysd/actionlint/releases/download/v$ACTIONLINT_VERSION/actionlint_${ACTIONLINT_VERSION}_${actionlint_target}.tar.gz" \
  "$actionlint_sha")"
shellcheck_dir="$(fetch "shellcheck-$SHELLCHECK_VERSION" \
  "https://github.com/koalaman/shellcheck/releases/download/v$SHELLCHECK_VERSION/shellcheck-v${SHELLCHECK_VERSION}.${shellcheck_target}.tar.gz" \
  "$shellcheck_sha")"
zizmor_dir="$(fetch "zizmor-$ZIZMOR_VERSION" \
  "https://github.com/zizmorcore/zizmor/releases/download/v$ZIZMOR_VERSION/zizmor-${zizmor_target}.tar.gz" \
  "$zizmor_sha")"
shellcheck="$shellcheck_dir/shellcheck-v$SHELLCHECK_VERSION/shellcheck"

mapfile -t scripts < <(find ci .github -type f -name '*.sh' -not -path '*/node_modules/*' | sort)
mapfile -t actions < <(find ci .github -type f -name 'action.yml' -not -path '*/node_modules/*' | sort)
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
