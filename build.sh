#!/usr/bin/env bash
# 公開するファイルを1つのフォルダに集める。使い方: ./build.sh 出力先 版の名前
set -euo pipefail
out=$1; version=$2
mkdir -p "$out"; cp -r index.html manifest.webmanifest sw.js css js lib icons "$out/"
cd "$out"
{ echo "self.RA_VERSION = '$version';"; echo 'self.RA_FILES = ['; find index.html manifest.webmanifest css js lib icons -type f ! -name '*.txt' ! -name 'icon.svg' | LC_ALL=C sort | sed "s/.*/  '&',/"; echo '];'; } > files.js
