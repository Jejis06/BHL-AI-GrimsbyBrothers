#!/usr/bin/env bash
# Konwersja polskiego modelu embeddingowego sdadas/mmlw-e5-small do GGUF (Q8_0, ~126 MB) dla llama.rn / llama.cpp.
# Model ma architekturę BertModel z tokenizerem XLM-R (sentencepiece). Konwerter llama.cpp czyta sentencepiece
# tylko dla XLMRobertaModel, więc w kopii config.json podmieniamy architekturę (wagi są te same).
# Weryfikacja: cos(wektor GGUF, wektor sentence-transformers) = 0,9999 dla 5 zdań testowych (docs/eval.md).
#
# Wymaga: python 3.12 (uv), git, brew install llama.cpp.   Wynik: mmlw-e5-small-q8_0.gguf (nie commitujemy *.gguf).
set -euo pipefail
WORK="${1:-./emb-work}"
mkdir -p "$WORK" && cd "$WORK"
[ -d llamacpp ] || git clone -q --depth 1 https://github.com/ggml-org/llama.cpp.git llamacpp
[ -d venv ] || uv venv -q -p 3.12 venv
. venv/bin/activate
uv pip install -q numpy sentencepiece safetensors "transformers>=4.45,<5" protobuf torch --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple
uv pip install -q -e llamacpp/gguf-py
python - <<'PY'
import json, shutil
from huggingface_hub import snapshot_download
src = snapshot_download("sdadas/mmlw-e5-small", local_dir="models/mmlw-e5-small", allow_patterns=["*.json", "*.model", "*.safetensors", "*.txt"])
shutil.copytree(src, "models/mmlw-xlmr", dirs_exist_ok=True)
c = json.load(open("models/mmlw-xlmr/config.json"))
c["architectures"] = ["XLMRobertaModel"]
c["pad_token_id"] = None
json.dump(c, open("models/mmlw-xlmr/config.json", "w"), indent=2)
PY
python llamacpp/convert_hf_to_gguf.py models/mmlw-xlmr --outtype q8_0 --outfile mmlw-e5-small-q8_0.gguf
echo "gotowe: $WORK/mmlw-e5-small-q8_0.gguf (uruchom: llama-server -m ... --embedding --pooling cls)"
