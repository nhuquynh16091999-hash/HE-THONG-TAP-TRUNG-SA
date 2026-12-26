# Bot báo cáo Telegram — logic gửi tin

**Gửi qua Telegram từ 30/11/2026** (trước đó: nhóm Zalo bằng nick phụ + zca-js; file này tên cũ `ZALO_BOT.md`). Thư mục
`ops/zalo-alerts/`, tiến trình pm2 `talpha-zalo-alerts`, bảng `zalo_*`, đường dẫn `/api/talpha/zalo*` GIỮ tên cũ — chỉ đường
gửi và khuôn tin đổi. Cách dựng lần đầu, lệnh chạy tay chi tiết: `ops/zalo-alerts/README.md`. File này trả lời: bot gửi
**gì**, **khi nào**, số lấy **từ đâu**, và xử lý thế nào khi số chưa đủ hay Telegram từ chối.

## 1. Tổng quan

Bot là một tiến trình Node (`ops/zalo-alerts/bot.js`) gửi tin ads + vận đơn vào MỘT nhóm Telegram chung của mọi thị trường và trả lời lệnh
gõ / nút bấm trong nhóm. **Bot không tự tính số** — mọi con số đều hỏi API của dashboard.

`bot.js` chỉ là điểm chạy: nạp luật phủ thị trường (`market_config.js → primeMarketOverrides()`) rồi gọi `bot_main.js`. Thân
bot chia theo việc: `bot_config.js` (hằng, cờ dòng lệnh, trạng thái, nút bấm), `bot_store.js` (Bot Token, nhóm, trạng thái
trong database), `bot_sources.js` (hỏi dashboard), `bot_session.js` (kết nối Telegram, hàng gửi, nhóm, nhận lệnh + nút bấm),
`telegram.js` (gọi Bot API), `tg_text.js` (định dạng + chia tin), `bot_reports.js` (dựng + gửi từng loại tin),
`bot_commands.js` (lệnh), `bot_slots.js` (vòng rà mốc), `bot_control.js` (việc bấm trên trang). Tin ads ở `daily_report.js` +
`daily_report_*.js`, tin vận đơn ở `shipment_alerts.js` + `shipment_*.js`.

```
            mỗi 5'                       HTTP + header x-talpha-token
 bot.js ── vòng rà ──► dựng tin ───────────────────────────────► dashboard (Next.js)
   │                     │                                          │
   │                     │  market-report · sheet-report            ├─ Postgres: market_monthly_reports,
   │                     │  realtime · pancake-messages             │            monthly_report_tabs, sync_health…
   │                     │  tracking · sync-health                  └─ gọi thẳng Meta / POS / Pancake /
   │                     ▼                                             17TRACK / WeShip
   └── Bot API (HTTPS) ─► nhóm Telegram nhận báo cáo    ◄── getUpdates (lệnh gõ, nút bấm, bot được thêm vào nhóm)
   database (qua dashboard): Bot Token, nhóm nhận tin, nhóm bot đã gặp, mốc đã gửi, số đã báo, lịch đính chính, sổ nhắc khách
```

| Thành phần | Chi tiết |
|---|---|
| Gửi bằng | **Telegram Bot API chính thức** (`telegram.js`, `fetch` thẳng tới `api.telegram.org` — không gói ngoài). Không có phiên đăng nhập để mất, không trái điều khoản |
| Khoá | **Bot Token** của @BotFather — dùng CHUNG với bot báo Sale của AI Chatbot: khoá `AI_TELEGRAM_BOT_TOKEN` (Sỹ Anh chốt 30/11/2026 "dùng cái Tele của bot báo Sale luôn"; ô khoá hiện ở cả tab AI Chatbot lẫn tab Telegram (bot); bảng `api_credentials`, mã hoá). Bot đọc qua `GET /api/talpha/zalo/bot?store=1`; không in ra log. AI Chatbot chỉ GỬI tin bằng token này, nghe lệnh + nút bấm (`getUpdates`) chỉ có bot báo cáo — mỗi token một nơi nghe. Đừng gắn webhook hay để tiến trình khác gọi `getUpdates` bằng token này |
| Dùng chung một bot thì | Menu lệnh "/" đặt RIÊNG cho từng nhóm đã gán nước (`setMyCommands` scope `chat`) — nhóm Sale không hiện `/baocao`; nhóm chưa gán nước chỉ được trả `/start`, `/id` (tên + mã nhóm, không số liệu); kho trả thêm `sale_chat_id` (mã nhóm Sale ở AI Chatbot → Cài đặt AI) để nhóm Sale có sẵn trong danh sách chọn — bot KHÔNG tự gán nhóm Sale cho nước nào |
| Gọi dashboard | `TALPHA_DASHBOARD_URL` (mặc định `http://localhost:3000`; Docker `http://dashboard:3000`). `config.js` bọc `fetch` toàn cục: mọi lượt gọi tới dashboard tự gắn `x-talpha-token`, chìa đọc từ `data/.internal_token` mỗi lượt |
| Chạy ở đâu | VPS: pm2 `talpha-zalo-alerts` (`ops/pm2/ecosystem.vps.config.js`). Docker: `docker compose --profile zalo up -d` |
| Nhịp | Vòng rà **5 phút** (mốc đến hạn + đính chính) · nghe lệnh **liên tục** (long polling) · soát token **mỗi giờ** · nhặt việc từ trang **3 giây** · nhịp tim **30 giây** · so "vân tay" thị trường **mỗi 60 giây** |
| Bộ nhớ | Bảng `zalo_bot_state` + `zalo_market_groups` (migration 0003) — bot đọc / ghi qua dashboard (`bot_store.js`) |

Dùng vòng rà thay cho hẹn giờ vì pm2 restart lúc 08:29 là mất sạch hẹn giờ. Mọi lần gửi xếp chung
**một hàng** (`bot_session.js → enqueue`): lệnh gõ trúng lúc tin 08:30 đang đi thì đợi, không xen vào giữa.

**Khuôn tin** (`tg_text.js`): bản tin dựng bằng chữ trơn + cờ — `B()` đậm · `I()` nghiêng · `C()` chạm-là-chép (SĐT, mã lấy
hàng, tên camp, câu nhắn khách) · `X()` khối thu gọn (chi tiết camp, bản dịch) · `M(tên, mã)` nhắc tên thật · `F(biểu tượng,
nhãn, giá trị)` một dòng một ý. Tới lúc gửi `toHtml()` mới đổi thành thẻ HTML của Telegram (luôn cân thẻ, thoát `< > &`);
Telegram chê HTML thì gửi lại chữ trơn. Giới hạn 4096 ký tự + 100 thẻ định dạng mỗi tin → `splitMessage()`.

