# AI Chatbot — Kiến trúc (Phase 2)

## 1. Nguyên tắc cốt lõi (không đổi)

AI **không thay** Pancake / POS. AI chỉ trả lời tin nhắn mà luật tự động bên Pancake KHÔNG xử lý, và chỉ khi có dữ liệu.
Thiếu dữ liệu → không suy diễn, chuyển Sale. Không chắc POS / Sale đã xử lý chưa → **không gửi**.

## 2. Thành phần

```
                         ┌─────────────── Intake ────────────────┐
 Pancake webhook ──POST /api/webhooks/pancake (chìa bí mật) ─┐     │  webhook = GỢI Ý (page, hội thoại)
 Poller (worker, mỗi N giây, page bật AI) ───────────────────┼──► ai_bot_jobs (hàng đợi Postgres, 1 job chờ / hội thoại)
 Nút "Chạy thử" (sandbox, không Pancake) ──────────────────────────► router chạy trong bộ nhớ
                                                                    │
                                    worker trong tiến trình Next (instrumentation.ts) — claim FOR UPDATE SKIP LOCKED
                                                                    │  + khoá thuê (lease) theo hội thoại ai_bot_locks
                                                                    ▼
 ┌───────────────────────────── Message Router (lib/ai-chatbot/router.ts — thuần, test được) ─────────────────────────────┐
 │ 1 cài đặt bật? page bật?   2 đọc hội thoại TƯƠI từ Pancake (nguồn sự thật, không tin payload webhook)              │
 │ 3 lượt khách chưa ai trả lời? (tin khách sau tin page cuối)   4 idempotency theo message id (ai_bot_runs UNIQUE)     │
 │ 5 debounce (khách gõ liên tiếp)  6 ân hạn POS (chờ luật tự động chạy)   7 sổ luật POS (tin đầu / từ khoá / regex)     │
 │ 8 Sale: gán ở dashboard · tag tắt AI · sale nhắn gần đây · tạm dừng tay   9 trần chi phí / nhịp gửi                   │
 │ 10 Classifier (model nhẹ, JSON + schema) → luật POS theo ý định (vd hỏi giá) → chuyển Sale theo ý định                │
 │ 11 RAG: ứng viên KB theo phạm vi page → nước → chung; loại giá/tồn kho cũ; xếp hạng từ khoá + trigram + truy vấn viết lại│
 │ 12 Generator (model chính, JSON) → kiểm tra căn cứ (số / giá / link / SĐT phải có trong nguồn), lộ prompt, ngôn ngữ   │
 │ 13 Confidence evaluator → < ngưỡng = chuyển Sale                                                                     │
 │ 14 ĐỌC LẠI hội thoại ngay trước khi gửi (khách nhắn thêm → xếp lại; page/sale vừa trả lời → bỏ)                      │
 │ 15 shadow: chỉ ghi log · live: outbox (UNIQUE) → gửi → gắn tag "Bot AI" (soát kết quả)                               │
 │ Chuyển Sale: tag "Bot AI - Cần hỗ trợ" + AI Learning + Telegram (chống trùng)                                         │
 └────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

| Thành phần | File | Ghi chú |
|:--|:--|:--|
| AI Provider | `lib/ai-chatbot/providers.ts` | DeepSeek + OpenAI (chuẩn OpenAI chat), Gemini. Timeout, retry 429/5xx, đếm token, tính tiền theo bảng giá trong luật, giới hạn lượt/phút |
| AI Router | `lib/ai-chatbot/router.ts` | Toàn bộ quyết định; phụ thuộc tiêm vào (store, chat, ai, notifier, clock) |
| AI Classifier | `lib/ai-chatbot/classifier.ts` | Prompt + kiểm schema + bộ phân loại dự phòng không cần AI |
| Knowledge Base | `lib/ai-chatbot/kb-store.ts`, `kb-sync.ts` | Bảng `ai_kb_entries` + lịch sử `ai_kb_revisions`; đồng bộ sản phẩm POS |
| Retrieval / RAG | `lib/ai-chatbot/retrieval.ts` | Thuần: chuẩn hoá không dấu, BM25 rút gọn + trigram (sai chính tả), độ tươi giá |
| Conversation Context | `lib/ai-chatbot/context.ts` | N tin gần nhất (cắt theo ký tự), sản phẩm đang bàn, ngôn ngữ, che SĐT/email trước khi gửi AI |
| Response Generator | `lib/ai-chatbot/generator.ts` | Prompt chống bịa + kiểm căn cứ + kiểm prompt injection |
| Confidence Evaluator | `lib/ai-chatbot/confidence.ts` | Gộp tín hiệu, cổng cứng |
| AI Learning | `lib/ai-chatbot/learning.ts` | Gom câu tương tự (Jaccard token), đếm lần, duyệt → FAQ |
| AI Analytics | `lib/ai-chatbot/store-pg.ts` (`stats`) | Từ `ai_bot_runs` + `ai_bot_provider_calls` |
| Telegram Notifier | `lib/ai-chatbot/telegram.ts` | Bot API `sendMessage`, HTML đã escape, chống trùng bằng `ai_bot_notifications` |
| Pancake adapter | `lib/ai-chatbot/pancake-client.ts`, `pancake-parse.ts` | Chỉ Public API chính thức + token page admin dán; đọc dự phòng bằng token tài khoản (đường đã dùng ở tab Tin nhắn) |
| Worker | `lib/ai-chatbot/worker.ts` | Vòng lặp trong tiến trình Next; tắt bằng `TALPHA_AI_WORKER=0` |

## 3. Chế độ chạy (an toàn mặc định)

| Cài đặt | Mặc định | Ý nghĩa |
|:--|:--|:--|
| `enabled` | **false** | Công tắc tổng. Tắt = worker chỉ đọc cài đặt, không gọi Pancake / AI |
| Page bật AI | **không page nào** | Bật từng page ở AI Settings |
| `mode` | **shadow** | Chạy đủ quy trình, ghi câu trả lời vào log, KHÔNG gửi, KHÔNG gắn tag |
| `live_test_conversations` | rỗng | Ở chế độ live: nếu có danh sách → CHỈ gửi cho các hội thoại này (staging với khách thử) |

## 4. Xác định "POS đã xử lý" — 3 lớp, thiên về an toàn

1. **Sổ luật POS** — ĐÃ BỎ 29/11/2026 (migration 0011 tắt mọi luật, trang không còn mục này; router vẫn đọc bảng, bật lại bằng SQL). Trước đó: (`ai_bot_pos_rules`, sửa trên trang): `first_message` (tin đầu tiên của hội thoại), `keyword`,
   `regex`, `intent` (vd `price`). Khớp → AI bỏ qua, ghi lý do `pos_rule:<id>`. Mặc định có 2 luật: tin đầu tiên + hỏi giá
   (đúng ví dụ trong yêu cầu).
2. **Quan sát có kiểm chứng**: job chỉ chạy sau `pos_grace_seconds` kể từ tin khách; đọc lại hội thoại TƯƠI — có tin phía
   page sau lượt khách (tin `is_automated` / Botcake `app_id`,`flow_id`,`admin_name=Botcake` / tin hệ thống / sale) →
   `already_handled:<loại>`; không bao giờ trả lời đè.
3. **Đọc lại ngay trước khi gửi** (sau khi AI soạn): có tin page mới → bỏ; khách nhắn thêm → xếp lại cả lượt.
   Đọc Pancake lỗi ở bất kỳ bước nào → không gửi (thử lại theo `max_attempts`, hết lượt → ghi `error`, không gửi).

## 5. Chống xung đột / trùng

* Idempotency: `ai_bot_runs` UNIQUE (page_id, conversation_id, turn_message_id) — mỗi lượt khách chỉ một quyết định cuối.
* Outbox: `ai_bot_outbox` UNIQUE (page_id, conversation_id, turn_message_id) giữ chỗ TRƯỚC khi gửi; lỗi mơ hồ (timeout)
  → `unknown`, KHÔNG gửi lại, chuyển Sale.
* Hàng đợi: một job `pending` / hội thoại (UNIQUE một phần), claim `FOR UPDATE SKIP LOCKED` trong câu lệnh ngắn.
* Khoá thuê theo hội thoại `ai_bot_locks` (hết hạn tự nhả khi tiến trình chết) — không giữ transaction khi chờ AI.
* Job treo (`running` quá hạn) → về `pending`. Lượt khách cũ hơn `max_turn_age_minutes` → bỏ (`too_old`).
* Sale tiếp nhận giữa chừng → bước 14 bắt được (gán ở dashboard / tag tắt AI / tin sale mới) → bỏ câu đã soạn.

## 6. Bảo mật

* Khoá AI / Telegram / token page / chìa webhook: bảng `api_credentials` (mã hoá pgcrypto) qua `saveCredential()`.
* Route mới khai ở `API_RULES`; Settings chỉ giám đốc; leader chỉ thấy page / KB / log thuộc nước của team.
* Webhook: chìa bí mật so sánh hằng thời gian, giới hạn kích thước + tần suất; payload chỉ là gợi ý — nội dung tin luôn
  đọc lại từ Pancake bằng token của chính mình (giả mạo webhook không làm AI nói điều kẻ giả muốn).
* Prompt injection: tin khách đặt trong khối dữ liệu, prompt hệ thống cấm làm theo lệnh trong tin khách; dò mẫu tấn công;
  đầu ra bị chặn nếu có số / link / SĐT không có trong nguồn, lộ prompt hay khoá.
* Dữ liệu khách: che SĐT / email trước khi gửi AI; KB tách theo page / nước; bảng mới REVOKE khỏi vai chỉ đọc.
* Chi phí: trần ngày + tháng (USD), trần lượt trả lời / hội thoại / giờ, nhịp gửi theo page.

## Cài đặt theo page (29/11/2026, migration 0011)

* Page phải được CHỌN (`ai_bot_pages.selected`) mới được xét — `page-policy.ts → resolvePage` trả `not_selected`; worker chỉ quét page
  đã chọn + bật. Không còn điều kiện "phải gán nước".
* Router lấy `PageConfig.settings` (cài đặt riêng) → `applyPageSettings(chung, riêng)` ngay sau `getPage` và lại sau khi đọc cài đặt lần
  cuối trước khi gửi. Thứ tự thêm vào luồng: sau "quá cũ" → **giờ làm việc** (`outside_hours`); sau "tin không chữ" → **chủ đề cấm**
  (`forbidden_topic:…`, chuyển Sale, không gọi AI); ngôn ngữ chính của page thắng ngôn ngữ đoán từ kiến thức riêng.
* Sinh câu trả lời: thêm "SHOP STYLE" (xưng hô, lời chào lượt đầu, câu kết, emoji) + khối `<images>` (ảnh sản phẩm của mục vừa truy
  xuất + ảnh phản hồi theo luật). Model trả `image_ids`; router chỉ giữ ảnh đã đưa, ảnh sản phẩm thuộc mục câu trả lời DÙNG, tối đa N.
* Gửi: câu chữ (outbox `<lượt>`) → ảnh MỘT tin (outbox `<lượt>#img`, `ChatPort.sendImages` = upload_contents + content_ids). Chuyển Sale
  ở chế độ gửi thật + lý do "khách" (thiếu dữ liệu, tin cậy thấp, ý định chuyển Sale, chủ đề cấm…) → câu báo khách (outbox `<lượt>#handoff`)
  SAU KHI soát lại như bước 12 (`router-support.ts → handoffCheck`: cài đặt + page + chế độ gửi thật, lượt chưa có tin gửi, đọc lại hội
  thoại tươi, chốt Sale) — không qua thì chỉ tag + Telegram.
