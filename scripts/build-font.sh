#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
compiler=${EMCC:-emcc}
build=${PD_BUILD_DIR:-"$root/.build"}
version=2.13.3
archive="$build/freetype-$version.tar.gz"
checksum=bc5c898e4756d373e0d991bab053036c5eb2aa7c0d5c67e8662ddc6da40c4103
scratch=$(mktemp -d "$build/font.XXXXXX")
trap 'rm -rf -- "$scratch"' EXIT

if ! printf '%s  %s\n' "$checksum" "$archive" | sha256sum -c --status; then
    curl -fL --retry 3 "https://codeload.github.com/freetype/freetype/tar.gz/refs/tags/VER-${version//./-}" \
        -o "$scratch/source.tar.gz"
    printf '%s  %s\n' "$checksum" "$scratch/source.tar.gz" | sha256sum -c -
    mv "$scratch/source.tar.gz" "$archive"
fi
tar -xzf "$archive" --strip-components=1 -C "$scratch"

# Build only the modules for TrueType outlines. Match Xft's light hinting and
# RGB subpixel filter using the same bundled font as the CSS fallback.
modules=(base/ftbase base/ftinit base/ftsystem base/ftdebug base/ftgasp base/ftbitmap
    base/ftmm gzip/ftgzip autofit/autofit sfnt/sfnt truetype/truetype smooth/smooth)
sources=()
for module in "${modules[@]}"; do
    sources+=("$scratch/src/$module.c")
done
"$compiler" "${sources[@]}" "$root/native/browser-font.c" \
    -DFT2_BUILD_LIBRARY -DFT_CONFIG_OPTION_SUBPIXEL_RENDERING \
    '-DFT_CONFIG_MODULES_H="browser-ftmodule.h"' \
    -I"$scratch/include" -I"$root/native" \
    --no-entry -O2 -sWASM=0 -sSINGLE_FILE=1 -sMODULARIZE=1 -sEXPORT_ES6=1 \
    -sEXPORT_NAME=createPdFont -sENVIRONMENT=web,node -sALLOW_MEMORY_GROWTH=1 \
    -sEXPORTED_FUNCTIONS='["_malloc","_free"]' \
    -sEXPORTED_RUNTIME_METHODS='["HEAPU8","HEAP32"]' \
    -o "$scratch/pd-font.mjs"

cp "$scratch/docs/FTL.TXT" "$root/web/engine/FreeType-LICENSE.txt"
mv "$scratch/pd-font.mjs" "$root/web/engine/"
