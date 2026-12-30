#!/usr/bin/env bash
#
# Dựng dashboard TALPHA trên máy chủ Linux sạch.
#
# Chạy TRÊN MÁY CHỦ, một lần duy nhất:
#     bash vps-setup.sh
#
# Sau đó mỗi lần cập nhật code chỉ cần:
#     bash ops/deploy/vps-deploy.sh
#
# Chạy được trên CẢ HAI họ: RHEL/CentOS/Rocky (dnf + firewalld) và
# Debian/Ubuntu (apt + ufw). Máy hiện tại là CentOS Stream 9 — viết cứng theo
# apt như bản đầu là chết ngay dòng đầu.
#
# KHÔNG chứa mật khẩu hay khoá nào. Secrets đi riêng bằng scp.
set -euo pipefail

REPO_URL="${REPO_URL:-git@github.com:nhuquynh16091999-hash/HE-THONG-TAP-TRUNG-SA.git}"
APP_DIR="${APP_DIR:-/opt/talpha}"
NODE_MAJOR="${NODE_MAJOR:-22}"
PORT="${PORT:-3000}"

say()  { printf '\n\033[1;33m▸ %s\033[0m\n' "$*"; }
warn() { printf '\033[1;35m  ! %s\033[0m\n' "$*"; }

# ─────────────────────────────────────────────────────────────────────────
say "0/8 · Nhận dạng máy"
if command -v dnf >/dev/null 2>&1; then
    PKG=dnf; FW=firewalld
elif command -v apt-get >/dev/null 2>&1; then
    PKG=apt; FW=ufw
else
    echo "!! Không nhận ra trình quản lý gói (không có dnf lẫn apt-get)." >&2; exit 1
fi
. /etc/os-release
echo "   $PRETTY_NAME · gói: $PKG · tường lửa: $FW"

pkg_install() {
    if [ "$PKG" = dnf ]; then dnf install -y -q "$@"
    else DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@"; fi
}

# ─────────────────────────────────────────────────────────────────────────
say "1/8 · Gói hệ thống"
if [ "$PKG" = dnf ]; then dnf makecache -q || true
else apt-get update -qq; fi
pkg_install curl git ca-certificates tar

# ─────────────────────────────────────────────────────────────────────────
say "2/8 · Bộ nhớ tạm (swap)"
# `next build` ngốn quãng 1,5–2GB. Máy 1GB RAM mà không có swap thì build bị
# nhân hệ điều hành giết giữa chừng, và thông báo lỗi chẳng nhắc gì tới bộ nhớ
# — chỉ thấy "Killed", rất khó đoán ra nguyên nhân.
RAM_MB=$(free -m | awk '/Mem:/{print $2}')
SWAP_MB=$(free -m | awk '/Swap:/{print $2}')
echo "   RAM ${RAM_MB}MB · swap ${SWAP_MB}MB"
if [ "$RAM_MB" -lt 2048 ] && [ "$SWAP_MB" -lt 2048 ]; then
    warn "RAM thấp và chưa đủ swap — tạo 2GB swap"
    fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
    chmod 600 /swapfile && mkswap -q /swapfile && swapon /swapfile
    grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
    free -m | awk '/Swap:/{print "   swap giờ: "$2"MB"}'
fi

# ─────────────────────────────────────────────────────────────────────────
say "3/8 · Node.js $NODE_MAJOR"
need_node=1
# Cần ≥ 22.18, không chỉ ≥ 22: bản dòng lệnh đối soát QC (ads-reconciliation-cli) và phép thử tests/ads-recon
# nạp thẳng engine .ts — Node chỉ tự bỏ kiểu từ 22.18. Máy đang 22.0–22.17 thì cài lại bản 22 mới nhất.
if command -v node >/dev/null 2>&1 && node -e 'const [a, b] = process.versions.node.split(".").map(Number);
    process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1)'; then
    need_node=0
fi
if [ "$need_node" = 1 ]; then
    if [ "$PKG" = dnf ]; then
        curl -fsSL "https://rpm.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
        dnf install -y -q nodejs
    else
        curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
        apt-get install -y -qq nodejs
    fi
fi
echo "   node $(node -v) · npm $(npm -v)"

