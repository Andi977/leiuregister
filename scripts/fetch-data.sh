#!/bin/sh
set -eu

project_dir=$(CDPATH='' cd "$(dirname "$0")/.." && pwd)
data_dir="$project_dir/data"
target="$data_dir/findings.json"

if [ -e "$target" ]; then
  printf '%s\n' 'data/findings.json on juba olemas.'
  exit 0
fi

mkdir -p "$data_dir"
download=$(mktemp "$data_dir/.findings-XXXXXX")
trap 'rm -f "$download"' EXIT
trap 'exit 1' HUP INT TERM

curl --fail --show-error --silent --location --retry 2 --max-time 40 \
  --proto '=https' --proto-redir '=https' \
  https://cyber.politsei.ee/kuulutused/findings.json \
  --output "$download"

chmod 0644 "$download"
mv "$download" "$target"
printf '%s\n' 'Andmestik salvestati faili data/findings.json.'
