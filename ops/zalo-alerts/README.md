# TALPHA — Bot báo cáo ads + vận đơn vào nhóm Telegram

**Gửi qua Telegram từ 30/11/2026** (Sỹ Anh yêu cầu) — trước đó là nhóm Zalo bằng một nick phụ (thư viện zca-js giả làm
Zalo Web: trái điều khoản, phải quét QR, phiên hay bị đá, có lần bot câm 9 ngày). Nay dùng **Telegram Bot API chính
thức**: bot chỉ cần một Bot Token của @BotFather, không có phiên để mất. Thư mục, tên tiến trình pm2
(`talpha-zalo-alerts`), bảng `zalo_*` và đường dẫn `/api/talpha/zalo*` **giữ tên cũ** để deploy / log / lệnh quen tay không
đổi — chỉ đường gửi và khuôn tin đổi. Lịch gửi, nguồn số, luật đính chính giữ nguyên.

**MỖI NGÀY MỘT TIN, NHIỀU MÀN** — `bot_card.js` · `daily_form.js` · `shipment_card.js`. Sỹ Anh, lần lượt: 30/11/2026 "tin vận đơn
gộp vào báo cáo ads, các tin trong một ngày làm thành một tin" · 01/12/2026 "gộp lại thành 1 nhóm chung cho tất cả các thị
trường" · "cập nhật 1h 1 lần" · "mỗi ngày nó gửi 1 lần và nó chỉ cập nhật theo giờ" · rồi chốt cách bày: **"làm báo cáo ads tổng,
vận đơn tổng và các nút về các thị trường riêng (trong thị trường riêng lại có các nút nhỏ như vận đơn, chi tiết camp…)"**:

* Mỗi nhóm mỗi ngày **một tin duy nhất**. Gửi lúc 08:30 — lần duy nhất trong ngày nhóm nghe chuông. Sau đó **mỗi giờ lúc HH:30**
  (09:30 → 23:30; `config.json → dailyReport.capNhatMoiGio`) bot **sửa tin đó tại chỗ**, giữ màn đang mở, không bắn tin mới,
  không ai bị báo. Không có nút "Cập nhật". Trước 30/11 mỗi nhóm nhận 6 tin một ngày.
