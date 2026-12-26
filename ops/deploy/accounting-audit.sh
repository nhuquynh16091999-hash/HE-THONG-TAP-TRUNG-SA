#!/usr/bin/env bash
#
# Agent kế toán soát một lượt (23/12/2026) — chạy bởi systemd talpha-accounting.timer mỗi sáng 08:05 (Docker: việc `ke_toan`).
# Gọi CHÍNH route của dashboard (nút "Soát lại ngay" ở 📒 Sổ tay quản lí → Agent kế toán). Chỉ đọc số, không sửa sổ kế toán.
# Chạy tay: bash /opt/talpha/ops/deploy/accounting-audit.sh
set -uo pipefail

PORT="${PORT:-3000}"
BASE="${TALPHA_BASE_URL:-${TALPHA_DASH_URL:-http://127.0.0.1:${PORT}}}"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CHIA=$(cat "$REPO/data/.internal_token" 2>/dev/null | tr -d '[:space:]' || true)
CHIA_HDR=()
[ -n "$CHIA" ] && CHIA_HDR=(-H "x-talpha-token: $CHIA")

if kq=$(curl -sS -X POST --max-time 600 -H 'Content-Type: application/json' ${CHIA_HDR[@]+"${CHIA_HDR[@]}"} \
        -d '{"action":"run"}' "${BASE}/api/talpha/accounting-audit"); then
    echo "${kq:0:600}"
    printf '%s' "$kq" | grep -q '"ok":true' && exit 0
    echo "→ soát kế toán THẤT BẠI (xem thông báo ở trên)"
    exit 1
fi
echo "curl lỗi khi gọi ${BASE}/api/talpha/accounting-audit"
exit 1