# ─────────────────────────────────────────────────────────────────────────
say "4/8 · pm2"
command -v pm2 >/dev/null 2>&1 || npm install -g pm2 --silent
echo "   pm2 $(pm2 -v)"
mkdir -p /var/log/talpha

# ─────────────────────────────────────────────────────────────────────────
say "5/8 · Mã nguồn → $APP_DIR"
# Khoá deploy phải cài trước; from-mac.sh lo việc đó và dừng lại nếu chưa có.
if [ -d "$APP_DIR/.git" ]; then
    # Sổ bản cập nhật (ops/releases/record.py): đánh dấu "đang cài" TRƯỚC khi kéo code — lượt này chết dở thì dấu còn đó.
    [ -f "$APP_DIR/ops/releases/record.py" ] && TALPHA_APP_DIR="$APP_DIR" python3 "$APP_DIR/ops/releases/record.py" start || true
    git -C "$APP_DIR" fetch --all --prune
    git -C "$APP_DIR" reset --hard origin/main
else
    mkdir -p "$(dirname "$APP_DIR")"
    # Cấu hình bí mật đã được chép lên trước khi có repo, nên thư mục đích
    # không rỗng — git clone thẳng vào sẽ từ chối. Clone ra chỗ khác rồi dời.
    TMP=$(mktemp -d)
    git clone --depth 50 "$REPO_URL" "$TMP/repo"
    mkdir -p "$APP_DIR"
    ( cd "$TMP/repo" && tar cf - . ) | ( cd "$APP_DIR" && tar xf - )
    rm -rf "$TMP"
fi
echo "   $(git -C "$APP_DIR" log --oneline -1)"

# ─────────────────────────────────────────────────────────────────────────
say "6/8 · Cài gói và dựng bản chạy"
cd "$APP_DIR/dashboard-ui"
if [ ! -f .env.local ]; then
    echo "!! THIẾU dashboard-ui/.env.local — chép lên trước rồi chạy lại." >&2
    exit 1
fi
# Dựng vào thư mục khác bản đang chạy rồi mới chuyển — lý do ở đầu dashboard-slot.sh.
. "$APP_DIR/ops/deploy/dashboard-slot.sh"
cai_goi
dung_ban_moi

# ─────────────────────────────────────────────────────────────────────────
say "7/8 · pm2 khởi chạy + bật lại khi máy reboot"
chuyen_sang_ban_moi
# Dashboard đã chạy bản mới → ghi một "bản cập nhật" (🔔 Thông báo → Cập nhật hệ thống). Hỏng ở đây không làm hỏng deploy.
TALPHA_APP_DIR="$APP_DIR" python3 "$APP_DIR/ops/releases/record.py" finish || true
cd "$APP_DIR"

# Bot báo cáo (ops/zalo-alerts — gửi qua Telegram từ 30/11/2026, thư mục + tên pm2 giữ như cũ): code vừa kéo về,
# nhưng tiến trình đang chạy giữ code cũ tới khi restart. Chỉ đụng khi bot ĐANG CHẠY — chưa từng bật thì để yên, bật
# lần đầu theo ops/zalo-alerts/README.md. Hỏng ở đây không được làm hỏng deploy.
# Đọc trạng thái qua `pm2 jlist` + node chứ không `pm2 describe | grep -q`: grep thoát
# sớm làm pm2 dính SIGPIPE, và với pipefail thì "tìm thấy" lại thành "không thấy".
zalo_online() {
    pm2 jlist 2>/dev/null | node -e '
        let s = "";
        process.stdin.on("data", (d) => { s += d; }).on("end", () => {
            try {
                const a = JSON.parse(s).find((p) => p.name === "talpha-zalo-alerts");
                process.exit(a && a.pm2_env.status === "online" ? 0 : 1);
            } catch { process.exit(1); }
        });'
}
if zalo_online; then
    if (cd "$APP_DIR/ops/zalo-alerts" && npm ci --no-audit --no-fund >/dev/null 2>&1); then
        pm2 restart talpha-zalo-alerts >/dev/null && echo "   bot báo cáo (Telegram) đã nạp code mới" \
            || warn "restart bot báo cáo lỗi — xem: pm2 logs talpha-zalo-alerts"
    else
        warn "npm ci của bot báo cáo lỗi — bot vẫn chạy code cũ"
    fi