* **Bấm nút là CHÍNH tin đó đổi màn — không bao giờ sinh tin thứ hai.** Hai tầng:
  * tầng tổng (nhóm chung): **📊 Ads tổng** (màn mở mỗi sáng) · **📦 Vận đơn tổng** · mỗi thị trường một nút. Hai màn tổng
    CHỈ in số tổng — không lặp khối từng thị trường (Sỹ Anh: "ở cái mục tổng này mày chỉ lấy báo cáo tổng thôi, Đài Loan, Sing
    các thứ đã có trong các nút rồi"); ở màn Vận đơn tổng, nút thị trường kèm số khách cần gọi của nước đó;
  * trong một thị trường: 📊 Tổng quan · 📦 Vận đơn (danh sách khách đủ + câu nhắn soạn sẵn, dài thì lật trang ◀ ▶) · 📋 Camp ·
    🔥 Đốt tiền · 📅 Hôm qua · ⏰ Theo page (Nhật) · ⬅️ Tổng. `●` trên nút = màn đang mở.
* Tin là của cả nhóm: người này đổi màn thì người khác cũng thấy màn đó — ai cần một danh sách đứng yên thì gõ lệnh
  (`/vandon tw`, `/baocao tw chitiet`…), bot trả một tin riêng.
* **▲▼ so cùng giờ hôm qua**: mỗi lượt (08:30, HH:30) chụp số từng nước (`soMoc`), hôm sau đúng giờ đó in ▲▼. Ngày đầu chưa có.
* Màn Tổng quan của một thị trường luôn vừa một tin Telegram; quá khung thì bỏ dần tên khách → dòng phụ vận đơn → xếp hạng,
  số chính còn nguyên.
* Gõ `/baocao`: tin **chuyển xuống cuối nhóm** (gửi tin mới, xoá tin cũ) — vẫn một tin, về màn đầu.
* Sync đứng lúc gửi thì tin mang dòng "SỐ CHƯA ĐỦ"; sync chạy xong, vòng rà 5 phút kế tiếp sửa tin cho hết cảnh báo —
  **không còn tin đính chính riêng**. Tin bị ai xoá tay thì lượt cập nhật sau gửi tin mới. Sang ngày mới tin hôm qua ở lại
  làm lịch sử, bị gỡ nút.
* Buổi chiều tối phần vận đơn tự chấm "sáng nay cần gọi N: ✅ đã lấy (cứu bao nhiêu) · ⏳ chưa · ❌ bị trả về".
* Sổ nhắc khách (`vanDonNhac`) ghi khi màn 📦 Vận đơn của một nước được mở LẦN ĐẦU trong ngày (hoặc `/vandon <nước>`).
* In thử: `node bot.js --dry-run --the` (Ads tổng) · `--the --xem vandon` (Vận đơn tổng) · `--the --nuoc TW [--xem vandon]`
  (một thị trường: `tong · vandon · camp · dottien · homqua · page`). Gửi / sửa ngay: `node bot.js --the`.

**Khuôn tin mới (Telegram)** — đọc `tg_text.js`:

* **Một dòng một ý**: biểu tượng · **nhãn đậm** · giá trị (`💰 Tiền ads: 2.400.000đ ▲12%`); xếp hạng 🥇🥈🥉.
* **Chạm là chép** (`C()` → `<code>`): số điện thoại khách, mã lấy hàng, tên camp đầy đủ, **câu nhắn khách soạn sẵn** —
  chạm vào là vào bộ nhớ tạm, dán thẳng cho khách / vào Ads Manager.
* **Khối thu gọn** (`X()` → `<blockquote expandable>`): chi tiết camp, bản dịch câu nhắn — số chính ở trên, cần thì chạm mở.
* **Nút bấm**: nút của tin ngày chỉ đổi màn của chính tin đó. Tin rời (trả lời lệnh gõ) mang một nút "📊 Báo cáo hôm nay ⬇️"
  = gõ `/baocao` (cùng luật bỏ lệnh lặp trong 60 giây).
* Telegram cho 4096 ký tự và 100 thẻ định dạng mỗi tin — `splitMessage()` chia theo cả hai (cắt ở dòng trống, khối đang mở
  thì đóng rồi mở lại ở tin sau). Bản Zalo cắt ở 1800 ký tự nên tin vận đơn hay thành 6–10 phần; nay 2–3 phần.
* In thử khuôn tin không gửi: `node bot.js --dry-run --report --nuoc TW` (thêm `--html` để in cả HTML gửi Telegram).

**MỘT NHÓM CHUNG cho mọi thị trường** (Sỹ Anh chốt 01/12/2026: "gộp lại thành 1 nhóm chung cho tất cả các thị trường, thêm
nút chọn thị trường"; từ 08/10/2026 tới đó là mỗi nước một nhóm). Nhóm chọn ở `/admin` → Khoá kết nối → **Telegram (bot)**
(một ô, dòng `ALL` của `zalo_market_groups`). Nhóm đó mỗi ngày MỘT tin cho cả sáu thị trường (các màn ở trên). Lệnh gõ
ghi tên nước sau lệnh: `/vandon tw`, `/baocao sg homqua`, `/phutrach ae`; `/baocao` trần đưa tin ngày xuống cuối nhóm.
**NHÓM THỨ HAI — mỗi ngày 3 tin mới** (Sỹ Anh 10/12/2026: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ" ·
"tự động gửi mỗi ngày 3 tin là 8h sáng, 13h30 chiều và 22h đêm"). Chọn ở cùng tab, ô "Nhóm nhận 3 tin mỗi ngày" (dòng `MOC` của
`zalo_market_groups`). Tới 08:00 · 13:30 · 22:00 bot gửi vào đó MỘT tin mới, có chuông: tổng hôm nay + hôm qua, số từng thị trường,
vận đơn tổng (`bot_digest.js` · `daily_form.js → buildSlotDigest`). Dưới tin mỗi thị trường một nút ("ở chỗ này làm thêm các nút như giao diện cũ"):
bấm thì CHÍNH tin đó đổi sang màn của thị trường với đủ nút nhỏ như tin ngày, số lấy lúc bấm; "⬅️ Tổng" về đúng bản báo cáo của mốc;
chỉ tin mới nhất có nút. Bot không tự sửa tin này theo giờ. Nhóm chung không đổi gì;
một nhóm Telegram không làm cả hai vai. In thử: `node bot.js --dry-run --tinmoc 13:30`. Chi tiết: `docs/TELEGRAM_BOT.md` cuối mục 3.
**Số THEO PAGE cho Nhật** (Sỹ Anh yêu cầu 09/10/2026 — từng là tin riêng mỗi giờ HH:05; nay là mục ⏰ Page của thẻ và lệnh
`/gio`, còn thẻ của mọi nhóm tự cập nhật mỗi giờ lúc HH:30). Quảng cáo ở Nhật KHÔNG có chỉ số tin nhắn trên Meta (luật bảo vệ thông tin
liên lạc của Nhật), nên tin ghép: tiền ads Meta trực tiếp + **tin nhắn / bình luận mới / SĐT đếm từ
Pancake** + đơn, doanh số POS — theo từng page (camp nối page bằng tên page trong tên camp), có
"(+N)" thêm trong giờ qua. Nguồn `/api/talpha/pancake-messages`. Bản tin ads thường của
nhóm Nhật cũng lấy số mess từ Pancake (`nhomNuoc.messPancake`). Gõ `/gio` trong nhóm, hoặc
`node bot.js --dry-run --gio --nuoc JP` để in thử. Cấu hình: `config.json → moiGio`.

## Dựng lần đầu (3 bước, không gõ lệnh nào trên máy chủ)

1. **Bot Token**: bot báo cáo dùng CHUNG bot với bot báo Sale của AI Chatbot (khoá `AI_TELEGRAM_BOT_TOKEN` — Sỹ Anh chốt
   30/11/2026). Đã có bot báo Sale thì không phải làm gì; chưa có thì nhắn `@BotFather` → `/newbot` → chép **Bot Token**,
   dán vào `/admin` → Khoá kết nối → **Telegram (bot)** (cùng một ô với tab AI Chatbot; máy gọi thử `getMe` rồi mới lưu;
   bảng `api_credentials`, mã hoá). AI Chatbot chỉ GỬI tin; nghe lệnh + nút bấm chỉ có bot này — đừng để nơi nào khác gọi
   `getUpdates` hay gắn webhook bằng token đó. Menu lệnh "/" chỉ hiện ở nhóm đã gán nước; nhóm Sale có sẵn trong danh sách.
2. **Thêm bot vào nhóm Telegram nhận báo cáo** (một nhóm chung cho mọi thị trường; bot đã ở sẵn trong nhóm thì gõ `/start` trong nhóm). Khoảng 30 giây sau
   nhóm tự hiện trên trang. Telegram không cho bot hỏi "tôi ở nhóm nào" — bot chỉ biết nhóm khi có việc tới tay nó, rồi
   ghi vào trạng thái (`zalo_bot_state → tgNhom`).
3. **Chọn nhóm nhận báo cáo** trên trang (một ô chung cho tất cả thị trường) → **Gửi thử**. Từ mốc kế tiếp nhóm đó nhận thẻ ngày theo lịch.

Người phụ trách vận đơn muốn được **nhắc tên thật** (điện thoại báo kể cả khi tắt tiếng nhóm): gõ `/phutrach tw` trong nhóm
(tên nước sau lệnh — nhắc tên là theo từng nước; `/phutrach tw bo` để thôi). Chưa ai gõ thì tin in tên ở `config.json → vanDon.phuTrach.ten`, chỉ là chữ.

Bot giữ chế độ riêng tư mặc định của Telegram (chỉ nhận tin bắt đầu bằng `/` và nút bấm) — không đọc chuyện trò trong nhóm.
Nhóm nhiều bot mà lệnh không tới: gõ kèm tên bot (`/baocao@ten_bot`) hoặc cho bot làm quản trị viên nhóm.

| Khi nào | Việc |
|---|---|
| **08:30** mỗi ngày | Mỗi nhóm nhận **tin ngày** (tin duy nhất, có chuông), mở ở màn 📊 Ads tổng |
| Mỗi giờ HH:30, 09:30 → 23:30 | Tự cập nhật: sửa tin tại chỗ (giữ màn đang mở), kể cả 23:30, không chuông; chụp số để mai in ▲▼ |
| Có người bấm nút dưới tin | Chính tin đó đổi màn / lật trang — không sinh tin |
| Có người gõ lệnh | Xem bảng lệnh dưới (trừ `/baocao` trần, lệnh gõ trả lời bằng một tin riêng) |

Bot tắt lúc 08:30 thì gửi bù trong 210 phút (tới 12:00); quá nữa thì hôm đó không có tin — lượt mỗi giờ chỉ sửa tin đã có,
không tự gửi (gửi tay: `node bot.js --the`). Không có tồn kho, thẻ/TKQC như bot WhatsApp cũ (đã xoá 30/10/2026).

## Tin rời theo yêu cầu — khuôn cũ của bản tin sáng / tối (mẫu duyệt 26/09/2026)

> Từ 30/11/2026 các tin dưới đây KHÔNG còn tự gửi theo giờ — tin ngày thay chỗ. Khuôn này còn dùng cho các MÀN của một thị
> trường trong tin ngày (📦 Vận đơn · 📋 Camp · 📅 Hôm qua · ⏰ Theo page), cho tin rời khi có người GÕ lệnh (`/baocao tw chitiet` ·
> `/baocao tw homqua` · `/vandon tw` · `/gio jp`) và lệnh chạy tay `--report` · `--moc` · `--vandon`.

Nguyên tắc: **đọc xong tin là làm được ngay**, không mở dashboard. Nội dung theo mẫu duyệt 26/09/2026 ("Bản tin Zalo 08:30 · 22:00", bản 3); cách trình bày theo khuôn Telegram ở đầu file.

| Tin | 08:30 | 22:00 |
|---|---|---|
| **Ads** (mọi nhóm) | Kết quả hôm qua CỦA NƯỚC ĐÓ: tiền ads · DS · %ads · đơn · mess · chốt, **xếp hạng người trong nước**, **chi tiết mọi camp của nước đó** (tên đầy đủ như trên Meta, theo marketer, tiêu nhiều trước). Nhật: tiền ads · mess · giá/mess, chưa có đơn | Cùng khuôn, số hôm nay, **▲▼ so với cả ngày hôm qua của nước đó** |
| **Vận đơn Đài** (nhóm TAIWAN) | Hôm qua (khách đã lấy, mới tới, bắt đầu hoàn) + **@Thương gọi khách sắp bị trả về** và **nhắn khách mới tới** + **🔁 nhắc lại khách đã nhắn mà chưa lấy** (mỗi sáng tới khi lấy; sổ nhắc ở zalo_bot_state → vanDonNhac): mỗi khách đủ tên, SĐT, cửa hàng, mã lấy hàng (= mã tracking), hạn, **💬 tin soạn sẵn (chạm là chép)** (lần đầu nhẹ nhàng, nhắc lại gấp hơn) · hỏi đối tác · kiểm đơn lệch | Khách phải gọi sáng nay: đã lấy (cứu bao nhiêu tiền) / chưa lấy (MAI HẾT HẠN) / bị trả về · khách mới tới đã lấy chưa · số cả ngày |
| **Vận đơn Singapore** (nhóm SGP) | Cùng khuôn; gọi = **đơn giao hỏng / khách hẹn giao lại**, kèm khu vực, ghi chú đối tác, **💬 tin tiếng Anh soạn sẵn** | Đơn hẹn lại đã giao chưa · số cả ngày |
| **Vận đơn UAE** (nhóm UAE, 28/09/2026) | Cùng khuôn Singapore; trạng thái tra ở **trang WeShip** (không qua 17TRACK). Gọi = khách **từ chối / không nghe máy / hẹn giao lại** kèm số lần, khu vực, ghi chú đơn POS, **💬 tin tiếng Anh theo lý do** | Như Singapore |

* Bỏ phần "việc hôm nay" của ads, bỏ lệnh /tin và /xong (Sỹ Anh chốt).
* **Ads 13:00 (TRƯA) · 18:00 (CHIỀU)** — Sỹ Anh thêm 29/09/2026. Cùng khuôn tin 22:00, số
  lấy từ vòng ghi Sheet mới nhất (chạy phút :20 mỗi giờ, dòng nguồn in giờ sync). ▲▼ so với
  **cùng mốc hôm qua** (bot nhớ số đã báo mỗi mốc ở `zalo_bot_state → soMoc`), KHÔNG so với cả
  ngày hôm qua — 13:00 mà so cả ngày thì chữ nào cũng ▼ nửa. Ngày đầu chưa có số hôm qua thì
  tin không có ▲▼. Mốc sau đã gửi thì đính chính còn chờ của mốc trước cùng ngày bị bỏ (tin
  mới nhất đã mang số mới hơn). In thử: `node bot.js --dry-run --moc 13:00`.
* @Thương là **nhắc tên thật** khi người đó đã gõ `/phutrach` trong nhóm (bot lưu mã người dùng Telegram — `zalo_bot_state → phuTrach`); chưa gõ thì chỉ là chữ.
* Tin sáng lưu danh sách khách phải gọi/nhắn vào `zalo_bot_state → vanDonSang` để tin tối chấm.
  17TRACK cập nhật lại 21:30 (`talpha-tracking.timer`) trước tin 22:00.
* Ngày đông khách: tin vận đơn tự tách thành nhiều tin Telegram (≤ 3900 ký tự, ≤ 90 thẻ định dạng mỗi tin).
* Nhóm chung một tin: nước nào hỏng số thì tin vẫn đi, khối nước đó + khối TỔNG ghi rõ nước thiếu; hỏng hết mới không gửi (mốc thử lại).
* **Số ads theo nước** đọc bảng `market_monthly_reports` qua `/api/talpha/market-report` (15/11/2026 —
  trước đó file `data/bao_cao_nuoc/<tháng>.json`) — `format_all.py` ghi ngay sau khi ghi bảng TỔNG TEAM, cùng bộ ô, nên tổng người trong nước + ô "(không gán)" = đúng tab nước của Sheet (29/11/2026: số đầu tin một nước lấy hết đơn đã chốt của shop POS, kể cả đơn chưa gán marketer — dòng "📍 Chưa gán cho ai" vẫn in riêng), và có xếp
  hạng người TRONG nước (file TỔNG TEAM không có: tab người gộp mọi nước). Chưa có file (hoặc cũ
  hơn vòng ghi Sheet OK gần nhất quá 45') → đọc tab nước của TỔNG TEAM, tin ghi rõ thiếu xếp hạng.
* ▲▼ trưa/chiều nhớ theo nước: `zalo_bot_state → soMoc["TW|13:00"]`. Mốc ghi `zalo_bot_state → moc["ads:TW:sang"]`.

In thử / gửi tay:

```bash
node bot.js --dry-run --report --nuoc TW               # IN thử tin ads sáng của Đài, không gửi
node bot.js --dry-run --vandon sang --nuoc SG          # IN thử vận đơn, không gửi
node bot.js --vandon toi                               # gửi ngay tin vận đơn tối mọi nước
```

## Lệnh trong nhóm

| Gõ | Bot trả |
|---|---|
| `/baocao` | **Thẻ hôm nay** chuyển xuống cuối nhóm với số mới nhất (thẻ cũ bị xoá — vẫn một thẻ mỗi ngày) |
| `/baocao chitiet` | Số hôm nay kèm chi tiết từng camp (tin riêng) |
| `/baocao homqua` · `/baocao 14/09` | Số hôm qua · số một ngày |
| `/baocao Lộc` · `/baocao homqua Lộc` | Số + camp của một người Ở NƯỚC CỦA NHÓM |
| `/baocao team` | Chỉ phần số đầu tin, không kèm camp |
| `/canhbao` | Camp của nước đó tiêu ≥ 300k mà 0 tin nhắn (Meta trực tiếp) |
| `/vandon` · `/vd` | Danh sách khách cần gọi, nhắn — đủ tên, SĐT, chỗ lấy hàng, câu nhắn soạn sẵn (tin riêng) |
| `/phutrach` · `/phutrach bo` | Người gõ nhận / thôi nhận nhắc tên (@) trong tin vận đơn của nhóm |
| `/bot` | Cách dùng |
| `/start` · `/id` (ở nhóm CHƯA chọn cho nước nào) | Tên + mã nhóm, chỉ chỗ chọn nhóm trên trang — không kèm con số nào |

Gõ `/` trong nhóm là Telegram hiện danh sách lệnh (bot tự đăng ký lúc kết nối). **Nút bấm dưới mỗi tin** chạy đúng các lệnh
này. Mọi lệnh chỉ trả số của **nước của nhóm** — gõ `/vandon sg` trong nhóm UAE vẫn ra UAE.

Tên lệnh gõ **không dấu** (Telegram chỉ coi chữ không dấu sau `/` là lệnh và chỉ chuyển lệnh cho bot); phần sau lệnh có dấu hay không dấu, hoa hay thường đều được (`/baocao Lộc` = `/baocao loc`); `/bc`, `/cb` là viết tắt. Chữ không bắt đầu
bằng `/` bot bỏ qua. Cùng một lệnh gõ lại trong 60 giây thì bot bỏ lần sau.
**Một tin, không phải năm** (Sỹ Anh chốt 16/09/2026). Bản đầu gửi tin TỔNG TEAM rồi thêm
một tin cho mỗi marketer — 5–6 tin liền nhau, trong nhóm đọc thành loạn. Nay mốc 08:30 và
`/baocao` gửi đúng một tin (chi tiết camp nằm trong khối thu gọn). Chi tiết từng campaign của
từng người KHÔNG mất, gõ `/baocao <tên>` là ra — và phần camp của cả nước đã nằm sẵn trong khối thu gọn của tin chính.

**Chỉ nghe nhóm đã chọn cho một nước**: bot có bị thêm vào nhóm khác (nhóm COD có người của đối tác…) thì gõ `/baocao`
ở đó bot im, không lộ số ra ngoài. Lệnh gõ lúc bot đang tắt (tới tay muộn hơn 2 phút) cũng bỏ, không trả lời muộn.

## Số lấy ở đâu

Cùng máy chủ với dashboard, gọi `http://localhost:3000`:

* **Số đầu bài** mọi tin: `/api/talpha/sheet-report` — đọc bảng `monthly_report_tabs`, nơi `format_all.py`
  ghi các tab **TỔNG TEAM THÁNG n** cùng lúc với file Google Sheet CEO xem. Tin và Sheet không lệch được.
* **Chi tiết từng campaign**: `/api/talpha/realtime` (Meta + POS live). Chủ campaign tính
  **đúng luật của Sheet** (`rules.js → campaignOwner`), nên cộng lại khớp số đầu bài. Route lỗi thì
  tin vẫn đi, chỉ thiếu phần campaign.
* **`/canhbao`**: `/api/talpha/realtime` (Meta + POS live) — `buildMarketAlert` bắt camp đốt tiền không ra tin nhắn.
* **Tuổi số**: `/api/talpha/sync-health` — sync đứng thì tin tự in `⚠️ SỐ CHƯA ĐỦ`.

## Gửi tạm rồi tự đính chính (22/09/2026)

Sỹ Anh chốt: **chưa có vòng sync nào lấy đủ số thì cứ gửi tạm theo đúng khung giờ**, và
**khi có vòng sync đủ số thì bot tự gửi thêm một tin đính chính**.

Vì sao cần: 21/09 máy chủ chết từ 19:25 tới 08:26 hôm sau, thêm 3 TKQC mất quyền `ads_read`
nên mỗi vòng đều `SKIP format_all` → Sheet đứng ở số 19:25. Tin 08:30 vẫn gửi (đúng khung
giờ, có dán nhãn `SỐ CHƯA ĐỦ`) nhưng người đọc lúc đó nhớ số sai và **không ai quay lại xem
số đúng**.

Cách chạy:

1. Gửi tin tạm xong, thấy cờ `chuaDu` → bot ghi lại **số đã báo** vào `zalo_bot_state → dinhChinh`
   (ghi ra file nên pm2 restart / máy chủ reboot giữa lúc chờ không mất lịch — đúng ca hay
   gặp, vì sync đứng thường đi kèm máy chủ vừa có sự cố).
2. Vòng rà 5 phút hỏi `/api/talpha/sync-health`. "Đủ số" = có vòng **OK** (sync_rc 0 **và**
   format_rc 0, tức đã ghi được xuống Sheet):
   * tin về **ngày đã qua** (mốc 08:30): cần vòng OK chạy **sau khi hết ngày đó**;
   * tin **giữa ngày** (20:00 / 22:00): cần vòng OK chạy **sau lúc gửi tin tạm**.
3. Gửi tin `🔄 ĐÍNH CHÍNH` nêu đúng chỗ lệch (`Tiền ads · Đơn · Doanh số · Mess`, số cũ → số
   đúng) rồi đính kèm bản báo cáo đủ số. **Số không lệch chỗ nào** thì chỉ gửi mấy dòng đầu,
   không lặp lại cả bản báo cáo.
4. **Hạn chờ** `dailyReport.dinhChinhHanGio` (24 giờ). Tin giữa ngày chỉ chờ **tới hết ngày
   đó** — qua nửa đêm thì mốc 08:30 sáng sau đã là số cả ngày, đính chính "số hôm nay lúc
   22:00" vào sáng hôm sau là tin rác. Quá hạn mà số vẫn chưa đủ → bỏ chờ, có log.
5. Giờ im (23h–7h) thì đợi, không đánh thức nhóm giữa đêm.

**TKQC mất quyền nhưng không tiêu tiền (30/09/2026).** Sync bỏ qua TK mất quyền mà 7 ngày
không chi đồng nào (`sync/core/failed_accounts.py`), vòng vẫn OK nên tin KHÔNG mang "SỐ CHƯA ĐỦ" — chỉ
thêm dòng `ℹ️ TKQC mất quyền đọc, đã bỏ qua…` nêu tên để người ta cấp lại quyền hoặc gỡ TK.
Tên lấy từ `/api/talpha/sync-health → fetch_errors.bo_qua` (nhãn `TKQC_BO_QUA` trong
`daily_guarded.sh`).

**Sheet chưa có số hôm nay.** Sheet tạo sẵn dòng cho mọi ngày, nên vòng ghi chưa chạy được
lần nào từ 00:00 thì dòng hôm nay toàn 0. Tin giữa ngày khi đó KHÔNG in "Ads 0đ · 0 đơn" mà ghi
`💰 Sheet chưa có số hôm nay` kèm tiền ads Meta trực tiếp; vẫn xếp lịch đính chính như thường.

`node bot.js --report <ngày>` cũng xếp lịch đính chính (gửi lại tay lúc sync đang đứng là
đúng ca cần); lệnh `/baocao` gõ trong nhóm thì **không** — đó là người ta hỏi số lúc này,
gõ 10 lần mà 10 tin đính chính là loạn nhóm.

## Cách gửi — Telegram Bot API

`telegram.js` gọi thẳng `https://api.telegram.org` bằng `fetch` (không gói ngoài nào — `package.json` không còn
dependencies). Nghe lệnh bằng long polling (`getUpdates`), không cần mở cổng / tên miền.

* **Bot Token là khoá**: nằm ở bảng `api_credentials` (mã hoá), bot đọc qua `/api/talpha/zalo/bot?store=1` (chìa nội bộ),
  không bao giờ in ra log. Đổi / bỏ token trên trang → bot tự kết nối lại trong vài giây (mỗi lượt nhặt yêu cầu trang gửi
  kèm dấu vân tay của token).
* **Bị giới hạn tốc độ** (HTTP 429): đợi đúng số giây Telegram bảo rồi gửi lại. Lỗi mạng: thử lại 2 lần. Hết giờ chờ: KHÔNG
  gửi lại (Telegram có thể đã nhận — gửi lại là trùng tin).
* **Nhóm được nâng thành "siêu nhóm"** (mã nhóm đổi): bot tự chuyển nhóm đã chọn sang mã mới rồi gửi tiếp.
* **Bot bị gỡ khỏi nhóm**: lần soát kế tiếp nhóm đó bị bỏ khỏi nước đã chọn (có log) — nước đó thôi nhận tin tới khi chọn lại.
* Mỗi token chỉ MỘT nơi được nghe: chạy bot thứ hai cùng token (máy khác, bản thử) là hai bên giành nhau, log báo
  "Nơi khác đang nghe bằng cùng Bot Token". Lệnh chạy tay (`node bot.js --report …`) chỉ gửi, không nghe — không sao.
* **Chuyển từ bản Zalo**: lần đầu kết nối, nhóm Zalo còn trong `zalo_market_groups` bị bỏ (Telegram trả "chat not found");
  mốc đã gửi, số đã báo, sổ nhắc khách giữ nguyên. Bảng `zalo_session` không còn ai đọc.

## Deploy

`bash ops/deploy/from-mac.sh` kéo code mới về máy chủ. Nếu bot **đang chạy** trong pm2,
`vps-setup.sh` tự `npm ci` và `pm2 restart talpha-zalo-alerts`. Chưa từng bật thì:

```bash
pm2 start /opt/talpha/ops/pm2/ecosystem.vps.config.js --only talpha-zalo-alerts && pm2 save
```

## Chạy tay

```bash
node bot.js --lenh "/baocao homqua" --nuoc TW   # làm như có người gõ lệnh đó trong nhóm Đài (gửi thật)
node bot.js --report 2026-09-14 --nuoc SG       # gửi báo cáo ngày đó (bỏ ngày = hôm qua, bỏ --nuoc = mọi nước)
node bot.js --moc 18:00                         # gửi ngay tin mốc 18:00 mọi nước (không ghi đè số đã nhớ)
node bot.js --tinmoc 13:30                      # gửi ngay MỘT tin vào nhóm thứ hai (tin theo mốc); bỏ giờ = tiêu đề ghi giờ gửi; không chụp số
node bot.js --dry-run --lenh "/baocao Lộc" --nuoc AE   # --dry-run: chỉ in, không kết nối, không gửi
pm2 logs talpha-zalo-alerts --lines 40
```

Chạy thử từ máy Mac: `TALPHA_DASHBOARD_URL=http://139.180.131.21:3000 node bot.js --dry-run --lenh "/baocao"`.

## Bot im lặng thì soát

1. Đầu dashboard có băng đỏ "Bot báo cáo chưa kết nối được Telegram" → vào tab Telegram xem "Lỗi gần nhất" (chưa nhập
   token / token bị thu hồi ở @BotFather). Băng vàng "không chạy" → `pm2 restart talpha-zalo-alerts`.
2. `pm2 logs talpha-zalo-alerts`:
   * `Kết nối Telegram lỗi` / `Bot Token Telegram không dùng được` — nhập lại token trên trang.
   * `Nơi khác đang nghe bằng cùng Bot Token` — có nơi khác gọi `getUpdates` / gắn webhook bằng token này.
   * `Mốc 08:30 lỗi — vòng sau thử lại` + `Sheet chưa có dòng ngày` — vòng ghi Sheet chưa
     chạy; bot tự thử lại mỗi 5' tới 12:00, quá thì bỏ hôm đó (`Bỏ mốc 08:30`).
3. Gõ `/baocao` mà không thấy dòng `Lệnh "/baocao" từ …` trong log → nhóm đó chưa được chọn cho nước nào, hoặc nhóm có
   nhiều bot (gõ `/baocao@ten_bot`).

## Tinh chỉnh (`config.json`)

| Khoá | Đang để | Nghĩa |
|---|---|---|
| `dailyReport.at` / `atCatchUpMinutes` | `08:30` / 210 | Giờ tin sáng; quá 210' (12:00) thì bỏ hôm đó |
| `dailyReport.intradaySlots` | `["13:00", "18:00", "22:00"]` | Mốc tự gửi số ĐANG CHẠY HÔM NAY (bỏ 20:00 từ 26/09, thêm 13:00 + 18:00 từ 29/09/2026). Trước 16h là tin TRƯA, trước 20h là CHIỀU, còn lại TỐI. Trễ quá `intradayCatchUpMinutes` (60') thì bỏ mốc đó, không dồn sang mốc sau |
| `tinTheoMoc.at` / `catchUpMinutes` | `["08:00", "13:30", "22:00"]` / 60 | NHÓM THỨ HAI (10/12/2026): các mốc bot gửi MỘT tin mới vào nhóm tin theo mốc; trễ quá 60' thì bỏ mốc đó. Đổi mốc thì sửa cả chữ trên trang (`telegram-bot-panel.tsx → DIGEST_TIMES`) |
| `adsPollMinutes` | `0` | Bỏ từ 08/10/2026 (cảnh báo gộp mọi nước không hợp nhóm theo nước) — bot không đọc khoá này nữa |
| `adsWasteSpend` | 300000 | Camp tiêu từ mức này mà 0 tin nhắn là camp đốt tiền |
| `adsSpikeRatio` / `adsMinTotalForSpike` | 1,5 / 3000000 | Chi tiêu hôm nay ≥ 1,5 lần TB 7 ngày VÀ ≥ 3tr là bất thường |
| `quietStartHour` / `quietEndHour` | 23 / 7 | Giờ không tự gửi |
| `vanDon.at` / `catchUpMinutes` | `08:30` / 180 | Giờ tin vận đơn sáng; để trống `at` là tắt. Dashboard lỗi thì thử lại mỗi 5' tới 11:30 |
| `vanDon.toiAt` / `toiCatchUpMinutes` | `22:00` / 60 | Giờ tin vận đơn tối |
| `vanDon.phuTrach` | Thương | Tên in sau @ trong tin vận đơn khi chưa ai gõ `/phutrach` trong nhóm (chỉ là chữ) |
| `vanDon.maxMoiToi` | 20 | Số khách mới tới in đủ chi tiết, còn lại trỏ về dashboard |
| `vanDon.maxGap` | 15 | Số khách "gọi ngay" in đủ chi tiết, còn lại trỏ về dashboard |
| `vanDon.quotaWarn` | 200 | Nhắc khi quota 17TRACK còn dưới mức này — hoặc dưới 15% cỡ gói nếu nhỏ hơn (gói miễn phí vài trăm mã thì không kêu mỗi ngày) |
| `maxChars` / `sendGapMs` | 3900 / 1500 | Tin dài hơn thì chia (Telegram: 4096 ký tự + 100 thẻ định dạng mỗi tin); nghỉ giữa hai tin cùng nhóm |

## File

| File | Việc |
|---|---|
| `bot.js` | Điểm chạy (16/11/2026): nạp luật phủ thị trường (`market_config.js`, hỏi dashboard) rồi gọi `bot_main.js` |
| `bot_main.js` · `bot_slots.js` | Thân bot: dịch vụ + chạy tay theo cờ dòng lệnh; vòng rà mốc (gửi / sửa thẻ ngày) |
| `bot_card.js` · `daily_form.js` · `shipment_card.js` | **Tin ngày**: lấy số + gửi / sửa tại chỗ / đổi màn theo nút / chuyển tin; các màn Ads tổng · Vận đơn tổng · Tổng quan một thị trường (hàm thuần, có test); phần vận đơn rút gọn của một nước |
| `bot_digest.js` | **Tin theo mốc của nhóm thứ hai** (10/12/2026): mỗi mốc gửi một tin MỚI kèm nút từng thị trường (bấm = chính tin đó đổi màn, "⬅️ Tổng" về bản báo cáo của mốc) — cùng bộ số + cùng các màn với tin ngày; khuôn báo cáo ở `daily_form.js → buildSlotDigest` |
| `bot_config.js` · `bot_sources.js` | Hằng từ `config.json` / luật, trạng thái bot, giờ VN; hỏi số của dashboard |
| `bot_store.js` | Bot Token, nhóm nhận tin (dòng `ALL` = nhóm chung · `MOC` = nhóm tin theo mốc), trạng thái bot trong database (qua dashboard) |
| `bot_session.js` · `bot_reports.js` · `bot_commands.js` | Kết nối Telegram + hàng gửi + nhóm + nhận lệnh / nút bấm; dựng + gửi từng loại tin; chạy lệnh |
| `commands.js` | Đọc lệnh gõ trong nhóm (hàm thuần, có test) |
| `telegram.js` | Gọi Telegram Bot API: gửi (chia tin, nút bấm, 429, nhóm đổi mã), nghe (long polling) |
| `bot_control.js` | Nhặt yêu cầu bấm trên trang (kết nối lại, tải nhóm, chọn nhóm, gửi thử) + nhịp tim |
| `daily_report.js` · `shipment_alerts.js` | Dựng nội dung tin (hàm thuần, có test) — `buildMarketReport` là tin ads một nước. Phần việc tách ra `daily_report_*.js` (tin một nước, camp, tuổi số, đính chính…) và `shipment_*.js` (chia đơn, khối khách, câu nhắn khách) |
| `hourly_digest.js` | Tin mỗi giờ + số mess Pancake (ghép camp · page · đơn theo tên page; hàm thuần, có test) |
| `ads_alerts.js` | Cảnh báo ads gộp mọi nước (qua `/api/talpha/ads-alerts`) — bot không dùng từ 08/10/2026, giữ lại cùng test |
| `tg_text.js` | Cờ định dạng (đậm, nghiêng, chạm-là-chép, khối thu gọn, nhắc tên) → HTML Telegram; chia tin dài |
| `rules.js` | Đọc `config/talpha_rules.json` (+ phần phủ thị trường) — thiếu file là dừng, không dùng bảng dự phòng. `MARKETS`, `marketFromGroupName`: mã nước ↔ tên nhóm |
| `market_config.js` | Phần phủ thị trường nhập ở `/admin` (hỏi `/api/talpha/market-config?overrides=1`), soát vân tay mỗi 60 giây |
| `schedule.js` | "Mốc này gửi bây giờ không" — chép từ bot WhatsApp |

```bash
npm test        # 14 bộ test, không gọi mạng, không cần Bot Token
```
