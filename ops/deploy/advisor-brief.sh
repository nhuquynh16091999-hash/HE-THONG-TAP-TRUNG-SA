#!/usr/bin/env bash
#
# Quân sư lập bản tham mưu (22/12/2026) — chạy bởi systemd talpha-advisor.timer mỗi sáng 07:50 (Docker: việc `quan_su`).
# Gọi CHÍNH route của dashboard (nút "Lập lại" ở 📒 Sổ tay quản lí → Quân sư AI): đọc số các màn + cảnh báo đang mở, hỏi AI,
# ghi bảng advisor_briefs. Chạy tay: bash /opt/talpha/ops/deploy/advisor-brief.sh
set -uo pipefail

PORT="${PORT:-3000}"
BASE="${TALPHA_BASE_URL:-${TALPHA_DASH_URL:-http://127.0.0.1:${PORT}}}"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CHIA=$(cat "$REPO/data/.internal_token" 2>/dev/null | tr -d '[:space:]' || true)
CHIA_HDR=()
[ -n "$CHIA" ] && CHIA_HDR=(-H "x-talpha-token: $CHIA")

if kq=$(curl -sS -X POST --max-time 600 -H 'Content-Type: application/json' ${CHIA_HDR[@]+"${CHIA_HDR[@]}"} \
        -d '{"action":"generate"}' "${BASE}/api/talpha/advisor"); then
    echo "${kq:0:600}"
    if printf '%s' "$kq" | grep -q '"ok":true'; then
        printf '%s' "$kq" | grep -q '"source":"rule"' && echo "→ AI không dùng được, đã ghi bản dự phòng (xem \"note\" ở trên)"
        exit 0
    fi
    echo "→ lập bản tham mưu THẤT BẠI (xem thông báo ở trên)"
    exit 1
fi
echo "curl lỗi khi gọi ${BASE}/api/talpha/advisor"
exit 1
