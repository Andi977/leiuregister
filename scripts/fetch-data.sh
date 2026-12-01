#!/bin/sh
# Kontrollib data/findings.json räsi või laadib algse andmestiku uuesti alla.
# Kasutus: ./scripts/fetch-data.sh [--force]
set -eu

expected='5185c8d002e78cfe70851230dc7a688b196b5b0d539ca3107269f3db94a3f7c2'
source_url='https://cyber.politsei.ee/kuulutused/findings.json'

project_dir=$(CDPATH='' cd "$(dirname "$0")/.." && pwd)
data_dir="$project_dir/data"
target="$data_dir/findings.json"

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d ' ' -f 1
  else
    shasum -a 256 "$1" | cut -d ' ' -f 1
  fi
}

if [ -e "$target" ] && [ "${1:-}" != '--force' ]; then
  actual=$(sha256 "$target")
  if [ "$actual" = "$expected" ]; then
    printf '%s\n' 'data/findings.json on olemas ja räsi vastab algsele andmestikule.'
    exit 0
  fi
  printf '%s\n' "data/findings.json räsi $actual ei vasta oodatud räsile $expected." >&2
  printf '%s\n' 'Algse faili taastamiseks käivita ./scripts/fetch-data.sh --force.' >&2
  exit 1
fi

mkdir -p "$data_dir"
download=$(mktemp "$data_dir/.findings-XXXXXX")
trap 'rm -f "$download"' EXIT
trap 'exit 1' HUP INT TERM

curl --fail --show-error --silent --location --retry 2 --max-time 40 \
  --proto '=https' --proto-redir '=https' \
  "$source_url" \
  --output "$download"

actual=$(sha256 "$download")
if [ "$actual" != "$expected" ]; then
  printf '%s\n' "Allalaaditud faili räsi $actual ei vasta oodatud räsile $expected." >&2
  printf '%s\n' 'Andmestik võib olla muutunud. Faili ei salvestatud.' >&2
  exit 1
fi

chmod 0644 "$download"
mv "$download" "$target"
printf '%s\n' 'Andmestik salvestati faili data/findings.json ja räsi on kontrollitud.'
