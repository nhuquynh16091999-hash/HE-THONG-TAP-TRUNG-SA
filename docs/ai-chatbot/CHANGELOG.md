# AI Chatbot — Nhật ký thay đổi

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