* Ảnh phản hồi "when_doubt": chỉ đưa cho AI khi câu khách có cụm trong `ai_chatbot.feedback_doubt_keywords` (code chặn, không chỉ prompt).
* `readSnapshot`: tin chỉ-ảnh qua Public API sát giờ module gửi ảnh (±5 phút, `RouterStore.ownImageSendTimes`) là của mình (`ai_self`);
  xa hơn vẫn là bot khác.
* **Bước 8b — AI lên đơn** (`order-step.ts`, page bật `orders.enabled` + nước có luật + có cổng POS): chạy sau phân loại, trước "ý định
  chuyển Sale". Có đơn nháp đang làm hoặc lượt đặt hàng → `order-flow.ts → orderTurn` (AI đọc → code gộp + soát → AI viết câu) → `preSend`
  (đọc lại hội thoại) → [bước "created": giữ chỗ → `PosPort.createOrder` → Telegram] → `send` → lưu đơn nháp. Trả null = không phải lượt
  lên đơn → router đi tiếp như thường. Mọi `escalate` đều bỏ đơn nháp đang làm (Sale tiếp nhận). Chi tiết an toàn ở đầu `order-step.ts`.
  Ba thứ KHÔNG qua AI: tiền (giá POS × số lượng, giá combo theo bảng `orders.products[].tiers` của page), SĐT (code lấy từ chữ khách,
  AI chỉ thấy "[sđt]"), và khối đơn đọc lại cho khách (`orderSummary` — code dựng; AI chỉ viết câu mở / kết). Khách "ok" chỉ thành đơn khi
  tin page ngay trước là đúng bản đọc lại đã gửi thật và `orderHash` chưa đổi. Thứ tự chặn ở đầu bước: đơn kẹt "creating" (hẹn chạy lại →
  quá 5 phút "không rõ" + Sale) → Sale đã nhắn (bỏ đơn nháp) → khiếu nại / đòi gặp người → hội thoại vừa có đơn đã xong trong
  `orders.reorder_block_hours` giờ (khách đặt tiếp → Sale, `order_followup`).