else
    echo "   bot báo cáo chưa bật — bỏ qua (bật lần đầu: ops/zalo-alerts/README.md)"
fi

# Chạy với quyền root thì pm2 tự tạo luôn dịch vụ systemd, rồi in thêm một dòng
# gợi ý cách gỡ: "$ pm2 unstartup systemd". Bản trước đem `| tail -1 | bash`
# dòng đó nên bash kêu "$: command not found" — trông như dựng hỏng trong khi
# thật ra đã xong. Chạy thẳng rồi tự kiểm bằng systemctl mới biết chắc.
pm2 startup systemd -u root --hp /root >/dev/null 2>&1 || true

# Unit do `pm2 startup` sinh ra là Type=forking + PIDFile=/root/.pm2/pm2.pid. Trên máy
# SELinux Enforcing (CentOS/RHEL) systemd (init_t) KHÔNG đọc được file trong /root (nhãn
# admin_home_t) → journal in "Can't convert PID files ... Permission denied", systemd chờ
# mãi PID chính rồi "start operation timed out", GIẾT pm2 và dựng lại — MỖI 90 GIÂY.
# Dính thật 22/09/2026 sau khi máy chủ reboot: NRestarts chạy tới 34, dashboard chết giữa
# nhịp (bot báo cáo gọi API ra "fetch failed") và bot Zalo đăng nhập lại ~40 lần/giờ, rất
# dễ bị Zalo đá phiên nick phụ.
# Drop-in dưới đây bỏ PID file và chuyển sang oneshot: `pm2 resurrect` chạy xong là unit
# coi như xong, không còn ai theo dõi PID để mà timeout. Ghi ở ĐÂY chứ không sửa tay trên
# máy chủ: `pm2 startup` mỗi lần deploy lại ghi đè unit gốc, và máy dựng lại từ đầu thì
# bản sửa tay mất sạch.
install -d /etc/systemd/system/pm2-root.service.d
cat > /etc/systemd/system/pm2-root.service.d/override.conf <<'PM2CONF'
# Do ops/deploy/vps-setup.sh ghi — xem giải thích ở đó. Đừng sửa tay trên máy chủ.
[Service]
Type=oneshot
RemainAfterExit=yes
PIDFile=
TimeoutStartSec=120
PM2CONF
systemctl daemon-reload
systemctl reset-failed pm2-root >/dev/null 2>&1 || true

if systemctl is-enabled pm2-root >/dev/null 2>&1; then
    echo "   dịch vụ pm2-root đã bật — máy khởi động lại dashboard tự lên"
    # Unit đang loop (kiểu lỗi SELinux ở trên) thì nạp lại cấu hình rồi dựng lại một lần.
    if [ "$(systemctl show pm2-root -p ActiveState --value)" = "activating" ]; then
        warn "pm2-root đang loop — dựng lại với drop-in vừa ghi"
        systemctl restart pm2-root >/dev/null 2>&1 || true
        sleep 5
        pm2 resurrect >/dev/null 2>&1 || true
    fi
else
    warn "pm2-root CHƯA bật — máy reboot là dashboard không tự chạy lại"
fi

# ─────────────────────────────────────────────────────────────────────────
say "8/8 · Tường lửa"
# Mở SSH TRƯỚC rồi mới bật tường lửa. Ngược thứ tự là tự khoá mình ra ngoài,
# phải vào console của nhà cung cấp mới gỡ được.
if [ "$FW" = firewalld ]; then
    systemctl enable --now firewalld >/dev/null 2>&1 || true
    firewall-cmd --permanent --add-service=ssh   >/dev/null
    firewall-cmd --permanent --add-port=$PORT/tcp >/dev/null
    firewall-cmd --reload >/dev/null
    echo "   mở: $(firewall-cmd --list-services) · cổng $(firewall-cmd --list-ports)"
else
    ufw allow 22/tcp >/dev/null; ufw allow "$PORT"/tcp >/dev/null
    ufw --force enable >/dev/null; ufw status | head -5
fi

