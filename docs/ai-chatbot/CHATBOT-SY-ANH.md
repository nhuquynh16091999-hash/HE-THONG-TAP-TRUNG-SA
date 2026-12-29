# Chatbot Sỹ Anh — AI chat thay Botcake (22/12/2026)

Nhóm menu **💁 Chatbot Sỹ Anh** trong dashboard. Dùng CHUNG bộ máy với 🧠 AI Chatbot (`lib/ai-chatbot/`, đọc `ARCHITECTURE.md`
trước) — đây là lớp "bán hàng" đặt lên trên: AI tự chào khách mới, tự nhắc khách chưa chốt, trả lời bình luận. Kịch bản Botcake và
luật tự động Pancake không còn cần. Từ 28/12/2026 nhóm này gọn còn HAI tab (xem "Hai tab" bên dưới).

**Pancake vẫn là đường ống.** Tin vẫn đi qua Pancake (nối Facebook, hộp thư của sale, POS). Thứ bỏ đi là phần TỰ ĐỘNG của
Pancake / Botcake. Nối thẳng Messenger cần app Meta được duyệt — chưa làm.

## Đưa vào chạy (đúng thứ tự trên màn Tổng quan)

1. Khoá AI + token Pancake ở `/admin` → Khoá kết nối.
2. **Luật chat chung**: đã có sẵn bộ luật gốc của chủ shop (28/12/2026, `config/talpha_rules.json → ai_chatbot.house_rules`). Sửa ở Cài đặt chung →
   Luật chat chung (`ai_bot_settings.settings.house_rules`, tối đa 50.000 ký tự) thì bản sửa THAY bản gốc; lưu trống = quay về bản gốc.
