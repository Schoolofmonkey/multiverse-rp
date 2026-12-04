#!/usr/bin/env bash
# Multiverse RP — local CPU semantic recall setup (DietPi/Linux)
# Safe to re-run after a failed download or a future restore.
# Does NOT modify story saves, lorebooks, galleries or Apache.
set -Eeuo pipefail

VENV='/opt/multiverse-embeddings'
PRIVATE='/var/lib/multiverse-rp'
MODEL_DIR="$PRIVATE/vector-models"
HF_CACHE="$MODEL_DIR/hf-cache"
SERVICE='multiverse-gallery.service'
DROPIN_DIR="/etc/systemd/system/$SERVICE.d"
DROPIN="$DROPIN_DIR/semantic-recall-cache.conf"
MODEL='BAAI/bge-small-en-v1.5'
OFFLINE_MODEL="$PRIVATE/offline-model"

fail() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }
trap 'printf "\nSemantic Recall setup stopped. Existing Multiverse RP data was not changed.\n" >&2' ERR

[[ $EUID -eq 0 ]] || fail 'Run this script as root: sudo bash /var/www/html/setup-semantic-recall.sh'
command -v python3 >/dev/null || fail 'python3 is required.'
command -v runuser >/dev/null || fail 'runuser is required.'
command -v systemctl >/dev/null || fail 'systemctl is required.'
id www-data >/dev/null 2>&1 || fail 'Linux account www-data is missing.'
systemctl cat "$SERVICE" >/dev/null 2>&1 || fail "$SERVICE does not exist; install the Multiverse RP backend first."
[[ -d "$PRIVATE" ]] || fail "$PRIVATE does not exist; the Multiverse RP private folder must be set up first."
[[ ! -L "$MODEL_DIR" && ! -L "$HF_CACHE" ]] || fail 'Model cache path is a symlink; refusing to change its ownership.'

printf '\n== Multiverse RP: local semantic recall setup ==\n'
printf 'CPU-only embeddings. Existing saves and Gallery files stay untouched.\n\n'

# The Gallery service runs as www-data. Both the model cache and the HF/Xet
# temporary/log cache must be writable by that account.
install -d -o www-data -g www-data -m 0750 "$MODEL_DIR" "$HF_CACHE"
# Repair ownership of ONLY the dedicated embedding cache (including remnants
# of an interrupted download); never recursively chown the private data folder.
chown -R www-data:www-data "$MODEL_DIR"
chmod 0750 "$MODEL_DIR" "$HF_CACHE"
runuser -u www-data -- test -w "$HF_CACHE" || fail "www-data cannot write to $HF_CACHE; check parent directory access."

# Persist a writable cache across service restarts; setting it only during the
# one-time download is not sufficient for later model loads or downloads.
install -d -o root -g root -m 0755 "$DROPIN_DIR"
cat > "$DROPIN" <<EOF
[Service]
Environment="HF_HOME=$HF_CACHE"
Environment="XDG_CACHE_HOME=$HF_CACHE"
Environment="HF_HUB_OFFLINE=1"
EOF
chmod 0644 "$DROPIN"

if [[ ! -x "$VENV/bin/python" ]]; then
    printf '[1/4] Creating isolated Python embedding environment...\n'
    if ! python3 -m venv "$VENV"; then
        printf 'python3-venv was unavailable; installing the DietPi package...\n'
        apt-get update
        DEBIAN_FRONTEND=noninteractive apt-get install -y python3-venv
        python3 -m venv "$VENV" || fail 'Unable to create Python embedding environment.'
    fi
else
    printf '[1/4] Existing isolated embedding environment found.\n'
fi

if "$VENV/bin/python" -c 'from importlib.metadata import version; from fastembed import TextEmbedding; assert (0, 6) <= tuple(map(int, version("fastembed").split(".")[:2])) < (1, 0)' >/dev/null 2>&1; then
    printf '[2/4] Compatible FastEmbed is installed.\n'
else
    printf '[2/4] Installing FastEmbed into isolated environment...\n'
    "$VENV/bin/python" -m pip install --disable-pip-version-check 'fastembed>=0.6,<1.0'
fi

printf '[3/4] Testing the local model as www-data (offline only)...\n'
if [[ -d "$OFFLINE_MODEL" ]]; then
    [[ ! -L "$OFFLINE_MODEL" ]] || fail 'Bundled model folder is a symlink; refusing to modify it.'
    for name in model_optimized.onnx tokenizer.json config.json tokenizer_config.json special_tokens_map.json; do
        [[ -s "$OFFLINE_MODEL/$name" ]] || fail "Missing bundled model file: $OFFLINE_MODEL/$name"
    done
    # Only this model folder: never change ownership of stories/settings.
    chown -R www-data:www-data "$OFFLINE_MODEL"
    find "$OFFLINE_MODEL" -type d -exec chmod 0750 {} +
    find "$OFFLINE_MODEL" -type f -exec chmod 0640 {} +
fi
# Never download the model. local_files_only=True ensures no HF model fetch.
# FastEmbed Python dependencies may require internet on a new server.
runuser -u www-data -- env \
    HF_HOME="$HF_CACHE" \
    XDG_CACHE_HOME="$HF_CACHE" \
    HF_HUB_OFFLINE=1 \
    "$VENV/bin/python" - "$MODEL" "$MODEL_DIR" "$OFFLINE_MODEL" <<'PY'
import sys
from fastembed import TextEmbedding
name, cache, bundle = sys.argv[1:4]
from pathlib import Path
required = ('model_optimized.onnx', 'tokenizer.json', 'config.json',
            'tokenizer_config.json', 'special_tokens_map.json')
args = dict(model_name=name, cache_dir=cache, local_files_only=True)
if all((Path(bundle) / f).is_file() for f in required):
    args['specific_model_path'] = bundle
else:
    print('No bundled model found; checking the existing local FastEmbed cache.')
model = TextEmbedding(**args)
result = list(model.embed(['Multiverse RP semantic recall installation check']))
if not result or len(result[0]) != 384:
    raise RuntimeError('Expected a 384-dimension embedding from the bundled BGE model')
print(f'OK: {name} generated a {len(result[0])}-dimension CPU embedding.')
PY

printf '[4/4] Applying cache settings and restarting %s...\n' "$SERVICE"
systemctl daemon-reload
systemctl restart "$SERVICE"
systemctl is-active --quiet "$SERVICE" || fail "$SERVICE did not become active. Check: journalctl -u $SERVICE -n 40 --no-pager"

printf '\nSUCCESS: Semantic Recall model ready and %s is active.\n' "$SERVICE"
printf 'Open Multiverse RP > Memory > Semantic Recall to check indexing.\n'
printf 'To troubleshoot: journalctl -u %s -n 40 --no-pager\n' "$SERVICE"