# ─────────────────────────────────────────────────────────────────────────
# HTTPS cho dashboard (06/10/2026 — để cài thành app trên điện thoại, xem
# ops/deploy/nginx-talpha-https.conf). Chỉ làm khi máy đã có nginx + chứng chỉ IP; thiếu thì
# bỏ qua, dashboard vẫn chạy ở http://…:$PORT. `nginx -t` hỏng thì gỡ file vừa chép và KHÔNG
# nạp lại — nginx đang phục vụ cả Bắn bot / AI Sale, không được kéo sập.
say "HTTPS · nginx 443 → dashboard"
HTTPS_SRC="$APP_DIR/ops/deploy/nginx-talpha-https.conf"
HTTPS_DST="/etc/nginx/conf.d/talpha-https.conf"
CERT="/etc/letsencrypt/live/139.180.131.21/fullchain.pem"
if command -v nginx >/dev/null 2>&1 && [ -f "$CERT" ] && [ -f "$HTTPS_SRC" ]; then
    CU=""
    if [ -f "$HTTPS_DST" ]; then CU=$(mktemp); cp "$HTTPS_DST" "$CU"; fi
    cp "$HTTPS_SRC" "$HTTPS_DST"
    if nginx -t >/dev/null 2>&1; then
        systemctl reload nginx && echo "   nginx đã nạp cấu hình HTTPS"
        if [ "$FW" = firewalld ]; then
            firewall-cmd --permanent --add-service=https >/dev/null && firewall-cmd --reload >/dev/null
        else
            ufw allow 443/tcp >/dev/null
        fi
        echo "   chứng chỉ: $(openssl x509 -in "$CERT" -noout -enddate 2>/dev/null)"
    else
        warn "nginx -t KHÔNG qua với cấu hình HTTPS mới — trả lại bản cũ, không nạp lại:"
        nginx -t 2>&1 | tail -3 || true
        if [ -n "$CU" ]; then cp "$CU" "$HTTPS_DST"; else rm -f "$HTTPS_DST"; fi
    fi
    if [ -n "$CU" ]; then rm -f "$CU"; fi
else
    warn "bỏ qua HTTPS — thiếu nginx hoặc chứng chỉ $CERT"
fi

# ─────────────────────────────────────────────────────────────────────────
# Snapshot tồn kho — đường dự phòng của tab Sản phẩm khi POS chết. Từ lúc rời máy Mac
# (07/2026) chưa có gì gọi định kỳ nên snapshot mới nhất cũ hàng tháng. Ghi lại mỗi lần
# deploy cho chắc cấu hình khớp repo; enable --now lặp lại vô hại.
say "Snapshot tồn kho · timer mỗi giờ phút :40"
mkdir -p /root/talpha_reports
cat > /etc/systemd/system/talpha-snapshot.service <<EOF
[Unit]
Description=TALPHA — ghi snapshot tồn kho POS vào BigQuery (dự phòng tab Sản phẩm)
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
Environment=HOME=/root
Environment=TALPHA_APP_DIR=$APP_DIR
Environment=TALPHA_DASH_URL=http://127.0.0.1:$PORT
ExecStart=/bin/bash $APP_DIR/ops/talpha_reports/snapshot_cron.sh inventory
TimeoutStartSec=180
EOF
cat > /etc/systemd/system/talpha-snapshot.timer <<'EOF'
[Unit]
Description=Snapshot tồn kho mỗi giờ phút :40 (né sync :00 và ghi Sheet :20)

[Timer]
OnCalendar=*-*-* *:40:00
RandomizedDelaySec=60
Persistent=true

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now talpha-snapshot.timer >/dev/null 2>&1 \
    && echo "   đã bật — nhật ký: /root/talpha_reports/snapshot_\$(date +%Y%m%d).log" \
    || warn "không bật được talpha-snapshot.timer"

# ─────────────────────────────────────────────────────────────────────────
# Cảnh báo rủi ro (22/12/2026) — 7 agent quét các màn số liệu, ghi bảng risk_alerts cho mục 🔔 Thông báo.
# Phút :45: sau kéo số :00, vận đơn :10, báo cáo :20, bot :30, tồn kho :40.
say "Cảnh báo rủi ro · timer mỗi giờ phút :45"
cat > /etc/systemd/system/talpha-risk.service <<EOF
[Unit]
Description=TALPHA — quét cảnh báo rủi ro (mục Thông báo của dashboard)
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
Environment=HOME=/root
Environment=PORT=$PORT
ExecStart=/bin/bash $APP_DIR/ops/deploy/risk-scan.sh
TimeoutStartSec=660
EOF
cat > /etc/systemd/system/talpha-risk.timer <<'EOF'
[Unit]
Description=Quét cảnh báo rủi ro mỗi giờ phút :45

