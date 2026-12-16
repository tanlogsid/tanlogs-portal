#!/bin/bash
# TANLOGSID - perantara API ID Express di VPS (IP tetap 103.52.115.130).
# Supabase -> VPS (HTTPS, wajib header X-Relay-Token) -> ID Express. Kunci API ID Express TIDAK disimpan di VPS.
set -e
HOST=103-52-115-130.sslip.io
apt-get update -y
apt-get install -y curl gnupg openssl debian-keyring debian-archive-keyring apt-transport-https
# Ubuntu 22.04 belum punya paket caddy: pakai repo resmi Caddy.
if ! apt-cache show caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
fi
apt-get install -y caddy
T=$(openssl rand -hex 24)
cat > /etc/caddy/Caddyfile <<CADDY
$HOST {
	handle_path /stg/* {
		@tolak not header X-Relay-Token $T
		respond @tolak 403
		reverse_proxy https://api-stg.idexpress.tech {
			header_up Host api-stg.idexpress.tech
			header_up -X-Relay-Token
		}
	}
	handle {
		respond "TANLOGSID" 200
	}
}
CADDY
command -v ufw >/dev/null && ufw allow 22/tcp >/dev/null && ufw allow 80/tcp >/dev/null && ufw allow 443/tcp >/dev/null || true
systemctl enable caddy >/dev/null 2>&1
systemctl restart caddy
sleep 8
echo
echo "================ SELESAI ================"
echo "Tes ke ID Express dari VPS ini (403 = belum di-whitelist, 200/405 = sudah dibuka):"
curl -s -o /dev/null -w "HTTP %{http_code}\n" https://api-stg.idexpress.tech/open/v1/waybill/get-tracking || true
echo
echo "Salin 2 nilai ini ke Supabase -> Edge Functions -> Secrets:"
echo "IDX_BASE_URL    = https://$HOST/stg"
echo "IDX_RELAY_TOKEN = $T"
echo "========================================="
