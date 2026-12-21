# AI Chatbot — Nhật ký thay đổi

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
