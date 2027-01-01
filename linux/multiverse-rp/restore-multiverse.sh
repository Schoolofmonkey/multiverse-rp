#!/usr/bin/env bash
# Multiverse RP Linux/DietPi full-backup restore helper.
# Run the helper from a trusted installation or release, passing the backup as data.
set -Eeuo pipefail

usage() {
  cat <<'HELP'
Multiverse RP — Linux Full Restore
Usage:
  sudo bash restore-multiverse.sh /path/to/your-full-backup.zip
  sudo bash restore-multiverse.sh --yes /path/to/your-full-backup.zip
  sudo bash restore-multiverse.sh --web-server nginx --preserve-unit /path/to/your-full-backup.zip
  bash restore-multiverse.sh --verify-only /path/to/your-full-backup.zip

Run this helper from a complete, trusted release.
Verification reads the backup as data and does not execute its contents.
Restore requires Python 3. It combines archived data with the application
and unified port-5003 Gallery service from the trusted release.
HELP
}

yes=0
verify_only=0
web_server='auto'
preserve_unit=0
archive=''
while [[ $# -gt 0 ]]; do
  arg="$1"
  shift
  case "$arg" in
    --yes|-y) yes=1 ;;
    --verify-only) verify_only=1 ;;
    --preserve-unit) preserve_unit=1 ;;
    --web-server)
      [[ $# -gt 0 ]] || { echo '--web-server requires auto, apache, or nginx' >&2; exit 2; }
      web_server="$1"; shift
      [[ "$web_server" =~ ^(auto|apache|nginx)$ ]] || { echo 'Invalid --web-server value' >&2; exit 2; }
      ;;
    --help|-h) usage; exit 0 ;;
    -*) echo "Unknown option: $arg" >&2; usage >&2; exit 2 ;;
    *) if [[ -n "$archive" ]]; then echo 'Specify one backup ZIP.' >&2; exit 2; fi; archive="$arg" ;;
  esac
done
[[ -n "$archive" && -f "$archive" ]] || { usage >&2; exit 2; }
archive="$(cd -- "$(dirname -- "$archive")" && pwd -P)/$(basename -- "$archive")"
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
validator="$script_dir/multiverse_full_backup.py"
[[ -f "$validator" ]] || { echo 'Place the trusted validator beside this helper.' >&2; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo 'Python 3 is required to verify the backup.' >&2; exit 1; }

if [[ "$verify_only" != 1 && "$(id -u)" -ne 0 ]]; then
  echo 'The actual restore needs administrator privileges.' >&2
  printf 'Run: sudo bash %q %q\n' "$script_dir/restore-multiverse.sh" "$archive" >&2
  exit 1
fi

find_sbin() {
  local name="$1"
  if command -v "$name" >/dev/null 2>&1; then
    command -v "$name"
    return 0
  fi
  for candidate in "/usr/sbin/$name" "/sbin/$name"; do
    if [[ -x "$candidate" ]]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

python3 -I "$validator" verify --archive "$archive"
if [[ "$verify_only" == 1 ]]; then
  echo 'Backup verified successfully. No files or services were changed.'
  exit 0
fi

cat <<'NOTICE'

This restores the website's saved content, character Gallery, private settings
and story data. It uses the application and port-5003 Gallery service from this
trusted release. Existing installations with story data get a safety backup
under /var/backups/multiverse-rp/.
NOTICE
if [[ "$yes" != 1 ]]; then
  read -r -p 'Type RESTORE to continue: ' response
  [[ "$response" == RESTORE ]] || { echo 'Cancelled. No files changed.'; exit 1; }
fi

command -v systemctl >/dev/null 2>&1 || { echo 'This restore requires systemd.' >&2; exit 1; }
if [[ "$web_server" == 'auto' ]]; then
  if systemctl is-active --quiet nginx.service; then
    web_server='nginx'
  elif systemctl is-enabled --quiet nginx.service \
    && ! systemctl is-active --quiet apache2.service \
    && ! systemctl is-enabled --quiet apache2.service; then
    web_server='nginx'
  else
    web_server='apache'
  fi
fi

# Validate the chosen web server before replacing any files.
if [[ "$web_server" == 'nginx' ]]; then
  nginx_bin="$(find_sbin nginx)" || { echo 'Nginx is not installed. Install and configure Nginx before restoring.' >&2; exit 1; }
  "$nginx_bin" -t >/dev/null 2>&1 || { echo 'Nginx configuration test failed. Fix Nginx before restoring.' >&2; exit 1; }
else
  if ! find_sbin apache2 >/dev/null 2>&1; then
    command -v apt-get >/dev/null 2>&1 || { echo 'Install Apache before restoring.' >&2; exit 1; }
    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y apache2
    find_sbin apache2 >/dev/null 2>&1 || { echo 'Apache installation did not provide apache2.' >&2; exit 1; }
  fi
  if apachectl_bin="$(find_sbin apache2ctl)"; then
    "$apachectl_bin" -t >/dev/null 2>&1 || { echo 'Apache configuration test failed. Fix Apache before restoring.' >&2; exit 1; }
  fi
fi

restore_args=(restore --archive "$archive")
if [[ "$preserve_unit" == 1 || "$web_server" == 'nginx' ]]; then
  restore_args+=(--preserve-unit)
fi
python3 -I "$validator" "${restore_args[@]}"

if [[ "$web_server" == 'nginx' ]]; then
  if ! systemctl is-active --quiet nginx.service; then
    systemctl start nginx.service
  fi
  systemctl is-active --quiet nginx.service || { echo 'Nginx is not running.' >&2; exit 1; }
  systemctl is-active --quiet multiverse-gallery.service || { echo 'Multiverse Gallery/backend is not running.' >&2; exit 1; }
  echo 'PASS: Nginx and multiverse-gallery.service are running (Apache untouched).'
else
  # Fresh DietPi installations may have Apache but not yet have it enabled.
  systemctl enable --now apache2.service
  printf '\nChecking services...\n'
  systemctl is-active --quiet apache2.service || { echo 'Apache is not running.' >&2; exit 1; }
  systemctl is-active --quiet multiverse-gallery.service || { echo 'Multiverse Gallery/backend is not running.' >&2; exit 1; }
  echo 'PASS: Apache and multiverse-gallery.service are enabled and running.'
fi
echo 'Done. Hard-refresh Multiverse RP and verify a story loads and saves.'
