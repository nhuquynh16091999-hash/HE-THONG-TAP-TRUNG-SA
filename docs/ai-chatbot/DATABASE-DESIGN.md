# AI Chatbot — Thiết kế CSDL (migration `db/migrations/0009_ai_chatbot.sql`)

Nguyên tắc: **chỉ thêm bảng mới** (tiền tố `ai_`), không sửa / xoá cột bảng cũ. Đọc (không ghi) bảng cũ: `pancake_pages`
(tên page, nước, biến khoá token tài khoản), `inbox_assignments` (Sale đã được gán trên dashboard), `api_credentials`
(khoá mã hoá — ghi qua `saveCredential()` sẵn có). Mọi bảng `ai_*` nằm trong `PRIVATE_TABLES` (`sync/core/pg_view.py`) +
`REVOKE` cuối migration → hai vai chỉ đọc (`/api/query`, "Hỏi AI") không đọc được.

## Bảng

| Bảng | Vai trò | Khoá / chống trùng | Ghi bởi |
|:--|:--|:--|:--|
| `ai_bot_settings` | Phần sửa cài đặt (jsonb) phủ lên `talpha_rules.json → ai_chatbot` | 1 dòng (`id = 1`) | Cài đặt AI |
| `ai_bot_pages` | Page bật AI, mốc quét (`poll_cursor`), lỗi quét gần nhất | PK `page_id` | Cài đặt AI, worker |
| `ai_kb_entries` | Knowledge Base. `scope` global / market / page; `kind`; `source` pos_sync / admin / learning; `is_official`; `metadata` (biến thể: giá, tồn kho, tiền tệ, băm nội dung); `synced_at`; `valid_until`; `deleted_at` (xoá mềm) | UNIQUE một phần `source_ref` (đồng bộ POS upsert) | Kiến thức, đồng bộ POS, duyệt Learning |
| `ai_kb_revisions` | Lịch sử: create / update / enable / disable / delete / sync (before, after, actor) | — (không FK — mục xoá rồi lịch sử còn) | như trên |
| `ai_bot_pos_rules` | Sổ luật trả lời tự động của POS: first_message / keyword / regex / intent; `page_id` NULL = mọi page | — | Cài đặt AI (2 luật mặc định do migration thêm) |
| `ai_bot_jobs` | Hàng đợi: pending → running → done / failed / cancelled; `run_after`, `attempts`, khoá thuê `locked_by/until` | UNIQUE một phần (page, hội thoại) WHERE pending = mỗi hội thoại tối đa một job chờ | webhook, poller, nút "Xét lại ngay", worker |
| `ai_bot_locks` | Khoá thuê theo hội thoại (hết hạn tự nhả) | PK (page, hội thoại) | worker |
| `ai_bot_conversation_state` | Tạm dừng AI (`paused_until`, lý do, ai), ngôn ngữ, sản phẩm đang bàn, lần AI trả lời cuối | PK (page, hội thoại) | router, nút tạm dừng |
| `ai_bot_runs` | Nhật ký quyết định mỗi lượt khách: câu hỏi (đã che PII), phân loại, dữ liệu truy xuất, câu trả lời, provider/model, token, chi phí, độ tin cậy, thời gian, tag, các bước | **UNIQUE (page, hội thoại, turn_message_id)** = idempotency | router |
| `ai_bot_provider_calls` | Mỗi lượt gọi model (cả thử kết nối / chạy thử, cả lượt lỗi) — nguồn trần chi phí + thống kê | — | AI port |
| `ai_bot_outbox` | Giữ chỗ gửi TRƯỚC khi gọi Pancake; `sending` → `sent` / `failed` / `unknown` | **PK (page, hội thoại, turn_message_id)** = không gửi trùng | router |
| `ai_bot_notifications` | Thông báo Telegram | **UNIQUE `dedup_key`** (`esc:<page>:<hội thoại>:<lượt>`) | router |
| `ai_bot_webhook_log` | Webhook nhận được (rút gọn ≤ 8 KB, giữ 7 ngày) | — | route webhook |
| `ai_learning_questions` | Nhóm câu hỏi AI chưa trả lời được: câu mẫu, dạng chuẩn hoá, tập từ (gom nhóm Jaccard), số lần, trạng thái pending / processing / approved / ignored, câu trả lời, mục FAQ đã tạo | — | router, AI Learning |
| `ai_learning_occurrences` | Từng lần khách hỏi (nối về hội thoại) | UNIQUE (nhóm, page, hội thoại, tin) — một tin không đếm hai lần | router |
| `ai_learning_history` | Lịch sử xử lý nhóm câu hỏi | — | AI Learning |

## Migration 0010 — page tự động (26/11/2026)