[Timer]
OnCalendar=*-*-* *:45:00
RandomizedDelaySec=30
Persistent=false

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now talpha-risk.timer >/dev/null 2>&1 \
    && echo "   đã bật — nhật ký: journalctl -u talpha-risk -n 20 --no-pager" \
    || warn "không bật được talpha-risk.timer"

# ─────────────────────────────────────────────────────────────────
# Quân sư (22/12/2026) — mỗi sáng AI lập bản tham mưu (định hướng, kế hoạch, việc hôm nay) từ số các màn + cảnh báo
# đang mở, ghi bảng advisor_briefs cho mục 📒 Sổ tay quản lí → Quân sư AI. 07:50: ngay sau lượt quét cảnh báo 07:45.
say "Quân sư · timer mỗi sáng 07:50"
cat > /etc/systemd/system/talpha-advisor.service <<EOF
[Unit]
Description=TALPHA — Quân sư lập bản tham mưu buổi sáng
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
Environment=HOME=/root
Environment=PORT=$PORT
ExecStart=/bin/bash $APP_DIR/ops/deploy/advisor-brief.sh
TimeoutStartSec=660
EOF
cat > /etc/systemd/system/talpha-advisor.timer <<'EOF'
[Unit]
Description=Quân sư lập bản tham mưu mỗi sáng 07:50 giờ Việt Nam

[Timer]
OnCalendar=*-*-* 07:50:00 Asia/Ho_Chi_Minh
Persistent=true

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now talpha-advisor.timer >/dev/null 2>&1 \
    && echo "   đã bật — nhật ký: journalctl -u talpha-advisor -n 20 --no-pager" \
    || warn "không bật được talpha-advisor.timer"

# ─────────────────────────────────────────────────────────────────
# Agent kế toán (23/12/2026) — mỗi sáng soát chéo sao kê, sổ đơn, lãi lỗ mọi nước, ghi app_documents → accounting_audit cho
# mục 📒 Sổ tay quản lí → Agent kế toán. 08:05: sau lượt quét cảnh báo và Quân sư, tránh gọi route dồn cùng lúc.
say "Agent kế toán · timer mỗi sáng 08:05"
cat > /etc/systemd/system/talpha-accounting.service <<EOF
[Unit]
Description=TALPHA — Agent kế toán soát buổi sáng
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
Environment=HOME=/root
Environment=PORT=$PORT
ExecStart=/bin/bash $APP_DIR/ops/deploy/accounting-audit.sh
TimeoutStartSec=660
EOF
cat > /etc/systemd/system/talpha-accounting.timer <<'EOF'
[Unit]
Description=Agent kế toán soát mỗi sáng 08:05 giờ Việt Nam

[Timer]
OnCalendar=*-*-* 08:05:00 Asia/Ho_Chi_Minh
Persistent=true

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now talpha-accounting.timer >/dev/null 2>&1 \
    && echo "   đã bật — nhật ký: journalctl -u talpha-accounting -n 20 --no-pager" \
    || warn "không bật được talpha-accounting.timer"

# ─────────────────────────────────────────────────────────────────
# Agent chốt đơn (30/12/2026) — mỗi sáng đọc lại hội thoại Chatbot Sỹ Anh đã chat, AI chuyên gia sale đề xuất cách tăng tỷ lệ
# chốt, ghi app_documents → closing_coach cho mục 📒 Sổ tay quản lí → Agent chốt đơn. 08:20: sau Agent kế toán (08:05).
say "Agent chốt đơn · timer mỗi sáng 08:20"
cat > /etc/systemd/system/talpha-closing-coach.service <<EOF
[Unit]
Description=TALPHA — Agent chốt đơn đọc lịch sử chat buổi sáng
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
Environment=HOME=/root
Environment=PORT=$PORT
ExecStart=/bin/bash $APP_DIR/ops/deploy/closing-coach.sh
TimeoutStartSec=900
EOF
cat > /etc/systemd/system/talpha-closing-coach.timer <<'EOF'
[Unit]
Description=Agent chốt đơn đọc lịch sử chat mỗi sáng 08:20 giờ Việt Nam

