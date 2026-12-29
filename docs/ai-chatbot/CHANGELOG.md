# AI Chatbot — Nhật ký thay đổi

## 29/12/2026 (đêm) — Chatbot Sỹ Anh: Tổng quan chỉ còn box page, link landing page thành kiến thức của page

Sỹ Anh: "lược bỏ các thành phần tổng mà thêm vào trong box page", "tao muốn gửi mày 1 số link LDP để mày lấy thêm thông tin sale… dùng cho
các page chạy LDP".

- **Tổng quan** (`overview-tab.tsx`, `pages-section.tsx`): bỏ dải trạng thái, bảng "Còn N bước", dòng tổng hôm nay. Mỗi box page có thêm
  dòng "Việc cần làm" của riêng page và ô **Tiền AI** hôm nay (kèm số lượt lỗi) — `pageToday()` trả thêm `cost_usd`, `errors`. Công tắc bật /
  tắt chatbot mọi page nằm trên dòng tiêu đề "Các page". Cảnh báo chung chỉ hiện khi có chuyện (worker lỗi, sắp chạm mức chặn, thiếu khoá).
- **Link landing page** (ô trong phần Cài đặt page; `ldp.ts` thuần, `ldp-import.ts` mạng + DB, `POST /api/talpha/ai-chatbot/knowledge/ldp`):
  dán link → máy chủ tải trang (chỉ tên miền công khai, soát lại từng chặng chuyển hướng, 20 giây, 3 MB) → chữ → AI rút ý bán hàng (giá,
  combo, quà, giao hàng, đổi trả…; lỗi / chưa có khoá AI thì cắt đoạn chữ) → `ai_kb_entries` phạm vi PAGE, `source_ref`
  `ldp:<page>:<hash link>:<n>`, `metadata.origin = "landing_page"`. Đọc lại = cập nhật, ý không còn thì tắt; Gỡ = tắt mọi mục của link.
  Tối đa 10 link một page. Mỗi mục ghi rõ "lệch với kịch bản chat thì kịch bản thắng". Page nhiều kịch bản: chọn sản phẩm cho link →
  mục LDP đi theo kịch bản của món đó (`scopeToScript`). Chữ nằm trong ảnh không đọc được.
- Luật chat chung tối đa 50.000 ký tự (trước 30.000); màn Luật chat chung có mục lục, thanh lưu dính đáy.

## 29/12/2026 (tối) — Chatbot Sỹ Anh: một page nhiều kịch bản, chọn theo quảng cáo khách bấm

Sỹ Anh: "1 page chat tư vấn cho nhiều sản phẩm", "đọc quảng cáo của tao để lấy ad id và gắn kịch bản phù hợp".

- Mỗi file "Trả lời nhanh" tải lên ghi được **tên sản phẩm** → thành kịch bản của riêng món đó (`metadata.script_key / script_name`, khoá
  `pancake_qr:<page>:<khoá>~<hash>`). Không ghi tên = kịch bản chung, dùng cho mọi món. Tải lại chỉ tắt câu cũ của ĐÚNG kịch bản đó.
- Kịch bản của hội thoại (`router.ts`, `script-step.ts`): quảng cáo khách bấm → camp → ô sản phẩm của tên camp trùng tên kịch bản
  (bỏ số thứ tự cuối: "THÁNH GIÁ 2" → "Thánh giá"; hoặc tên đã gắn tay) → kịch bản đã dùng lượt trước (`ai_bot_conversation_state.script_key`)
  → khách gõ tên món. Ra kịch bản → câu CHÀO HÀNG + ảnh + kiến thức chỉ của món đó.
- Không ra (khách không đến từ quảng cáo, camp chưa gắn) và page có từ 2 kịch bản → AI chào và hỏi khách quan tâm món nào, không báo giá
  lẫn món; khách chọn xong thì nhớ cho cả hội thoại.
- Tổng quan → Các page → Kịch bản Pancake: danh sách kịch bản theo sản phẩm (tải lại, gỡ, gắn tên cho kịch bản đang có), danh sách camp
  đang chạy về page kèm kịch bản máy nhận ra, camp chưa nhận ra thì chọn tay (bảng `ai_page_scripts`, migration 0027).
- Chỉ ở lối Sỹ Anh và page có kịch bản ghi tên sản phẩm; page khác không đổi. Camp tên có "LDP" chạy về landing page nên khách chat ít khi
  mang mã quảng cáo — những khách đó bot hỏi lại món.

## 29/12/2026 — Chatbot Sỹ Anh: chat theo kịch bản Pancake (tin chào hàng + ảnh của kịch bản)

Sỹ Anh: "tao muốn mày dựa vào pancake và trả lời khách". Chỉ ở page bật công tắc Sỹ Anh và KHÔNG chọn sản phẩm chính; page khác không đổi.

* Khách mới → gửi NGUYÊN câu CHÀO HÀNG của kịch bản (chủ đề / phím tắt có "chào hàng"; `#{FULL_NAME}` → tên khách) + ảnh của câu đó,
  không gọi AI (`script-step.ts → runScriptOpening`, nối vào `router.ts` như tin chào của món). Khách hỏi luôn ở tin đầu → sau tin chào AI
  trả lời tiếp. Kịch bản không có câu chào hàng → như cũ (câu chào ngắn).
* AI trả lời bằng câu kịch bản có ảnh (GIÁ, FEEDBACK…) → gửi kèm ảnh của câu đó, mỗi câu một lần / hội thoại (khoá outbox `qr<id>#img`),
  tối đa 2 câu một lượt. Ảnh là link trong `metadata.photos`, tải về (https, ≤ 5 MB) rồi đẩy lên Pancake; tải lỗi thì bỏ ảnh, lượt vẫn chạy.
* Chưa làm: tin nhắc khách dùng câu "KHÔNG REP" của kịch bản (vẫn do AI soạn); Nghe thử chưa ghi ảnh kịch bản sẽ gửi sau câu trả lời.
* Phép thử: `tests/ai-chatbot-sy-anh.test.cjs` (3 phép thử "Kịch bản Pancake").

## 28/12/2026 chiều — Chatbot Sỹ Anh: bỏ bước "sản phẩm chính" và "Telegram", thêm nút tải kịch bản Pancake cho từng page

Sỹ Anh: "bỏ bước 5 — mỗi page tao sẽ có thao tác tải kịch bản pancake lên để mày lấy thông tin chat sale; bỏ bước 7 luôn, thay vào đó
nếu không chat được thì để lên hàng chờ pancake trạng thái là không đọc để sale vào xử lí". Bộ máy trả lời khách KHÔNG đổi.

* Các bước trên Tổng quan còn 6: bỏ "Chọn sản phẩm chính cho từng page" và "Báo sale qua Telegram" (`sy-anh/route.ts`).
* Mỗi page có ô **Kịch bản Pancake** (`pages-section.tsx → ScriptBox`): tải file Trả lời nhanh (.xlsx) qua route có sẵn
  `POST /api/talpha/ai-chatbot/knowledge/import` (nút tải ở tab Kiến thức đã mất khi gọn AI Chatbot 21/12/2026). Dòng page ghi
  "Kịch bản N câu" / "Chưa tải kịch bản"; `sy-anh` GET trả thêm `pages[].script` (`admin-takeover.ts → pageScripts`).
  Tên file trùng tên page khác → hỏi lại rồi mới ghi (`force=1`).
* Sản phẩm chính thành tuỳ chọn. Page bật lối Sỹ Anh mà chưa có kịch bản lẫn sản phẩm dùng được → nhãn "Chưa có kịch bản".
* Quyền: `knowledge/import` mở thêm cho tab `chatbot-overview` (route vẫn tự soát quyền ghi kiến thức của page); cả kho kiến thức thì không.
* Chuyển sale = hội thoại chưa đọc trên Pancake: đã có từ trước (`markUnreadForSale`), chỉ ghi rõ trên Tổng quan và trong tài liệu.
* Chưa làm: tin chào hàng tự giới thiệu giá ở tin đầu (`opening`) vẫn cần sản phẩm chính đã duyệt — page chỉ có kịch bản thì bot chào
  rồi trả lời theo câu khách hỏi.
* Phép thử: `tests/access.test.cjs` (route tải kịch bản theo tab), `tests/ai-chatbot-pg.test.cjs` (`pageScripts`). Bộ `test:ai-pg` đang
  dừng ở phép thử cũ "idempotency: mỗi lượt khách MỘT quyết định" (không liên quan lần sửa này) nên phép thử mới được chạy riêng.

## 28/12/2026 — Chatbot Sỹ Anh gọn còn hai tab

Sỹ Anh: "làm lại giao diện sao cho dễ nhìn — bỏ đi: hàng chờ sale, nhật kí, page tích hợp vào tổng quan, các mục còn lại vào mục mới
là cài đặt chung". Chỉ đổi giao diện + đường dẫn + luật quyền của route; bộ máy trả lời khách KHÔNG đổi.

* Menu 💁 Chatbot Sỹ Anh: **Tổng quan** (`chatbot-overview`) + **Cài đặt chung** (`chatbot-settings`, tab mới). Bỏ các tab
  `chatbot-queue`, `chatbot-pages`, `chatbot-rules`, `chatbot-test`, `chatbot-learning`, `chatbot-logs`; đường dẫn cũ vẫn mở đúng chỗ
  (`TAB_BY_SLUG`).
* Tổng quan gộp phần quản lý page (`pages-section.tsx`): mỗi page một dòng gọn, bấm để mở phần chỉnh; lọc theo chế độ / nước / tên.
  Các bước trước khi chạy thật chỉ liệt kê bước CHƯA xong; đủ bước thì thu lại một dòng. Số "Đang chờ sale" đổi thành "Đã chuyển
  cho sale" hôm nay.
* Cài đặt chung (`settings-tab.tsx`): Luật chat chung · Chạy thử · Dạy AI trong một tab, phần đang mở ở `?muc=`. Phần đã mở thì giữ
  nguyên khi sang phần khác (luật gõ dở, đoạn chat thử không mất). Tab không khoá riêng giám đốc; luật chat chung vẫn chỉ giám đốc
  đọc / lưu (route tự chặn).
* Tắt / Nghe thử / Gửi thật phân biệt bằng độ đậm (xám nhạt / nền nhạt có viền / nền đặc) vì bảng màu của dashboard gộp xanh lam
  vào xanh lá.
* Bỏ màn Hàng chờ sale (`queue-tab.tsx`) và tab Nhật ký của nhóm này. Bảng `sale_queue` vẫn được ghi, việc vẫn tự đóng khi sale trả
  lời trong Pancake; route `queue` chuyển về chỉ giám đốc. Nhật ký đầy đủ: 🧠 AI Chatbot → Nhật ký AI.
* Quyền route (`access-rules.ts`): `sy-anh` → hai tab mới; `pages`, `images`, `tests`, `sandbox`, `learning` → `chatbot-settings`
  (thay `chatbot-test` / `chatbot-learning`); `logs`, `conversation` không còn đi theo tab của nhóm này.
* Phép thử: `tests/nav-config.test.cjs` (hai tab, link cũ), `tests/access.test.cjs` (route theo tab mới).

## 28/12/2026 — Luật chat chung của chủ shop vào Chatbot Sỹ Anh

Chủ shop (Sỹ Anh) gửi bộ luật chat của bot AI Sale cũ. Viết lại cho bộ máy này và đặt làm bộ luật GỐC
(`config/talpha_rules.json → ai_chatbot.house_rules`, mảng — mỗi phần tử một dòng). Mọi thay đổi chỉ chạy ở page bật một công tắc của
Sỹ Anh và hội thoại không chat theo món (`router.ts → syAnh`); page khác chạy như trước.

* `house_rules` gốc: sửa ở tab Luật chat chung thì bản sửa thay bản gốc, lưu trống = về bản gốc. Trần 30.000 ký tự. Luật CHUNG không còn
  vào page chưa bật công tắc nào của Sỹ Anh (`page-settings.ts`); luật riêng của page thì vẫn vào như cũ.
* Đoạn theo nước: dòng thẻ `=== CHỈ THỊ TRƯỜNG: … ===` / `=== TRỪ THỊ TRƯỜNG: … ===` / `=== MỌI THỊ TRƯỜNG ===` (`takeover.ts →
  rulesForMarket`). Phần chung KHÔNG được có số từ hai chữ số (số trong luật = số bot được nói) — có phép thử giữ.
* Tích chưa đọc sau MỖI câu bot gửi, kể cả tin nhắc khách im (`mark_unread_after_reply`).
* Lượt trả lời thường ở lối này: độ dài + cách trình bày theo luật chủ shop (1–2 câu, xin thông tin giao hàng trong một câu) thay cho
  "mỗi mục một dòng" của bộ máy; tin chào và tin nhắc giữ cách cũ.
* Giá KHÔNG ghi trong luật chat (kể cả đoạn hạt giống Việt Nam): giá chỉ lấy ở hồ sơ sản phẩm.
* Khách từ chối / trì hoãn: `decline` và lời cảm ơn-tạm biệt ngay sau lượt thuyết phục cũng tính là từ chối (`sales.ts →
  refusalAsObjection`), thuyết phục tối đa 3 lượt (`objection_max_rounds` 2 → 3), lời nhắc viết lại: giữ lời mời, không "take your time".
* `sale_note`: luật bảo chuyển sale thì AI ghi chú nội bộ; bot gửi câu (nếu có), báo sale kèm ghi chú, dừng bot
  (`answered_sale_requested` / `sale_requested`).
* Khách chốt ("I'll take 2") ở page của Sỹ Anh: bot tự xin thông tin giao hàng thay vì chuyển sale ngay; có số điện thoại thì báo sale.
* Khách chỉ gửi ghi âm: câu mẫu nhờ nhắn chữ (`voice_note_messages`), lần hai → sale.
* Khách xin đổi tiếng (`language-request.ts`): Hindi, Urdu, Bengali… viết đúng bảng chữ.
* Hạn giữ đơn (`order_hold_months`, `takeover.ts → holdDeadline`): máy tính ngày, AI chỉ nhắc khi khách hẹn quá hạn.
* Mỗi lượt đúng MỘT tin ở lối này (lời nhắc không cho tách `---`).
* Không làm (luật gốc ghi chuyển sale): tự tính giá số lượng lạ, giảm tới giá sàn khi hồ sơ không ghi, tra đơn cũ. Luật TRÚNG / LẠC của
  Botcake bỏ (không dùng Botcake nữa).

## 26/12/2026 — Gộp main (Chatbot Sỹ Anh) vào nhánh AI theo camp

* Tuân: "những cái trùng nhau thì bạn chọn tôi làm", "có thể bỏ qua sỹ anh". Chỗ hai bên làm cùng một việc → lấy cách của nhánh này;
  phần của Sỹ Anh giữ nguyên code, chỉ chạy khi page bật công tắc của Sỹ Anh.
* Lối bán hàng của Chatbot Sỹ Anh — luật SELLING (`selling_style`), thuyết phục khách do dự (`objection_max_rounds`), chào khi khách chỉ
  "hi" (`greet_first_turn`), im khi khách chỉ "ok" (`closing_phrases`), luật chat chung (`house_rules`), cụm hay bịa (`claim_phrases`) — chỉ
  chạy ở page bật một công tắc của Sỹ Anh (`takeover.opening` / `followup` / `comments`, cả ba mặc định tắt) và hội thoại không chat theo
  món (`router.ts → syAnh`). Page khác chạy y như trước khi gộp.
* Tin chào: hội thoại có món theo camp dùng tin chào soạn sẵn của món (`runGreeting`); chào hàng của Sỹ Anh (`takeover.opening`) chỉ ở
  hội thoại không có món — không bao giờ hai tin chào.
* Tin nhắc của Sỹ Anh (`takeover.followup`, 1 · 4 · 20 giờ) không đặt lịch ở page bật Chăm khách (`nurture.enabled`).
* Đánh dấu chưa đọc khi chuyển Sale: cần bật CẢ `handoff_mark_unread` (nhánh) và `mark_unread` (Sỹ Anh) — cả hai mặc định bật.
* Bộ phân loại có cả ý định `objection` (Sỹ Anh) và `decline` (nhánh): "không cần / not interested" là `decline`, không phải do dự.
* Dòng "KHÔNG ĐƯỢC NÓI VỚI KHÁCH" của hồ sơ sản phẩm viết thành MỘT dòng để `groundingText()` bỏ nó khỏi căn cứ — chữ / số cấm nói
  không còn được tính là căn cứ khi soát câu trả lời.
* Tab AI Learning vẫn bỏ khỏi 🧠 AI Chatbot; component + route `learning` giữ cho "Dạy AI" của Chatbot Sỹ Anh. 🧠 có thêm Khách hẹn +
  Chăm khách trong menu mới (`lib/talpha/nav-config.ts`).
* Migration: số trùng (0018–0020 của main, 0018–0026 của nhánh) giữ nguyên tên — bộ chạy migration nhớ theo TÊN FILE, mỗi máy chạy file
  nó còn thiếu; không bảng nào trùng.