* **Mã bưu chính** (nước khai `postal_lookup`): trong `orderTurn`, sau bước soát tỉnh, gọi `PostalPort.advise` (`postal-store.ts` đọc
  bảng `postal_codes`, khớp bằng `postal.ts` thuần) → điền mã / thêm câu hỏi lại (một lần mỗi điều) / điền tỉnh-thành từ mã khách đưa.
  Có dữ liệu thì `post_code` không còn là phần đòi khách (`checkOrder(…, optional)`).
* **Khách xin xem ảnh** (`image-step.ts`): sau bước truy xuất, không có dữ liệu chữ mà page có ảnh sản phẩm → câu ngắn + ảnh thay vì
  chuyển Sale; có dữ liệu → câu trả lời + ảnh (code tự thêm ảnh nếu AI quên). Ảnh chưa gắn mục chỉ gửi khi khách xin ảnh.
* **Đọc ảnh khách gửi** (31/12/2026, `image-read.ts` thuần + `image-read-run.ts`, bảng `ai_image_reads`, luật `ai_chatbot.vision`): bước đọc
  hội thoại (`pancake-client.ts → fetchConversation`) gắn `imageText` cho tin ảnh của khách (`""` = đã đọc mà trống; `undefined` = chưa
  đọc). `images: "read"` (điền đơn POS) / `chat.readImages` (router, bước 5c — SAU các chốt Sale, mọi ảnh CHƯA đọc của hội thoại kể cả ảnh ở lượt trước, rồi phân tích lại lượt; chữ của ảnh lượt trước = `lateImageText`, cũng qua chủ đề cấm / lệnh lạ / soát số) = ảnh mới (trong
  `max_age_hours`, máy ở `hosts`, ≤ `max_bytes`, đọc dòng chảy và cắt khi vượt) được tải về, ảnh lớn / không phải JPEG-PNG thu nhỏ bằng sharp,
  rồi đưa model nhìn ảnh MỘT lượt cho cả tin (`purpose: "vision"`, `thinking: false`, hạn `vision.timeout_seconds` 8 giây, KHÔNG thử lại),
  chữ lưu lại; mặc định (kể cả `preSend`) chỉ lấy chữ đã lưu. Hai lượt đọc cùng tin cùng lúc dùng chung một lần gọi. Lỗi → không lưu, tin vẫn
  "[ảnh/tệp]", thử lại sau `retry_minutes` (lỗi 4xx: `hard_error_retry_minutes`). Lượt chỉ ảnh mà đọc được thì không còn là lượt "chỉ ảnh"
  (`mediaOnlyTurn` → null): AI phân loại + trả lời theo chữ đọc từ ảnh; phân loại hỏng / chỉ là lời chào / không có câu hỏi → Sale
  (`non_text`). Luật từ khoá không đọc `imageText`; chủ đề cấm, `looksLikeInjection`, soát số (`customerText`) có đọc. Ảnh không được tính là
  khách xác nhận đơn (`order-flow.ts`, router bỏ `gen.orderConfirmed` ở lượt chỉ ảnh). Điền đơn POS: ảnh còn chưa đọc thì không khoá
  `seenMessageId`; địa chỉ chỉ có trong ảnh (`addressFromPhoto`) → ghi chú "Sale soát lại" vào đơn.
