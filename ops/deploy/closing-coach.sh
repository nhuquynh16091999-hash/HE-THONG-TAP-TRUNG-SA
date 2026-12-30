#!/usr/bin/env bash
#
# Agent chốt đơn đọc một lượt (30/12/2026) — chạy bởi systemd talpha-closing-coach.timer mỗi sáng 08:20 (Docker: việc `chot_don`).
# Gọi CHÍNH route của dashboard (nút "Đọc lại ngay" ở 📒 Sổ tay quản lí → Agent chốt đơn). Chỉ đọc hội thoại và đơn; không nhắn
# khách, không sửa kịch bản. Lượt đầu AI đọc hết lịch sử nên mất vài phút; các lượt sau chỉ đọc hội thoại mới.
# Chạy tay: bash /opt/talpha/ops/deploy/closing-coach.sh
set -uo pipefail

PORT="${PORT:-3000}"
BASE="${TALPHA_BASE_URL:-${TALPHA_DASH_URL:-http://127.0.0.1:${PORT}}}"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CHIA=$(cat "$REPO/data/.internal_token" 2>/dev/null | tr -d '[:space:]' || true)
CHIA_HDR=()
[ -n "$CHIA" ] && CHIA_HDR=(-H "x-talpha-token: $CHIA")

if kq=$(curl -sS -X POST --max-time 840 -H 'Content-Type: application/json' ${CHIA_HDR[@]+"${CHIA_HDR[@]}"} \
        -d '{"action":"run"}' "${BASE}/api/talpha/closing-coach"); then
    echo "${kq:0:600}"
    printf '%s' "$kq" | grep -q '"ok":true' && exit 0
    echo "→ Agent chốt đơn THẤT BẠI (xem thông báo ở trên)"
    exit 1
fi
echo "curl lỗi khi gọi ${BASE}/api/talpha/closing-coach"
exit 1