* Vai `nhan_vien` mặc định có thêm Tổng quan AI, Cài đặt theo page, Nhật ký AI, Khách hẹn, Chăm khách (giữ ý 21/12 "cho tất cả mn dùng AI
  chatbot"); trang Phân quyền sửa được.

## 25/12/2026 — Tra địa chỉ trên bản đồ rồi hỏi khách xác nhận (UAE + UAE LDP)

* Tuân, sau đơn #776 (khách Christin chỉ gõ "Camila 1 house 170", không ghi emirate): "tôi cần chatbot tra được địa chỉ như thế, nếu đoán thì
  confirm lại với khách xem đúng chưa".
* Đo trước khi làm: model của bot (DeepSeek) tự nhớ thì SAI ("Camila 1" → "Camelia 1, Damac Hills 2"); bản đồ OpenStreetMap (Nominatim) trả
  đúng "Camelia 1, Arabian Ranches 2, Wadi Al Safa 7, Dubai" — và trả thêm một nơi có thật khác: "Camila Street, Jabal Ali, The Gardens, Dubai".
  Nên AI KHÔNG tự đoán: nó chỉ đưa tên khu cần tra, máy tra, AI viết theo kết quả.
* Luồng (`router.ts`, bước soạn câu trả lời): nước có `order_countries[*].lookup_country` (mã ISO 2 chữ; đang khai `ae` cho AE + AEL) và
  `ai_chatbot.address_lookup.enabled` → lời nhắc có khối DELIVERY ADDRESS (`generator.ts → addressRules`). Lượt 1: địa chỉ khách gửi còn THIẾU
  phần bắt buộc (emirate / khu) → AI trả `address_lookup` (tên khu như khách gõ + cách viết đúng nó đoán, mỗi chuỗi một tên). Máy hỏi bản đồ
  (`address-lookup.ts`), rồi soạn lượt 2 với khối `<address_lookup>`: MỘT nơi → AI đọc lại một dòng địa chỉ đầy đủ và hỏi khách đúng chưa
  (`address_guess`, nhật ký bước `address_guess`); NHIỀU nơi khác nhau → nêu từng nơi, hỏi khách chọn; không thấy / tra lỗi → hỏi phần còn
  thiếu, không đoán. Địa chỉ đủ phần (kể cả sai chính tả) thì không tra, không hỏi lại. Page bật AI tự lên đơn không dùng (bước đọc lại riêng).
* MỘT nơi hay NHIỀU nơi do MÁY đếm (`distinctPlaces`), không để AI tự quyết — chạy thử có lần AI tự chọn "Camila Street" bỏ "Camelia 1" dù bản
  đồ thấy cả hai. Mốc của một kết quả = đoạn trùng tên đã tra (bản đồ hay trả cửa hàng / trường nằm trong khu: "Khalifa City A" ra nhà trẻ, quán
  ăn); cùng mốc cùng tỉnh, hoặc nơi này nằm trong dòng nơi kia = một nơi. Khối `<address_lookup>` có dòng kết luận "→ ONE place" / "→ N
  DIFFERENT places" (quá 3 nơi: hỏi khu + emirate, không liệt kê). Nhiều nơi mà AI vẫn đọc lại một địa chỉ → câu bị loại (`address_pick`), viết
  lại một lần. Tra thật 25/12: Camila 1 → 2 nơi · Mudon / Al Ramin 6 → 1 · Discovery Gardens → 1 · Khalifa City A → 1 · Al Nahda → 3.
* Khách đã xác nhận / đã chọn một nơi → AI cảm ơn ngắn, không viết lại địa chỉ, không hỏi lại, xin tiếp thông tin đặt hàng còn thiếu.
* **Nói rõ địa chỉ đang thiếu phần nào** (Tuân: "nếu như k nhận ra địa chỉ do thiếu dữ liệu gì đó ví dụ thiếu tỉnh thì nhắn gợi ý khách địa chỉ
  bạn đưa đang thiếu tỉnh"): các phần một địa chỉ đủ = `order_countries[*].required` + `labels` (UAE: emirate · area / community · street and
  building / villa). Khách gửi địa chỉ thiếu → AI nói thẳng "Your address is still missing the emirate…" gọi đúng tên phần, chỉ hỏi phần đó;
  phần khách đã ghi một mẩu ("villa 23") là đã có. Bản đồ không thấy tên khu → "không tìm thấy "<tên khách gõ>"" + phần còn thiếu; bản đồ
  không tra được → chỉ nói phần thiếu (không nói "không thấy"). AI ghi phần thiếu vào `address_missing` → nhật ký lượt bước `address_missing`.
  Số nhà / villa do MÁY soát (`hasHouseNumber` trên mọi tin khách): chưa có thì lượt 2 (đã tra) AI được báo thẳng phải hỏi số nhà — chỉ để
  lời dặn thì AI hay quên ("Camelia 1" đọc lại mà không hỏi villa). Máy bỏ kết quả của tên cắt ngắn khi tên đầy đủ đã khớp đúng ("Camelia 1"
  + "Camelia" → chỉ Camelia 1). Chỉ UAE + UAE LDP: Đài Loan khách nhận được ở 7-11 / FamilyMart, "đủ phần địa chỉ nhà" không đúng ở đó.
  Chạy thử thật 25/12: "villa 5 street 10" → thiếu emirate + khu · "Dubai villa 23" → thiếu khu · "Camelia 1" → đọc lại + thiếu số villa ·
  "Camila 1" → chọn 1 trong 2 + thiếu số villa · "Xyzabad 4 villa 12" → không tìm thấy + thiếu emirate, khu.
* Gửi ra ngoài CHỈ tên nơi chốn: `cleanLookupQuery` bỏ chỗ đã che, SĐT, email, link, cụm số nhà / phòng ("house 170", "flat 2104"); tên máy
  chung `shop-address-lookup/1.0`. Lần lượt, cách nhau `min_gap_ms` (Nominatim công cộng: 1 lượt / giây), nhớ kết quả `cache_hours`; lỗi
  không nhớ. Một lượt tra thêm một lần gọi AI + tối đa ~4 giây. Tắt: `ai_chatbot.address_lookup.enabled = false`.
* Soát câu trả lời (`checkAnswer`): số trong dòng địa chỉ AI đọc lại được viết khi là số NHỎ của tên khu ("Arabian Ranches 2") hoặc số khách
  đã gõ trong hội thoại (số nhà ở lượt trước) — chỉ miễn Ở ĐÚNG dòng đó (`stripAddressGuess`); cùng con số đứng chỗ khác (giá, số ngày) vẫn
  soát. Dòng "địa chỉ" mang tiền / SĐT / link / email không được tính (`saneAddressGuess`). Kết quả bản đồ là căn cứ (thêm vào `sourceText`).
* Điền đơn POS (`pos-fill-run.ts`): nước có `lookup_country` thì lời nhắc trích đơn biết "địa chỉ shop đọc lại" — khách xác nhận (yes / opo /
  tama / ok …) hoặc chọn một nơi thì phần shop bổ sung tính như khách đưa (`address_confirmed`), nhật ký ghi "địa chỉ shop đọc lại, khách đã
  xác nhận"; khách sửa thì theo lời sửa; khách chưa trả lời thì chỉ dùng chữ khách.
* Tab Chạy thử cũng tra thật (không gửi tin). Phép thử: `ai-chatbot-core` (tra địa danh + lời nhắc + soát số), `ai-chatbot-router` (ĐC 1–6),
  `ai-chatbot-pos-fill`.
* Còn để ngỏ: hội thoại có thẻ "Đã gửi" (Sale gắn khi lên đơn) thì AI vẫn dừng (`pause_tags`) — khách #776 rơi vào đúng trường hợp này, nên
  với khách như vậy bot sẽ không hỏi lại.

## 25/12/2026 — Nút "Tải camp mới": camp vừa lên hiện ngay ở tab Sản phẩm & camp, AI chat đúng món của camp mới

* Tuân: "tôi vừa lên camp mới nhưng trong cài đặt camp & sp không thấy, tôi nghĩ cần thêm nút load" (camp `TAIWAN MESS/TUÂN/PHI/BIRTHSTONE
  1/Marikit Gold Taiwan/25-12`, tạo 15:49, hẹn chạy 26/12 03:00). Danh sách camp chỉ đọc `fb_ads_all` — chi tiêu vòng sync kéo theo giờ, và
  chỉ camp ĐÃ có khách nhắn (`messaging_conversations_started > 0`). Camp vừa lên không có dòng nào; máy Mac chạy AI lại không có lịch kéo số
  (kho dừng ở 20/12). Hai hệ quả: không chọn được món cho camp, và khách đầu tiên của camp bị AI chat bằng MÓN MẶC ĐỊNH của page (page Marikit
  Gold Taiwan: Set cỏ 4 lá) vì `campOfAd()` không tra ra camp.
* Bảng `ai_meta_camps` (migration 0026): camp NHẮN TIN đang bật + mã quảng cáo của camp, hỏi thẳng Graph API — hỏi CẤU TRÚC
  (`/act_…/campaigns`, camp `ACTIVE` / `IN_PROCESS` / `WITH_ISSUES`, kèm `ads{adset{destination_type}}`), không hỏi số chi tiêu, nên camp chưa
  chạy, quảng cáo chờ duyệt / bị từ chối vẫn thấy. Camp nhắn tin = có quảng cáo vào khung chat (MESSENGER / WHATSAPP / INSTAGRAM_DIRECT /
  MESSAGING_…); camp chưa có quảng cáo nào thì theo tên (ô đầu LDP / LADI = landing). `lib/talpha/meta-camps.ts` (thuần + gọi Graph, test
  `tests/meta-camps.test.cjs`) · `meta-camps-store.ts` (ghi / đọc kho).
* Nút **Tải camp mới** ở thẻ "Camp chạy về page này" (`pages/page-products.tsx` → `POST /api/talpha/ai-camps`): hỏi mọi TKQC còn hoạt động
  (bỏ TK bị vô hiệu hoá / đã đóng), ghi bảng, đọc lại danh sách; báo số TKQC / camp / camp mới + TKQC đọc lỗi. Ai có tab Cài đặt theo page
  đều bấm được; nhiều người bấm cùng lúc dùng chung một lượt hỏi. Một lượt = một câu hỏi mỗi TKQC.
* Danh sách camp (`camp-products-store.ts → activeCamps`) = camp có khách nhắn `active_days` ngày qua + camp trong `ai_meta_camps` Meta trả
  trong `active_days` ngày qua; camp chưa có tin nhắn ghi "mới tải từ Meta — chưa có tin nhắn", xếp trước trong nhóm. Chọn món cho camp chỉ
  có ở bảng mới vẫn ghi được (`campById` đọc thêm bảng này).
* Luồng chat: `campOfAd()` không thấy quảng cáo trong `fb_ads_all` → đọc `ai_meta_camps`; vẫn chưa có thì HỎI META quảng cáo đó ngay
  (`/{ad_id}`, hạn 6 giây, thử lần lượt các token) rồi ghi lại — không ai bấm nút thì khách của camp mới vẫn được chat đúng món. Meta không
  trả thì nhớ 30 phút (trong tiến trình) rồi mới hỏi lại; hỏng ở đâu cũng về món mặc định của page như trước, không làm lượt chat lỗi. Camp
  tra ra kiểu này cũng hiện ở tab của page (đã có khách nhắn từ nó).
* Bảng chỉ thêm / cập nhật: camp tắt thì Meta thôi trả, `seen_at` đứng yên, quá `active_days` ngày là hết hiện (trừ khi kho đã có tin nhắn).

## 25/12/2026 — Chăm khách: tin nhắc đúng mốc cả ban đêm, tách khỏi tin chào tối / sáng, thêm mốc 23h45 · 47h45, mỗi tin một ý

* Tuân hỏi "Mire Mohmad sao khách này chưa nhắc lại nhỉ": khách nhắn 02:42 giờ Dubai, tin 15 phút + 2 giờ rơi vào đêm nên bị dời về 08:00 sáng
  và gộp làm một → "sao thực tế nó k đúng yc vậy". Khung 08:00–23:00 (`chase_hours`) là máy tự thêm hôm 24/12, Tuân không yêu cầu.
  `chase_hours` nay mặc định `null` = gửi ĐÚNG mốc kể cả ban đêm giờ khách (vẫn khai được khung nếu muốn).
* "nhớ là vẫn có tin chào ngày mới và chúc buổi tối nhé, còn nhắc này không liên quan đến 2 cái đó": trước đây tin chào tối / sáng chỉ bắt đầu
  sau tin nhắc cuối + `quiet_minutes` + `window_minutes`, nên tin nhắc 8 giờ đẩy lùi / làm mất tin chào. Nay hai luồng RIÊNG: tin theo buổi lập
  từ lúc hội thoại yên như khi không có tin nhắc, lịch xếp theo giờ gửi. Hai tin tự động sát nhau thì tin sau chờ `nurture.min_gap_minutes` (30)
  — thay cho luật cũ "tin theo buổi chờ yên `quiet_minutes` (90) sau tin vừa gửi" làm tin chào lỡ khung.
* "thêm 2 mốc nữa là 23h45 và 47h45 sau tin nhắn cuối cùng khách gửi": `nurture.chase_after_customer_minutes` [1425, 2865] — tính từ tin cuối
  của KHÁCH (không phải của page), đúng giờ (không dời theo tin nhắc gửi bù), đã qua lúc lập lịch thì bỏ, trùng (< 1 giờ) tin nhắc khác thì một
  tin. 23h45 là trước khi Facebook đóng khung 24 giờ — mốc này KHÔNG chờ `min_gap_minutes` khi khung sắp đóng. 47h45 chỉ tới khách đến từ quảng
  cáo (khung 7 ngày); khách khác máy ghi "quá 24 giờ". `max_per_week` 6 → 8.
* "nhớ là các lời nhắc khác nhau chút nhé": AI soạn tin nhắc biết đây là tin nhắc thứ mấy (thứ nhất: hỏi thăm ngắn · thứ hai: vẫn giữ hàng, trả
  lời một tin là xong · thứ ba: mời hỏi điều còn băn khoăn · tin nhắc cuối của lịch: lời chào nhẹ cuối, không nhắn mãi) và thấy nguyên văn các
  tin chăm đã gửi (`<sent>`). Câu trùng ≥ 60% chữ với tin đã gửi (`tooSimilar`) → viết lại một lần; vẫn giống thì vẫn gửi (lỗi mềm).
* Sửa lịch các khách đang chăm trên máy Mac (script ngoài repo, chạy thử rồi mới ghi): tin nhắc đã bị dời về 08:00 Dubai gửi bù ngay (9 khách,
  10:20–10:35 VN); Mire Mohmad, Che Rry, Mhelboy Alimahan lập lại tin chào sáng 08:30 hôm nay; thêm mốc 23h45 / 47h45 còn ở tương lai cho 16
  khách (dòng "done" chỉ còn chờ mốc mới thì mở lại "active").

## 24/12/2026 — Chăm khách: tin nhắc chờ thông tin (15 phút · 2 giờ · 8 giờ)

* Tuân: "khách kiểu như Oliver Asporias (Marikit Gold Taiwan) tức là họ có ý định muốn mua rồi thì nếu nhắn tin lần 1 k rep thì 15p sau nhắn
  1 tin nữa, và 2 tiếng sau nhắn tiếp 1 tin nữa, kiểu nhắn tôi vẫn đang đợi thông tin từ bạn" · "qua rồi thì chạy lại luôn" · "Wiwik Purwiani
  khách này cũng cần nhắn lại mà nhỉ" · "tương tự Devie Oblena cũng thế" · "thêm 8h sau nữa nhé". Trước đó Oliver (chọn 1 set, AI xin tên +
  SĐT lúc 11:40) chỉ có lịch chào tối 20:00; Wiwik chấm 45 < 60 nên chỉ "theo dõi"; Devie nhắn đúng một lượt "1 set po" nên không được chấm.
* Chấm điểm thêm ô `waiting`: tin cuối của page đang xin khách thông tin đặt hàng / hỏi chốt mà khách chưa đáp. `waiting` + đang quan tâm /
  chốt dở + từ `nurture.chase_min_score` (40) điểm → tin loại `chase` mỗi số của `nurture.chase_minutes` ([15, 120, 480] phút sau tin cuối của
  page). Không chào theo buổi (như "Gửi ngay"), AI thấy tin nhắc trước để viết khác. Từ `min_score` (60) thì sau tin nhắc cuối yên
  `quiet_minutes` mới tới các tin chào tối / sáng như cũ; dưới 60 hoặc khách mới nhắn một lượt thì chỉ có tin nhắc. Danh sách hiện cả khách
  một lượt có lịch nhắc.
* Hội thoại được xét từ khi yên `min(quiet_minutes, chase_minutes[0])` (15 phút thay 90); quét 5 phút / lần (trước 10).
* Lập lịch muộn / máy tắt: các tin nhắc đã qua gộp làm MỘT tin gửi ngay, tin nhắc sau giữ khoảng cách cũ; tin theo buổi không gửi sát tin
  tự động vừa gửi (chờ yên `quiet_minutes`). Chỉ lần im trong 24 giờ (`CHASE_MAX_AGE_MS`) — không nhắn khách quảng cáo im 5–6 ngày.
* `nurture.chase_hours` ["08:00", "23:00"]: tin nhắc rơi ngoài khung (giờ của khách) dời sang 08:00 sáng hôm sau, hai tin dời trùng giữ một;
  gửi bù cũng không gửi ngoài khung.
* `max_per_week` 4 → 6 (3 tin nhắc + 3 tin theo buổi). Trần chấm / đọc mỗi vòng giờ tính THEO PAGE — trần chung để Birthstone dùng hết 20 lần
  chấm khi mới bật, Marikit Gold Taiwan không tới lượt.
* Chạy thật trên máy Mac 24/12 15:25–15:47: Nylanuj Elbon, Vangie Aure (Birthstone UAE), Oliver Asporias, Wiwik Purwiani, Devie Oblena
  (Marikit Gold Taiwan) nhận tin nhắc. Oliver + Wiwik đặt lại dòng (`anchor_message_id`, `conv_updated_at` = null) để chấm lại theo luật mới.

## 24/12/2026 — Điền đơn POS: khách không ghi emirate mà khu chỉ thuộc một emirate thì máy tự suy

* Tuân: "sao có đơn mới ở page Birthstone mà chưa update thông tin vào đơn" → "ok, fix chỗ lên đơn đi". Đơn #774: khách chỉ gõ "Mudon Al Ramin
  6/villa 288" (không ghi Dubai). AI tách địa chỉ chỉ chép chữ khách nên emirate trống → "chờ: thiếu emirate"; AI chat lại hiểu ngầm Mudon
  ở Dubai, đáp "I've noted your address… We'll confirm" → khách không nhắn thêm, đơn nằm chờ tới quá hạn.
* Cờ mới `order_countries[*].infer_province` (bật AE + AEL): CHỈ bước điền đơn xin AI thêm ô `province_guess` — tỉnh khi khách KHÔNG ghi mà
  khu chỉ nằm trong MỘT tỉnh; khu có ở hai nơi (Al Nahda: Dubai + Sharjah) / không chắc → null, vẫn chờ. Tỉnh suy vào `province_en` (tra mã
  vùng POS + dòng địa chỉ), `province` vẫn trống; khách đã ghi tỉnh thì bỏ tỉnh suy. Nhật ký điền đơn ghi "emirate máy suy từ khu: Dubai
  (khách không ghi) — Sale soát lại" (không ghi vào ghi chú POS). AI lên đơn / câu hỏi khách không đổi. `withProvinceGuess` (pos-fill.ts),
  `buildExtractPrompt({ inferProvince })`; phép thử "Arabis (#774)".