3. **Duyệt hồ sơ sản phẩm** ở Sản phẩm & Kho. AI chỉ đọc hồ sơ ĐÃ DUYỆT; ảnh trong hồ sơ là ảnh AI gửi khách.
4. **Thêm page** ở phần Các page của Tổng quan (page mới thêm luôn TẮT).
5. **Tải kịch bản Pancake cho từng page** (Tổng quan → Các page → mở page → "Tải kịch bản lên"): file .xlsx Pancake xuất ở Cài đặt
   page → Trả lời nhanh. Mỗi câu trả lời sẵn thành một mục kiến thức riêng của page, giữ nguyên chữ (`kb-quick-replies*.ts`, route
   `knowledge/import`); tải lại = cập nhật theo file mới. **Sản phẩm chính là tuỳ chọn** (28/12/2026, Sỹ Anh: "mỗi page tao sẽ có thao
   tác tải kịch bản pancake lên để mày lấy thông tin chat sale") — không còn là một bước trên Tổng quan. Không chọn → bot trả lời theo
   kịch bản: khách mới nhận nguyên câu CHÀO HÀNG của kịch bản + ảnh, câu trả lời dùng câu kịch bản có ảnh thì kèm ảnh đó
   (29/12/2026, `script-step.ts`). Có sản phẩm chính đã duyệt thì tin chào do AI soạn theo hồ sơ như trước.
6. **Tắt kịch bản Botcake + luật tự động Pancake** của page đó. Còn bật thì AI nhường (ghi `already_handled:botcake`) và
   Tổng quan báo page nào còn tin tự động cũ trong 24 giờ.
7. Bật **Nghe thử** (bot soạn + ghi nhật ký, khách không nhận gì) → xem 🧠 AI Chatbot → Nhật ký AI / Cài đặt chung → Chạy thử →
   chuyển **Gửi thật**.

Công tắc tổng ở đầu Tổng quan = `settings.enabled`. Tắt là dừng mọi page ngay.

**Bot không trả lời được → hội thoại CHƯA ĐỌC trên Pancake** (28/12/2026, Sỹ Anh bỏ bước "Báo sale qua Telegram": "nếu không chat được
thì để lên hàng chờ pancake trạng thái là không đọc để sale vào xử lí"). Đã có sẵn trong bộ máy: `doEscalate` → `markUnreadForSale`
(sau câu chờ gửi khách, nếu có), cần `handoff_mark_unread` + `mark_unread` cùng bật (mặc định bật); ở Nghe thử bot không gửi gì nên hội
thoại vốn vẫn chưa đọc. Telegram vẫn chạy nếu ai đó bật ở Cài đặt AI, nhưng không còn là một bước của Chatbot Sỹ Anh.

## Hai tab

Gọn từ bảy tab còn hai ngày 28/12/2026 (Sỹ Anh: "bỏ đi: hàng chờ sale, nhật kí, page tích hợp vào tổng quan, các mục còn lại vào mục
mới là cài đặt chung").

| Tab | Slug | File | Có gì | Ai xem |
|---|---|---|---|---|
| Tổng quan | `chatbot-overview` | `tabs/chatbot-sy-anh/overview-tab.tsx` + `pages-section.tsx` | Công tắc tổng · bước còn thiếu trước khi chạy thật (chỉ liệt kê bước chưa xong) · số hôm nay · **Các page**: mỗi page một dòng, đổi Tắt / Nghe thử / Gửi thật ngay trên dòng, bấm dòng để chỉnh sản phẩm chính, chào / nhắc / bình luận, luật riêng | giám đốc (mặc định) |
| Cài đặt chung | `chatbot-settings` | `settings-tab.tsx` + `rules-section.tsx`, `test-section.tsx`, dùng lại `AiLearningTab` | Ba phần chọn bằng ba ô đầu trang, phần đang mở nằm ở `?muc=luat \| chay-thu \| day-ai`: **Luật chat chung** · **Chạy thử** (`?page_id=`) · **Dạy AI** | giám đốc (mặc định). Tab KHÔNG khoá riêng giám đốc để còn tích Chạy thử + Dạy AI cho nhân viên; phần Luật chat chung thì route chỉ trả luật cho giám đốc (`house_rules: null` → ô đó ẩn), lưu luật qua `settings` (chỉ giám đốc) |

* **Bỏ màn Hàng chờ sale**: sale xử lý ngay trong Pancake (bot tích chưa đọc sau mỗi câu và khi chuyển người). Bộ máy vẫn ghi bảng
  `sale_queue` và tự đóng việc khi sale trả lời trong Pancake; không còn ai bấm "Tôi xử lý" nên không hội thoại nào bị AI im vì
  hàng chờ. Tổng quan chỉ còn số "Đã chuyển cho sale" hôm nay. Route `queue` còn đó (chỉ giám đốc) — muốn dựng lại màn thì lấy
  `queue-tab.tsx` từ lịch sử git.
* **Bỏ tab Nhật ký riêng**: nhật ký đầy đủ vẫn ở 🧠 AI Chatbot → Nhật ký AI (`ai-logs`).
* **Link cũ vẫn chạy** (`nav-config.ts → TAB_BY_SLUG`): `/talpha/chatbot-pages`, `chatbot-queue` → Tổng quan; `chatbot-rules`,
  `chatbot-test`, `chatbot-learning` → Cài đặt chung (mở đúng phần); `chatbot-logs` → Nhật ký AI.

API: `GET/POST /api/talpha/ai-chatbot/sy-anh` (một lượt gọi cho cả hai tab; lưu chỉ giám đốc ĐĂNG NHẬP). Nhóm 🧠 AI Chatbot cũ giữ lại
cho cài đặt sâu và nhật ký.

## Bộ máy thêm gì

| Việc | File | Ghi chú |
|---|---|---|
| Chào khách mới | `takeover.ts`, `router.ts` (nhánh `opening`) | Khách nhắn lần đầu, chưa ai của page nói → tin chào + mọi gói giá trong hồ sơ + ảnh (tối đa `opening_images`). Hồ sơ không có giá thì không nói giá |
| Nhắc khách im | `followup.ts`, `store-followups.ts`, bảng `ai_bot_followups` | Sau câu trả lời của AI đặt lịch `followup_hours` (1 · 4 · 20 giờ). Chỉ trong 24 giờ Facebook cho phép, tránh `quiet_start`–`quiet_end` theo giờ của khách, tối đa `followup_max_per_week`. Dừng khi: khách nhắn lại, sale nhắn, có tag trong `stop_tags`, AI đã lên đơn |
| Trả lời bình luận | `comments.ts`, bảng `ai_bot_comments` | Mỗi khách một lần / bài: 1 tin riêng (KHÔNG giá) + 1 câu dưới bài. **Chưa thử trên Pancake thật** — mặc định tắt |
| Hàng chờ sale | `store-sale-queue.ts`, bảng `sale_queue` | Mọi lượt AI chuyển người vào đây (gộp theo hội thoại). Sale trả lời thẳng trong Pancake thì việc tự đóng. **Màn Hàng chờ sale đã bỏ 28/12/2026** — nút "Tôi xử lý" (AI im) / "Xong" (trả AI) không còn chỗ bấm; route và bảng giữ nguyên |
| Luật chat | `settings.ts` (`house_rules`), `page-settings.ts` (luật riêng page, 4.000 ký tự), `takeover.ts` (`rulesForMarket`) | Đưa vào prompt trong `<owner_rules>`; luật cứng của bộ máy (không bịa giá, không lộ là AI…) vẫn thắng. Luật CHUNG chỉ vào page bật một công tắc của Sỹ Anh. Đoạn dưới dòng thẻ `=== CHỈ THỊ TRƯỜNG: US, AU ===` / `=== TRỪ THỊ TRƯỜNG: … ===` chỉ áp cho page nước đó, `=== MỌI THỊ TRƯỜNG ===` là hết đoạn riêng |
| Cách bán | `sales.ts` | Khách chê đắt / trì hoãn / "không mua nữa" / cảm ơn-tạm biệt ngay sau khi từ chối: thuyết phục tối đa `objection_max_rounds` lượt (3), mỗi lượt một góc khác, rồi chuyển sale; "ok po" thì im |
| Chuyển sale theo luật | `generator.ts` (`sale_note`), `router.ts` | Luật ghi "CHUYỂN SALE" → AI viết ghi chú nội bộ vào `sale_note`: có câu trả lời thì gửi rồi báo sale + dừng bot (`answered_sale_requested`); không có câu thì im, báo sale (`sale_requested`) |
| Tích chưa đọc | `router.ts → finish` | `mark_unread_after_reply`: bot gửi xong câu nào (kể cả tin nhắc khách im — `followup.ts`) cũng đánh dấu hội thoại chưa đọc trên Pancake cho sale xem lại |
| Khách chốt | `router.ts` (`orderAsk`) | "I'll take 2" → bot tự xin tên / số điện thoại / địa chỉ; khách gửi kèm số điện thoại → bot cảm ơn, sale được báo để lên đơn (`answered_order_info`) |
| Ghi âm | `image-step.ts` (`runVoiceNoteReply`) | Khách chỉ gửi ghi âm → câu mẫu `voice_note_messages` nhờ nhắn chữ, không gọi AI; ghi âm lần hai liền nhau → sale |
| Khách xin đổi tiếng | `language-request.ts` | "Urdu please", "my language Hindi" → từ đó viết bằng tiếng ấy, đúng bảng chữ (viết Latin thì bắt viết lại một lần) |
| Hạn giữ đơn | `takeover.ts` (`holdDeadline`), `order_hold_months` | Máy tính ngày cuối của tháng sau (Mỹ / Úc hai tháng) đưa cho AI; AI chỉ nhắc khi khách hẹn quá ngày đó |

**Điều cấm không phải căn cứ** (`text.ts → groundingText`): hồ sơ ghi "KHÔNG ĐƯỢC NÓI VỚI KHÁCH: vàng thật, 18K" hay luật chat ghi
"không nói 18K" thì chính các chữ đó bị bỏ khỏi phần căn cứ khi soát câu trả lời — bot nói "18K" vẫn bị chặn
(`ungrounded_claim` / `ungrounded_number`). Câu chép nguyên dòng cấm ra cho khách bị chặn (`leak`). Cụm vàng thật / 18K / cầm
được nằm trong `claim_phrases`: chỉ nói được khi hồ sơ đã duyệt có ghi (page vàng thật có giấy kiểm định).

Mọi con số ở `config/talpha_rules.json → ai_chatbot` (`takeover`, `claim_phrases`, `objection_max_rounds`, `claim_stale_hours`…).
Ba công tắc chào / nhắc / bình luận mặc định TẮT, bật từng page (`ai_bot_pages.settings.takeover`).

## Bảng (migration `0018_chatbot_sy_anh.sql`)

`sale_queue` · `ai_bot_followups` · `ai_bot_comments` — đều trong `PRIVATE_TABLES` (`sync/core/pg_view.py`). Chỉ thêm bảng mới,
không sửa bảng cũ.

## Test

`tests/ai-chatbot-sy-anh.test.cjs` (chào, nhắc, bình luận, luật chat, điều cấm — Pancake + AI giả) · `tests/ai-chatbot-pg.test.cjs`
(hàng chờ, lịch nhắc, bình luận, lưu page, số hôm nay — cần Postgres: `npm run test:ai-pg`).

## Chưa có / chưa đo

* Chưa lượt nào chạy với Pancake + AI THẬT. Bật page đầu ở Nghe thử, đọc Nhật ký AI một buổi rồi mới Gửi thật.
* Bộ luật chat gốc (28/12/2026) mới thử bằng AI giả: máy đưa đúng luật vào lời nhắc và làm đúng các bước, còn AI thật viết có giống
  giọng chủ shop không thì phải đọc Nhật ký AI ở Nghe thử.
* Luật cũ của chủ shop có ba việc bộ máy này KHÔNG tự làm, luật gốc ghi là chuyển sale: tự tính giá cho số lượng không có trong bảng
  giá; giảm xuống giá sàn (chỉ giảm khi hồ sơ sản phẩm ghi rõ mức thấp hơn); tra đơn cũ của khách.
* Luồng Mỹ / Úc (xác minh nhà, cọc, trả sau khi nhận) chỉ có ở dạng luật chữ + chuyển sale, chưa có page Mỹ / Úc nào để thử.
* API bình luận của Pancake (`private_replies`, `reply_comment`) viết theo tài liệu, chưa đo thật.
* Gửi tin hàng loạt NGOÀI 24 giờ (broadcast CTM 7D của Botcake) không làm — AI chỉ nhắc trong 24 giờ.
* Trần chi phí AI `daily_cost_limit_usd` (mặc định 2 USD / ngày): chạm trần thì bot chuyển hết cho sale. Thay Botcake ở nhiều page
  thì nâng số này ở Cài đặt chung.
* `selling_style` + `greet_first_turn` bật sẵn cho MỌI page của bộ máy, kể cả page đang chạy AI Chatbot từ trước.
