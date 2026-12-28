# Bộ canh gác + agent sửa lỗi (22/12/2026)

Sỹ Anh: "xây dựng 1 hệ thống agent độc lập tự động kiểm soát lỗi và fix lỗi toàn bộ hệ thống antalo". Chốt cùng ngày:
lỗi code thì agent **sửa xong chờ duyệt** (không tự deploy) · agent AI chạy trên **máy Mac** · thông báo đẩy về **mục 🔔 Thông báo của dashboard**
với nội dung "Cập nhật hệ thống: …" (Sỹ Anh đổi ý cùng ngày, trước đó chọn nhóm Telegram riêng — Telegram còn là tuỳ chọn).

## Hai tầng

| Tầng | Ở đâu | Làm gì | Được phép |
|:--|:--|:--|:--|
| **Canh gác** `guardian.py` | Máy chủ, `talpha-guardian.timer`, 5 phút/lượt | Soát → tự sửa lỗi vận hành → ghi mục 🔔 Thông báo → xếp hàng cho agent | Khởi động lại tiến trình, chạy lại việc nền, bật lại lịch, dọn nhật ký. Không đụng code / dữ liệu |
| **Agent AI** `AGENT_PROMPT.md` | Máy Mac, tác vụ định kỳ của Claude Code (`antalo-agent-sua-loi`, mỗi giờ) | Nhận sự cố canh gác không sửa được: đọc log + code, tìm nguyên nhân gốc, sửa ở nhánh `guardian/fix-*`, chạy phép thử, ghi tiến độ lên mục Thông báo | Sửa code ở worktree riêng. **Không** push `main`, **không** deploy khi Sỹ Anh chưa duyệt trong Claude |

**Tầng thứ ba (28/12/2026): agent tự vá lỗi + tự build tính năng** — `ops/agent/BUILDER_PROMPT.md`, tác vụ định kỳ
`antalo-agent-va-loi-va-build` chạy mỗi đêm trên Mac: tự đọc nhật ký lỗi, chạy phép thử, đọc lại code mới, tự vá và tự build ở nhánh
`agent/va-*` / `agent/tn-*`, ghi sổ `ops/agent/proposals.py` (`data/agent/proposals.json`) → mục "Agent làm sẵn, chờ mày duyệt" của tab
Cập nhật hệ thống. Sỹ Anh chốt: bản vá và tính năng ĐỀU phải duyệt trong Claude mới lên.

Mac tắt / ngủ: canh gác vẫn soát + tự sửa + báo; lỗi cần agent chờ tới khi Mac mở.

## Canh gác soát gì (`checks.py`)

| Khoá sự cố | Điều kiện | Tự sửa (`fixes.py`) |
|:--|:--|:--|
| `service:postgresql` / `nginx` | dịch vụ không active | `systemctl restart` |
| `db:connect` | không nối được Postgres | — (báo Sỹ Anh) |
| `dashboard:http` / `https` | `/login` không trả 200 sau 3 lần thử | `pm2 restart talpha-dashboard` (không lúc đang build) / restart nginx |
| `pm2:<tên>` · `pm2crash:<tên>` | tiến trình không online · tự khởi động lại ≥ 4 lần/giờ | `pm2 restart` · agent |
| `unit:<việc>` | việc nền systemd kết thúc hỏng | chạy lại (trừ `auto-confirm`, `refresh`) |
| `timer:<việc>` | lịch tắt hoặc quá hạn không chạy | bật lại lịch |
| `report:stale` / `failed` | `sync_health` cũ > 135 phút · vòng gần nhất `ok = false` | chạy lại vòng báo cáo |
| `fresh:ads` / `orders` | `fb_ads_all` đứng > 3 giờ · không đơn mới > 8 giờ (10h–23h) | — |
| `pancake:token` | hai lượt kéo tin liền nhau: không token nào đọc được page (nặng) · vài token chết (nhẹ, nêu số token) | — (báo Sỹ Anh) |
| `log:<chữ ký>` | cùng một lỗi lặp lại trong `dashboard-error.log` (đã lọc tiếng ồn quen) | — (agent) |
| `api:<route>` | route chính trả 5xx / không trả lời (15 phút soát một lần) | — (agent) |
| `system:disk` / `memory` | đĩa ≥ 80% · RAM + swap < 200 MB | dọn nhật ký |

Luật của sổ sự cố (`incidents.py`, test `tests/test_guardian_incidents.py`): lỗi nặng báo ngay, lỗi nhẹ thấy 2 lượt liền mới báo;
mỗi sự cố tự sửa tối đa 2 lần cách nhau 9 phút, chưa hết thì chuyển agent; lỗi do bên ngoài (khoá chết, mất quyền — mẫu
`EXTERNAL` ở `common.py`) không đưa agent mà báo Sỹ Anh; còn mở thì 6 giờ nhắc một lần; hết thì báo "ĐÃ HẾT"; 08:00 mỗi sáng
một tin tổng kết (im lặng không có nghĩa là đang canh).

## Thông báo hiện ở đâu (`board.py`)

🔔 Thông báo → Cảnh báo rủi ro, nhãn **Cập nhật hệ thống** (agent `guardian` của bảng `risk_alerts` — `risk/types.ts → EXTERNAL_AGENTS`).
Mỗi sự cố đã báo là một dòng "Cập nhật hệ thống: <việc gì>": phần chi tiết ghi chứng cứ + việc đã tự sửa + ghi chú của agent AI,
phần việc-nên-làm ghi bước kế (đang theo dõi / đã chuyển agent / có bản sửa chờ duyệt ở nhánh nào / cần Sỹ Anh). Canh gác cập nhật
dòng mỗi lượt và tự đóng khi lỗi hết; lượt quét rủi ro mỗi giờ của dashboard không đụng các dòng này. Kho số chết thì không ghi
được — đặt thêm nhóm Telegram (`--set-chat`) nếu muốn vẫn nhận tin lúc đó; tin tổng kết 08:00 chỉ gửi Telegram.

## Vận hành

```bash
G="/opt/talpha/.venv/bin/python /opt/talpha/ops/guardian/guardian.py"
cd /opt/talpha && set -a && . dashboard-ui/.env.local && set +a
$G --dry-run --full      # chỉ soát, in kết quả
$G --status              # sổ sự cố đang mở
$G --set-chat <mã nhóm>  # TUỲ CHỌN: gửi thêm vào một nhóm Telegram (thêm bot báo cáo vào nhóm trước) + gửi thử
journalctl -u talpha-guardian -n 40 --no-pager
systemctl disable --now talpha-guardian.timer     # tắt hẳn
```

Sổ và cấu hình ở `/opt/talpha/data/guardian/` (ngoài git): `state.json`, `config.json`, `.tg` (bản lưu Bot Token chỉ root đọc,
để vẫn báo được khi Postgres chết). Dùng chung Bot Token với bot báo cáo (`AI_TELEGRAM_BOT_TOKEN`), chỉ GỬI tin —
không nghe lệnh, không tranh `getUpdates` với bot.

Thêm phép soát: viết hàm trong `checks.py`, khai vào `CHECKS`; tiền tố khoá sự cố phải khớp tên khai (hoặc thêm vào `PREFIXES`).
Thêm cách sửa: hàm trong `fixes.py` + `FIXES` — chỉ thao tác lặp lại vô hại. File Python ≤ 300 dòng (CI).

Còn lại ngoài tầm: máy chủ chết hẳn thì canh gác chết theo — `ops/mac-watch/` (Mac gọi trang đăng nhập 5 phút/lần) và
agent trên Mac (thấy canh gác im quá 20 phút) là hai lớp bắt trường hợp đó.