* Đã chạy lại #774 trên máy Mac: "villa 288, Al Ramin 6, Mudon, Dubai, United Arab Emirates", Dubai / Dubai / Mudon, Marketer Tuân Lưu Minh.
* Còn hở: AI chat hứa "I'll note size 9" (cỡ nhẫn) nhưng không có gì ghi điều đó vào đơn.

## 23/12/2026 — Câu trả lời tự động của quảng cáo không chặn AI chào hàng

* Tuân: "Julie Key Capacao sao rep như thế nhỉ, k chào hàng gì thế" (page Marikit Gold Taiwan). Khách bấm câu hỏi có sẵn của QC "How much po? 🙏",
  Meta tự đáp câu cài trong mẫu tin nhắn của QC ("Thank you, dear! 💛 Sending you today's promo price and real photos now 😊") sau 2 giây. Tin đó
  không có người gửi (`last_sent_by` chỉ có id page) → poller tưởng page đã trả lời, không đưa hội thoại vào hàng chờ → khách chỉ nhận lời hứa,
  không có giá / ảnh (Enen cùng QC chỉ được chào khi gõ thêm "How much"). Bước xét lượt vốn đã coi tin này là "system"; chỉ poller lệch.
  `lastSentByPage`: page không người gửi → "không biết" (poller xét, Chăm khách không coi là page nhắn cuối). Rủi ro còn đó như trước: Sale trả lời
  bằng Meta Business Suite (không qua Pancake) cũng không có người gửi → AI coi là tin hệ thống.
* Khách hỏi món shop không có — Enen hỏi "Do you have bracelets and rings like that" ở page bán bộ dây chuyền + bông tai: AI hứa "để kiểm tra"
  (tự chấm 0.68 < 0.75) → chuyển Sale, khách chờ im. Tuân: "chỉ cần trả lời là shop chỉ có sp ... thôi, và kiểu hiện tại đang sale lớn bạn có
  muốn mua bộ nào k". Luật SALES mới (`salesRules(…, singleProduct)`), CHỈ khi AI chat theo hồ sơ một sản phẩm: nói shop hiện chỉ có món này
  (một bộ gồm gì) + khuyến mãi đang chạy + hỏi lấy mấy bộ; không hứa kiểm tra, không ghi "unanswered". Chạy thử page Marikit Gold Taiwan: câu
  của Enen và "May bracelet po kayo?" đều trả lời đúng kiểu, tự chấm 0.97.

## 22/12/2026 — Chatbot Sỹ Anh: AI chat thay Botcake (migration 0018)

User: "tích hợp vào dự án antalo tạo thư mục mới là chatbot sỹ anh… không dùng pan, bot nữa mà chỉ dùng chat ai". Chi tiết:
`CHATBOT-SY-ANH.md`.

* Nhóm menu **💁 Chatbot Sỹ Anh** (7 tab: Tổng quan, Hàng chờ sale, Page, Luật chat chung, Chạy thử, Dạy AI, Nhật ký), dùng chung
  bộ máy `lib/ai-chatbot/`. Route mới `/api/talpha/ai-chatbot/{sy-anh,queue}`.
* AI làm phần việc của Botcake: chào khách mới bằng sản phẩm chính của page (giá + ảnh từ hồ sơ ĐÃ DUYỆT), nhắc khách im sau
  1 · 4 · 20 giờ (trong 24 giờ, tránh giờ khuya của khách), trả lời bình luận (1 tin riêng không giá + 1 câu dưới bài).
* **Hàng chờ sale** (`sale_queue`): mọi lượt AI chuyển người; nhận → AI im, xong → trả AI, sale trả lời trong Pancake thì tự đóng.
* **Luật chat chung** (`house_rules`) + luật riêng từng page, đưa vào prompt; luật cứng của bộ máy vẫn thắng.
* Bán hàng kiểu sale COD (`sales.ts`): thuyết phục khách lưỡng lự tối đa `objection_max_rounds` lượt; lời kết thì im.
* Lỗi tìm ra khi chạy thử trọn luồng trên Pancake + AI giả, đã sửa:
  * Dòng "KHÔNG ĐƯỢC NÓI VỚI KHÁCH: … 18K, AU750" của hồ sơ được tính là CĂN CỨ → câu trả lời nói "18K" lọt khâu soát, và câu
    chép nguyên dòng cấm cũng lọt. Nay `groundingText()` bỏ câu cấm khỏi căn cứ, chép dòng cấm = `leak`, thêm cụm vàng thật / 18K /
    cầm được vào `claim_phrases`.
  * Bật page lúc chatbot tổng đang tắt thì page báo "Chưa đọc được token" (worker chưa chạy) → lưu page là đọc token ngay.
  * Tổng quan đếm lượt chào lúc Nghe thử vào "Câu đã trả lời" → router ghi bước `opening` vào dấu vết, đếm theo đó.
  * Bước "Tắt kịch bản cũ" báo xong khi chưa có page nào bật; form "Cài đặt theo page" cũ lưu đè mất công tắc + luật riêng.
* Ba công tắc chào / nhắc / bình luận mặc định TẮT. Chưa chạy lượt nào với Pancake / AI thật.

## 22/12/2026 — Điền đơn POS tạo từ chat (migration 0025)

* Tuân: "khi có sđt thì pos tự tạo đơn mới luôn nhưng chưa đủ thông tin, AI có thể update đủ thông tin k (không cần sản phẩm nhé)" → "làm
  luôn tự động" · "chọn Marketer luôn nhé". Khách gõ SĐT trong chat → POS tự tạo đơn "Mới" chỉ có tên Facebook + SĐT. Vòng quét mỗi
  `pos_fill.scan_minutes` (worker): đơn "Mới" của shop nước page, có mã hội thoại của page, CHƯA có hàng / địa chỉ / tỉnh, tạo chưa quá
  `max_age_hours` → đọc hội thoại, AI tách tên + địa chỉ (lời nhắc của AI lên đơn — `buildExtractPrompt`, SĐT đã che), máy tra tỉnh / quận / khu
  POS (`/geo/*`), ghi vào đơn: địa chỉ như Sale ghi ("Villa 33, Street 29, Manazef, Al Ain, Abu Dhabi, United Arab Emirates" — tên nước ở
  `pos_fill.country_names`), mã vùng, ghi chú = dòng địa chỉ khi đơn chưa có ghi chú, người nhận khi khách gõ tên khác tên Facebook, Marketer
  khi đơn chưa có. KHÔNG đụng sản phẩm, tiền, trạng thái. `pos-fill.ts` (thuần) · `pos-fill-run.ts` · `pos-fill-pg.ts` · `store-pos-fill.ts`;
  test `tests/ai-chatbot-pos-fill.test.cjs`.
* Không chắc thì không ghi: khách chưa gửi đủ phần bắt buộc của nước (`order_countries[*].required`) / AI còn nghi / không khớp tỉnh → "chờ",
  đọc lại sau `recheck_minutes`, khách chưa nhắn thêm thì không gọi AI lại. Ngay trước khi ghi đọc lại đơn: còn "Mới", chưa ai sửa
  (`updated_at` y như lúc liệt kê) — không thì bỏ. Ghi xong đọc lại, POS lưu lệch / từ chối → "lỗi", không ghi lại (Sale lo). Khu (commune)
  chỉ điền khi khớp đúng một nơi; không khớp thì để trống khu, vẫn ghi tỉnh / quận.