[Timer]
OnCalendar=*-*-* 08:20:00 Asia/Ho_Chi_Minh
Persistent=true

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now talpha-closing-coach.timer >/dev/null 2>&1 \
    && echo "   đã bật — nhật ký: journalctl -u talpha-closing-coach -n 20 --no-pager" \
    || warn "không bật được talpha-closing-coach.timer"

# ─────────────────────────────────────────────────────────────────────────
# Danh mục sản phẩm — product_catalog nối variation_id của POS với mã SKU; view đơn hàng
# tra giá vốn qua nó. Chưa từng có lịch chạy trên VPS nên bảng trống, giá vốn BQ = 0.
say "Danh mục sản phẩm · timer mỗi ngày 05:10"
cat > /etc/systemd/system/talpha-catalog.service <<EOF
[Unit]
Description=TALPHA — làm tươi product_catalog từ POS vào BigQuery
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
Environment=HOME=/root
Environment=TALPHA_APP_DIR=$APP_DIR
EnvironmentFile=$APP_DIR/dashboard-ui/.env.local
ExecStart=/bin/bash $APP_DIR/ops/talpha_reports/catalog_cron.sh
TimeoutStartSec=900
EOF
cat > /etc/systemd/system/talpha-catalog.timer <<'EOF'
[Unit]
Description=Làm tươi danh mục sản phẩm mỗi ngày 05:10 giờ Việt Nam

[Timer]
OnCalendar=*-*-* 05:10:00 Asia/Ho_Chi_Minh
RandomizedDelaySec=120
Persistent=true

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
if systemctl enable --now talpha-catalog.timer >/dev/null 2>&1; then
    echo "   đã bật — nhật ký: /root/talpha_reports/catalog_\$(date +%Y%m%d).log"
    # Bảng đang trống: chạy một lượt ngay, không đợi tới 05:10. Không chặn deploy.
    systemctl start --no-block talpha-catalog.service || true
else
    warn "không bật được talpha-catalog.timer"
fi

# ─────────────────────────────────────────────────────────────────────────
# Tự xác nhận đơn landing Việt Nam trên POS (17/12/2026). Dừng khẩn: touch $APP_DIR/data/auto_confirm.off
# Persistent=false: máy tắt rồi bật lại thì chờ lượt kế, không cần chạy bù.
say "Tự xác nhận đơn Việt Nam · timer 20 giây"
cat > /etc/systemd/system/talpha-auto-confirm.service <<EOF
[Unit]
Description=TALPHA — tự xác nhận đơn landing Việt Nam trên POS
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
WorkingDirectory=$APP_DIR
EnvironmentFile=$APP_DIR/dashboard-ui/.env.local
Environment=TALPHA_RULES=$APP_DIR/config/talpha_rules.json
ExecStart=$APP_DIR/.venv/bin/python $APP_DIR/sync/talpha/auto_confirm.py
# 20 giây một lượt: bỏ dòng Starting/Finished của systemd (mức info), giữ dòng của script và báo lỗi.
SyslogLevel=notice
LogLevelMax=notice
TimeoutStartSec=900
EOF
cat > /etc/systemd/system/talpha-auto-confirm.timer <<'EOF'
[Unit]
Description=Tự xác nhận đơn landing Việt Nam, 20 giây/lần

[Timer]
OnCalendar=*-*-* *:*:00/20
AccuracySec=1s
Persistent=false

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now talpha-auto-confirm.timer >/dev/null 2>&1 \
    && echo "   đã bật — nhật ký: journalctl -u talpha-auto-confirm · sổ: $APP_DIR/data/auto_confirm_log.jsonl" \
    || warn "không bật được talpha-auto-confirm.timer"

# ─────────────────────────────────────────────────────────────────────────
# Bộ canh gác (22/12/2026): 5 phút soát toàn hệ thống, tự sửa lỗi vận hành, báo Telegram — ops/guardian/README.md.
say "Bộ canh gác · timer 5 phút"
APP_DIR="$APP_DIR" PORT="$PORT" bash "$APP_DIR/ops/deploy/vps-guardian-setup.sh" \
    || warn "không dựng được bộ canh gác — hệ thống vẫn chạy, chỉ thiếu phần tự soát lỗi"

