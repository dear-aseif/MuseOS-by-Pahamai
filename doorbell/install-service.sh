#!/usr/bin/env bash
# Pasang atau pasang ulang layanan museos-doorbell (systemd).
# Jalankan dari folder doorbell ini dengan hak sudo/root:
#   sudo bash install-service.sh
# Layanan berjalan sebagai pemakai non-root (bawaan: pemakai yang menjalankan
# sudo, atau pemilik folder ini; timpa dengan DOORBELL_USER=... bila perlu).
# Nilai proxy dibaca dari environment saat skrip ini dijalankan dan ditulis ke
# EnvironmentFile berizin 0600, TIDAK ke berkas unit yang bisa dibaca semua
# orang. Di mesin tanpa proxy, baris proxy itu kosong dan tidak berpengaruh.
# Jalankan ulang skrip ini bila unit systemd hilang (mis. mesin virtual
# diganti total); skrip ini idempoten.
set -euo pipefail
umask 077

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NODE_BIN="$(command -v node)"
UNIT=/etc/systemd/system/museos-doorbell.service
ENV_FILE=/etc/systemd/system/museos-doorbell.env

SERVICE_USER="${DOORBELL_USER:-${SUDO_USER:-}}"
if [ -z "$SERVICE_USER" ] || [ "$SERVICE_USER" = "root" ]; then
  SERVICE_USER="$(stat -c %U "$DIR" 2>/dev/null || true)"
fi
if [ -z "$SERVICE_USER" ] || [ "$SERVICE_USER" = "root" ] \
   || ! id "$SERVICE_USER" >/dev/null 2>&1 \
   || [ "$(id -u "$SERVICE_USER")" -eq 0 ]; then
  echo "Gagal: tentukan pemakai non-root untuk layanan, contoh:" >&2
  echo "  sudo DOORBELL_USER=<nama-pemakai> bash install-service.sh" >&2
  exit 1
fi
SERVICE_GROUP="${DOORBELL_GROUP:-$(id -gn "$SERVICE_USER")}"
SERVICE_HOME="$(getent passwd "$SERVICE_USER" | cut -d: -f6)"
if [ -z "$SERVICE_HOME" ]; then
  echo "Gagal: folder home pemakai $SERVICE_USER tidak ditemukan." >&2
  exit 1
fi

# Tulis EnvironmentFile (0600, hanya root; systemd membacanya sebelum
# menurunkan hak ke User=). Tolak nilai berisi baris baru agar tidak bisa
# menyuntikkan variabel lain, dan kutip nilai agar spasi/# aman.
write_env() {
  local name="$1" value="$2" escaped
  case "$value" in
    *$'\n'*|*$'\r'*)
      echo "Gagal: nilai $name berisi baris baru." >&2
      exit 1
      ;;
  esac
  escaped="${value//\\/\\\\}"
  escaped="${escaped//\"/\\\"}"
  printf '%s="%s"\n' "$name" "$escaped" >> "$ENV_FILE"
}

: > "$ENV_FILE"
chmod 600 "$ENV_FILE"
write_env HOME "$SERVICE_HOME"
write_env NODE_USE_ENV_PROXY "1"
write_env http_proxy "${http_proxy:-}"
write_env https_proxy "${https_proxy:-}"
write_env HTTP_PROXY "${HTTP_PROXY:-}"
write_env HTTPS_PROXY "${HTTPS_PROXY:-}"
write_env no_proxy "${no_proxy:-}"
write_env NO_PROXY "${NO_PROXY:-}"
chmod 600 "$ENV_FILE"

cat > "$UNIT" <<EOF
[Unit]
Description=MuseOS Doorbell listener
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
Type=simple
User=${SERVICE_USER}
Group=${SERVICE_GROUP}
WorkingDirectory=${DIR}
ExecStart=${NODE_BIN} ${DIR}/listener.mjs
Restart=always
RestartSec=10
EnvironmentFile=${ENV_FILE}
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
UMask=0077

[Install]
WantedBy=multi-user.target
EOF
chmod 644 "$UNIT"

# Berkas runtime lama mungkin milik root dari pemasangan sebelumnya;
# serahkan ke pemakai layanan dan kunci izinnya.
for f in "${DIR}/status.json" "${DIR}/events.jsonl"; do
  if [ -e "$f" ]; then
    chown "${SERVICE_USER}:${SERVICE_GROUP}" "$f" || true
    chmod 600 "$f" || true
  fi
done

systemctl daemon-reload
systemctl enable museos-doorbell >/dev/null 2>&1 || true
systemctl restart museos-doorbell
sleep 4
systemctl is-active museos-doorbell
cat "${DIR}/status.json"
