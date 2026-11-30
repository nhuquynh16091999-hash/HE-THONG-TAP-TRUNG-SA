// ═══════════════════════════════════════════════════════════════════
// PM2 — FILE ECOSYSTEM DUY NHẤT. Máy chủ 139.180.131.21, code ở /opt/talpha.
// ───────────────────────────────────────────────────────────────────
// Chạy TRÊN MÁY CHỦ:
//     pm2 start /opt/talpha/ops/pm2/ecosystem.vps.config.js --only talpha-dashboard
//     pm2 save
//
// 11/09/2026 đã gộp từ BỐN file về một. Ba file kia đều tả hạ tầng không còn:
//   • ecosystem.server.config.js — máy chủ CŨ 169.58.33.8, cổng 3001
//   • ecosystem.mac.config.js    — chạy dashboard trên máy Mac qua Cloudflare
//                                  Tunnel + caffeinate; máy Mac nay chỉ là máy dev
//   • dashboard-ui/ecosystem.config.js — bản thứ tư, không ai trỏ tới
// Bốn file cùng khai một app tên `talpha-dashboard` với ba cổng khác nhau là cách
// chắc chắn nhất để một ngày nào đó khởi động nhầm bản rồi đi tìm xem số ở đâu ra.
//
// Máy Mac chạy dev bằng `cd dashboard-ui && npm run dev`. Build ở Mac KHÔNG phải
// là deploy — deploy là `bash ops/deploy/from-mac.sh`.
// ═══════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..');

// Thư mục bản build đang dùng (.next-a / .next-b) — ops/deploy/dashboard-slot.sh ghi sau
// mỗi lần dựng xong, next.config.mjs đọc qua NEXT_DIST_DIR. Chưa có file (máy dựng theo
// cách cũ) thì là .next.
function banBuildDangDung() {
    try {
        return fs.readFileSync(path.join(REPO, 'dashboard-ui', '.next-active'), 'utf8').trim() || '.next';
    } catch {
        return '.next';
    }
}

module.exports = {
    apps: [
        {
            name: 'talpha-dashboard',
            namespace: 'talpha',
            cwd: path.join(REPO, 'dashboard-ui'),
            // Đường dẫn TƯƠNG ĐỐI + cwd. Tuyệt đối thì pm2 rơi về chạy qua shell
            // và sinh lỗi khó hiểu khi đường dẫn có ký tự lạ hoặc khoảng trắng.
            script: 'node_modules/next/dist/bin/next',
            args: 'start -p 3000',
            interpreter: 'node',
            exec_mode: 'fork',
            instances: 1,

            // Không sống nổi 15s thì sau 10 lần pm2 DỪNG hẳn thay vì đập restart
            // hàng trăm lượt và che mất lỗi thật.
            autorestart: true,
            max_restarts: 10,
            min_uptime: '15s',
            restart_delay: 3000,
            max_memory_restart: '600M',

            // Khai tên log tường minh: có `instances` là pm2 gắn số id vào tên file
            // trừ khi bật merge_logs — mỗi lần delete/start là log đổi chỗ và mọi
            // lệnh tail trong runbook trỏ vào file chết.
            merge_logs: true,
            out_file: '/var/log/talpha/dashboard-out.log',
            error_file: '/var/log/talpha/dashboard-error.log',
            env: { NODE_ENV: 'production', PORT: '3000', NEXT_DIST_DIR: banBuildDangDung() },
        },

        // ─────────────────────────────────────────────────────────────
        // Bot báo cáo ads + vận đơn vào nhóm TELEGRAM từng nước (30/11/2026 — trước là nhóm Zalo bằng nick phụ,
        // 15/09/2026). Tên tiến trình + thư mục giữ "zalo" để deploy / log / lệnh quen tay không đổi.
        //
        // Bật lần đầu — xem ops/zalo-alerts/README.md:
        //     pm2 start /opt/talpha/ops/pm2/ecosystem.vps.config.js --only talpha-zalo-alerts
        //     pm2 save
        // rồi vào /admin → Khoá kết nối → Telegram: dán Bot Token, chọn nhóm từng nước (không gõ lệnh nào trên máy chủ).
        // Sau đó mỗi lần from-mac.sh, vps-setup.sh tự restart bot nếu nó đang chạy.
        // ─────────────────────────────────────────────────────────────
        {
            name: 'talpha-zalo-alerts',
            namespace: 'talpha',
            cwd: path.join(REPO, 'ops', 'zalo-alerts'),
            script: 'bot.js',
            interpreter: 'node',
            exec_mode: 'fork',
            instances: 1,

            // Chưa có Bot Token / token hỏng thì bot KHÔNG thoát mà đứng chờ, tự thử lại mỗi 10' —
            // nên pm2 chỉ restart khi bot chết thật.
            autorestart: true,
            max_restarts: 10,
            min_uptime: '30s',
            restart_delay: 10000,
            max_memory_restart: '250M',

            merge_logs: true,
            out_file: '/var/log/talpha/zalo-alerts-out.log',
            error_file: '/var/log/talpha/zalo-alerts-error.log',
            env: { NODE_ENV: 'production' },
        },
    ],
};