# ─────────────────────────────────────────────────────────────────────────
# Khoá nhập ở /admin → Khoá kết nối (04/11/2026) nằm ở dashboard-ui/.env.khoa.local, TÁCH khỏi
# .env.local để from-mac.sh không đè. Sync, vòng ghi Sheet, danh mục SP đọc khoá qua
# EnvironmentFile, nên nạp thêm file đó SAU .env.local: khoá cùng tên thì khoá trên trang thắng.
# Dấu "-" = file chưa có (chưa ai nhập khoá trên trang) thì bỏ qua, không lỗi.
# Dùng drop-in và dựng ở đây vì script này chạy MỖI lần deploy; vps-sync-setup.sh và
# vps-reports-setup.sh chỉ chạy tay một lần lúc dựng máy.
say "Khoá kết nối · sync, Sheet, danh mục SP đọc thêm .env.khoa.local"
for u in talpha-sync talpha-report talpha-catalog; do
    install -d "/etc/systemd/system/$u.service.d"
    cat > "/etc/systemd/system/$u.service.d/khoa.conf" <<EOF
[Service]
EnvironmentFile=-$APP_DIR/dashboard-ui/.env.khoa.local
EOF
done
systemctl daemon-reload
echo "   xong — khoá mới có hiệu lực từ vòng chạy kế tiếp"

# ─────────────────────────────────────────────────────────────────────────
# Nút "Cập nhật ngay" của dashboard (28/11/2026). Dashboard chỉ GHI yêu cầu vào bảng refresh_requests; bản Docker
# có lịch việc nền nhặt, máy chủ này thì không — từ 16/11 mọi lần bấm nằm chờ mãi, nút quay "Đang cập nhật…".
# Timer dưới đây gọi ops/deploy/refresh_request.py mỗi 20 giây: không ai bấm thì thoát ngay; có yêu cầu thì chạy
# talpha-sync rồi talpha-report (qua systemctl — không chồng lượt mỗi giờ). Chỉ dựng khi máy đã có bản Postgres.
# LogLevelMax: 3 lượt/phút mà ghi "Starting/Finished" là ~13.000 dòng nhật ký mỗi ngày — chỉ giữ dòng script in
# lúc THẬT SỰ có yêu cầu (SyslogLevel=notice).
say "Cập nhật ngay · nhận lệnh từ dashboard mỗi 20 giây"
if [ -x "$APP_DIR/.venv/bin/python" ] && grep -q '^DATABASE_URL=' "$APP_DIR/dashboard-ui/.env.local" \
        && systemctl cat talpha-sync.service >/dev/null 2>&1 && systemctl cat talpha-report.service >/dev/null 2>&1; then
    cat > /etc/systemd/system/talpha-refresh.service <<EOF
[Unit]
Description=TALPHA — nhận lệnh "Cập nhật ngay" từ dashboard (kéo số rồi dựng báo cáo)
After=network-online.target postgresql.service

[Service]
Type=oneshot
Environment=HOME=/root
WorkingDirectory=$APP_DIR
EnvironmentFile=$APP_DIR/dashboard-ui/.env.local
ExecStart=$APP_DIR/.venv/bin/python $APP_DIR/ops/deploy/refresh_request.py
# Chờ được cả lượt kéo số (cắt 30') lẫn lượt báo cáo (cắt 45') của hai dịch vụ kia.
TimeoutStartSec=4800
LogLevelMax=notice
SyslogLevel=notice
EOF
    cat > /etc/systemd/system/talpha-refresh.timer <<'EOF'
[Unit]
Description=TALPHA — hỏi mỗi 20 giây: có ai bấm "Cập nhật ngay" trên dashboard không

[Timer]
OnCalendar=*:*:0/20
AccuracySec=1s

[Install]
WantedBy=timers.target
EOF
    systemctl daemon-reload
    systemctl enable --now talpha-refresh.timer >/dev/null 2>&1 \
        && echo "   đã bật — xem: journalctl -u talpha-refresh --since -1h" \
        || warn "không bật được talpha-refresh.timer — nút Cập nhật ngay sẽ không chạy"
else
    warn "bỏ qua — máy chưa có bản Postgres hoặc chưa dựng talpha-sync / talpha-report"
fi

say "XONG"
echo "   Kiểm tra:  curl -I http://127.0.0.1:$PORT/login"
echo "   Nhật ký :  pm2 logs talpha-dashboard"
