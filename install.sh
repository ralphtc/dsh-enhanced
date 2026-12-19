#!/usr/bin/env bash
#
# dsh-enhanced installer.
#
# Packs and installs this package into a DeepSeek Harness instance and
# appends the composition row to a profile's cordis.patch.yml (idempotently,
# keeping a unique backup). It does NOT restart the process — restart your dsh
# process and refresh the GUI page afterward.
#
# Usage:
#   ./install.sh --dsh-root <dir> [--patch-file <cordis.patch.yml>]
#
#   --dsh-root     DSH installation with its own package.json and node_modules.
#   --patch-file   Optional. Path to the active profile's cordis.patch.yml.
#
# See README.md for how to identify these paths.

set -euo pipefail
umask 077

PKG="dsh-enhanced"
ROW_ID="dsh-enhanced"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

usage() {
  cat <<EOF
dsh-enhanced installer

Usage:
  ./install.sh --dsh-root <dir> [--patch-file <cordis.patch.yml>]

  --dsh-root    DSH installation with its own package.json and node_modules.
  --patch-file  Optional path to the profile's cordis.patch.yml.

After installing: restart the dsh process and refresh the GUI page.
EOF
}

dsh_root=""
patch_file=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dsh-root)   [ $# -ge 2 ] || { echo "error: --dsh-root needs a value" >&2; exit 2; }
                  dsh_root="$2"; shift 2;;
    --patch-file) [ $# -ge 2 ] || { echo "error: --patch-file needs a value" >&2; exit 2; }
                  patch_file="$2"; shift 2;;
    -h|--help)    usage; exit 0;;
    *) echo "unknown argument: $1" >&2; usage >&2; exit 2;;
  esac
done

[ -n "$dsh_root" ] || { usage >&2; exit 2; }
[ -f "$dsh_root/package.json" ] && [ -d "$dsh_root/node_modules" ] || { echo "error: $dsh_root is not a DSH installation" >&2; exit 1; }

work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
if [ -L "$patch_file" ] || { [ -e "$patch_file" ] && [ ! -f "$patch_file" ]; }; then
  echo "Use a regular profile patch file." >&2
  exit 1
fi
if [ -f "$SRC/tools/pack.mjs" ]; then
  tgz="$(cd "$SRC" && npm run --silent pack:release -- "$work")"
else
  tgz="$(cd "$SRC" && npm pack --ignore-scripts --silent --pack-destination "$work")"
fi
tar -tzf "$work/$tgz" > "$work/files"
if ! grep -Fxq 'package/node_modules/zod/package.json' "$work/files"; then
  echo "error: Zod is missing from the package. Install the source dependencies with npm ci and run this again." >&2
  exit 1
fi
mkdir -p "$dsh_root/plugins"
cp -- "$work/$tgz" "$dsh_root/plugins/$tgz"
(cd "$dsh_root" && npm install --ignore-scripts --no-audit --no-fund "./plugins/$tgz")

ROW="- insert:
    - id: ${ROW_ID}
      name: '${PKG}'"

if [ -n "$patch_file" ]; then
  if [ ! -f "$patch_file" ]; then
    echo "==> $patch_file not found; creating it with the row"
    printf '# %s composition row (added by install.sh)\n%s\n' "$PKG" "$ROW" > "$patch_file"
  elif grep -Eq "^[[:space:]-]*id:[[:space:]]*['\"]?$ROW_ID['\"]?([[:space:]]*(#.*)?)$" "$patch_file"; then
    echo "==> $patch_file already has the $ROW_ID row; leaving it unchanged"
  else
    backup="$(mktemp "$patch_file.XXXXXXXX.bak")"
    cat "$patch_file" > "$backup"
    tmp="$(mktemp "$patch_file.XXXXXXXX")"
    if grep -qE '^\[\][[:space:]]*$' "$patch_file"; then
      # Default file: comments + a bare '[]'. A YAML document cannot be both
      # '[]' and a list of entries, so drop the bare '[]' and add the row.
      grep -vE '^\[\][[:space:]]*$' "$patch_file" > "$tmp" || true
      printf '%s\n' "$ROW" >> "$tmp"
    else
      # File already holds entries (no top-level '[]'): append the row.
      cat "$patch_file" > "$tmp"
      printf '\n%s\n' "$ROW" >> "$tmp"
    fi
    mv "$tmp" "$patch_file"
    echo "==> Added the $ROW_ID row to $patch_file (backup at $backup)"
  fi
else
  echo "==> No --patch-file given. Add this row to your profile's cordis.patch.yml:"
  printf '%s\n' "$ROW"
fi

echo
echo "Done. Restart the dsh process and refresh the GUI page."