`ai_bot_pages` thêm `mode` (auto mặc định — kể cả page chưa có dòng / on / off), `health` + `health_code` + `health_detail` +
`health_at` (worker ghi sau mỗi lượt quét), `alerted_at` (báo Telegram page lỗi 1 lần / ngày), `other_bot_at` (lần gần nhất
thấy bot khác gửi qua Public API). Page được xét = `pancake_pages` ⟕ `ai_bot_pages` qua luật `page-policy.ts → resolvePage`.
Dòng đã bật / tắt tay ở 0009 giữ đúng ý (bật = on, tắt = off).

## Migration 0011 — chọn page, cài đặt riêng, ảnh, câu hỏi mẫu (29/11/2026)

* `ai_bot_pages`: `selected` (+ `selected_at`, `selected_by`) — chỉ page đã chọn được xét; `settings` jsonb — cài đặt riêng của page
  (`page-settings.ts`). Lúc chạy migration: page AI đã xử lý tin 14 ngày / bật tay → chọn, giữ chế độ; page có kiến thức riêng → chọn, `off`.
* `ai_kb_images`: ảnh của page (`kind` product / feedback, `entry_id` gắn mục kiến thức, `bytes` bytea ≤ 3 MB, `sha256` — UNIQUE một phần
  (page, sha256) WHERE chưa xoá), xoá mềm. `ai_bot_runs.image_ids` — ảnh đã gửi / định gửi.
* `ai_test_cases`: bộ câu hỏi mẫu theo page (`last_result` jsonb, `last_run_at`), xoá mềm.
* `ai_kb_entries.kind` thêm `guide` (Hướng dẫn sử dụng).
* `ai_bot_pos_rules`: mọi luật đang bật → `enabled = false`, `updated_by = 'migration 0011'` (bỏ sổ luật POS; không xoá).
* `ai_kb_images`, `ai_test_cases` trong `PRIVATE_TABLES` + REVOKE vai chỉ đọc.

## Migration 0012 — đơn nháp AI lên đơn (29/11/2026)

`ai_order_drafts`: `page_id`, `conversation_id`, `market`, `status` (collecting → confirming → creating → created / failed / unknown; cancelled;
handed_off = Sale tiếp nhận; simulated = chế độ thử), `draft` jsonb (món `{variationId, quantity}`, tên, SĐT, địa chỉ từng phần,
chỗ nghi sai, số vòng hỏi lại, ngôn ngữ, mã tỉnh POS, số lượt, `confirm` = bản đọc lại đã đưa khách `{messageId, text, live, hash}`),
`pos_order_id`, `error`. `updated_at` KHÔNG đổi khi lượt khác lưu lúc đơn đang "creating" (để nhận ra đơn kẹt quá 5 phút). Đơn created /
unknown / failed / handed_off trong `orders.reorder_block_hours` giờ gần nhất = hội thoại "đã có đơn" (`lastSettledOrder`) → AI không mở
đơn thứ hai. Giá combo không nằm ở đây — bảng giá theo số lượng ở cài đặt page (`ai_bot_pages.settings.orders.products[].tiers`). UNIQUE một phần (page, hội thoại) WHERE đang làm =
mỗi hội thoại một đơn đang làm. Giữ chỗ tạo đơn: `UPDATE … SET status = 'creating' WHERE status = 'confirming'` (một lần). Có tên / SĐT /
địa chỉ khách → `PRIVATE_TABLES` + REVOKE vai chỉ đọc.

## Migration 0013 — nguồn của ảnh tự học (29/11/2026)

`ai_kb_images.source_ref` (text, tuỳ chọn): "pancake_chat_img:<url>" cho ảnh máy tải về từ tin chào hàng của page (kb-chat-images.ts).
Dòng đã xoá mềm vẫn giữ `source_ref` → ảnh người dùng xoá không bị học lại. Index (page_id, source_ref).

## Migration 0014 — mã bưu chính (29/11/2026)

`postal_codes` (country = mã shop_label, post_code chỉ chữ số, pref_key = khoá tỉnh chữ Latin chuẩn hoá, pref / city / town chữ Nhật +
chữ Latin) — dữ liệu công khai của bưu điện, KHÔNG thuộc PRIVATE_TABLES. Index theo (country, pref_key), (country, pref_ja), (country,
post_code). `postal_code_loads` (mỗi nước một dòng: loaded_at, row_count, source, started_at = đang nạp, checked_at, error). Nạp lại =
thay cả bộ của nước đó trong một transaction sau khi file đã tải + soát xong (postal-store.ts). `ai_order_drafts.draft` thêm
`postalSource` ("customer" | "lookup"), `asked` (khoá các câu máy đã hỏi lại khách), `confirm.at`.

## Migration 0015 — nước chọn tay cho page (30/11/2026)

