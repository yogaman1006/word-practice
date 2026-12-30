#!/bin/sh
# Gets everything tools/record.py needs into one folder, about 700 MB, free, no account:  sh tools/record-setup.sh /path/to/folder
# Then:  /path/to/folder/v/bin/python tools/record.py --models=/path/to/folder
set -e
D=$1; [ -n "$D" ] || { echo "give a folder"; exit 1; }
mkdir -p "$D"
command -v uv >/dev/null || python3 -m pip install -q uv
[ -d "$D/v" ] || uv venv -q --python 3.12 "$D/v"
export VIRTUAL_ENV="$D/v"
uv pip install -q kokoro-onnx==0.7.0 "misaki[en]==0.9.4" soundfile==0.14.0 num2words "https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl"
uv pip uninstall -q spacy-curated-transformers curated-transformers curated-tokenizers torch 2>/dev/null || true # not needed, and they break the import
for f in kokoro-v1.0.onnx voices-v1.0.bin; do
  [ -f "$D/$f" ] || { curl -fsSL -o "$D/$f.part" "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/$f" && mv "$D/$f.part" "$D/$f"; }
done
command -v ffmpeg >/dev/null || echo "ffmpeg is missing too"
echo ready