## 2. Nhóm Telegram

**Một NHÓM CHUNG cho mọi thị trường** (Sỹ Anh chốt 01/12/2026: "gộp lại thành 1 nhóm chung cho tất cả các thị trường, thêm
nút chọn thị trường"; từ 08/10/2026 tới đó là mỗi nước một nhóm). Trang chỉ chọn MỘT nhóm, lưu ở dòng `ALL` của
`zalo_market_groups` (`bot_config.js → SHARED_GROUP`); nước nào không có dòng riêng thì nhận tin ở nhóm chung
(`bot_session.js → loadGroups`) — nước mới thêm ở `/admin` → Thị trường vào nhóm chung ngay. Dòng riêng theo mã nước vẫn
được bot hiểu (nước đó nhận tin ở nhóm riêng) nhưng trang không còn chỗ chọn; chọn nhóm chung trên trang là xoá các dòng riêng.

**Thêm một NHÓM THỨ HAI — tin theo mốc** (Sỹ Anh 10/12/2026: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ"):
dòng `MOC` của `zalo_market_groups`, mỗi ngày 3 tin MỚI lúc 08:00 · 13:30 · 22:00, dưới tin có nút từng thị trường — chi tiết ở cuối mục 3. Mọi
điều dưới đây nói về nhóm chung.

* **Tin và mốc giờ đi theo BẢNG** = một nhóm + mọi nước nhận tin ở nhóm đó (`bot_session.js → boardOf / boards`, khoá = mã
  nhóm). Nhóm chung là một bảng sáu nước → MỘT tin mỗi ngày chứa cả sáu nước (mục 3).
* **Lệnh gõ ở nhóm chung ghi tên nước sau lệnh**: `/vandon tw`, `/baocao sg homqua`, `/baocao việt nam Lộc`, `/phutrach ae`
  (`commands.js → splitMarket`: mã shop, tên, mọi cách viết ở `market_aliases`) — bot trả số riêng nước đó thành tin rời.
  Không ghi tên nước: `/baocao` đưa tin ngày xuống cuối nhóm, `/bot` trả hướng dẫn nhóm chung, lệnh khác bot nhắc cách gõ kèm
  danh sách mã.

* **Telegram không cho bot hỏi "tôi ở nhóm nào"**: bot ghi lại nhóm mỗi khi được thêm vào nhóm / có tin tới tay nó
  (`zalo_bot_state → tgNhom`, `bot_session.js → rememberChat`). `listGroups()` soát lại từng nhóm với Telegram (`getChat`);
  nhóm bot không còn vào được thì quên. Danh sách tự về trang trong ~30 giây (nhịp tim của `bot_control.js`).
* **Chọn nhóm nhận báo cáo trên trang** (`/admin` → Khoá kết nối → Telegram) → bảng `zalo_market_groups` (mã nhóm Telegram
  là số âm). Nhóm chọn trên trang = "nhóm do trang quản lý" (cờ `nhomTuTrang`): bot KHÔNG tự nhận nhóm theo tên, KHÔNG tự
  nhắn giới thiệu. Chưa từng chọn trên trang (máy mới) thì bot tự nhận nhóm đúng mẫu tên `ADS + VẬN ĐƠN <nước>`
  (`rules.js → marketFromGroupName`; một nước khớp ≥ 2 nhóm thì không đoán) và gửi một tin hướng dẫn.
* **Chỉ nghe nhóm đã chọn nhận báo cáo.** Bot bị thêm vào nhóm khác — gõ lệnh ở đó bot im (trừ `/start`, `/id`).
* Nhóm được Telegram nâng thành "siêu nhóm" (mã đổi) → `migrateGroup()` chuyển nhóm đã chọn sang mã mới.
* Nước `disabled` (đã tắt) bị lọc khỏi mọi lịch gửi dù `config.json` còn ghi tên.

## 3. Mỗi ngày một tin, nhiều màn (01/12/2026)

Sỹ Anh, lần lượt: 30/11/2026 "gộp vận đơn vào báo cáo ads, các tin trong một ngày thành MỘT tin" · 01/12/2026 "gộp lại thành 1
nhóm chung cho tất cả các thị trường" · "cập nhật 1h 1 lần" · "mỗi ngày nó gửi 1 lần và nó chỉ cập nhật theo giờ" · rồi chốt
cách bày: **"làm báo cáo ads tổng, vận đơn tổng và các nút về các thị trường riêng (trong thị trường riêng lại có các nút nhỏ như
vận đơn, chi tiết camp…)"**. Trước 30/11 mỗi nhóm nhận 6 tin một ngày, nhóm Nhật thêm 14 tin mỗi giờ.

| Giờ (VN) | Việc | Trễ tối đa |
|---|---|---|
| **08:30** (`dailyReport.at`) | **Gửi tin ngày** ở màn đầu (nhóm chung: 📊 Ads tổng) — lần duy nhất trong ngày nhóm nghe chuông | 210' (tới 12:00) |
| **HH:30, 09:30 → 23:30** (`dailyReport.capNhatMoiGio`) | **Sửa tin tại chỗ**, giữ màn đang mở, không chuông. Hôm nay chưa có tin thì bỏ lượt (lượt mỗi giờ không bao giờ tự gửi tin) | 25' |
| mỗi vòng rà 5' | Tin đang mang "SỐ CHƯA ĐỦ" thì dựng lại — sync xong là tin tự sạch cảnh báo | — |
| có người bấm nút | CHÍNH tin đó đổi màn / lật trang — không sinh tin, không chuông | — |

Không có nút "Cập nhật" và không còn ba mốc 13:00 · 18:00 · 22:00: số tự cập nhật theo giờ. **Vì sao phút 30**: số theo nước
(`market_monthly_reports`) được `talpha-report.timer` ghi mỗi giờ lúc :20 (trễ ngẫu nhiên ≤ 3 phút, chạy ~2 phút — soát trên máy
chủ 01/12/2026); sửa tin lúc :30 là in số vừa ghi. `moiGio` trong `config.json` giờ chỉ còn nghĩa "nước có nút ⏰ Theo page + lệnh `/gio`".

**Hai tầng màn** (`bot_card.js`; nút ở `bot_config.js → cardButtons`):

| Tầng | Màn | Dựng bằng | Nút dưới tin |
|---|---|---|---|
| TỔNG (nhóm chung) | 📊 **Ads tổng** — CHỈ số tổng các thị trường: hôm nay (tiền ads · doanh số · %ads · đơn · mess · chốt, ▲▼, tổng camp đốt tiền) + hôm qua | `daily_form.js → buildAdsTotal` | `📊 Ads tổng · 📦 Vận đơn tổng` + mỗi thị trường một nút |
| | 📦 **Vận đơn tổng** — CHỈ số tổng: đơn giao / lấy xong, hoàn, hàng đang giao / trên đường / nằm cửa hàng, khách cần gọi, hôm qua | `buildShipmentTotal` (cộng `tk` của `shipment_card.js → buildShipmentBrief`) | như trên; nút thị trường kèm số khách cần gọi của nước đó |
| MỘT THỊ TRƯỜNG | 📊 Tổng quan — ads (▲▼, hôm qua, xếp hạng người, camp đốt tiền) + vận đơn rút gọn (số, việc gọi / nhắn, ba khách gấp nhất, việc cần kiểm) của riêng nước đó | `buildMarketOverview` + `buildShipmentBrief` | `⬅️ Tổng` + các nút nhỏ |
| | 📦 Vận đơn — danh sách khách đủ + câu nhắn soạn sẵn (dài thì lật trang ◀ ▶) | `shipment_alerts.js → buildShipmentMorning` | |
| | 📋 Camp (chi tiết từng camp) · 📅 Hôm qua (bản đủ) | `tinGop` của `buildMarketReport`, mở sẵn chi tiết | |
| | 🔥 Đốt tiền · ⏰ Theo page (nước có `moiGio`) | `buildMarketAlert` · `hourly_digest.js` | |

Nút mang dữ liệu `the:tong:<ads|vandon>` · `the:nuoc:<mã>` · `the:xem:<màn>:<mã>` · `the:trang:<số>:<mã>:<màn>`; `bot_session.js →
handleCallback` chuyển cho `bot_card.js → requestCardAction`, không đi qua bộ lệnh nên **không bao giờ sinh tin thứ hai**. Nút của
một thị trường mang sẵn mã nước + màn: hai người bấm sát nhau thì ai bấm ở đâu ra đúng chỗ đó. Tin là của cả nhóm (ai đổi màn thì
mọi người thấy màn đó) — cần một danh sách đứng yên thì gõ lệnh (mục 7). Đổi màn dùng lại số vừa lấy trong 90 giây, quá thì lấy
số mới. Nhóm chỉ một nước: không có tầng tổng, tin mở thẳng màn Tổng quan của nước đó. Thêm màn mới = thêm vào `CARD_VIEWS` /
`cardViews` + một nhánh ở `renderMarket`; **đừng thêm nút gửi tin riêng hay tin tự gửi theo giờ**.

**Màn tổng KHÔNG lặp khối từng thị trường** (Sỹ Anh 01/12/2026, xem bản đầu có sáu khối bên dưới: "ở cái mục tổng này mày chỉ lấy
báo cáo tổng thôi, Đài Loan, Sing các thứ đã có trong các nút rồi") — số của từng thị trường chỉ nằm sau nút thị trường đó; thứ
tự nút theo `nhomNuoc.markets`. Màn tổng và màn Tổng quan có khuôn cố định (cùng thứ tự dòng mỗi ngày) và luôn vừa MỘT tin
Telegram (3.900 ký tự, 90 thẻ định dạng): màn Tổng quan quá khung thì bỏ dần tên khách gấp → dòng phụ vận đơn → xếp hạng người,
số chính không bao giờ bị cắt (`daily_form.test.js`).

**▲▼ so cùng giờ hôm qua**: mỗi lượt có mốc (08:30, HH:30) chụp số từng nước vào `zalo_bot_state → soMoc["TW|13:30"]`; hôm sau
đúng mốc đó tin in ▲▼ so với số đã chụp và ghi "▲▼ so với 13:30 hôm qua". So với cả ngày hôm qua thì buổi trưa chữ nào cũng ▼
nửa — báo động giả. Số chưa đủ thì không chụp; nước chưa có số cũ thì không ▲▼; ▲▼ của khối TỔNG chỉ in khi mọi nước đang có
số đều so được. Ngày đầu sau khi bật chưa có ▲▼.

Mọi mốc gọi `bot_card.js → sendBoardCard(bảng, {mode: "auto", slot})` (`sendDayCard(m, …)` = tin của bảng có nước m):

| mode | Khi nào | Làm gì |
|---|---|---|
| `auto` | mốc tự chạy, vòng dựng lại "số chưa đủ", `node bot.js --the` | chưa có tin hôm nay → gửi mới ở màn đầu; có → `editMessageText`, GIỮ màn đang mở. Kèm `slot` thì chụp số + lấy mốc so mới |
| `view` | bấm nút | CHÍNH tin đó đổi sang màn / trang ấy |
| `move` | gõ `/baocao` | gửi tin mới xuống cuối nhóm rồi xoá tin cũ — vẫn một tin mỗi ngày, về màn đầu; giữ mốc đang so |

Luật của mỗi mốc (`schedule.js → slotAction`, `bot_slots.js → runSlot`, test `bot_slots.test.js`):

1. **Chưa tới giờ, hoặc hôm nay đã chạy** → bỏ qua. Mốc đã chạy ghi ở `zalo_bot_state → moc` (`the:<mã nhóm>:sang`,
   `the:<mã nhóm>:gio:09:30`). Khoá của các bản trước (`the:<nước>:…`, `ads:…`, `vandon:…`, `gio:…`) không còn ai đọc.
2. **Quá cửa sổ trễ** → đánh dấu xong, không làm (lượt mỗi giờ trễ quá 25' thì chờ giờ sau, không sửa dồn).
3. **Dựng tin lỗi** (không lấy được số cần cho màn đang mở, Telegram chập chờn lúc sửa) → chưa đánh dấu, 5' sau thử lại. Hỏng số
   của vài nước / chỉ vận đơn / chỉ camp Meta thì tin VẪN đi, khối đó ghi rõ phần chưa lấy được.
4. **Giờ yên 23:00–07:00**: 08:30 vốn nằm ngoài; lượt 23:30 chỉ sửa tin (không chuông) nên vẫn chạy.

**Tin nhớ ở đâu**: `zalo_bot_state → the[<mã nhóm>] = { ngay, id (mã tin Telegram), chat, luc, chuaDu, nuoc ("tat" = tầng tổng | mã
nước), xem (màn), trang, soSanh: { moc, truoc: {<nước>: số} } }`. Tin bị xoá tay (`message to edit not found`) → lượt sau gửi tin
mới. Sang ngày mới: tin hôm qua ở lại làm lịch sử, bị gỡ nút; bấm nút trên tin ngày cũ → gửi tin hôm nay. Tin đầu ngày lưu khách
cần gọi / nhắn của từng nước vào `vanDonSang` để chiều tối chấm "sáng nay cần gọi N: đã lấy chưa". Sổ nhắc khách (`vanDonNhac`)
ghi khi màn 📦 Vận đơn của một nước được mở lần đầu trong ngày (hoặc `/vandon <nước>`).
Tin RỜI chỉ có khi có người GÕ lệnh — tin đó mang một nút "📊 Báo cáo hôm nay ⬇️" (= `/baocao`).

### Nhóm thứ hai — tin theo mốc (10/12/2026)

Sỹ Anh 10/12/2026: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ" · "tự động gửi mỗi ngày 3 tin là 8h sáng,
13h30 chiều và 22h đêm". Đây là nhóm Telegram THỨ HAI, chạy song song — **nhóm chung ở trên không đổi gì** (vẫn một tin 08:30, sửa
tại chỗ mỗi giờ, đổi màn bằng nút).

* **Nhóm**: chọn ở `/admin` → Khoá kết nối → Telegram, ô "Nhóm nhận 3 tin mỗi ngày" → dòng `MOC` của `zalo_market_groups`
  (`bot_config.js → DIGEST_GROUP`, `bot_session.js → getDigestGroup`). Không phải nhóm của nước nào: không có tin ngày, không
  menu lệnh, GÕ lệnh ở đó bot im (nút dưới tin báo cáo thì có — xem "Nút bấm" bên dưới). **Một nhóm Telegram chỉ giữ MỘT vai** — `bot_control.js → set_group` từ chối chọn
  nhóm chung làm nhóm tin theo mốc và ngược lại; trang cũng không liệt kê. Đổi / bỏ nhóm chung không đụng dòng `MOC`, và ngược lại.
* **Lịch**: `config.json → tinTheoMoc.at` = `08:00 · 13:30 · 22:00` (giờ VN). `bot_slots.js → checkSlots` rà mỗi 5 phút, khoá mốc
  `moc:<mã nhóm>:<mốc>`; mốc do Sỹ Anh đặt nên giờ yên không chặn. Bot tắt / dashboard hỏng quá `catchUpMinutes` (60) thì bỏ mốc
  đó, không gửi muộn; lỗi trong cửa sổ thì vòng rà sau thử lại. Rà SAU các lượt của tin ngày — mốc 13:30 dùng lại số tin ngày vừa lấy.
  Số theo nước ghi lúc :20 nên tin 08:00 mang số 07:2x, tin 22:00 mang số 21:2x (dòng "sync HH:MM" ở đầu tin).
* **Tin** (`bot_digest.js → sendSlotDigest` · khuôn `daily_form.js → buildSlotDigest`): mỗi mốc MỘT tin MỚI, có chuông, bot
  **không tự sửa theo giờ** — tin in luôn số TỪNG thị trường (ở nhóm chung số từng thị trường nằm sau nút): tổng hôm nay + mỗi thị
  trường một dòng · tổng hôm qua + mỗi thị trường một dòng · vận đơn tổng (khách cần gọi ghi theo thị trường). Cùng bộ số với tin
  ngày (`bot_card.js → loadMany, rowOf`) — hai nhóm không lệch số nhau. Quá khung một tin thì bỏ dần dòng từng thị trường của hôm
  qua → hôm nay → khối vận đơn; số tổng không bao giờ bị cắt.
* **▲▼** so với số bot đã chụp ở CHÍNH MỐC ĐÓ hôm qua: `zalo_bot_state → soMoc["<nước>|moc:<mốc>"]` — khoá riêng, không đụng số chụp
  mỗi giờ của tin ngày. Ngày đầu chưa có gì để so thì không in ▲▼. Số chưa đủ (sync đứng) thì tin vẫn đi đúng giờ kèm dòng cảnh
  báo, nhưng không chụp số (mai so với số thiếu là ▲ giả) và KHÔNG có tin đính chính — mốc sau mang số mới.
* **Nút bấm** (Sỹ Anh 10/12/2026, xem bản in thử: "ở chỗ này làm thêm các nút như giao diện cũ"): dưới tin mỗi thị trường một nút
  (`bot_config.js → digestButtons`; không có hàng [Ads tổng] [Vận đơn tổng] — báo cáo in sẵn cả hai). Bấm thì CHÍNH tin đó đổi sang
  màn của thị trường ấy, đúng các màn + nút nhỏ của tin ngày (`bot_card.js → renderMarket`, `cardButtons` với `back: true`): 📊 Tổng
  quan · 📦 Vận đơn · 📋 Camp · 🔥 Đốt tiền · 📅 Hôm qua · ⏰ Theo page, lật trang khi màn dài — **số lấy lúc bấm** (dòng giờ ghi "số lấy
  lúc bấm nút", không ghi "tự cập nhật mỗi giờ"; bấm lại đúng màn đang mở sau 90 giây = lấy số mới). **"⬅️ Tổng" đưa tin về ĐÚNG bản
  báo cáo của mốc** — chữ đã lưu, không lấy số lại: báo cáo 08:00 mãi là số 08:00. **Chỉ tin MỚI NHẤT có nút**: tin mốc sau (hoặc tin
  gửi tay) tới thì tin trước được trả về bản báo cáo + gỡ nút, ở lại làm lịch sử; nút còn sót trên tin cũ chỉ nhắc người bấm rồi gỡ.
  Nút không bao giờ sinh tin thứ hai. ▲▼ ở màn của một thị trường mượn mốc so của tin ngày đang chạy ở nhóm chung (số chụp mỗi giờ)
  — không so với số của mốc báo cáo. Mở 📦 Vận đơn ở đây cũng ghi sổ nhắc khách như tin ngày (`bot_card.js → noteNudges`).
  Trạng thái: `zalo_bot_state → theMoc[<mã nhóm>] = { ngay, moc, id, chat, luc, goc (chữ bản báo cáo), nuoc ("tat" = màn báo cáo |
  mã nước), xem, trang }`. Đường đi: `bot_session.js → handleCallback` (nhóm tin theo mốc) → `bot_digest.js → requestDigestAction`.
* **Gửi tay**: nút "Gửi báo cáo ngay" trên trang (`send_test` với market `MOC`) gửi luôn một tin báo cáo thật; dòng lệnh
  `node bot.js --tinmoc [13:30]` (thêm `--dry-run` để in thử). Gửi tay không chụp số.
* Luật "đừng thêm tin tự gửi theo giờ" của nhóm chung VẪN giữ: muốn thêm mốc / thêm tin thì sửa ở nhóm thứ hai này
  (`tinTheoMoc.at`), không thêm tin vào nhóm chung.

## 4. Nội dung từng loại tin và nguồn số

| Tin | Nội dung | Nguồn số |
|---|---|---|
| Ads (tin ngày; tin rời `/baocao chitiet` · `/baocao homqua`) | Tiền ads · doanh số · %ads · đơn · mess · tỷ lệ chốt — số đầu tin là **mọi đơn đã chốt của shop POS nước đó** (người trong team + ô không gán, 29/11/2026); xếp hạng người **trong nước**; dòng "chưa gán cho ai" (phần chưa có chủ trong số đầu tin); ▲▼ | `/api/talpha/market-report?month=` → bảng `market_monthly_reports` (`format_all.py` ghi mỗi giờ, cùng bộ ô với TỔNG TEAM). Từ 23/12/2026 bản số có thêm `ads_tiktok` từng người và khối `chuyen_so` cho dashboard — bot chỉ đọc năm trường ads · mess · đơn · doanh số · DS giao TC nên tin không đổi; số từng người đổi theo luật gán mới (đơn có mã quảng cáo → chủ camp) |
| Ads — khi bảng trên thiếu, hoặc cũ hơn vòng OK gần nhất quá 45' | Cùng số đầu tin, **không có xếp hạng người** (tin ghi rõ) | `/api/talpha/sheet-report?date=` → bảng `monthly_report_tabs`, tab nước của TỔNG TEAM |
| Ads — chi tiết camp | Mọi camp của nước đó, tên đầy đủ, theo marketer, tiêu nhiều trước. Lỗi thì tin vẫn đi, thiếu phần camp | `/api/talpha/realtime` (Meta + POS gọi thẳng). Một lượt dùng chung cho mọi nước trong 3', lọc nước theo tên camp |
| Ads Nhật — số mess | Thay số mess của Meta (Meta không báo tin nhắn ở Nhật) | `/api/talpha/pancake-messages` |
| Tin mỗi giờ (JP) | Ads · tin nhắn · bình luận mới · SĐT · đơn · doanh số **theo page**, "(+N)" so giờ trước | `realtime` + `pancake-messages`; tổng giờ trước ở `zalo_bot_state → gioTruoc` |
| Vận đơn sáng | Hôm qua (đã lấy, mới tới, bắt đầu hoàn); @Thương; khách phải gọi / nhắn (tên, SĐT, cửa hàng, mã lấy hàng, hạn, **câu nhắn soạn sẵn**); nhắc lại khách chưa lấy; sắp giao; nên huỷ; hỏi đối tác; đơn lệch | `/api/talpha/tracking?market=&from=<60 ngày trước>&to=<hôm nay>` — **cùng route màn Theo dõi vận đơn**, cùng luật cảnh báo `buildAlerts` |
| Vận đơn tối | Khách phải gọi sáng nay: đã lấy (cứu bao nhiêu tiền) / chưa lấy / bị trả về; khách mới tới đã lấy chưa; số cả ngày | `tracking` + danh sách sáng ở `zalo_bot_state → vanDonSang` |
| `/canhbao` | Camp của nước tiêu ≥ 300.000đ mà 0 tin nhắn (tối đa 12 camp) | `/api/talpha/realtime` |
| Dòng "⚠️ SỐ CHƯA ĐỦ" | Sync đứng bao lâu, TKQC / shop nào đọc lỗi | `/api/talpha/sync-health` → bảng `sync_health` (`daily_guarded.sh` ghi mỗi vòng :20) |
| Dòng ⚠️ cảnh báo hệ thống (12/11/2026, tin ads của nhóm nước) | Bộ soát từng TKQC/shop không chạy quá `health_check_stale_minutes` (chỉ khi sync vẫn chạy); TKQC / shop mất sạch hoặc tụt dòng (shop chỉ báo vào nhóm nước đó); **shop đứng im** — ads nước đó tiêu ≥ `stalled_shop_min_ads_vnd` trong `stalled_shop_days` ngày mà shop POS không có đơn mới | `/api/talpha/sync-health` → `accounts` (bảng `sync_health_accounts`), `stalled_shops` (`lib/talpha/stalled-shops.ts`); ngưỡng ở `talpha_rules.json → thresholds`; chữ ở `daily_report_stale.js → systemHealthNotes` |

Vận đơn theo nước:

* **Đài Loan** (lấy ở cửa hàng): gọi khách sắp bị trả về, nhắn khách mới tới, **nhắc lại mỗi sáng** khách đã
  nhắn mà chưa lấy (sổ nhắc `zalo_bot_state → vanDonNhac`, chỉ ghi sau khi gửi thật). Câu nhắn tiếng Trung.
* **Singapore, Nhật** (giao tận nhà): gọi đơn giao hỏng / hẹn giao lại, báo trước đơn sắp giao. Câu nhắn
  tiếng Anh + bản dịch. Nhật: 17TRACK hãng Japan Post.
* **Việt Nam** (giao tận nhà, J&T, mở 11/11/2026): trạng thái J&T đọc thẳng từ đơn POS (`provider: "pos"`,
  `lib/talpha/pos-jt.ts`) — không qua 17TRACK, không quota, nên đầu tin không có dòng cảnh báo nguồn. Câu nhắn khách
  **tiếng Việt** (xưng em – anh/chị), một dòng, không bản dịch; báo trước chỉ khi J&T đang đi giao.
* **UAE**: trạng thái tra ở **trang WeShip**, không qua 17TRACK; câu nhắn theo lý do (từ chối, không nghe
  máy, hẹn lại). Từ chối ≥ 3 lần → rút khỏi danh sách gọi, gom một dòng "nên huỷ".
* In đủ chi tiết tối đa 15 khách phải gọi, 20 khách mới tới; còn lại trỏ về dashboard.
* 17TRACK lỗi / sắp hết quota (< 200 mã) / từ chối đăng ký mã → đầu tin tự có dòng cảnh báo, để sale
  không gọi nhầm khách đã lấy hàng.

Tin dài quá khung Telegram (3.900 ký tự hoặc 90 thẻ định dạng) tự chia thành nhiều tin, cách nhau 1,5 giây (`tg_text.js → splitMessage`); nút bấm gắn ở tin cuối.

## 5. Số chưa đủ → gửi tạm rồi tự đính chính

> **Tin ngày không gửi tin đính chính riêng**: tin gửi / sửa khi sync đứng mang dòng "SỐ CHƯA ĐỦ" + cờ `the[<mã nhóm>].chuaDu`;
> vòng rà 5 phút dựng lại tin tới khi sync đủ số thì cảnh báo tự hết (sửa tại chỗ, không chuông). Luật "khi nào bị coi là chưa
> đủ" dưới đây vẫn dùng nguyên. Tin `🔄 ĐÍNH CHÍNH` chỉ còn cho lệnh chạy tay `node bot.js --report` / `--dinh-chinh`.

Luật chốt 22/09/2026: **sync đứng thì vẫn gửi đúng khung giờ** (có nhãn "SỐ CHƯA ĐỦ"), **sync đủ số thì
tự gửi thêm một tin đính chính**.

**Khi nào tin bị coi là "chưa đủ"** (`daily_report_stale.js → buildStaleWarning`). "Vòng OK" = dòng `sync_health`
có `ok` (sync_rc 0 **và** format_rc 0 — đã ghi được báo cáo):

| Loại tin | Chưa đủ khi |
|---|---|
| Tin về ngày đã qua (08:30, `--report`) | Chưa có vòng OK nào chạy **sau 00:00 của ngày kế tiếp** (không dùng ngưỡng tuổi: sync 23:22 thì 8h sáng "cũ 490'" nhưng số gần đủ) |
| Tin giữa ngày (13:00 / 18:00 / 22:00) | Vòng OK gần nhất cũ hơn `staleWarnMinutes` (120') |

**Vòng đời một lịch đính chính:**

1. Gửi tin tạm. Thấy cờ `chuaDu` → ghi `zalo_bot_state → dinhChinh[khoá]` = `{ngay, nuoc, intraday, label, luc, so, hanTs}`.
   Ghi ra file nên pm2 restart / máy chủ reboot giữa lúc chờ không mất lịch.
2. Mỗi vòng 5', `checkCorrections` (`bot_reports.js`) hỏi `sync-health` rồi `correctionAction` (`schedule.js`):
   * tin ngày đã qua: **gửi** khi có vòng OK sau khi hết ngày đó;
   * tin giữa ngày: **gửi** khi có vòng OK chạy sau lúc gửi tin tạm.
3. Tin `🔄 ĐÍNH CHÍNH — <nhãn>` liệt kê chỗ lệch (Tiền ads · Đơn · Doanh số · Mess: cũ → mới) rồi đính kèm
   bản báo cáo đủ số. **Không lệch gì** → chỉ mấy dòng đầu "✅ Số không đổi".
4. **Hạn chờ**: tin ngày đã qua 24 giờ (`dinhChinhHanGio`); tin giữa ngày chỉ tới **hết ngày đó** (qua đêm
   thì tin 08:30 đã là số cả ngày). Quá hạn mà vẫn chưa đủ → bỏ chờ, có log.
5. Giờ yên 23h–7h thì đợi. Riêng `node bot.js --dinh-chinh` gửi luôn, bỏ qua giờ yên.

Thêm:

* Mốc giữa ngày mới đã gửi → lịch đính chính của mốc giữa ngày **trước đó cùng ngày, cùng nước** bị xoá
  (tin mới nhất đã mang số mới hơn).
* Lệnh `/baocao` gõ trong nhóm **không** xếp lịch đính chính (gõ 10 lần ≠ 10 tin đính chính).
* **Sheet chưa có số hôm nay** (tin giữa ngày, mọi số = 0, vòng OK gần nhất trước 00:00): tin không in
  "Ads 0đ · 0 đơn" mà ghi "Sheet chưa có số hôm nay" kèm tiền ads Meta trực tiếp.
* **TKQC chết bị bỏ qua** (`fetch_errors.bo_qua`): vòng vẫn OK nên **không** phải "SỐ CHƯA ĐỦ" — chỉ thêm
  dòng ℹ️ nêu tên TK để cấp lại quyền hoặc gỡ.
* `sync-health` lỗi → bot coi như "không biết tuổi số": tin vẫn đi, không kèm cảnh báo (thà thiếu cảnh
  báo còn hơn chặn mất báo cáo).

## 6. Chống gửi trùng, gửi lẫn

| Cơ chế | Chặn cái gì |
|---|---|
| `zalo_bot_state → moc` theo mốc × nước × ngày | Bắn lại cùng mốc sau restart |
| `markState`: đọc lại file ngay trước khi ghi một thay đổi nhỏ | Vòng này ghi đè mất khoá vòng kia vừa ghi |
| Cờ `scanning` (`bot_main.js`) | Hai vòng rà chồng nhau khi một vòng gửi lâu |
| Hàng gửi chung `enqueue` | Tin của hai loạt (lệnh + mốc tự gửi) xen vào nhau |
| Gửi được một phần rồi hỏng → coi như đã gửi | Gửi lại cả loạt; không chen tin báo lỗi vào giữa |
| Cùng lệnh, cùng nhóm, trong 60 giây → bỏ | Bấm gửi hai lần, hai người bấm cùng một nút |
| Lệnh tới tay muộn hơn 2 phút → bỏ | Bot vừa bật lại trả lời loạt lệnh gõ lúc nó tắt |
| Hết giờ chờ Telegram thì KHÔNG gửi lại | Telegram đã nhận mà bot tưởng chưa → trùng tin |
| `gioiThieu` theo id nhóm | Tin hướng dẫn lặp mỗi lần restart |

## 7. Lệnh gõ trong nhóm (`commands.js`)

**Nhóm chung** (mọi thị trường một nhóm — cách đang dùng): ghi tên thị trường sau lệnh (`/vandon tw`, `/baocao sg homqua`,
`/baocao việt nam Lộc`); `/baocao` trần đưa tin ngày xuống cuối nhóm; `/baocao tw` trần trả bản đủ của Đài kèm chi tiết camp;
thiếu tên thị trường ở lệnh cần nó thì bot nhắc cách gõ. Nhóm chỉ một nước: mọi lệnh trả số của nước của nhóm, không cần tên
nước. Có dấu / không dấu, hoa / thường đều được. Chữ không bắt đầu bằng `/` bot bỏ qua. Bảng dưới viết theo nhóm một nước.

| Gõ | Bot trả |
|---|---|
| `/baocao` · `/bc` | Đưa TIN NGÀY xuống cuối nhóm (về màn đầu) — tin cũ tự xoá |
| `/baocao chitiet` | Bản đủ hôm nay kèm chi tiết từng camp, một tin rời |
| `/baocao homqua` · `/baocao 14/09` | Số hôm qua · số một ngày |
| `/baocao Lộc` · `/baocao homqua Lộc` | Số + camp của một người ở nước của nhóm |
| `/baocao team` | Chỉ phần số đầu tin, không kèm camp |
| `/canhbao` · `/cb` | Camp tiêu ≥ 300k mà 0 tin nhắn (Meta trực tiếp) |
| `/vandon` · `/vd` | Vận đơn mới nhất (khuôn tin sáng, đề giờ lúc gõ) |
| `/gio` | Tin mỗi giờ ngay lúc gõ — chỉ nước bật `moiGio` (JP); không ghi mốc "(+N)" |
| `/phutrach` · `/phutrach bo` | Người gõ nhận / thôi nhận nhắc tên (@) trong tin vận đơn của nhóm (bot lưu mã người dùng Telegram — `zalo_bot_state → phuTrach`) |
| `/bot` · `/lenh` · `/help` | Cách dùng |

**Nút bấm**: nút của tin ngày (đổi màn) xem mục 3 — không chạy lệnh nào. Tin rời (trả lời lệnh gõ) mang một nút "📊 Báo cáo hôm nay ⬇️" = gõ `/baocao` (`bot_config.js → buttonsFor`, `bot_session.js → handleCallback`). Nhóm CHƯA chọn cho nước nào chỉ được trả lời `/start`, `/id` (tên + mã nhóm, không kèm con số).

Lệnh lỗi → bot trả một dòng `⚠️ Chưa lấy được số lúc này (…)` / `⚠️ Sheet chưa có số ngày …`.

## 8. Vận hành

**Cấu hình trên trang**: `/admin` → Khoá kết nối → tab **Telegram (bot)** — giám đốc làm hết, không gõ lệnh:

1. Bật bot trên máy chủ (pm2: `talpha-zalo-alerts`; Docker: `docker compose --profile zalo up -d zalo`). Trang báo
   "Bot báo cáo đang chạy" khi thấy nhịp tim (30 giây/lần).
2. **Bot Token**: đã có bot báo Sale của AI Chatbot thì KHÔNG phải làm gì (dùng chung token đó); chưa có thì tạo ở
   @BotFather → `/newbot` rồi dán vào ô khoá. Máy gọi thử `getMe` rồi mới lưu; bot nhận ra token mới ở lượt nhặt
   việc kế tiếp (≤ 3 giây — trang gửi kèm dấu vân tay của token) và tự kết nối lại.
3. **Thêm bot vào nhóm nhận báo cáo** (bot ở sẵn trong nhóm thì gõ `/start` trong nhóm) → ~30 giây sau nhóm hiện trên trang.
4. **Nhóm nhận báo cáo — chung cho tất cả thị trường**: MỘT ô chọn (yêu cầu `set_group` với `market: "ALL"`); chọn "chưa có
   nhóm" là bot thôi gửi. Nhóm đã chọn nhận tin ngày THEO LỊCH từ mốc kế tiếp.
5. **Gửi thử** (`send_test` với `market: "ALL"`) — một tin "TIN THỬ" kể tên các thị trường; kết quả hiện ở "Việc gần đây".

Bên dưới: trang ghi yêu cầu vào bảng `zalo_requests` (`pair` = kết nối lại · `refresh_groups` · `set_group` · `send_test`),
bot (`bot_control.js`) nhặt qua `/api/talpha/zalo/bot` (chìa nội bộ), làm rồi ghi kết quả + trạng thái vào `zalo_bot_status`
(migration 0002). Bot không chạy thì trang không nhận yêu cầu (để dồn lại là lúc bot bật lên nó gửi / đổi nhóm bất ngờ).

**Kết nối Telegram**

* Kết nối **lười**: chỉ khi có tin cần gửi / lúc khởi động dịch vụ. "Đã kết nối" = token đang giữ gọi `getMe` được.
* Chưa có token / token hỏng lúc khởi động → **không thoát** (để pm2 không restart liên tục che lỗi thật), đứng chờ, 10' thử
  lại; nhập token / chọn nhóm trên trang, hay bot được thêm vào nhóm, thì thử lại ngay.
* Soát token mỗi giờ (`keepSessionAlive`); token bị thu hồi (401) lúc gửi / lúc nghe → bỏ kết nối, tắt bộ nghe.
* **Mất kết nối hiện trên dashboard**: bot ghi `zalo_bot_status.logged_in = false` + `last_error` ("Bot Telegram chưa kết nối
  được từ …", kèm "cần nhập lại Bot Token" khi token hỏng, "bot đang tự thử lại" khi chỉ rớt mạng —
  `bot_session.js → getLoginProblem`). Giám đốc thấy băng đỏ đầu dashboard (`components/talpha/telegram-bot-banner.tsx`) với
  nút sang tab Telegram; quá 90 giây không có nhịp tim thì băng vàng "Bot báo cáo Telegram không chạy".
* Mỗi token chỉ MỘT nơi được nghe (`getUpdates`): tiến trình thứ hai cùng token → Telegram trả 409, log báo rõ, thử lại
  sau 30 giây. Lệnh chạy tay chỉ gửi nên không giành với dịch vụ.

**Thị trường / Nhân sự đổi** (`/admin` → Thị trường, `/admin` → Nhân sự — 23/12/2026): mỗi 60 giây bot so vân tay `market_overrides` +
danh bạ nhân sự (`market_config.js` · `staff_directory.js`, qua `/api/talpha/market-config?overrides=1`). Khác lúc khởi động và **không** đang gửi →
`process.exit(0)` để pm2 / Docker dựng lại bot với luật mới.

**Chạy tay** (thêm `--dry-run` để chỉ in, không kết nối, không gửi; `--html` in cả HTML gửi Telegram):

```bash
node bot.js --report [YYYY-MM-DD] [--nuoc TW]   # báo cáo một ngày (mặc định hôm qua) — có xếp lịch đính chính
node bot.js --moc 18:00 [--nuoc AE]             # tin một mốc giữa ngày (không ghi đè số đã nhớ)
node bot.js --vandon [sang|toi] [--nuoc SG]     # tin vận đơn
node bot.js --gio [--nuoc JP]                   # tin mỗi giờ
node bot.js --dinh-chinh [--nuoc SG]            # gửi ngay đính chính đang chờ, kể cả 23h–7h
node bot.js --lenh "/baocao homqua" --nuoc TW   # như có người gõ lệnh đó trong nhóm
```

**Kho của bot trong database** (migration 0003):

| Bảng | Giữ gì |
|---|---|
| `api_credentials` → `AI_TELEGRAM_BOT_TOKEN` | Bot Token (chung với bot báo Sale của AI Chatbot), MÃ HOÁ như mọi khoá kết nối |
| `zalo_market_groups` | Nhóm Telegram nhận tin (`market`, `group_id`, `group_name`, cách chọn): dòng `ALL` = nhóm chung của mọi nước (trang chỉ ghi dòng này); dòng mã nước = nhóm riêng của nước đó |
| `zalo_bot_state` | Mỗi dòng một mục `(section, item)`: `moc`, `soMoc`, `dinhChinh`, `vanDonSang`, `vanDonNhac`, `gioTruoc`, `gioiThieu`, `nhomTuTrang`, `tgNhom` (nhóm bot đã gặp), `phuTrach` (người được nhắc tên) |
| `zalo_session` | Phiên của bản Zalo — **không còn ai đọc** (giữ bảng để khỏi đổi cấu trúc kho) |

Bot KHÔNG nối thẳng Postgres: `bot_store.js` đọc cả kho qua `GET /api/talpha/zalo/bot?store=1` (chìa nội bộ) lúc
khởi động và đầu mỗi vòng rà, giữ trong bộ nhớ. Ghi = sửa bộ nhớ + xếp hàng `POST {store_ops}` — chỉ mục đổi, nên bot dịch
vụ và lệnh chạy tay sửa hai mục khác nhau không đè nhau; dashboard không trả lời thì giữ hàng và thử lại. Dashboard chưa
lên lúc bot khởi động → bot ĐỢI chứ không đoán (đoán sai mốc nào đã gửi là bắn lặp tin).

**Chuyển từ bản Zalo (30/11/2026)**: deploy xong bot khởi động lại không có token → băng đỏ trên dashboard → làm 5 bước ở
trên. Lần đầu kết nối, nhóm Zalo còn trong `zalo_market_groups` bị bỏ (Telegram trả "chat not found"); mốc đã gửi, số đã
báo, lịch đính chính, sổ nhắc khách giữ nguyên. Tới khi chọn xong nhóm Telegram cho một nước thì nước đó KHÔNG nhận tin.

**Bot im lặng thì soát** `pm2 logs talpha-zalo-alerts` (Docker: `docker compose logs zalo`):
`Kết nối Telegram lỗi` / `Bot Token Telegram không dùng được` → nhập lại token; `Nơi khác đang nghe bằng cùng Bot Token` →
có nơi khác gọi `getUpdates` / gắn webhook bằng token này (AI Chatbot chỉ gửi tin nên không phải nó); `Mốc … lỗi — vòng sau thử lại` → dashboard hoặc báo cáo chưa có số; gõ `/baocao` mà
không thấy dòng `Lệnh "/baocao" từ …` → nhóm chưa được chọn cho nước nào, hoặc nhóm nhiều bot (gõ `/baocao@ten_bot`).

**Tinh chỉnh**: `ops/zalo-alerts/config.json` (giờ mốc, cửa sổ trễ, giờ yên, ngưỡng camp đốt tiền, số khách in đủ,
khung 3900 ký tự) — bảng nghĩa từng khoá ở README của bot.

## 9. Lưu ý khi sửa

* **Danh sách nước của bot đang gõ cứng trong `config.json`**: `nhomNuoc.markets`, `vanDon.markets`, `moiGio.markets`,
  `nhomNuoc.messPancake` (JP). Thêm nước mới ở `/admin` → Thị trường thì bot **chưa** gửi gì cho nước đó — phải thêm mã vào
  các danh sách này (nước `disabled` thì tự lọc).
* Hàm dựng tin là hàm thuần, có test: `cd ops/zalo-alerts && npm test` (12 bộ, không gọi mạng, không cần Bot Token).
  `telegram.test.js` dùng `fetch` giả đóng vai máy chủ Telegram; `bot_session.test.js` thay `telegram.js` + kho bằng bản giả.
* **Đừng viết thẳng `<b>…</b>` hay markdown trong bản tin** — dùng `B()` `I()` `C()` `X()` `F()` của `tg_text.js`: tên khách /
  tên camp có `<`, `&`, `_`, `*` là hỏng tin. Trong `C()` không lồng được định dạng khác; khối `X()` không lồng khối.
* Sửa khuôn tin thì nhớ hai giới hạn của Telegram: 4096 ký tự và **100 thẻ định dạng mỗi tin** (thẻ thứ 101 trở đi mất định
  dạng mà không báo lỗi) — mỗi `B()` / `C()` / `X()` là một thẻ; `splitMessage()` chia hộ nhưng tin nhiều thẻ sẽ thành nhiều tin.
* Giờ VN phải dùng `hourCycle: "h23"` — `hour12: false` trả "24" lúc nửa đêm (bot cũ từng bắn tin 8h lúc 0h05).
* Chạy thử với máy chủ Telegram giả / Bot API server riêng: biến môi trường `TELEGRAM_API_BASE` (`telegram.js`).