* **Địa chỉ Đài Loan** (31/12/2026, `tw-address.ts` thuần + `postal-store.ts → createListLookup`): nước trong
  `address_lookup.offline_countries` không hỏi bản đồ mà khớp với danh sách quận / huyện chính thức (Chunghwa Post `County_h_10906.xml`,
  `postal_sources.TW` format `tw_county`, ≥ 300 dòng mới nhận, bảng `postal_codes` với chữ Hán ở cột `*_ja`). `matchTwAddress`: chữ Hán
  (giản → phồn, 台 → 臺; tên rút gọn chỉ nhận khi đứng trước chữ Latin / đi cùng thành phố của nó), Latin 1–3 từ (từ đuôi Dist. / Township /
  City / County quyết loại; đứng trước Road / Street = tên đường, bỏ), Wade-Giles / Tongyong khớp gần đúng (`looseKey`, chỉ khi khoá ≥ 5 ký
  tự, kết quả ghi "gần đúng"); thu hẹp theo thành phố → thành phố trong hội thoại (`context`) → mã zip3. Kết quả là MỘT dòng kiểu tra bản
  đồ (`Zhongli Dist., Taoyuan City 320 (桃園市中壢區)`) nên luồng hỏi lại khách của UAE dùng nguyên. Khách nhận ở 7-11 / FamilyMart
  (`pickup_pattern`, đọc cả chữ trong ảnh) → bỏ cả bước soát địa chỉ nhà. `address_notes` của nước vào lời nhắc trả lời (cách viết lại địa chỉ).
  `checkAnswer(…, { lookupText })`: số trong kết quả tra (zip3) không bị coi là số bịa.
* File: `router.ts` (luồng một lượt) + `router-support.ts` (đọc hội thoại, chốt Sale, gọi model, ảnh, chuyển Sale); `admin-store.ts` +
  `admin-pages.ts` (chọn page, cài đặt riêng, ảnh, câu hỏi mẫu, sao chép page).
* Chạy thử + bộ câu hỏi mẫu dùng chung `sandbox-run.ts` (kho trong bộ nhớ, cài đặt + ảnh + kiến thức thật của page, luôn không gửi).

