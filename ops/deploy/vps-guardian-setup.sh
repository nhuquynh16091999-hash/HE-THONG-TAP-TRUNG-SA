#!/usr/bin/env bash
#
# Dựng BỘ CANH GÁC (ops/guardian/guardian.py) — 5 phút một lượt soát toàn hệ thống, tự sửa lỗi vận hành,
# báo nhóm Telegram hệ thống, xếp hàng lỗi cần đọc code cho agent AI trên máy Mac. Xem ops/guardian/README.md.
#
# vps-setup.sh gọi script này MỖI lần deploy (ghi lại unit cho khớp repo; enable --now lặp lại vô hại).
# Chạy tay TRÊN MÁY CHỦ:   bash /opt/talpha/ops/deploy/vps-guardian-setup.sh
# Tắt hẳn:                 systemctl disable --now talpha-guardian.timer
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/talpha}"
PORT="${PORT:-3000}"
[ -f "$APP_DIR/ops/guardian/guardian.py" ] || { echo "✗ thiếu $APP_DIR/ops/guardian/guardian.py" >&2; exit 1; }
mkdir -p "$APP_DIR/data/guardian" && chmod 700 "$APP_DIR/data/guardian"

cat > /etc/systemd/system/talpha-guardian.service <<EOF
[Unit]
Description=TALPHA — bộ canh gác: soát lỗi toàn hệ thống, tự sửa lỗi vận hành, báo Telegram
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
WorkingDirectory=$APP_DIR
EnvironmentFile=$APP_DIR/dashboard-ui/.env.local
Environment=HOME=/root
Environment=TALPHA_APP_DIR=$APP_DIR
Environment=PORT_DASHBOARD=$PORT
ExecStart=$APP_DIR/.venv/bin/python $APP_DIR/ops/guardian/guardian.py
# 5 phút một lượt: bỏ dòng Starting/Finished của systemd, giữ dòng của script.
SyslogLevel=notice
LogLevelMax=notice
# Lượt có khởi động lại dashboard chờ tới 60 giây + soát API tối đa 90 giây mỗi route.
TimeoutStartSec=600
EOF
cat > /etc/systemd/system/talpha-guardian.timer <<'EOF'
[Unit]
Description=Bộ canh gác ANTALO, 5 phút/lần

[Timer]
# Phút :02, :07… — lệch khỏi đầu giờ (sync), :10 (vận đơn), :20 (báo cáo) để không tranh CPU máy 1 nhân.
OnCalendar=*-*-* *:02/5:30
AccuracySec=5s
Persistent=false

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now talpha-guardian.timer >/dev/null 2>&1 \
    && echo "   đã bật — nhật ký: journalctl -u talpha-guardian · sổ: $APP_DIR/data/guardian/state.json" \
    || { echo "!! không bật được talpha-guardian.timer" >&2; exit 1; }
[ -f "$APP_DIR/data/guardian/config.json" ] \
    || echo "   CHƯA đặt nhóm Telegram nhận tin: $APP_DIR/.venv/bin/python $APP_DIR/ops/guardian/guardian.py --set-chat <mã nhóm>"
