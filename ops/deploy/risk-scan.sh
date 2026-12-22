#!/usr/bin/env bash
#
# Quét cảnh báo rủi ro (22/12/2026) — chạy bởi systemd talpha-risk.timer mỗi giờ phút :45 (Docker: việc `canh_bao`).
# Gọi CHÍNH route của dashboard (nút "Quét ngay" ở 🔔 Thông báo → Cảnh báo rủi ro): 7 agent đọc số các màn rồi ghi
# bảng risk_alerts. Phút :45 vì kéo số :00, vận đơn :10, báo cáo :20, bot :30, tồn kho :40 — quét sau cùng để đọc số mới.
# Chạy tay: bash /opt/talpha/ops/deploy/risk-scan.sh
set -uo pipefail

PORT="${PORT:-3000}"
BASE="${TALPHA_BASE_URL:-${TALPHA_DASH_URL:-http://127.0.0.1:${PORT}}}"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CHIA=$(cat "$REPO/data/.internal_token" 2>/dev/null | tr -d '[:space:]' || true)
CHIA_HDR=()
[ -n "$CHIA" ] && CHIA_HDR=(-H "x-talpha-token: $CHIA")

if kq=$(curl -sS -X POST --max-time 600 -H 'Content-Type: application/json' ${CHIA_HDR[@]+"${CHIA_HDR[@]}"} \
        -d '{"action":"scan"}' "${BASE}/api/talpha/risk-alerts"); then
    echo "${kq:0:1500}"
    # Lượt bị bỏ vì đang có lượt khác chạy ("skipped") không phải hỏng; "ok":false không kèm skipped mới là hỏng.
    if printf '%s' "$kq" | grep -q '"ok":true'; then exit 0; fi
    if printf '%s' "$kq" | grep -q 'Đang có một lượt quét khác'; then echo "→ bỏ lượt: đang có lượt khác chạy"; exit 0; fi
    echo "→ quét THẤT BẠI (xem thông báo ở trên)"
    exit 1
fi
echo "curl lỗi khi gọi ${BASE}/api/talpha/risk-alerts"
exit 1
