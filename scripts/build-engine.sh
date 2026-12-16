#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
build=${PD_BUILD_DIR:-"$root/.build"}
version=0.56-2
source_dir=${PD_SOURCE_DIR:-"$build/pure-data-$version"}
compiler=${EMCC:-emcc}

if ! command -v "$compiler" >/dev/null; then
    printf 'Install and activate Emscripten SDK 4.0.22, or set EMCC to its emcc executable.\n' >&2
    exit 1
fi

mkdir -p "$build" "$root/web/engine"
scratch=$(mktemp -d "$build/engine.XXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
if [[ ! -f "$source_dir/libpd/Makefile" ]]; then
    if [[ -n "${PD_SOURCE_DIR:-}" ]]; then
        printf 'Pure Data source directory is missing libpd/Makefile.\n' >&2
        exit 1
    fi
    archive="$build/pure-data-$version.tar.gz"
    checksum=0771a1a627b0dc50ef3c1dcfb15d5f0357e373cdf1216422a91adedbbd8518a6
    if ! printf '%s  %s\n' "$checksum" "$archive" | sha256sum -c --status; then
        curl -fL --retry 3 \
            "https://codeload.github.com/pure-data/pure-data/tar.gz/refs/tags/$version" \
            -o "$scratch/source.tar.gz"
        printf '%s  %s\n' "$checksum" "$scratch/source.tar.gz" | sha256sum -c -
        mv "$scratch/source.tar.gz" "$archive"
    fi
    tar -xzf "$archive" -C "$build"
fi

patch --batch -o "$scratch/d_soundfile.c" "$source_dir/src/d_soundfile.c" \
    < "$root/native/soundfile-browser.patch"
patch --batch -o "$scratch/x_gui.c" "$source_dir/src/x_gui.c" \
    < "$root/native/file-panels.patch"
patch --batch -o "$scratch/x_connective.c" "$source_dir/src/x_connective.c" \
    < "$root/native/browser-x_connective.c.patch"
patch --batch -o "$scratch/g_clone.c" "$source_dir/src/g_clone.c" \
    < "$root/native/browser-g_clone.c.patch"
patch --batch -o "$scratch/s_inter_gui.c" "$source_dir/src/s_inter_gui.c" \
    < "$root/native/browser-drawing.patch"
patch --batch -o "$scratch/g_rtext.c" "$source_dir/src/g_rtext.c" \
    < "$root/native/browser-rtext.patch"
patch --batch -o "$scratch/g_text.c" "$source_dir/src/g_text.c" \
    < "$root/native/browser-message.patch"
patch --batch -o "$scratch/s_main.c" "$source_dir/src/s_main.c" \
    < "$root/native/browser-font.patch"
patch --batch -o "$scratch/g_all_guis.c" "$source_dir/src/g_all_guis.c" \
    < "$root/native/browser-widgets.patch"
patch --batch -o "$scratch/g_array.c" "$source_dir/src/g_array.c" \
    < "$root/native/browser-array.patch"
patch --batch -o "$scratch/s_print.c" "$source_dir/src/s_print.c" \
    < "$root/native/browser-console.patch"
for browser_source in g_undo.c g_undo.h g_editor.c m_binbuf.c; do
    patch --batch -o "$scratch/$browser_source" "$source_dir/src/$browser_source" \
        < "$root/native/browser-$browser_source.patch"
done
mkdir "$scratch/vanilla"
cp "$source_dir"/extra/*.pd "$scratch/vanilla/"

# Follow the source lists used by the upstream libpd build.
mapfile -t source_names < <(
    sed -n '/^PDSRC = /,/^$/p; /^EXTRASRC = /,/^$/p; /^LIBPDSRC = /,/^$/p' \
        "$source_dir/libpd/Makefile" | awk '{ for (i=1; i<=NF; i++) if ($i ~ /\.c$/) print $i }'
)
sources=()
for source_name in "${source_names[@]}"; do
    if [[ "$source_name" == d_soundfile.c || "$source_name" == x_gui.c || "$source_name" == x_connective.c || "$source_name" == g_clone.c ||
          "$source_name" == s_inter_gui.c || "$source_name" == g_rtext.c || "$source_name" == s_main.c ||
          "$source_name" == g_all_guis.c || "$source_name" == g_text.c || "$source_name" == g_array.c ||
          "$source_name" == s_print.c || "$source_name" == g_undo.c || "$source_name" == g_editor.c ||
          "$source_name" == m_binbuf.c ]]; then
        sources+=("$scratch/$source_name")
    elif [[ -f "$source_dir/src/$source_name" ]]; then
        sources+=("$source_dir/src/$source_name")
    else
        matches=("$source_dir"/extra/*/"$source_name")
        sources+=("${matches[0]}")
    fi
done

runtime_methods='["FS","cwrap","UTF8ToString","UTF8ArrayToString","lengthBytesUTF8","stringToUTF8","HEAPF32"]'
exports='["_malloc","_free","_libpd_init","_libpd_init_audio","_libpd_blocksize","_libpd_openfile","_libpd_closefile","_libpd_exists","_libpd_getdollarzero","_libpd_process_raw","_libpd_float","_libpd_symbol","_libpd_bang","_libpd_start_message","_libpd_add_float","_libpd_add_symbol","_libpd_finish_message","_libpd_finish_list","_libpd_midibyte","_libpd_sysrealtime","_libpd_noteon","_libpd_controlchange","_libpd_programchange","_libpd_pitchbend","_libpd_aftertouch","_libpd_polyaftertouch"]'

browser_sources=("$root/native/browser.c" "$root/native/rosetta-stoned.c")
if [[ -f "$root/native/data.c" ]]; then
    browser_sources+=("$root/native/data.c")
fi
"$compiler" "${sources[@]}" "${browser_sources[@]}" \
    -I"$scratch" -I"$source_dir/src" -I"$root/native" -DPD -DPD_INTERNAL -DPD_BROWSER \
    "-ffile-prefix-map=$source_dir=pure-data-$version" \
    "-ffile-prefix-map=$scratch=pure-data-$version/src" \
    "-ffile-prefix-map=$root/native=browser-pd/native" \
    -DUSEAPI_DUMMY -DLIBPD_EXTRA \
    -DHAVE_UNISTD_H -DHAVE_ALLOCA_H -DHAVE_ENDIAN_H -DLIBPD_NO_NUMERIC \
    -Wno-int-to-pointer-cast -Wno-pointer-to-int-cast -Wno-deprecated-declarations \
    -Wno-error=incompatible-function-pointer-types \
    --no-entry -O2 -sWASM=0 -sSINGLE_FILE=1 -sMODULARIZE=1 -sEXPORT_ES6=1 \
    -sEXPORT_NAME=createPdModule -sENVIRONMENT=web,worker,node,shell \
    -sEMULATE_FUNCTION_POINTER_CASTS=1 -sFORCE_FILESYSTEM=1 \
    -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=33554432 \
    -sEXPORTED_RUNTIME_METHODS="$runtime_methods" -sEXPORTED_FUNCTIONS="$exports" \
    --embed-file "$scratch/vanilla@/vanilla" \
    -o "$scratch/pd.mjs"

cp "$source_dir/LICENSE.txt" "$root/web/engine/LICENSE.txt"
cp "$source_dir/font/DejaVuSansMono-Bold.ttf" "$root/web/engine/"
cp "$source_dir/font/LICENSE" "$root/web/engine/DejaVu-LICENSE.txt"
bash "$root/scripts/build-font.sh"
mv "$scratch/pd.mjs" "$root/web/engine/pd.mjs"