`pancake_pages.market_override` (text, mã shop_label; NULL = tự gán theo tên camp quảng cáo / đuôi tên page). Có giá trị thì thắng luật
tự gán: `save_page()` của vòng kéo hộp thư ghi `market = COALESCE(market_override, nước tự gán)`, route `set_market` ghi cả hai cột.
Người đọc vẫn chỉ đọc `pancake_pages.market`.

## Dọn dữ liệu (chỉ sổ vận hành của module)

`worker.ts → cleanup()` mỗi 6 giờ: job đã xong > 14 ngày, webhook log > 7 ngày, khoá hết hạn > 1 ngày. **Không** đụng
`ai_bot_runs`, Knowledge Base, Learning, bảng cũ.

## Tương thích ngược / quay lui

* Migration chỉ `CREATE TABLE IF NOT EXISTS` + `CREATE INDEX IF NOT EXISTS` + 2 dòng luật mặc định (có `WHERE NOT EXISTS`).
* Code mới chạy được khi chưa migrate: worker đọc cài đặt lỗi → dùng gốc (AI tắt), route trả 503 "chưa chạy migration".
* Gỡ hẳn: xem DEPLOYMENT.md → "Quay lui".

## Chăm khách (migration 0023 + 0024, 22/12/2026)

`ai_nurture`: mỗi hội thoại MỘT dòng (PK `page_id, conversation_id`) — điểm AI chấm (`score` 0–100, `stage`, `reason`, `missing`, `language`,
`product`, `scored_at`) theo MỐC = tin cuối không phải tin chăm (`anchor_message_id`, `anchor_at`); `plan` (jsonb: step, kind night/morning/last,
at) + `steps` (jsonb nhật ký: sent/shadow/skipped/failed + chữ + lý do, giữ 20 dòng cuối); `status` watching (chưa đủ điểm) · active · done ·
stopped; `manual_stop` (Sale bấm dừng — giữ qua mốc mới). Mốc đổi (khách / Sale nhắn) → chấm lại, lịch mới, nhật ký cũ bỏ. Tin chăm đã gửi
nằm ở `ai_bot_outbox` khoá `…#nurture<n>` (đếm trần tuần, nhận ra tin của mình). Trong `PRIVATE_TABLES`.
`customer_turns` (0024): số lượt khách nhắn lúc đọc gần nhất — dưới `ai_chatbot.nurture.min_customer_turns` thì không chấm, tab không liệt kê
(NULL = dòng cũ chưa đếm, tab ẩn tới khi vòng quét đọc lại). Nút xoá ở tab xoá HẲN dòng; `ai_bot_conversation_state.nurture_dismissed_at`
(0024) nhớ lúc xoá — hội thoại không có tin mới sau lúc đó thì vòng quét không chấm lại.

## Điền đơn POS (migration 0025, 22/12/2026)

`ai_pos_fills`: mỗi đơn POS MỘT dòng (PK `market, pos_order_id`) — lần xét gần nhất của vòng "Điền đơn POS tạo từ chat" (`pos-fill-run.ts`):
`status` waiting (khách chưa gửi đủ / AI còn nghi — `detail` ghi lý do) · shadow (chế độ thử: `address`, `recipient`, `geo`, `marketer` là điều
SẼ ghi) · filled · skipped (Sale tự làm, đơn đổi, khách không đặt nữa) · failed (POS từ chối / lưu lệch). `seen_message_id` = tin cuối của khách
lúc đọc — chưa có tin mới thì không gọi AI lại; `tries`, `checked_at`. Đơn của page khác / không từ chat / quá hạn mà chưa từng xét thì
không có dòng. Có địa chỉ + tên khách → trong `PRIVATE_TABLES`.

## Khách hẹn mua sau (migration 0021, 21/12/2026)

`ai_reservations`: mỗi hội thoại MỘT dòng (`UNIQUE (page_id, conversation_id)`) — `market`, `page_name`, `customer_name` (tên Facebook),
`phone` (code lấy từ chữ khách — `router-support.ts → customerPhone`, không qua AI; NULL = chưa cho, migration 0022), `contact_name`, `address`, `items`, `wanted` (nguyên lời
khách), `order_date` (ngày lên đơn / liên hệ lại), `product` (món của camp). Router ghi khi AI trả `later_order` (hoặc `callback_date`), chưa có
SĐT cũng ghi (0022), chỉ khi GỬI THẬT. `ai_bot_conversation_state.reservation_logged_at` (0022) nhớ hội thoại đã từng được ghi: lần đầu tạo dòng
ngay; sau khi Sale xoá thì chỉ tạo lại ở lượt khách gửi SĐT hoặc chốt ngày hẹn mới; lượt khác bổ sung ô còn trống (ô trống không đè).
Tab Khách hẹn xoá là xoá HẲN dòng (Tuân: "xoá là bay màu luôn nhé cho nhẹ dữ liệu"). Trong `PRIVATE_TABLES` (vai chỉ đọc không đọc được).