* Marketer: khoá marketer theo tên camp của quảng cáo khách bấm (`ad_id` của đơn → `fb_ads_all` → `campOwner`) → tài khoản POS có tên ứng
  với khoá đó trong danh sách người dùng shop (`GET /shops/{SHOP}/users` — `pke_mkter` = `user.id`; dòng gốc có api_key từng người, chỉ giữ mã +
  tên). Tuân hỏi "camp của ng khác thì Marketer làm sao lấy đc" — bản đầu chỉ học mã từ 100 đơn gần đây (shop UAE chỉ có Tô Lâm + Tuân), camp
  người khác ra trống. Nhiều tài khoản cùng người (UAE: hai "Tô Lâm", ba tài khoản Thái) → tài khoản đang mang ở đơn gần đây, hoà / chưa dùng
  → trống; marketer chưa có tài khoản ở shop (UAE 22/12/2026: Quỳnh, Thắng, Hường, Chinh) → trống. Đọc danh sách lỗi → học từ đơn gần đây. **Trường Marketer của POS là
  `pke_mkter`** (đo 22/12/2026 trên đơn #770: `marketer`, `marketer_id` POS nhận mà bỏ qua).
* Bật THEO PAGE ở Cài đặt theo page → "Điền đơn POS tạo từ chat": Tắt / Thử (chỉ ghi nhật ký điều sẽ ghi) / Ghi thật; dưới đó là nhật ký
  các đơn gần đây. Số chung ở `talpha_rules.json → ai_chatbot.pos_fill`. Đây là nơi THỨ HAI tự sửa đơn có sẵn trên POS (sau
  `auto_confirm.py` của Việt Nam) — phạm vi hẹp: chỉ địa chỉ + người nhận + ghi chú + Marketer của đơn chat còn trống.
* Cùng ngày ghi TAY (Tuân duyệt) ba đơn Birthstone UAE: #770 Ann Ann Pacaldo, #769 (người nhận Angela Erna Jamlani, Kalba), #768 Hajjah
  Nurise (khách mới gửi "Arripa / Villa 310" — thiếu tên đường, Sale hỏi thêm).

## 22/12/2026 — Khách chỉ cảm ơn giữa chừng · lượt quét không xếp lại hội thoại cũ

* Tuân: "Bernadeth Casinova sao không rep khách này tiếp" — khách hỏi giá, AI gửi bảng giá + hỏi "1, 2 o 3 set?", khách đáp "Thanks Po
  Maam" → AI xếp "chỉ chào hỏi" và im; Chăm khách cũng không nhận (tin cuối là của khách) → khách trôi. Nay page chat theo sản phẩm: khách
  chỉ cảm ơn / chào giữa cuộc chat → AI đáp MỘT câu ngắn cảm ơn lại rồi kéo về đơn (`router-support.ts → thanksNudgeOk`, luật SALES của
  `generator.ts`). Tuân: "họ chọn tháng 10 rồi, t nghĩ nên xin sđt để hướng đến tạo đơn hàng" · "ngữ cảnh như vậy khách sẽ im luôn đấy" (bản
  đầu gửi "No rush at all — just let me know anytime") → khách đã chọn món thì xin tên + SĐT (WhatsApp) + số bộ nếu chưa nói, SĐT quan
  trọng nhất, thắng hồ sơ (hồ sơ Birthstone dặn "mời bước tiếp dễ nhất"); tin phải kết bằng câu hỏi; cấm "no rush / no worries / take your
  time / let me know anytime / if you want". Chưa chọn món thì hỏi một câu dễ giúp khách chọn. Không đáp khi: lượt đầu (tin chào đã đủ) ·
  lượt AI trước cũng là đáp câu cảm ơn (không cảm ơn qua lại) · khách đã gửi SĐT hoặc đã hẹn mua sau (câu cảm ơn là lời kết). AI không viết
  được / câu bị loại / độ tin thấp → im, KHÔNG chuyển Sale.
* Khách báo KHÔNG CẦN NỮA (Tuân: "nếu khách nhắn không cần nữa thì nhắn lại cảm ơn kèm hẹn lúc nào cần thì liên hệ lại shop, shop luôn sẵn
  sàng"): ý định mới `decline` (bộ phân loại + bộ dự phòng không cần AI: "no thanks", "hindi na", "không cần nữa"…; khác khách hẹn mua sau)
  → AI cảm ơn, lúc nào cần cứ nhắn lại, shop luôn sẵn sàng — không giục, không giá, không hỏi (luật SALES). Sau đó khách "ok thanks" thì
  im (không kéo về đơn). Chăm khách đã loại giai đoạn `not_interested` sẵn.
* Chốt khi khách đã chọn món (Lehcar Enriquez: chọn tháng 7, hỏi size nhẫn + thời gian giao → AI chỉ trả lời, không xin thông tin, khách
  im; Tuân duyệt "thêm luật đó"): khách đã chọn món mà hỏi giao hàng / size / thanh toán → trả lời xong, tin cuối ngỏ giữ hàng + xin tên + SĐT
  (WhatsApp) + số bộ nếu chưa nói — được hỏi lại số bộ trong câu này (ngoại lệ của luật "không hỏi lại"). Không áp dụng khi khách hẹn mua
  sau, đã từ chối, hoặc đã gửi thông tin. Cùng ngày gửi tay (Tuân duyệt) một tin xin tên + WhatsApp cho Lehcar — ghi vào `ai_bot_outbox`
  (`manual:…`) để bot nhận là tin của mình, không coi là bot khác.
* Chăm khách bỏ khách ĐÃ CHỐT (Tuân: "1 số tin đã chốt rồi nhưng bạn vẫn cho vào chăm" — Marnely Astudillo, Aileen Salag Bulac: Sale đã
  gửi câu mẫu "👉 Your order total is 149 AED… Thank you for choosing and shopping with us!", AI chấm vẫn ghi "đang chốt dở, thiếu landmark"):
  page có tin chứa câu trong `nurture.ordered_phrases` (talpha_rules.json) → không chấm, không liệt kê; dòng đang chăm → "Đã chốt đơn", dừng,
  bỏ lịch (`nurture.ts → orderConfirmedBy`, kiểm cả lúc đọc hội thoại lẫn ngay trước khi gửi). Lời nhắc chấm điểm thêm: shop đã gửi tin xác
  nhận đơn = ordered dù còn thiếu chi tiết nhỏ. Sale dùng câu chốt khác thì thêm câu vào `ordered_phrases`.
* Chăm khách bỏ hội thoại có THẺ "Đã gửi" (Tuân: "chăm khách sẽ bỏ qua những thẻ đã gửi" — Lyn Alfonso: Sale gắn thẻ "Đã gửi" rồi lên đơn,
  không nhắn tin xác nhận, nên không câu nào trong `ordered_phrases` bắt được; gắn thẻ cũng không đổi giờ cập nhật hội thoại nên vòng quét
  không đọc lại). Thẻ khai ở `nurture.ordered_tags` (["Đã gửi"]; so không dấu, không phân biệt hoa thường — `orderedTagHit`). Đọc thẳng
  từ bản ghi danh sách hội thoại (`rowTagNames`, không tốn lượt đọc tin) TRƯỚC mọi điều kiện khác; soát lại ở bản đọc tin và ngay trước khi
  gửi. Có thẻ → không chấm, không liệt kê; dòng đang chăm → "Đã chốt đơn", dừng, lý do `Sale đã lên đơn (thẻ "Đã gửi")`. Thẻ "Mua hàng"
  KHÔNG tính (Sale gắn cả khi khách đang chốt dở — Hajjah Nurise).
* Tin chăm buổi tối là CHÀO BUỔI TỐI, không phải chúc ngủ ngon (Tuân: "chào buổi tối chứ k phải chúc ngủ ngon đâu, kiểu tầm ăn tối xong ấy,
  lúc đó bắt đầu cầm đt"): mốc `night_at` 21:30 → 20:00 giờ của khách (khung gửi 20:00–21:30); lời nhắc soạn: chào buổi tối, hỏi thăm ngày
  hôm nay, một câu nhẹ nhắc món khách thích (hay xin phần còn thiếu của đơn), kết bằng MỘT câu hỏi dễ trả lời — cấm "good night", cấm chúc
  ngủ / nghỉ ngơi. Khoá loại tin `night` giữ nguyên (lịch đã lưu dùng nó); nhãn trên tab đổi thành "Chào buổi tối". Lịch của các dòng
  đang chăm dời mốc tối sớm 90 phút cho khớp.
* Abby Grace Gonzales (Tuân: "nhầm, khách này"): khách hỏi đá theo cung ("birthstone po ng saguittarius"), AI trả lời ĐÚNG "Sagittarius is
  November 22 – December 21…" nhưng 22, 21 không có trong hồ sơ → loại câu, chuyển Sale, AI dừng 60 phút; khách hỏi tiếp "bao lâu nhận" +
  "Interested!" không ai đáp. (1) Ngày ranh giới cung hoàng đạo (có tên cung + tên tháng + đúng ngày ranh giới) không tính là số bịa —
  `text.ts → stripZodiacDates`; giá / số ngày giao vẫn soát như cũ. (2) Chuyển Sale vì câu của CHÍNH AI hỏng (bị loại, độ tin thấp, không có
  dữ liệu, lỗi AI — `router-support.ts → SELF_FAILURE`) chỉ dừng bằng `sale_reply_wait_minutes` (5 phút), tin khách trong lúc dừng hẹn xét
  lại khi hết dừng (Sale trả lời thì thôi, không thì AI trả lời — `waiting_escalation_pause`). Khách đòi người / khiếu nại / chủ đề cấm vẫn
  dừng đủ `escalation_pause_minutes`.
* Chăm khách xét cả khách đã trôi khỏi danh sách: vòng quét chỉ kéo 300 hội thoại gần nhất (5 trang), page nhiều khách thì hội thoại 1–2
  ngày trước (Marnely, Aileen) không bao giờ được xét lại — lịch chăm của họ không chạy, khách đã chốt không bị loại. Nay vòng quét lấy các
  dòng đang chăm (`activeRows`) nằm ngoài danh sách mà tới mốc gửi / cần đọc lại, tìm đúng hội thoại theo giờ cập nhật đã biết (khung ±1
  phút, một lần gọi). Khách đang chăm được xét TRƯỚC (ngoài danh sách rồi trong danh sách), hội thoại mới chưa chấm xét sau — trần
  `max_reads_per_scan` (40) từng bị hội thoại mới dùng hết, 8 khách đang chăm chờ mãi không tới lượt. Đọc hội thoại có giờ cập nhật
  (`fetchConversation({hintMs})`) cũng tìm khung hẹp trước, không lật tới 10 trang danh sách cho hội thoại cũ (bớt lượt gọi Pancake, tránh 429).
* Lượt quét (5 giây) lùi 60 giây trước mốc nên page không có hội thoại mới hơn thì xếp lại cùng hội thoại khách nhắn cuối mãi (đo: 231 job
  trong 27 phút cho một hội thoại đã chuyển Sale, mỗi job đọc Pancake 1–2 lần — nguy cơ 429). Nay chỉ xếp khi `updated_at` đổi hoặc quá 10
  phút (`pancake-client.ts → freshForQueue`, sổ trong bộ nhớ worker). Mọi lượt chờ (POS, Sale 5 phút, giãn nhịp) vẫn tự hẹn giờ trong job.
* Phép thử: router 153 (thêm SP 23b, 23c), lõi 104 (thêm ý định decline), bộ chuyển đổi 23, chăm khách 24.

## 22/12/2026 — Chăm khách (migration 0023 + 0024)

* Tuân: "lập thêm danh sách tỷ lệ chốt đơn cao để chăm lại, ví dụ buổi tối sẽ chúc ngủ ngon, buổi sáng sẽ chúc vui vẻ kèm chào hàng để
  lấy thiện cảm với khách"; chốt: bot tự gửi có trần · chấm mọi hội thoại page đã chọn · 3 tin "buổi sáng, buổi tối và thêm 1 tin sau 24h
  nhưng kiểu sáng hôm sau nữa".
* Tab 🧠 → **Chăm khách** (slug `ai-nurture`): bật theo page (Tắt / Thử — chỉ soạn / Gửi thật), danh sách khách xếp điểm cao trước — điểm +
  giai đoạn, vì sao, còn thiếu gì, món, nhật ký từng tin chăm (đã gửi / soạn thử / bỏ qua + lý do), nút dừng / chăm lại từng khách.
* Worker quét mỗi `nurture.scan_minutes` phút (`nurture-pg.ts` → `nurture-run.ts`, phần thuần `nurture.ts`): hội thoại tin cuối là của page,
  yên `quiet_minutes` phút → AI chấm 0–100 + giai đoạn (đọc lịch sử chat đã che SĐT). Đủ `min_score` và đang quan tâm / chốt dở → lịch 3 tin
  theo GIỜ CỦA KHÁCH (`order_countries[*].timezone`): hai mốc kế tiếp (21:30 chúc ngủ ngon · 08:30 chúc buổi sáng + chào hàng / hỏi phần
  còn thiếu) + sáng hôm sau nữa (lời nhắc cuối). Lịch tính từ lúc yên, hoặc từ bây giờ nếu hội thoại yên từ trước khi bật.
* Facebook chỉ cho page nhắn trong 24 giờ sau tin cuối của khách: tin quá 24 giờ chỉ thử với khách đến từ quảng cáo (tới 7 ngày), khách
  khác bỏ qua ghi "Sale nhắn tay / gọi"; Facebook từ chối vì ngoài khung → dừng hẳn với khách đó.
* Không gửi khi: khách trả lời (mốc mới → chấm lại), Sale tạm dừng AI, tag tắt AI, AI đã lên đơn, đủ `max_per_week` tin / 7 ngày, Sale bấm
  dừng. Câu AI soạn qua bước soát như câu trả lời (số không có trong hồ sơ → viết lại một lần, vẫn sai → không gửi); gửi thật thì khoá hội
  thoại, đọc lại tươi, mốc phải còn nguyên, outbox khoá `<tin mốc>#nurture<n>`.
* Đỡ Pancake: mỗi vòng đọc tin tối đa `max_reads_per_scan` hội thoại, hội thoại đã đọc mà không có gì để chăm thì nhớ `updated_at` (bộ nhớ
  tiến trình), hết lượt chấm thì không đọc hội thoại mới — Pancake trả 429 khi đọc dồn và job trả lời khách dùng chung giới hạn.
* Chạy thử trên page Birthstone Story UAE (chế độ Thử): 14 khách được chấm, khách đã xác nhận đơn ra "đã chốt đơn" — không chăm.
* **Khách chỉ hỏi một lần thì bỏ qua** (Tuân: "các khách chỉ hỏi 1 lần thì bỏ qua đi, đừng liệt kê vào gây nhiễu thông tin"): khách nhắn
  chưa tới `min_customer_turns` (2) lượt — một lượt = các tin khách liền nhau, chưa ai trả lời xen giữa (`nurture.ts → customerTurns`) — thì
  không chấm, không vào danh sách; dòng đã có thì ẩn + bỏ lịch. Cột `ai_nurture.customer_turns` (migration 0024); dòng cũ chưa đếm được đọc lại
  một lần, tới lúc đó tab ẩn.
* **Nút xoá** từng khách (Tuân: "có thêm nút xoá nhé, xoá thì xoá sạch khỏi db luôn"): xoá HẲN dòng `ai_nurture` (`store-nurture.ts →
  deleteNurture`), chỉ nhớ lúc xoá ở `ai_bot_conversation_state.nurture_dismissed_at` (0024) để vòng quét không chấm lại ngay; hội thoại có
  tin mới sau lúc xoá thì xét lại từ đầu. Ai thấy page đó thì xoá được.
* Chạy thử lần đầu lộ hai lỗi, đã sửa: (1) `text.ts → truncate` cắt đôi emoji → nửa surrogate lẻ làm JSON gửi DeepSeek hỏng ("unexpected end
  of hex escape", 3 hội thoại Birthstone lỗi mọi vòng) — nay không cắt giữa cặp surrogate (dùng chung cả bot); (2) tin chăm viết theo ngôn ngữ
  khách gõ (khách Phi gõ Taglish → tin lẫn "po, paki") — nay theo ngôn ngữ page đang dùng với khách (`ai_bot_conversation_state.language`,
  chưa có thì theo nước), lời nhắc cấm trộn tiếng khác.
* Phép thử `tests/ai-chatbot-nurture.test.cjs` (21).

## 21/12/2026 tối — Combo trên dashboard (migration 0020)

* Tuân: "tạm thêm 1 sản phẩm là combo, ví dụ Birthstone - combo, nếu chọn sp là combo thì sẽ chọn các sp trong combo sau này lên đơn sẽ lên
  các sp trong combo được k, vì sp ở kho của tôi là sp lẻ". Tab 📦 Sản phẩm có thẻ **Combo** (nút "Tạo combo": tên + shop). Combo là món
  ảo chỉ có trên dashboard (`product_combos`), khoá `productKey(shop, tên)`, vào `productShops()` → có hồ sơ sản phẩm, ảnh, chọn được làm
  món của page / camp, camp tự khớp theo "Tên gọi trong camp" như món POS.
* Chi tiết combo thay khối số liệu POS bằng "Món lẻ trong combo": chọn variation POS + số lượng + mẫu (vd. January — bộ đá tháng sinh
  mỗi tháng một món lẻ). `partsForOrder(parts, mẫu, số bộ)` (thuần, test `tests/product-combo.test.cjs`) dựng danh sách món lẻ để lên đơn;
  **AI tự lên đơn chưa gọi nó** — nối vào luồng lên đơn là bước sau, khi kho POS đã có món lẻ của combo.
* Quyền: người có tab Sản phẩm tạo / sửa combo của shop trong phạm vi mình; combo có hồ sơ đã duyệt chỉ giám đốc sửa món lẻ / bỏ.
* Dựng sẵn "Birthstone - combo" (AE) cho page Birthstone Story UAE: 20 ảnh (chào hàng, feedback, cận cảnh, 12 mẫu tháng), hồ sơ NHÁP
  soạn từ ghi chú chatbot của page — chờ Tuân soát câu "vàng 18K Saudi thật, có giấy chứng nhận, cầm được" rồi mới duyệt.
* **Bỏ bắt buộc ô Bằng chứng** (Tuân: "bỏ bắt buộc này đi" · "ảnh Giấy chứng nhận… vẫn được gửi nhé"): câu nói mạnh (vàng thật, cầm
  được, chữa bệnh — `riskyClaims`) chỉ còn là khung cảnh báo trên hồ sơ, `approvalErrors` không chặn duyệt nữa; ảnh tag Giấy chứng nhận
  đi luồng chat theo sản phẩm cả khi ô Bằng chứng trống (`focus-pg.ts`). Đường ảnh cũ theo page (`store-pg.ts → pageImages`) vẫn không
  lấy ảnh Giấy chứng nhận vì đường đó không chọn ảnh theo câu hỏi.
* **Món bán ở nước có phần riêng trong hồ sơ** (`camp-products-store.ts → productOptions`): nước của món = nước có món trên POS
  + nước có phần riêng trong hồ sơ. SET 9 ("052 - SET9") chỉ có trên POS Đài / Sing; page Marikit Gold UAE bán cùng món nên hồ sơ 052
  có thêm phần riêng UAE (giá AED, giao UAE, chất liệu 18K Saudi Gold — Tuân chọn) → page / camp UAE chọn được 052. Dòng "không nói
  vàng thật, 18K" của Sỹ Anh chuyển nguyên văn sang phần riêng Đài, Sing. Hồ sơ Jewelry - 03 (UAE) trả về bản Sỹ Anh duyệt 20/12 —
  hôm 21/12 lỡ ghi nội dung SET 9 vào đó (Jewelry - 03 trên POS là bộ tim đính đá, bông tai khoen xoắn — món khác).
* **Giữ ngôn ngữ khách đang dùng** (Tuân: "ngôn ngữ trước là tiếng anh thì rep tiếng anh luôn"): page Birthstone, khách Hajjah Nurise
  nhắn tiếng Anh rồi gõ "Nani juluk yak irupn pvn" → AI đoán tiếng Indonesia, trả lời tiếng Indonesia (lẫn cả chữ "em" của giọng
  tiếng Việt). `text.ts → resolveTurnLanguage`: hội thoại đã có ngôn ngữ mà AI đoán tin này là ngôn ngữ khác thì chỉ đổi khi bộ đoán
  theo từ cũng ra đúng ngôn ngữ đó; không thì giữ ngôn ngữ cũ. Trước chỉ giữ khi tin < 3 từ. Phép thử ở `ai-chatbot-core`.
* **Ảnh không tới khách trên page Birthstone** — hai lỗi: Pancake từ chối file > 500KB ("File size should not exceed 500KB"; ảnh
  Birthstone 0,5–2,8MB) và tải nhiều ảnh liền nhau bị 429. Sửa: `image-shrink.ts → shrinkForPancake` thu ảnh > 480KB về JPEG (sharp,
  hạ dần cỡ / chất lượng, nhớ theo `id:sha`) ngay lúc đọc file để gửi (`store-pg.ts → imageFiles`); `pancake-client.ts → sendImages`
  tải lại khi 429 (3 lần, chờ tăng dần), gửi `content_ids` mỗi tin tối đa 10 ảnh — tin sau hỏng thì báo "(đã gửi i/n ảnh)", đánh dấu
  không chắc (không gửi lại tự động). Phép thử ở `ai-chatbot-adapters`.
* **Trần ảnh mỗi lượt 20** (Tuân: "mặc định 20 luôn đi"; trước 10): `page-settings.ts → MAX_IMAGES_PER_TURN`, mặc định page và
  `talpha_rules.json → ai_chatbot.images.max_per_turn` đều 20 — đủ 12 mẫu tháng Birthstone trong một lượt.
* **Hỏi giá thì kèm ảnh báo giá** (Tuân: "quy luật chung cho bot khi hỏi giá sẽ gửi kèm ảnh báo giá chứ không phải mỗi text"): tag
  ảnh mới **Báo giá** (`price`) ở hồ sơ sản phẩm. Lượt khách hỏi giá (ý chính hoặc một câu hỏi là `price`) trên page theo sản phẩm đã
  duyệt → `focus-step.ts → addPriceImages` thêm ảnh tag Báo giá chưa gửi vào đầu danh sách AI chọn; món chưa có ảnh Báo giá và AI không
  chọn ảnh nào thì kèm một ảnh chào hàng (ảnh sản phẩm) chưa gửi. Trace `price_images`. Phép thử "SP 15" ở `ai-chatbot-router`.
* Hồ sơ "Birthstone - combo" có thêm mục **Gửi ảnh** (Tuân: "khi nhắc đến sản phẩm thì gửi ảnh luôn, nếu hỏi tháng thì gửi theo tháng
  còn 12 lựa chọn thì gửi cả 12 ảnh"): nói về bộ trang sức mà khách chưa thấy ảnh → 1–2 ảnh; khách nói tháng → ảnh mẫu tháng đó; khách
  muốn xem hết / câu trả lời liệt kê 12 tháng → đủ 12 ảnh. Chạy thử: "how much for 2 sets?" → kèm #452; "I was born in May" → 3 ảnh
  tháng 5; "send me all the colors" → 12 ảnh tháng 1 → 12.
* **Mỗi câu hỏi một tin** (Tuân: "khách hỏi 3 câu 1 lần thì mình cũng nên tách thành 3 tin nhắn để rep khách"): lượt có ≥ 2 câu hỏi →
  AI viết mỗi câu một tin, phân cách bằng dòng `---` (lời nhắc mục MESSAGES; `generator.ts → splitAnswerParts`, tối đa 5 tin, thừa gộp
  vào tin cuối); trần độ dài soát TỪNG tin. Router gửi lần lượt — tin đầu outbox "<lượt>", tin sau "<khoá>#m<n>" (`focus-step.ts →
  sendExtra`, dùng chung với tin chào); ảnh đi ngay sau tin AI chỉ (`photo_message`, mặc định tin cuối). Nhật ký / Chạy thử ghi các tin
  nối bằng dòng `---`.
* **Khách hỏi luôn ở tin đầu thì vẫn được trả lời** (khách Meicey Debaudin page Birthstone bấm 3 câu hỏi có sẵn của quảng cáo, AI chỉ gửi
  tin chào): tin chào gửi trước như cũ (không chờ AI), rồi AI phân loại; có câu hỏi thật thì trả lời sau tin chào — lời nhắc có khối
  `<shop_just_sent>` (không chào lại, không lặp giá / ship tin chào đã nói; tin chào đủ rồi thì trả ""), outbox "<lượt>#a…", ảnh tin chào
  không đưa AI chọn lại. Câu không rõ ý ("Hm") sau tin chào = chỉ chào. Lượt ghi MỘT dòng nhật ký (tin chào + trả lời); phần trả lời dừng
  giữa chừng (khách nhắn thêm, lỗi AI…) thì lượt ghi "greeting+<lý do>" ngay, câu chưa trả lời → đánh dấu chưa đọc cho Sale. Lượt cũ AI chỉ
  chào (reason "greeting") bấm "Xét lại ngay" thì AI trả lời các câu đó. Đã làm cho Meicey (lượt 282): 3 tin + 12 ảnh mẫu tháng; câu
  "Can I customize this?" hồ sơ chưa có → Sale. Phép thử SP 16–20.
* **Câu trả lời bị loại vì lời lẽ thì AI viết lại một lần trước khi chuyển Sale** (khách Melanie page Birthstone viết "100% toroo yan",
  AI đáp "100% totoo po" → loại vì số 100 không có trong hồ sơ → chuyển Sale, hội thoại khoá 60 phút trong khi khách hỏi tiếp 3 câu
  bình thường; Tuân: "tại sao cần sale trả lời"). `generator.ts → rewriteNote()` nói rõ lỗi (số / link / SĐT / email không có trong hồ sơ,
  quá dài, lộ AI, thiếu nguồn, sai ngôn ngữ), router gọi viết lại MỘT lần, vẫn hỏng mới chuyển Sale (sai ngôn ngữ vẫn gửi như cũ). Trước
  đây chỉ lỗi sai ngôn ngữ được viết lại.
* **Taglish không dấu bị đoán là tiếng Việt** (cùng hội thoại — câu trả lời lẫn "mỗi bộ có…", "Bạn muốn tháng sinh nào ạ?"): "Saan Ang
  shop nio punta nlang aq" — "Saan", "Ang" viết hoa bị bỏ như tên riêng, "shop" nằm trong từ tiếng Việt → "vi"; "August Ang need ko" hoà
  điểm vi / tl → "vi"; rồi luật giữ ngôn ngữ khách đang dùng (cùng ngày) ép cả lượt sang tiếng Việt. Sửa ở `text.ts`: bỏ "shop" khỏi từ
  tiếng Việt, thêm từ Taglish hay gặp, hoà điểm không chọn tiếng Việt, page không nói tiếng Việt thì "khách đang dùng tiếng Việt" chỉ tính
  khi chính tin đó có chữ chỉ tiếng Việt có hoặc AI cũng nói "vi". Đã xét lại cho Melanie (lượt 294): 4 tin Taglish + ảnh mẫu tháng 8;
  bản nháp đầu vẫn có "100%" → viết lại → gửi. Phép thử SP 21 + hai phép thử lõi.
* **Tiếng Việt CHỈ cho camp bán ở Việt Nam** (Tuân: "tiếng việt chỉ thực hiện với các camp chạy ở Việt Nam thôi"). Nước xét theo camp
  khách bấm vào (món theo camp), không có thì nước của page; được nói tiếng Việt khi `market_language` của nước đó là "vi" (hiện chỉ VN).
  Nước khác: khách gõ tiếng Việt (kể cả có dấu) vẫn trả lời ngôn ngữ khác — ngôn ngữ khác đoán được của khách, ngôn ngữ quen của page,
  rồi tiếng Anh (`resolveTurnLanguage(…, vietnameseAllowed)`); câu chờ chuyển Sale cũng vậy; câu AI viết có chữ tiếng Việt (ngoài tên
  riêng) bị loại `vietnamese_text` → viết lại, vẫn lẫn thì KHÔNG gửi, chuyển Sale; lời nhắc dặn hồ sơ tiếng Việt thì dịch, không chép.
  Dữ liệu 30 ngày: camp có mã VN đều là camp Việt Nam (ô đầu "VN" / "VN LDP"); tin tiếng Việt ở page Nhật (Luxeora) là tin nhóm tự nhắn
  thử bot. Phép thử: page mẫu "Hydra Shop TW" (khách nói tiếng Việt) đổi thành "Hydra Shop VN"; phép thử lên đơn (page Nhật, hội thoại
  tiếng Việt cho dễ đọc) khai `market_language: { JP: "vi" }` riêng trong phép thử; SP 9 đổi theo luật mới; thêm SP 22 + phép thử lõi.
* **Tin hệ thống Meta tới SAU câu khách hỏi không còn chặn AI** (khách Darlene page Birthstone bấm 3 câu hỏi có sẵn, dấu ad_click tới sau
  3 giây → AI ghi "already_handled:system", khách chờ). `pos-detect.ts`: tin "system" (không tên người gửi) không tính là page đã trả lời.
  Đã xét lại cho Darlene (lượt 297). Phép thử SP 25.
* **Kịch bản bán hàng** (Tuân đọc hội thoại Florencia: "đoạn chat quá tệ, như vậy sẽ mất hết khách" — bảng giá gửi 7 lần, "tháng sinh nào?"
  hỏi 7 lần khách không đáp, "tháng sau mình đặt" bị đẩy tiếp, sticker không ai đáp). Lời nhắc có mục SALES (`generator.ts → salesRules`):
  không dán lại bảng giá khi khách chưa hỏi lại; không hỏi lại câu page đã hỏi mà khách chưa đáp (kể cả cuối tin); khách nghi hàng thật /
  giả thì chỉ trả lời nỗi lo + bằng chứng, không kèm giá; **khách hẹn mua sau** (Tuân: "vẫn xin thông tin ví dụ tên sđt địa chỉ lấy mấy bộ
  và khoảng ngày bao nhiêu tháng sau, … gửi cảm ơn và nhắn đến ngày … thì tôi sẽ liên hệ lại bạn") — không giục, xin ĐỦ tên / SĐT /
  địa chỉ / số bộ / lựa chọn / ngày muốn nhận, đủ thì cảm ơn + hẹn ngày shop liên hệ (không đọc lại món — Sale xác nhận ngày đó; thử thì AI
  đọc nhầm "2 sets August, January 5"), AI trả `callback_date` → lượt "answered_order_later", báo Sale "liên hệ lại ngày dd/mm/yyyy", đánh
  dấu chưa đọc (`validCallbackDate`: sau hôm nay, ≤ 120 ngày); **chốt xong thì chúc theo buổi của khách** ("chúc buổi tối hạnh phúc… khi
  chốt đơn cũng thế") — lời nhắc có `<now>` = giờ địa phương của khách (`order_countries[*].timezone`, `localTimeLabel`). **Sticker / like**
  (`attachmentTypes`, `isStickerOnlyTurn`): chat theo sản phẩm thì AI đáp một câu ngắn giữ nhịp, không gọi AI phân loại (nguồn "rule");
  ảnh / tệp / page không chat theo sản phẩm vẫn chuyển Sale. Hồ sơ Birthstone sửa theo (mục "Khách hẹn ngày nhận" xin thêm địa chỉ + chúc,
  bỏ "cuối câu luôn hỏi tháng sinh", sticker; Kích thước chỉ còn "nhẫn điều chỉnh được, vừa mọi tay" — Tuân: "nói nhẫn là được"). Đã đáp
  Florencia (sticker, lượt mới) và gửi Darlene câu nhẫn chỉnh được size. Phép thử SP 23–24 + lõi.
* Lời nhắc: hồ sơ dặn gửi ảnh nào thì làm đúng (thắng "không gửi ảnh nào"); hẹn kiểm tra lại thì không nói "check with the shop".
* **"Xét lại ngay" giao hội thoại cho AI** (Tuân: "có tin nhắn, cho thông tin rồi sao k rep thế" — khách Hajjah Nurise gửi địa chỉ, AI
  bỏ qua `sale_active` vì có tin người lúc 21:18 dưới tên "Tuân Lưu Minh"): lượt bấm tay bỏ qua tin Sale có từ TRƯỚC lúc bấm
  (`saleGuards(…, ignoreHumanBefore)`); Sale nhắn thêm trong lúc AI soạn thì vẫn dừng. Phép thử SP 26.
* **Sale nhắn mà quá 5 phút chưa trả lời tin khách → AI trả lời** (Tuân: "nếu sale nhắn sau 5p mà chưa rep thì bot rep luôn nhé"): luật
  `ai_chatbot.sale_reply_wait_minutes` (5, sửa ở Cài đặt chung → "Chờ Sale trả lời (phút)"; 0 = không chờ). Trước: Sale nhắn trong
  `sale_quiet_minutes` (30) là AI im cả 30 phút. Nay `sale_active` chỉ khi Sale nhắn trong 30 phút VÀ tin khách mới chưa tới 5 phút; lượt
  đó không bỏ mà hẹn xét lại (`requeue` lý do `waiting_sale_reply`) đúng lúc tin khách đủ 5 phút — Sale trả lời trước thì lượt sau thấy
  đã có người đáp, AI không chen. Phép thử 5, SP 26, SP 27.
* **Ngôn ngữ hội thoại = đa số mấy tin gần đây** (khách Nurise viết Anh + vài câu Indonesia; tin "Orderr mmberapa PO.." có "PO" bị đoán
  Tagalog → AI trả lời tiếng Tagalog hai lần): `conversationLanguage` bầu theo tối đa 6 tin khách gần nhất (≥ 3 từ), Anh + Tagalog gộp
  một phe (Taglish), hoà thì tin mới hơn thắng; trước lấy theo MỘT tin. Thêm từ Indonesia hay gặp (`ID_WORDS`: sudah, yg, bagus, brp,
  mmberapa…).
* **Chỉ xin phần địa chỉ còn thiếu** (Tuân: "địa chỉ đã đủ để lên đơn chưa, sao AI vẫn hỏi lại nhỉ" — Nurise ghi "Sarjah Arripa / Villa
  nmbr .310" + SĐT + tên, AI vẫn liệt kê lại đủ Emirate / City · Area · Building · Landmark): luật SALES mới — đọc mọi tin khách, chỉ hỏi phần
  CÒN THIẾU, viết sai chính tả / viết tắt vẫn tính là đã ghi. Hồ sơ Birthstone (phần UAE): đủ lên đơn = Emirate + Area + Building / Villa
  (khớp `order_countries.AE.required`); Street, Landmark không bắt buộc. Theo yêu cầu Tuân ("vậy xin lại địa chỉ khách đi"), đã gửi tay
  cho Nurise một tin tiếng Anh xin địa chỉ đầy đủ (ghi outbox `#addr` để AI nhận là tin của mình).
* **Tab Khách hẹn — khách hẹn mua sau** (migration 0021; Tuân: "tháng sau mới mua, hỏi thông tin xong thì log lại link page, tên fb, thông
  tin đặt hàng, dữ liệu hiển thị 1 tab sau tab cài đặt chung để sau này lên lại đơn, sắp xếp thời gian sát nhất để lên đơn nhé, danh sách
  cho phép xoá, chỉ cần có sđt là log lại được rồi" · "xoá là bay màu luôn nhé cho nhẹ dữ liệu"). AI trả thêm `later_order` {name, address,
  items, wanted, date} ở MỌI lượt khách đang hẹn mua sau (đọc dễ dãi — `parseLaterOrder`, ô sai kiểu bỏ, không nhận SĐT); router lấy SĐT từ
  chữ khách (`customerPhone`, luật SĐT của nước nếu có) và ghi `ai_reservations` khi gửi thật (`reservationFor` · `store-reservations.ts`).
  Dòng mới chỉ ở lượt khách vừa gửi SĐT hoặc vừa chốt ngày hẹn — Sale xoá rồi khách nhắn "cảm ơn" thì không tự hiện lại; lượt khác bổ sung
  ô còn trống. Tab `ai-reservations` (`ai-reservations-tab.tsx`, route `/api/talpha/ai-chatbot/reservations` GET / DELETE — xoá hẳn, lọc theo
  nước): ngày lên đơn (quá hạn / hôm nay / còn N ngày), khách + link hội thoại Pancake, SĐT bấm để chép, tên nhận · địa chỉ · số lượng · sản
  phẩm, page + link Facebook. Vai có Nhật ký AI thấy luôn tab này. Phép thử SP 28 + lõi + phân quyền.
* **Chưa có SĐT cũng ghi Khách hẹn** (migration 0022; Tuân: "chưa có sđt cũng log lại luôn, có gắng xin được sđt càng tốt"): `phone` được
  trống; `ai_bot_conversation_state.reservation_logged_at` nhớ hội thoại đã ghi — lần đầu ghi ngay, Sale xoá rồi thì chỉ ghi lại khi khách gửi
  SĐT / chốt ngày mới. Lời nhắc: SĐT / WhatsApp quan trọng nhất — khách trả lời mà thiếu số thì hỏi lại MỘT lần, nói lý do (ngoại lệ duy nhất
  của luật "không hỏi lại câu khách chưa đáp"). Tab hiện "Chưa có SĐT". Đã nhắn tay xin SĐT 2 khách hẹn trên page Birthstone (Florencia —
  tháng sau; Melanie — mẫu August, giao sau Giáng sinh; outbox `#ask`) và ghi bù 2 dòng (ngày lên đơn 01/01/2027 · 26/12/2026).
* Hồ sơ Birthstone (Tuân: "bỏ cái and it's pawnable đi, nếu khách hỏi mới bảo là được"): câu mẫu "vàng thật" bỏ "and it's pawnable";
  thêm dòng "Cầm được (pawn, sanla, isangla…): CHỈ trả lời khi khách hỏi". Chạy thử: hỏi vàng thật (Anh / Tagalog) không còn nhắc cầm đồ;
  hỏi "Can I pawn it?" / "pwede ba isangla" vẫn trả lời được. Hồ sơ khác vốn cấm nói cầm đồ — không đổi.

## 21/12/2026 — dọn Cài đặt theo page + Camp → Sản phẩm, bỏ tab AI Learning

* User: "dọn dẹp lại cài đặt theo page và theo camp, tôi thấy rườm ra và khó dùng quá". Mỗi page còn ba tab:
  **Sản phẩm & camp** (`pages/page-products.tsx`: món mặc định + tin chào tự lưu ngay khi chọn — action `save_product` của
  `/api/talpha/ai-chatbot/pages`, `save_settings` không đụng `settings.product`; dưới là camp chạy trên page) · **Cài đặt**
  (`page-settings-form.tsx`: Chế độ, Câu chờ khi chuyển Sale, mọi thứ khác gập trong "Nâng cao"; thẻ Kết nối — `page-connection.tsx`,
  đổi tên từ `page-overview.tsx`) · **Chạy thử**. Bỏ tab Kiến thức, Ảnh, Hướng dẫn (page theo sản phẩm chỉ đọc hồ sơ sản phẩm; ảnh lấy
  từ hồ sơ). Số 7 ngày thành một dòng dưới tên page; Sao chép / Xoá vào nút ⋯.
* Tab **Camp → Sản phẩm bỏ** (user: "có cần nữa k" → "ok làm đi"): camp chọn món ở tab "Sản phẩm & camp" của page (`camp-list.tsx`) —
  camp ↔ page so theo tên page ở ô sau ô sản phẩm (`camp-match.ts → campOnPage / pageOfCamp`: khớp đủ thắng, khớp một phần phải duy
  nhất); camp nhắn tin cùng nước mà tên page trong camp không khớp page nào trên Pancake (không tính camp landing LDP / LADI) nằm ở dòng
  gập "Camp nhắn tin chưa nhận ra page" (`campUnmatched`, `?page_id=` trả `unmatched`). Chọn món tự lưu; nội dung riêng gập sau link.
* **Mọi vai dùng AI Chatbot** (Tuân: "cho tất cả mn dùng AI chatbot đi" — marketer / leader mất màn camp riêng): leader, marketer, sale có
  Tổng quan AI · Cài đặt theo page · Nhật ký AI (`talpha_rules.json → access.roles.*.tabs`; route lọc theo nước). Sửa page (món, cài
  đặt, bật tắt, token, nước) vẫn chỉ giám đốc; Cài đặt chung chỉ giám đốc (`DIRECTOR_ONLY_TABS`). Món của camp: ai thấy camp nào chọn
  được (marketer camp mang tên mình — `campVisible`). Marketer + sale từ nay đọc được tin khách trong Nhật ký AI của nước mình.
* Tab **AI Learning** bỏ: Nhật ký AI lọc Quyết định → "Chưa trả lời" (AI không trả lời hoặc chỉ trả lời một phần), mỗi lượt kèm câu
  chưa trả lời được (`ai_learning_occurrences` theo turn). Bỏ bộ lọc "Lý do". Ba nút ở chi tiết lượt chạy được thật: "Xét lại ngay"
  là việc `manual` — xét lại cả lượt đã chuyển Sale / bỏ qua (lượt cũ đổi khoá `#redo`), bỏ qua giờ làm việc, nhận tin tới 23 giờ.

## 30/11/2026 khuya — chọn nước tay cho page (migration 0015)

* Page "Almira Royal Jewels" hiện "Chưa gán nước": camp duy nhất của nó (`UAE/LOC/Jewelry - 08/Almira Royal Jewels/14-11`) đặt tên lệch
  quy ước nên luật tự gán (tên camp / đuôi tên page) không ra nước → AI không có sản phẩm POS, luật lên đơn, giờ địa phương theo nước;
  leader không thấy page. User: "trong cài đặt AI Chatbot / cài đặt theo page thêm option cho chọn nước".
* Cài đặt theo page → Tổng quan → ô **Nước** (ô chọn có tìm kiếm): "Tự gán theo tên camp quảng cáo" hoặc một mã shop (TW, SG, AE, JP,
  VN, AEL). Chỉ giám đốc đăng nhập đổi được (`POST /api/talpha/ai-chatbot/pages {action: "set_market"}`).
* Lưu ở `pancake_pages.market_override`; chọn tay ghi luôn `market`. Vòng kéo hộp thư (`pancake_inbox_sync.py → save_page`) ghi
  `market = COALESCE(market_override, nước tự gán)` → mọi nơi đọc `pancake_pages.market` (AI Chatbot, tab Tin nhắn, phạm vi leader)
  dùng nước chọn tay, không phải sửa từng nơi. Về "tự gán" → xếp ngay một lượt kéo hộp thư để gán lại theo luật.
* Test: `tests/test_pancake_inbox.py → TestPageMarketOverride` (Postgres thật, schema tạm) — lượt kéo sau không đè nước chọn tay.

## 30/11/2026 tối — tên riêng có dấu làm AI trả lời tiếng Việt; chuyển Sale âm thầm; Telegram hiện SĐT; trả lời nhanh ~10–15 giây

* Đo trên máy chủ: khách chat tiếng Anh gửi địa chỉ Nhật kèm tên "Hồ Sỹ Anh" → cả tin bị coi là tiếng Việt (dấu trong tên) → AI viết tiếng
  Việt; câu xin thông tin lại nhắc giá shop vừa báo ("¥8,999 / ¥15,999") bị coi là số bịa → chuyển Sale, khách nhận câu chờ tiếng Việt.
* Sửa: soi dấu / từ tiếng Việt trên phần KHÔNG phải tên riêng (`text.ts → withoutProperNames`: bỏ từ Viết Hoa Chữ Đầu, giữ từ VIẾT HOA
  TOÀN BỘ như "YES PO"); giá / số shop đã nói trong hội thoại là căn cứ hợp lệ cho câu AI viết khi lên đơn; câu có số lạ → viết lại MỘT lần
  "không nhắc giá" trước khi bỏ. Đo lại AI thật đúng hội thoại đó: 3/3 trả lời tiếng Anh, hỏi tiếp sản phẩm + số lượng, không chuyển Sale.
* User: "lúc gửi tele bỏ tin gửi khách đi, âm thầm gửi tele cho sale vào xử lý". `handoff_enabled` mặc định = false: chuyển Sale không gửi
  câu chờ cho khách, chỉ tag cần hỗ trợ + Telegram (page muốn gửi câu chờ thì bật riêng).
* User: "trong tele cũng show sđt thật". Telegram báo Sale: câu của khách VÀ mấy tin gần nhất (`historyLines(…, redact = false)`) hiện chữ
  thật; AI vẫn chỉ thấy bản đã che.
* User: "giảm time xuống ~10s, 1p chậm quá". `poll_interval_seconds` 30 → 5 (cho phép tối thiểu 3), `debounce_seconds` 20 → 5,
  `pos_grace_seconds` 45 → 5, `min_seconds_between_sends_page` 20 → 3 → AI trả lời khoảng 10–15 giây sau tin cuối của khách (gồm thời gian
  gọi AI). Đổi lại: khách gõ chậm nhiều tin sẽ bị trả lời sớm hơn; bot / POS của page trả lời chậm hơn 5 giây thì AI có thể trả lời trùng.

## 30/11/2026 — lỗi trên máy chủ: khách tiếng Anh "1 set" bị chuyển Sale, gửi SĐT thì AI bỏ qua; nhật ký chỉ hiện "[sđt]"

* Đo trên máy chủ (khách thật, page Luxeora JP): "1 set" → câu xin thông tin AI viết bị loại `language_mismatch` → chuyển Sale + câu chờ
  + AI tạm nghỉ ở hội thoại (`paused:escalated`) → khách gửi SĐT 3 phút sau thì AI bỏ qua. Gốc: lời nhắc bản 2d54e78 có ví dụ tiếng Việt
  ("Dạ vâng ạ") — đo local 7/8 lần AI mở đầu câu tiếng Anh bằng "Dạ vâng ạ". Sửa: bỏ ví dụ ("a brief acknowledgement in the customer's
  language"); đo lại 0/5 lần bị loại.
* User: "vẫn trao đổi bình thường, lấy ngôn ngữ từ những tin trước chứ". Sai ngôn ngữ KHÔNG còn là lý do chuyển Sale: câu trả lời thường
  viết lại MỘT lần (nhắc rõ ngôn ngữ khách đang dùng), vẫn lệch thì vẫn gửi (trace `language` ✗); câu của luồng lên đơn sau 2 lần viết vẫn
  lệch thì vẫn gửi. Tin quá ngắn (< 3 từ: "1 set", "ok", tên, SĐT) → ngôn ngữ theo tin TRƯỚC của khách (`text.ts → conversationLanguage`:
  tin gần nhất đủ dài để đoán; không có thì ngôn ngữ đã lưu của hội thoại). Câu bị loại ghi kèm đầu câu AI đã viết vào trace để xem lý do.
* User: "sao chỉ hiển thị [sđt] chứ không hiển thị số". Nhật ký AI + Telegram báo Sale (nội bộ) giờ giữ chữ THẬT của khách và câu đã gửi
  (kể cả SĐT trong bản đọc lại đơn). AI vẫn chỉ thấy bản đã che; AI Learning vẫn che.

## 29/11/2026 khuya — câu hỏi ngoài luồng: AI tự từ chối khéo

* User: khách hỏi "ê, bạn biết giải toán không" → AI gửi câu chờ "đợi em kiểm tra lại rồi báo bạn" + chuyển Sale — khách biết ngay là AI.
* Ý định mới `off_topic` (bộ phân loại: không liên quan shop / sản phẩm / đơn / giao hàng — toán, bài tập, code, thời sự, thời tiết, đố
  vui, nhờ làm việc khác). Lượt CHỈ toàn câu ngoài luồng → gửi câu từ chối khéo soạn sẵn theo ngôn ngữ khách (`off_topic_messages`, vd "Dạ
  câu này em không rành lắm ạ 😅 Em chỉ hỗ trợ được về sản phẩm và đơn hàng của shop thôi…"), không gọi AI viết câu, không chuyển Sale,
  không ghi AI Learning (`image-step.ts → runOffTopicReply`, lý do `off_topic`). Lẫn với câu hỏi thật → AI chỉ trả lời câu thật (luật 7
  của lời nhắc), câu ngoài luồng không tính là "chưa trả lời được". Xoá hết câu trong `off_topic_messages` = chuyển Sale như cũ.
* Đo AI thật ở Chạy thử: "giải toán", "thời tiết", "viết code python", "help me with my homework" đều nhận là ngoài luồng và được từ chối
  đúng ngôn ngữ; "set này có bảo hành không, mà 1+1 bằng mấy" → trả lời phần bảo hành, bỏ qua câu toán.

## 29/11/2026 khuya — quy tắc hội thoại (user chốt)

* User: câu lên đơn "Chào bạn, shop cảm ơn bạn đã đặt hàng ạ. Để shop hoàn tất thông tin giao hàng, bạn vui lòng cho shop biết thêm: tên
  người nhận, số điện thoại, tỉnh/thành phố, quận/huyện … số nhà – số lô (chome-banchi-go)" quá "kiểu AI" vì hội thoại đã trao đổi từ trước.
  Gốc: bước viết câu của luồng lên đơn KHÔNG được xem lịch sử hội thoại → luôn mở đầu như tin mới; nhãn địa chỉ Nhật liệt kê từng phần.
* Quy tắc user đưa (`generator.ts → CONVERSATION_RULES`, dùng cho câu trả lời thường VÀ mọi câu của luồng lên đơn): đọc cả lịch sử trước
  khi trả lời; không coi tin mới là hội thoại mới; không chào / cảm ơn / giới thiệu shop lại; nhớ thông tin khách đã đưa, không hỏi lại
  (trừ khi mâu thuẫn / chưa rõ); nói ngắn, tự nhiên như người bán thật; không lặp một mẫu câu.
* Luồng lên đơn: câu hỏi thông tin nhận `<history>` (12 dòng gần nhất, đã che SĐT); khách vừa nói sản phẩm / số lượng → xác nhận ngắn
  ("3 set, em ghi rồi ạ") rồi CHỈ hỏi phần thiếu, cùng một tin; địa chỉ còn trống hết → hỏi gộp "địa chỉ nhận hàng" (`address.full`),
  thiếu một phần mới hỏi đúng phần đó; không nhắc lại thứ khách vừa đưa; câu mở bản đọc lại không chào / cảm ơn lại. Câu cảm ơn SAU khi
  khách xác nhận giữ nguyên mẫu của user.

## 29/11/2026 tối — lỗi trên máy chủ: khách "2 set nhé" → AI báo "em lên đơn ngay" mà chưa hỏi thông tin, Sale không nhận Telegram

* Đo trên máy chủ (hội thoại thử của user, page Luxeora Gold Jewelry): page đã bật AI tự lên đơn nhưng AI KHÔNG vào bước hỏi thông tin
  mà chuyển Sale ngay (`order_no_catalog`), vì (1) sản phẩm POS trong kho đồng bộ bằng bản cũ — chưa có mã biến thể, lịch đồng bộ 6 giờ
  chưa tới lượt sau deploy; (2) sản phẩm đã chọn chưa đặt tên gọi, chưa khai giá combo. Khi chuyển Sale khách nhận câu chờ "em lên đơn cho
  bạn ngay" — nghe như đã lên đơn. Telegram báo Sale lỗi `fetch failed` một lần (mạng), không thử lại.
* User chốt cách xử lý: "nếu config chưa có tên + giá thì vẫn hỏi lại thông tin khách hàng và gửi thông tin về sale kèm NOTE: chưa có
  thông tin sản phẩm ở cài đặt nên chưa lên được đơn hàng. Sau khi chốt đơn với khách thì trả lời kiểu thảo mai 1 chút".
* **Lên đơn TAY** (`order-flow.ts` → `manual`, bước `handoff`): page chưa chọn sản phẩm / chưa đặt tên gọi / chưa đồng bộ sản phẩm POS, hoặc
  đơn chưa tính được giá (chưa có giá POS, số lượng chưa khai giá combo, giá combo sai, tiền lẻ) → AI KHÔNG chuyển Sale ngay nữa mà đi đủ
  luồng: hỏi tên / SĐT / địa chỉ, soát (tỉnh, mã bưu chính tự tra), đọc lại KHÔNG có giá (`manualSummary`: món khách muốn + tên + SĐT + địa
  chỉ), khách xác nhận → gửi khách câu chốt, Sale nhận Telegram `order_manual` gồm NOTE + món khách muốn + tên + SĐT + địa chỉ, gắn tag cần
  hỗ trợ, đơn nháp thành `handed_off` (khách đặt tiếp → Sale). Không tạo đơn POS. Món khách muốn khi chưa khớp được sản phẩm POS: AI tóm
  tắt theo chữ khách vào `draft.wanted` (có giá / số tiền thì bỏ; viết lại cùng số lượng không tính là "đơn đã đổi"). Hết hàng (khi bật
  soát tồn) vẫn chuyển Sale ngay. Trang cài đặt không còn chặn lưu khi thiếu tên gọi — báo vàng "AI vẫn hỏi thông tin, Sale lên đơn tay".
* **Câu chốt theo mẫu user**: câu SAU KHI khách xác nhận (đã lên đơn / gửi Sale lên đơn tay) gồm 3 ý — cảm ơn đã tin tưởng đặt hàng → thông
  tin đơn đã ghi nhận đầy đủ, shop sẽ nhắn rất sớm để xác nhận đơn + giao hàng → lời chúc theo BUỔI của khách, tính bằng giờ nước của
  khách (`order_countries[*].timezone` → `dayPart`: sáng 5–11h, chiều 11–18h, tối 18–22h, đêm 22–5h). Không khen sản phẩm.
  Kiến thức của page có ghi THỜI GIAN GIAO HÀNG (vd FAQ "DELIVERY TAKES 7–10 DAYS") thì câu chốt nhắc thêm một câu "thời gian giao hàng
  khoảng 7–10 ngày": `order-step.ts → deliveryKnowledge` tìm mục bằng `delivery_time_queries`, chỉ nhận mục có ghi số ngày / tuần; mọi
  chữ số trong câu chốt phải là số nằm trong khoảng thời gian đó (`durationDigits`) hoặc trong tên sản phẩm — AI viết số khác thì câu bị
  loại, dùng câu soạn sẵn (đơn vẫn lên). Kiến thức không ghi thì không nhắc.
  Câu XIN thông tin (sau "2 set nhé") chỉ lịch sự, gọn — không khen ngợi (user: "không cần thảo mai đâu, xin thông tin dạng lịch sự là được"); câu soạn sẵn `orders.created_messages` và câu chờ
  `handoff_messages_order` cũng viết lại (không hứa "em lên đơn ngay").
* Kèm: worker thấy sản phẩm POS thiếu mã biến thể → đồng bộ ngay (`hasUnsyncedShop`); Telegram lỗi mạng thử lại 2 lần (hết giờ chờ / bị
  từ chối thì không, tránh tin trùng); `order-flow.ts` / `order-rules.ts` tách `order-prompts.ts` / `order-phone.ts` (re-export, nơi khác
  import như cũ).
* Đo AI thật ở Chạy thử với đúng cấu hình máy chủ (sản phẩm chưa tên, chưa giá combo): "2 set nhé" → AI cảm ơn + hỏi thông tin → hỏi
  lại "Kuwabata / Kuwahata" → đọc lại không giá → "ok" → câu chốt ngọt + báo "gửi Sale lên đơn tay". Cấu hình đủ: vẫn ra bản đọc lại có
  giá combo 15.999 và tạo đơn (thử). Test: lõi 94 · router 116 · Postgres 22.

## 29/11/2026 — tab Hướng dẫn cho từng page + gọn mục "AI tự lên đơn"

* User: "thêm 1 tab hướng dẫn ở sau cùng, để hướng dẫn mỗi lần cấu hình cho page mới". Cài đặt theo page → tab cuối **Hướng dẫn**
  (`pages/page-guide.tsx`, chỉ đọc): 7 bước theo thứ tự nên làm — kết nối page, nạp kiến thức, ảnh, cài đặt riêng, AI tự lên đơn, chạy
  thử, bật AI (thử → một hội thoại thật → mọi khách). Mỗi bước tự soát XONG / CẦN LÀM / TUỲ CHỌN bằng dữ liệu thật của page (nước, token
  page, số mục kiến thức, ảnh sản phẩm, cài đặt riêng, sản phẩm lên đơn, bộ câu hỏi mẫu, công tắc + chế độ) và có nút mở thẳng tab cần làm.
* User: "chỉ cần phần tick là đủ mà nhỉ … lúc config page loạn quá". Mục AI tự lên đơn gọn lại: tick → chọn sản phẩm, mỗi sản phẩm một
  hàng (tên POS · tên gọi với khách · nút Giá combo); một dòng trạng thái "còn thiếu …" / "✓ Đủ để AI lên đơn" thay các đoạn giải thích;
  phí ship vào "Tuỳ chọn", giải thích vào "AI lên đơn hoạt động thế nào?" (gập sẵn).

## 29/11/2026 — mã bưu chính TỰ TRA từ địa chỉ (migration 0014)

* User: "có cần thiết mã bưu chính 7 số không, có địa chỉ thì tự tra chứ người mua nhiều khi không biết mã bưu chính". Nước khai
  `order_countries[*].postal_lookup` (hiện: JP) thì AI **không đòi khách mã bưu chính** nữa: máy khớp tỉnh / thành phố / khu khách đưa
  với dữ liệu chính thức của bưu điện rồi điền mã vào đơn (bản đọc lại hiện 〒 để khách thấy).
* Dữ liệu: file `KEN_ALL_ROME` của Japan Post (~124.840 dòng: mã · tỉnh / thành phố / khu bằng chữ Nhật + chữ Latin) nạp vào bảng
  `postal_codes` (migration 0014). Dashboard **tự tải** khi chưa có và làm mới mỗi 30 ngày (worker, kiểm mỗi giờ); nút "Nạp lại" ở Cài
  đặt chung. Tải + soát xong (≥ `min_rows` dòng) mới thay cả bộ trong MỘT transaction. Nguồn ở `ai_chatbot.postal_sources` — 11/2026
  Japan Post đã đổi đường dẫn tải sang `/service/search/zipcode/download/…` (đường cũ trả 404).
* Khớp (`postal.ts`, thuần — có test với dữ liệu mẫu, đã chạy thử với cả bộ thật): chữ Latin kiểu Nhật được chuẩn hoá ("Chuo" =
  "CHUUOU", "Gunma" = "GUMMA", bỏ shi / ku / gun / cho…), chữ Nhật so chuỗi con (thiếu 郡 vẫn khớp), khu nhiều từ ghép lại ("Nishi
  Shinjuku" = "NISHISHINJUKU", tên dài thắng). Kết quả:
  - khớp đúng một khu → điền mã, không hỏi gì;
  - gõ sai nhẹ ("Kuwabata" ≈ "KUWAHATA") → điền mã + hỏi MỘT lần "có phải Kuwahata (桑畑), 637-1556 không";
  - một từ không dùng hai lần: "Shinjuku-ku 1-2-3" (không nói khu) KHÔNG tự thành khu "Shinjuku" → hỏi, chưa điền mã;
  - cùng tên khu nhiều mã (chia theo số chome) → liệt kê cho khách chọn; không thấy khu → hỏi tên khu (町名), không bắt nhớ mã;
  - khách CÓ đưa mã → soát mã có thật không, có khớp tỉnh / thành phố không (lệch → hỏi cái nào đúng); chỉ đưa mã → điền tỉnh / thành
    phố / khu từ mã.
  Mỗi điều chỉ hỏi một lần (`draft.asked`); hỏi rồi vẫn không rõ → đơn VẪN lên, Telegram ghi "chưa có mã bưu chính — Sale tra giúp".
  Chưa nạp được dữ liệu → hỏi mã của khách như cũ. Mã máy tra được tra lại mỗi khi địa chỉ đổi (`draft.postalSource`).
* Đo bằng AI thật (Chạy thử, đúng hội thoại user chụp): "223 Kuwabata, Totsukawa, Nara" → AI không hỏi mã, hỏi "Kuwabata có phải là
  Kuwahata (吉野郡十津川村桑畑), mã 637-1556 không" → khách "đúng rồi" → bản đọc lại có 〒637-1556.

## 29/11/2026 — ảnh: hỏi ảnh thì gửi ảnh, tự học ảnh từ tin chào hàng, tối đa 10 ảnh (migration 0013)

* User: "tôi đã upload ảnh nhưng khi hỏi thì không trả lời được, tôi muốn hỏi ảnh thì gửi ảnh luôn". Gốc: ảnh sản phẩm CHƯA gắn mục
  kiến thức không bao giờ được đưa cho AI. Nay: ảnh sản phẩm chưa gắn mục = **ảnh chung của page**, gửi khi khách XIN XEM ẢNH (câu
  khách có cụm trong `image_request_keywords` — "ảnh" so chữ gốc nên không khớp "anh ơi"; "pic", "gui hinh" so không dấu nguyên từ;
  "写真" so chuỗi con). Khách xin ảnh mà AI quên đính kèm → code tự gửi. Khách xin ảnh mà kiến thức không có gì để trả lời bằng chữ →
  KHÔNG chuyển Sale nữa: gửi câu ngắn theo ngôn ngữ khách (`image_request_messages`) + ảnh (`image-step.ts`, vẫn đủ chốt đọc lại
  trước khi gửi / outbox / chế độ thử). Ảnh gắn mục vẫn như cũ (gửi khi câu trả lời dùng mục đó).
* User: "khi đầu tiên khách nhắn sẽ có tin nhắn chào hàng … lấy nội dung tin này đưa vào kiến thức, hình ảnh thì đưa vào hình ảnh".
  Phần chữ đã có từ 28/11 (`kb-chat.ts`: tin page gửi y hệt ở ≥ 3 hội thoại → mục kiến thức). Thêm phần ẢNH (`kb-chat-images.ts`): ảnh
  phía page gửi ở ≥ `chat_kb_min_conversations` hội thoại (`pancake_messages.attachments`) được tải về tab Ảnh làm ảnh sản phẩm chung,
  tối đa `chat_kb_max_images` (10) ảnh / page, chỉ từ máy chủ trong `chat_kb_image_hosts` (content.pancake.vn), ≤ 3 MB, soát định
  dạng. `ai_kb_images.source_ref` (migration 0013) nhớ ảnh đã học — ảnh người dùng XOÁ không bị thêm lại. Chạy chung lượt "Học từ tin
  nhắn" (nút ở tab Kiến thức + lịch 24 giờ). Đo local: page Luxeora JP học được 9 ảnh (8 ảnh trong tin chào hàng, gửi ở 28–29 hội thoại).
* Giới hạn ảnh mỗi lượt: mặc định 3 → **10** (`images.max_per_turn`, page sửa 1–10). Gửi 10 ảnh trong MỘT tin Pancake chưa được đo
  trên page thật — lần đầu bật gửi thật nên thử trên hội thoại thử.
* Sửa kèm (lộ ra khi thử "pic po"): câu trả lời tiếng Anh có "a" / "the" bị đoán là tiếng Việt không dấu ("ạ" / "thế") → bị loại
  `language_mismatch`. `answerLanguageOk` nay coi câu KHÔNG dấu do AI viết không thể là tiếng Việt (AI viết tiếng Việt luôn có dấu).

## 29/11/2026 — AI lên đơn: sửa theo bản soát độc lập LẦN HAI

Bản soát xác nhận 5 lỗi lần một đã sửa đúng, không còn đường tạo trùng đơn cho cùng đơn nháp / tạo đơn ở chế độ thử. Sửa thêm:
* **Trần số câu / giờ cắt đúng lượt khách "ok"** (`reply_limit` xét trước bước lên đơn) → đang có đơn nháp thì không cắt (đơn có trần
  riêng `orders.max_turns`).
* **Địa chỉ gửi POS** (`shipping_address.address`) trước chỉ có số nhà + toà nhà → nay là cả địa chỉ khách đã xác nhận, trừ mã bưu
  chính và phần đã gửi bằng mã (tỉnh / huyện / xã). POS dùng trường nào để in nhãn VẪN chưa đo trên đơn thật.
* **Bản đọc lại quá cũ**: `confirm.at` + `orders.confirm_valid_minutes` (180) — khách "ok" sau hạn (lượt trước bị bỏ vì ngoài giờ / tag
  Sale, Sale có thể đã tự lên đơn) → đọc lại đơn. CHƯA làm: hỏi POS xem đã có đơn cùng SĐT gần đây chưa (Sale lên đơn tay mà không nhắn).
* Page **phải chọn sản phẩm bán** (`orders.products`) mới lên đơn — không thì bản đọc lại chỉ có mã POS. Bảng giá combo: biến thể khác
  giá → `combo_invalid` → Sale. Tiền lẻ hơn đơn vị của nước (`order_countries[*].money_decimals`) → `amount_precision` → Sale.
* Khách đáp "đúng rồi" cho câu hỏi lại địa chỉ không còn rơi về trả lời thường; khách nói "sai rồi" không nói sai gì → hỏi cần sửa gì;
  câu hỏi kèm ở lượt "ok" / huỷ → báo Sale; câu "đã lên đơn" của AI hỏng → dùng câu soạn sẵn (`orders.created_messages`), đơn vẫn tạo;
  thứ tự món không làm đổi dấu đơn; nhiều món có giảm combo → khối đơn có dòng giảm.
* Đổi chế độ / tắt lên đơn giữa chừng: khách đã thấy bản đọc lại gửi thật mà page chuyển chế độ thử → chuyển Sale (không âm thầm ghi
  "thử"); tắt lên đơn giữa lượt → không tạo đơn POS.
* Khớp tên tỉnh POS bằng chuỗi con chỉ nhận khi ra đúng MỘT nơi. `createOrder` chỉ gọi POS của nước `active`.
* SĐT: dòng hội thoại đưa AI che cả dãy trông như SĐT không hợp lệ / SĐT nước khác / SĐT bị ngắt dòng; lỗi POS + bản ghi bù outbox
  được che trước khi vào nhật ký AI / Telegram.
* Đơn kẹt "đang tạo" mà không lượt nào quay lại: worker quét mỗi phút (quá 10 phút) → "không rõ" + báo Telegram vận hành. Đơn nháp quá
  hạn không còn bị ghi "Sale tiếp nhận". MemoryStore khớp lại hành vi Postgres (hạn tuổi, id không còn trong kho).
* `ADDRESS_HELP` / nhãn từng phần địa chỉ chuyển từ code sang `order_countries[*].address_help` / `labels` (talpha_rules.json).
* Test: lõi 91 · router 114 · học tin nhắn 21 · Postgres 22.

## 29/11/2026 — AI tự LÊN ĐƠN (migration 0012)

* User: "AI phải tự xin thông tin, làm xong 1 giao dịch luôn, check địa chỉ nếu chưa đúng thì hỏi lại". Page bật **AI tự lên đơn**
  (Cài đặt theo page → Cài đặt; mặc định TẮT — `ai_chatbot.orders.enabled`): khách chốt đơn → AI hỏi phần còn thiếu (sản phẩm / số
  lượng, tên, SĐT, địa chỉ từng phần) → soát theo nước → chỗ nghi sai hỏi lại "có phải … không" (tối đa 2 vòng) → đọc lại đơn (món, tổng
  COD, tên, SĐT, địa chỉ) → khách xác nhận ĐÚNG đơn đó → **tạo đơn POS** trạng thái "Mới" (user chọn; `orders.status`) + Telegram Sale +
  tag. Khách hỏi kèm ("ship mấy ngày?") thì trả lời ngắn từ kiến thức trong cùng câu; hỏi chuyện khác giữa chừng → trả lời như thường, đơn giữ.
* File: `order-rules.ts` (thuần: danh mục từ sản phẩm POS, SĐT, gộp, soát, tính tiền, dữ kiện, đơn gửi POS) · `order-flow.ts` (AI đọc
  thông tin + viết câu, soát câu) · `order-step.ts` (bước 8b của router) · `pos-orders.ts` (cổng POS thật) · `store-orders.ts` + bảng
  `ai_order_drafts` (migration 0012, PRIVATE_TABLES). Router: tách `preSend` / `pace` / `send` dùng chung cho câu trả lời và câu lên đơn.
* **An toàn đơn COD**: chỉ tạo khi khách xác nhận đúng đơn vừa đọc lại, không đổi gì từ lúc đó (đổi số lượng / địa chỉ → đọc lại); chỉ ở
  chế độ gửi thật, sau bước đọc lại hội thoại; tạo MỘT lần (confirming → creating giữ chỗ trong kho; POS hết giờ = "không rõ" → Sale kiểm
  tra, không tạo lại); đơn nháp chỉ lưu khi khách ĐÃ nhận câu của AI; Sale nhắn sau lần AI cập nhật đơn / mọi lần chuyển Sale → bỏ đơn
  nháp; quá `orders.max_turns` lượt → chuyển Sale; đơn nháp bỏ dở quá `orders.draft_hours` giờ → bỏ. Chế độ thử + Chạy thử: đi đủ bước,
  KHÔNG tạo đơn POS (ghi "simulated").
* **Sau bản soát độc lập (cùng ngày) — siết thêm 5 chỗ:**
  1. **Bản đọc lại do CODE dựng** (`orderSummary`: món × số lượng, ship, tổng COD, tên, SĐT, địa chỉ — đúng thứ sẽ gửi POS). AI chỉ viết câu
     mở / câu kết + dịch nhãn, có chữ số / link / lộ là AI thì bỏ (vẫn gửi khối đơn). Trước đó AI tự viết cả bản đọc lại — khách có thể
     xác nhận một câu không khớp đơn gửi POS.
  2. **"ok" phải gắn với đúng bản đọc lại đó**: đơn nháp lưu `confirm {messageId, text, live, hash}` sau khi gửi; khách xác nhận chỉ thành
     đơn khi tin page NGAY TRƯỚC lượt khách là bản ấy (`readbackStillLast`), bản ấy đã GỬI THẬT (soạn ở chế độ thử rồi chuyển gửi thật →
     đọc lại), và dấu của đơn (`orderHash`: món, giá POS, giảm, ship, tổng, tên, SĐT, địa chỉ) chưa đổi — giá POS / bảng giá / phí ship
     đổi giữa chừng cũng đọc lại.
  3. **Giá combo không qua AI nữa**: bỏ hẳn "AI dẫn giá khuyến mãi từ kiến thức". Page khai BẢNG GIÁ THEO SỐ LƯỢNG cho từng sản phẩm
     (`orders.products[].tiers`, vd 2 cái = 15999). Sản phẩm có bảng mà số lượng khách đặt không có trong bảng → `combo_unknown` → Sale
     (không tự suy "3 = combo 2 + 1"); giá combo > giá lẻ hoặc < `orders.min_combo_ratio` × giá lẻ → `combo_invalid` → Sale.
  4. **Mỗi hội thoại AI chỉ lên một đơn**: hội thoại vừa có đơn AI lên xong / "không rõ" / POS lỗi / Sale tiếp nhận trong
     `orders.reorder_block_hours` (24) giờ → khách nhắn đặt tiếp ("lấy thêm 1 set", gõ lại SĐT, "đặt lại giúp") → chuyển Sale
     (`order_followup`), không mở đơn thứ hai. Sale nhắn giữa chừng → cùng lượt đó cũng không mở đơn mới.
  5. **SĐT không lọt sang AI qua dấu xuống dòng**: che SĐT theo từng dòng (`maskPhones`), cụm dài trước.
  Thêm: đơn kẹt ở "creating" (tiến trình chết giữa lúc gọi POS) → hẹn chạy lại, quá 5 phút ghi "không rõ" + chuyển Sale; gửi POS `cod` =
  tổng khách đã xác nhận, POS trả thu hộ / tiền hàng khác → cảnh báo Telegram (`moneyWarnings`); POS trả 200 mà không đọc được nội dung =
  "không rõ"; báo "đơn đã lên" dùng khoá Telegram riêng (gửi câu cho khách lỗi sau đó → Sale vẫn nhận báo chuyển Sale); AI lỗi tạm thời
  khi đọc đơn → thử lại lượt; SĐT Nhật: số bàn 10 số / di động 11 số ("090…" 10 số = gõ thiếu); mã bưu chính 3 số (Đài) không nuốt SĐT.
* Lộ ra khi chạy lại bằng AI thật, đã sửa: (a) **soát ngôn ngữ loại nhầm** — câu tiếng Anh hỏi lại địa chỉ có chen chữ Nhật ("is it
  新宿区?") bị coi là sai ngôn ngữ → chuyển Sale oan; nay `answerLanguageOk` (text.ts) bỏ cụm chữ không-Latin trước khi đoán khi ngôn ngữ
  cần viết là chữ Latin (dùng cho cả câu trả lời thường ở `generator.ts`); (b) **AI hứa "để em kiểm tra" mà không ai được báo** — khách
  hỏi kèm lúc đang đặt hàng mà kiến thức không có: AI vẫn lên đơn tiếp, Sale nhận Telegram `order_side_question` + câu hỏi vào AI Learning
  (cờ `side_answered` do AI tự báo; thiếu cờ = chưa trả lời); bước đọc lại đơn cũng nhận câu hỏi kèm (trả lời ở câu mở, không chữ số);
  (c) lời nhắc đọc đơn: không được bỏ phần nào của địa chỉ khách gõ ("Yoshino District").
* **Tiền**: giá = giá biến thể POS (còn tươi theo `price_max_age_hours`) × số lượng; giá combo = bảng giá theo số lượng của page (giảm
  giá = chênh lệch); phí ship `orders.shipping_fee` (page sửa). Gửi POS theo đơn vị lưu của shop (`posMoneyDivisor`). Câu AI viết (hỏi
  thông tin, báo đã lên đơn): con số chỉ từ dữ kiện đơn.
* **SĐT không đi qua AI**: code tự lấy từ chữ khách (`phoneFromTexts` — không ghép nhầm mã bưu chính / số nhà), chuẩn theo nước (+81 90… →
  090…), AI chỉ thấy "[sđt]" / chỗ giữ `{PHONE}`; Nhật ký AI che SĐT. Luật từng nước ở `ai_chatbot.order_countries` (JP, TW, SG, AE, AEL, VN):
  dạng SĐT, mã bưu chính, phần địa chỉ bắt buộc. Tên tỉnh soát bằng danh mục địa lý chính thức của POS (`GET /geo/provinces?country_code` —
  có cả Nhật; "Tokio" → Tokyo), không có thì hỏi lại; địa chỉ khách gõ được chép NGUYÊN VĂN (không dịch / phiên âm).
* **Sản phẩm của page** (cài đặt page `orders.products`): chọn sản phẩm POS page bán + TÊN GỌI VỚI KHÁCH — đo thật: tên trên POS chỉ là mã
  ("093", biến thể "1"). `orders.check_stock` mặc định tắt — đo thật: tồn kho POS âm (shop không theo dõi kho).
* Đơn POS gắn `page_id`, `conversation_id`, `ad_id` / `post_id` của hội thoại (Pancake `ad_ids`, `post_id`) để gán marketer như đơn Sale tạo;
  shop một kho → gắn kho đó, nhiều kho (UAE) → để Sale chọn (cảnh báo trong Telegram).
* Nhận ra lượt đặt hàng dù bộ phân loại không nhất quán: ý định chính "order" / câu hỏi "order" / `needs_human` (không phải khiếu nại) /
  khách vừa gõ SĐT hợp lệ. Một ngôn ngữ suốt đơn (`stickyLanguage`); AI viết sai ngôn ngữ → viết lại một lần. Sửa lỗi cũ: chỗ che "[sđt]" làm
  câu bị đoán là tiếng Việt.
* Đo bằng AI thật ở Chạy thử (local, page Luxeora JP): 2 kịch bản 3–4 lượt (địa chỉ có sẵn; SĐT sai + thiếu mã bưu chính + gõ sai tên tỉnh)
  đi tới "khách xác nhận" đúng, ~$0.004 / đơn. **CHƯA đo tạo đơn trên POS thật** (không tạo đơn thật khi kiểm thử) — `pos-orders.ts` dựng
  theo OpenAPI chính thức + khuôn đơn thật; lần đầu bật: thử trên MỘT hội thoại thử rồi xem đơn trong POS.
* Test: lõi 80 (+22 luật lên đơn) · router 99 (+27 lên đơn) · Postgres 22 (+ đơn nháp: một đơn / hội thoại, giữ chỗ một lần song song,
  bản đọc lại lưu nguyên, đơn vừa xong chặn đơn thứ hai).

## 29/11/2026 — câu chờ tự nhiên khi chuyển Sale, không lộ là AI

* User: câu "em chưa có thông tin chính xác, nên **nhân viên sẽ** kiểm tra giúp bạn…" làm khách biết đang chat với bot. Gốc: luật 5
  của prompt sinh câu trả lời bảo model "say a staff member will help". Sửa: AI nói như CHÍNH người của shop — cấm nhắc nhân viên /
  đồng nghiệp / chuyển người / AI / bot; không trả lời được thì "để em kiểm tra rồi báo ngay".
* **Câu chờ khi chuyển Sale** bật mặc định (`ai_chatbot.handoff_enabled`), câu mặc định theo NGÔN NGỮ KHÁCH (`handoff_messages`: vi, en,
  zh, ja, ko, th, id, ms, tl, ar — viết kiểu "đợi em kiểm tra rồi báo ngay"); page đặt câu riêng / tắt ở Cài đặt theo page → Cài đặt.
  Chọn câu: riêng của page → ngôn ngữ khách (đã phân loại / đoán từ câu khách) → ngôn ngữ chính của page → tiếng Anh
  (`page-settings.ts → handoffText`). Cùng lúc: Telegram cho Sale + tag cần hỗ trợ + AI im `escalation_pause_minutes` ở hội thoại đó → Sale
  vào trả lời như cùng một người. Thêm lý do "khách gửi ảnh / sticker" (`non_text`) vào nhóm gửi câu chờ.
* **Chặn câu trả lời lộ là AI**: `ai_chatbot.reveal_phrases` (không dấu, nguyên từ với chữ Latin — "nhan vien se", "tro ly ao", "I am an AI",
  "staff member", "客服人員會", "スタッフが"…) → `checkAnswer` trả `reveals_ai:…` → không gửi, chuyển Sale + gửi câu chờ. "nhân viên giao
  hàng sẽ gọi" không bị chặn nhầm.
* Khách CHỐT ĐƠN ("2 set" — ý định order, AI không tự chốt đơn) → câu chờ riêng `handoff_messages_order` ("đợi em lên đơn"), tự nhiên
  hơn "đợi em kiểm tra". **Chạy thử** hiện câu chờ khách sẽ nhận khi chuyển Sale (`sandbox-run.ts → handoff_preview`) và thêm nó vào hội
  thoại thử — trước đó trông như AI im luôn.
* Test: lõi 58 · router 72 (+5: câu chờ theo ngôn ngữ, câu chờ chốt đơn, tắt câu chờ, chặn câu lộ AI, lời nhắc mới).

## 29/11/2026 — "Cài đặt theo page" (migration 0011)

* **Chọn page mới quản lý** (user: "nhiều page rác"): chỉ page ĐÃ CHỌN mới hiện + mới được AI quét / trả lời (`ai_bot_pages.selected`,
  `page-policy.ts → not_selected`). Page mới chọn để TẮT; "Xoá khỏi danh sách" = bỏ chọn (kiến thức, ảnh, nhật ký giữ nguyên). Bỏ
  `pages_auto` + điều kiện "phải gán nước" (page dùng kiến thức chung + riêng; có nước thì thêm theo nước). Worker chỉ quét page đã
  chọn → ít lượt gọi Pancake hơn. Migration: page AI đã xử lý tin 14 ngày / bật tay → chọn + giữ bật; page có kiến thức riêng → chọn, tắt.
* Tab **Kiến thức → "Cài đặt theo page"** (`components/talpha/tabs/ai-chatbot/ai-knowledge-tab.tsx` + `pages/*`): danh sách page (tìm
  không dấu, công tắc nhanh, Thêm page + "Tải lại từ Pancake") · Tổng quan (token xem / chép / dán tay, lượt AI 7 ngày) · Cài đặt ·
  Kiến thức (lọc theo loại; trả lời nhanh + học từ tin nhắn của page; mục dùng chung) · Ảnh · Chạy thử (+ bộ câu hỏi mẫu). Route
  `/api/talpha/ai-chatbot/pages` (GET danh sách / `?candidates=1` / `?settings=`; POST select · remove · set_mode · reload ·
  reveal_token · save_token · save_settings · copy_from). "Cài đặt AI" đổi tên **Cài đặt chung** (bỏ bảng page + sổ luật POS).
* **Cài đặt riêng từng page** (`ai_bot_pages.settings`, `lib/ai-chatbot/page-settings.ts` — `applyPageSettings` phủ lên chung, router áp
  cả lần đọc lại trước khi gửi): chế độ thử / gửi thật + hội thoại thử, mô tả shop, **giọng** (xưng hô, ngôn ngữ chính — dùng cho câu
  ngắn khó đoán, lời chào lượt đầu, câu kết — hotline trong câu kết được coi là căn cứ, emoji), **giờ AI làm việc** (giờ VN, qua đêm
  được; ngoài giờ → `outside_hours`), **câu báo khách khi chuyển Sale** (chỉ gửi thật, outbox riêng `<lượt>#handoff`, lý do kỹ thuật
  không gửi), tag, **chủ đề không trả lời** (so không dấu, nguyên từ với chữ Latin → `forbidden_topic`, không gọi AI, không vào
  Learning), **luật gửi ảnh**. Giá trị gốc ở `talpha_rules.json → ai_chatbot` (voice / active_hours / handoff_message / forbidden_topics /
  images). Công tắc tổng, model, trần chi phí chỉ ở chung.
* **Ảnh** (`ai_kb_images`, bytea ≤ 3 MB, JPG / PNG / WEBP / GIF soát byte đầu, trùng nội dung chặn): ảnh sản phẩm GẮN mục kiến thức → AI
  được chọn khi trả lời bằng mục đó (`router.ts → offerImages / pickImages`: chỉ ảnh đã đưa, ảnh sản phẩm phải thuộc mục câu trả lời
  DÙNG, tối đa N); ảnh phản hồi của khách theo luật page (never / when_doubt / always). Gửi: `pancake-client.sendImages` — tải từng ảnh
  lên `POST public_api/v1/pages/{id}/upload_contents` (OFFICIAL, multipart) rồi MỘT tin `{action: "reply_inbox", content_ids}` (không
  kèm message — API cấm), outbox `<lượt>#img`, lỗi ảnh không làm hỏng lượt. Tin chỉ-ảnh của chính module (id Pancake có thể khác) nhận
  là `ai_self` — không tự đánh dấu "bot khác". Shadow ghi ảnh định gửi (`ai_bot_runs.image_ids`, Nhật ký AI hiện ảnh). Route `/images`.
* **Kiến thức**: thêm loại **Hướng dẫn sử dụng** (`guide`), cho **nhập tay Sản phẩm** (giá chính thức vẫn từ POS — mục POS không sửa
  được nội dung). `listKb` lọc `page_id` (riêng) / `inherit_page` (dùng chung).
* **Sao chép từ page khác** (`admin-store.copyPage`): cài đặt + kiến thức riêng (đổi khoá `pancake_qr:` / `pancake_chat:` sang page mới)
  + ảnh (gắn lại đúng mục vừa chép) + câu hỏi mẫu; bấm lại không nhân đôi.
* **Bộ câu hỏi mẫu** (`ai_test_cases`, route `/tests`): chạy NỀN cả bộ (≤ 30 câu, mỗi câu như Chạy thử — `lib/ai-chatbot/sandbox-run.ts`),
  lưu kết quả, đánh dấu câu trả lời khác lần trước. Chạy thử dùng cài đặt + ảnh riêng của page, luôn không gửi, bỏ qua giờ làm việc;
  câu AI trả lời lượt trước là `ai_self` (thử hỏi nối được).
* **Bỏ sổ luật POS** (user: "chỉ cần có dữ liệu là được"): migration tắt mọi luật (2 luật mặc định chặn tin ĐẦU + câu hỏi GIÁ), trang
  không còn mục này. Còn lớp chống trùng: chờ `pos_grace_seconds` rồi đọc lại hội thoại.
* Review độc lập (agent code-reviewer) → đã sửa: **câu báo chuyển Sale soát lại y như trước khi gửi câu trả lời** (đọc lại cài đặt +
  page + chế độ gửi thật, lượt chưa có tin gửi, đọc lại hội thoại TƯƠI — khách nhắn thêm / Sale vừa trả lời / bị gán thì không báo);
  sao chép page KHÔNG chép chế độ gửi thật / hội thoại thử; trạng thái page tính theo chế độ RIÊNG của page (page gửi thật chưa có token
  page → nghỉ); "when_doubt" chặn bằng code (cụm nghi ngờ `talpha_rules.json → ai_chatbot.feedback_doubt_keywords`), không chỉ prompt;
  tin chỉ-ảnh chỉ nhận là của mình khi sát giờ module gửi ảnh (±5 phút — `RouterStore.ownImageSendTimes`), xa hơn vẫn là bot khác;
  ảnh mất mục gắn khi sao chép thì bỏ (không thành ảnh chung); `GET ?settings=` soát quyền xem page; ghi ảnh / câu hỏi mẫu chỉ người
  đăng nhập (chặn cả chế độ công khai); chạy bộ câu hỏi mẫu giữ chỗ ngay (bấm đúp không chạy 2 lượt), 3 lượt / 30 phút / người, tự
  dừng khi chi phí AI hôm nay chạm 50 % trần ngày; giờ làm việc bật mà không chọn ngày = tắt, bắt đầu = kết thúc → báo lỗi; mã ngôn
  ngữ "fil" / "zh-TW" lấy phần trước "-". Tách `router-support.ts` (router.ts 621 → 398 dòng) + `admin-pages.ts` (admin-store 682 → 407).
* Mọi ô chọn ở Cài đặt theo page + Cài đặt chung đổi sang ô gõ-để-tìm (`components/ui/searchable-select.tsx`) — quy ước mới ở CLAUDE.md.
* Test: lõi 56 · router 67 (+17: giờ làm việc, chủ đề cấm + câu báo — soát lại trước khi gửi, chế độ riêng, giọng, ảnh 7 tình huống) ·
  bộ chuyển đổi 21 (+ gửi ảnh) · Postgres 21 (chọn page, cài đặt riêng, ảnh, sao chép page).

## 29/11/2026 — nút "Tải lại page" ở Cài đặt AI

* Thay nút "Đọc token ngay". Một lượt gọi Pancake cho mỗi tài khoản (`readAccountPages`: GET /pages?fields=activated{id,name,
  platform,settings{page_access_token}} — đo thật: trả đủ tên + nền tảng + token) → page tài khoản đang nối mà `pancake_pages` chưa có
  thì THÊM ngay (chỉ dòng mới, `ON CONFLICT DO NOTHING` — bản Python vẫn là chủ bảng) + đọc token page. Có page mới → xếp một lượt kéo
  hộp thư (`requestInboxSync`) để gán nước + kéo tin (máy chủ ≤ 1 phút; Docker local cần service `scheduler`).
* Page mới chưa có nước thì ở chế độ Tự động là "Chưa gán nước" — luật gán nước theo tên camp 120 ngày (`fb_ads_all`) nằm ở bản
  Python, lượt kéo hộp thư gán. Worker 30 phút vẫn chỉ đọc token, không thêm page.
* Hai tài khoản cùng thấy một page: tài khoản ĐẦU có token thắng (trước đây hai token khác nhau thì lưu đè qua lại mỗi lượt).

## 29/11/2026 — xem token page ở Cài đặt AI

* Bảng Page → cột Token page: bản che (`••••xxxx`, GET trả `page_token_masked`) + nút con mắt xem token thật + nút chép.
  Token thật chỉ ra khi bấm (`POST settings {action: "reveal_page_token", page_id}`), đúng một page mỗi lần, máy chủ ghi log
  `[ai-chatbot] <người> xem token page <id>`. Cùng luật nút con mắt ở Khoá kết nối: chỉ giám đốc ĐĂNG NHẬP — chìa nội bộ /
  chế độ công khai bị chặn (403, `SECRET_ACTIONS`). Token chỉ nằm trong bộ nhớ trang, tải lại là che.

## 28/11/2026 — trả lời nhanh Pancake: mỗi page một nút + trạng thái

* Sỹ Anh báo nút tải "đang lỗi". Đo: khung tải mở ở CUỐI trang (dưới bảng + khung chạy thử) → bấm nút như không có gì; đoán page
  theo "tên page nằm trong tên file" gán nhầm file "HerbaLife Natural Care - KSA" vào page HerbaLife Đài; ~20/54 file trong
  Downloads là page không có trong dashboard (Kuwait, Bahrain, Saudi…) → không chọn được page.
* Bảng "Trả lời nhanh Pancake theo page" ở ĐẦU tab Kiến thức: mỗi page một hàng, nút Tải file / Tải lại riêng, trạng thái (số câu
  đang dùng / đã tắt, lần tải, người tải, từ khoá AI xong chưa, trạng thái AI của page). `GET /api/talpha/ai-chatbot/knowledge/import`.
* Đoán page chỉ khi tên file TRÙNG HẲN tên page (`guessPageFromFileName`); tải file của page khác vào một hàng → chặn ở trình duyệt
  và máy chủ (`fileBelongsToOtherPage`, 409; cố ý thì `force=1`).

## 28/11/2026 — trả lời đúng ngôn ngữ với câu rất ngắn

Chạy thử trên page Luxeora Gold Jewelry: "cod ba?" (Taglish) được AI phân loại đoán "vi" → câu trả lời tiếng Việt cho khách
Philippines. Sửa (`text.ts → dominantLanguage, resolveTurnLanguage`, router bước 8, prompt phân loại):
* Ngôn ngữ quen của page = ngôn ngữ chủ đạo của kiến thức RIÊNG page (trả lời nhanh, mục tự học); báo cho AI phân loại: câu ngắn /
  khó đoán thì theo lịch sử hội thoại, không có thì theo ngôn ngữ page.
* Chốt sau phân loại: AI nói "vi" ở page không nói tiếng Việt mà bộ đoán theo từ không ra "vi" và câu không có chữ chỉ tiếng Việt
  có → theo bộ đoán / ngôn ngữ page (ghi bước "language" vào trace). Chữ Nhật / Hàn / Trung… theo chữ viết.
* Soát câu trả lời: tiếng Anh ↔ Tagalog coi là cùng ngôn ngữ (Taglish) — không chặn oan rồi chuyển Sale.

## 28/11/2026 — tải "Trả lời nhanh" Pancake làm kiến thức

* Nút "Tải trả lời nhanh Pancake" ở tab Kiến thức → `POST /api/talpha/ai-chatbot/knowledge/import` (multipart: file .xlsx Pancake
  xuất ở Cài đặt page → Trả lời nhanh, page_id; tự đoán page theo tên file). Khuôn file đo trên file thật: sheet `quick_replies`
  = quickReplyIndex | topic | shortcut | message | photos | folders | files, một câu nhiều dòng cùng quickReplyIndex.
* `lib/ai-chatbot/kb-quick-replies.ts` (thuần, test trong `tests/ai-chatbot-kb-chat.test.cjs`): mỗi câu → MỘT mục kiến thức
  phạm vi page, GIỮ NGUYÊN CHỮ (không cho AI viết lại); bỏ mẫu điền thông tin / xác nhận đơn (`___`, ≥ 3 ô "Tên:" trống).
  `source = 'admin'` + `source_ref = 'pancake_qr:<page>:<hash phím tắt>'` (không migration).
* `kb-quick-replies-import.ts`: file là nguồn đúng của page — tải lại thì cập nhật theo file, bật lại mục đang tắt; câu không
  còn trong file → tắt; mục người đã xoá giữ xoá. Sau khi tải, CHẠY NỀN một lượt AI viết từ khoá tìm kiếm cho từng câu
  (phím tắt Pancake là tiếng Việt, khách hỏi tiếng Anh / Taglish) — từ khoá chỉ để tìm, chữ gửi khách vẫn là chữ gốc.
  Đo trên file thật (page Luxeora Gold Jewelry): 25 câu → 22 mục, bỏ 3 mẫu điền thông tin.

## 28/11/2026 — học kiến thức từ tin nhắn Pancake

Đo trên máy chủ 28/11: 66 sản phẩm POS trong Kiến thức nhưng tên là mã nội bộ ("040", "TW-LO-01"), 0 mô tả, tồn kho 0 ở
TW / SG / JP / VN → AI không có gì để trả lời. Pancake KHÔNG có API chính thức đọc sản phẩm / mẫu trả lời nhanh / Botcake.

* `lib/ai-chatbot/kb-chat.ts` (thuần, test `tests/ai-chatbot-kb-chat.test.cjs`): lấy tin PHÍA PAGE trong `pancake_messages`
  mà page gửi y hệt / gần y hệt ở ≥ `chat_kb_min_conversations` hội thoại trong `chat_kb_days` ngày (= mẫu trả lời nhanh,
  kịch bản, flow bot); bỏ tin có SĐT / email; AI rút mục product / policy / faq / page_info; mục có số / link không nằm
  trong mẫu bị loại.
* `lib/ai-chatbot/kb-chat-sync.ts`: mỗi page một lượt AI (model trả lời, purpose `kb_extract`, tính trần chi phí); mẫu không
  đổi → không gọi AI; ghi `ai_kb_entries` phạm vi PAGE, `source = 'admin'` + `source_ref = 'pancake_chat:<page>:<loại>:<hash>'`
  (KHÔNG cần migration — trang lọc / gắn nhãn theo source_ref). Mục người đã sửa / tắt / xoá không bị đè.
* Lịch: worker chạy 10 phút sau khởi động rồi mỗi `chat_kb_hours` giờ khi AI bật. Nút "Học từ tin nhắn Pancake" ở tab
  Kiến thức (chạy NỀN — trang tự hỏi lại tới khi xong). Cài đặt mới `chat_kb_hours` / `_days` / `_min_conversations` /
  `chat_kb_auto_enable` (false = mục học được để tắt, nhãn "Chờ duyệt").

## 28/11/2026 — Nhật ký AI hết 404

* `.gitignore` dòng `logs/` khớp luôn thư mục route `api/talpha/ai-chatbot/logs/` → route chưa từng được commit (tab Nhật ký AI
  trả 404 trên máy chủ). Viết lại route + thêm ngoại lệ trong `.gitignore`.

## 28/11/2026 — khoá AI chuyển về Quản trị

* Khoá DeepSeek / OpenAI / Gemini riêng + Bot Token Telegram nhập ở **Quản trị → Khoá kết nối → tab AI Chatbot**
  (`lib/talpha/credentials.ts`, loại `ai_chatbot`, gọi thử bằng liệt kê model / `getMe`). Sỹ Anh không muốn khoá lộ ngoài
  trang Quản trị. Tên khoá trong `api_credentials` giữ nguyên → khoá đã lưu vẫn chạy.
* Cài đặt AI: bỏ khung "Khoá" (ô nhập + khoá đã che); chỉ còn dòng có / chưa + link. API `settings` trả `keys` dạng
  true / false; `save_key` / `delete_key` trả 410.
* `TELEGRAM_TOKEN_VAR` chuyển sang `telegram.ts` (file thuần) để `credentials.ts` import không vòng lặp; `runtime.ts` xuất lại.

## 25–26/11/2026 — bản đầu (commit + deploy 26/11, AI tắt + shadow trên máy chủ)

### Thêm
* Module `dashboard-ui/src/lib/ai-chatbot/` (22 file): router quyết định, provider DeepSeek / OpenAI / Gemini, classifier
  (+ dự phòng không cần AI), RAG (không dấu, viết tắt, sai chính tả, từ đồng nghĩa, truy vấn viết lại theo từng câu hỏi),
  sinh câu trả lời có soát căn cứ, chấm độ tin cậy, Pancake client (Public API chính thức + token page), Telegram,
  AI Learning, đồng bộ sản phẩm POS, kho Postgres (hàng đợi, khoá thuê, outbox), worker trong tiến trình.
* Migration `0009_ai_chatbot.sql` — 16 bảng `ai_*`, 2 luật POS mặc định.
* Route: `/api/talpha/ai-chatbot/{stats,logs,knowledge,learning,settings,sandbox,conversation,worker}`, `/api/webhooks/pancake`.
* Giao diện: nhóm menu 🧠 AI Chatbot — Tổng quan AI, Kiến thức (+ Chạy thử), AI Learning, Nhật ký AI, Cài đặt AI.
* Luật `config/talpha_rules.json → ai_chatbot` (mặc định tắt + shadow, bảng giá tham khảo, từ đồng nghĩa).
* Test: `tests/ai-chatbot-{core,router,adapters,pg}.test.cjs` + script `npm run test:ai-pg`.
* Tài liệu `docs/ai-chatbot/`.

### Sửa file cũ (nhỏ, có chú thích)
* `src/proxy.ts`: thả `/api/webhooks/*` (route tự xác thực bằng chìa + IP).
* `src/lib/talpha/access-rules.ts`: 5 tab mới (Cài đặt AI chỉ giám đốc), luật API cho route AI.
* `src/instrumentation.ts`: khởi động worker (lỗi không chặn dashboard).
* `components/talpha/nav-config.ts`, `dashboard-shell.tsx`: nhóm menu + 5 tab.
* `sync/core/pg_view.py`: bảng `ai_*` vào `PRIVATE_TABLES`.
* `dashboard-ui/package.json`: thêm test AI vào `npm test`, thêm `test:ai-pg`.
* `CLAUDE.md`, `DASHBOARD_MAP.md`: mục AI Chatbot.

### Lỗi tìm ra và đã sửa trong lúc làm
* Phân loại dự phòng không mở viết tắt ("ntn") và không nhận lời chào "Chào shop ạ".
* Truy vấn tìm kiếm cấp lượt bị áp cho mọi câu hỏi → câu "có ship không?" mượn truy vấn sản phẩm mà "khớp" kiến thức không
  trả lời nó → nay mỗi câu hỏi có truy vấn riêng.
* Giá cũ ẩn luôn tên biến thể (50ml) → nay chỉ ẩn giá + tồn kho.
* Gemini đời mới "suy nghĩ" ăn vào hạn token → JSON bị cắt; token suy nghĩ không được tính tiền → chừa chỗ + cộng tiền.
* Mã worker khác nhau giữa các bundle Next → giữ trên `globalThis`.
* Ảnh ở tin đầu tiên bị chuyển Sale trước khi xét luật POS "tin đầu".
* Payload webhook dài bị cắt giữa chuỗi JSON (JSON hỏng) → lưu `{truncated, head}`.

### Sửa sau review bảo mật độc lập (26/11/2026 — FINAL-AUDIT.md)
* Không đọc được tag / người phụ trách → không gửi (trước: coi như không có tag); tìm hội thoại có lật trang.
* Chìa nội bộ không bật được AI / đọc chìa webhook; URL webhook trả bản che.
* Soát căn cứ: chữ khách không là căn cứ (trừ số lượng nhỏ); link so nguyên origin + đường dẫn.
* Đọc lại cài đặt từ kho trước khi gửi; khoá theo job + gia hạn thuê + UPDATE kèm người giữ; không ghi đè lệnh tạm dừng của
  Sale; lọc ngày theo giờ VN; che SĐT ở mọi đường ra AI; outbox kẹt → chuyển Sale; job hỏng → lượt `error` trong nhật ký.
* Quét lật trang; job chờ thử lại không bị kéo sớm; chi phí lượt lỗi được ghi; giới hạn chạy thử; webhook log không lưu nội
  dung; quyền API theo đúng tab; chặn regex dễ treo.

### Page tự động — bớt cấu hình (26/11/2026, user: "page die / tạo mới liên tục, cấu hình nhiều quá")
* Migration `0010_ai_chatbot_auto_pages.sql`: chế độ page auto / on / off + sức khoẻ page + dấu bot khác.
* `page-policy.ts`: một luật quyết định page có chạy không + vì sao (đã gán nước, đọc được tin, gói cước, quyền, bot khác, lỗi).
* Token page tự đọc mỗi 30 phút (token đang dùng, không sinh mới), token hỏng thì đọc lại ngay.
* Page lỗi (die / hết gói / mất quyền) tự nghỉ `page_error_backoff_minutes` rồi tự thử lại; báo Telegram 1 lần / ngày.
* Nhận ra **bot khác** gửi qua Public API (vd bot AI Sale cũ) → hội thoại + page tự né (`other_bot_quiet_hours`); tag `AI SALE`
  thêm vào tag tắt AI.
* Tag "Bot AI" thành tuỳ chọn (page chưa tạo tag → bỏ qua, không lỗi).
* Shop POS mới tự đồng bộ sản phẩm ngay; quét 4 page song song.
* Cài đặt AI: mục "Việc cần làm", công tắc "Tự bật AI cho mọi page", bảng page có trạng thái + chế độ; thông số kỹ thuật gom
  vào "Nâng cao".
