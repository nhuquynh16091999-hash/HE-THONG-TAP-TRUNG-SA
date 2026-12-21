# AI Chatbot — Cài đặt, cấu hình, bật an toàn, quay lui

> 26/11/2026: commit lên `main` và đưa lên máy chủ theo yêu cầu. Trên máy chủ AI vẫn **TẮT** + shadow — các bước bật ở mục 3–4.

## 1. Cài đặt

1. Commit + đẩy như thường lệ (`git push upstream main` — xem CLAUDE.md "Deploy").
2. Migration `db/migrations/0009_ai_chatbot.sql` tự chạy ở bước migrate (Docker: service `migrate`; VPS: `vps-setup.sh` /
   `python -m sync.core.pg migrate`). Chỉ thêm bảng `ai_*` + 2 luật POS mặc định.
3. Không cần dịch vụ mới: worker chạy trong tiến trình dashboard (pm2 `talpha-dashboard` / container `dashboard`).
   Tắt worker ở một tiến trình: `TALPHA_AI_WORKER=0`.
4. Sau deploy, AI **ĐANG TẮT**, chế độ **shadow**, **không page nào bật** — không có gì chạy cho tới khi bật trên trang.

## 2. Biến môi trường

| Biến | Bắt buộc | Ghi chú |
|:--|:--|:--|
| `DATABASE_URL`, `TALPHA_ENCRYPTION_KEY` | có (đã có sẵn) | khoá AI / Telegram / token page lưu mã hoá bằng chìa này |
| `DASHBOARD_HTTPS_HOST` | nên có | để link trong Telegram + URL webhook đúng địa chỉ (VPS đã đặt) |
| `TALPHA_AI_WORKER` | không | `0` = tắt worker ở tiến trình này |

Khoá KHÔNG đặt trong `.env`: nhập ở **🧠 AI Chatbot → Cài đặt AI** (gọi thử rồi mới lưu, mã hoá trong `api_credentials`):
`AI_DEEPSEEK_API_KEY`, `AI_OPENAI_API_KEY`, `AI_GEMINI_API_KEY` (trống = dùng `GEMINI_API_KEY` của "Hỏi AI"),
`AI_TELEGRAM_BOT_TOKEN`, `AI_PANCAKE_PAGE_TOKEN_<page_id>`, `AI_PANCAKE_WEBHOOK_SECRET` (nút "Tạo chìa").

## 3. Việc làm tay MỘT LẦN

1. **Token tài khoản Pancake** (Quản trị → Khoá kết nối): tài khoản là ADMIN các page và CÓ GÓI CƯỚC. Token page tự đọc từ đây
   (token đang dùng — không sinh mới).
2. **Khoá AI**: Quản trị → Khoá kết nối → tab **AI Chatbot** → "Nhập khoá" → "Kiểm rồi lưu" (28/11/2026). Ở **Cài đặt chung** chọn
   model → Lưu → "Test kết nối". Đo 26/11/2026: `gemini-2.5-flash` đã bị Google ngừng cho tài khoản mới; `gemini-flash-lite-latest`
   + `gemini-3.5-flash` chạy được.
3. **Telegram** (tuỳ chọn): Bot Token ở Quản trị → Khoá kết nối → AI Chatbot, chat id ở Cài đặt chung; "Gửi tin thử".

## 4. Từng page — 🧠 AI Chatbot → Cài đặt theo page (29/11/2026, migration 0011)

Chỉ page **ĐÃ CHỌN** mới hiện và mới được AI xét (hộp thư Pancake có nhiều page rác — page chưa chọn AI bỏ qua). Lúc deploy 0011,
page đang dùng (AI đã xử lý tin trong 14 ngày / bật tay) được chọn sẵn + giữ BẬT; page đã có kiến thức riêng được chọn sẵn nhưng TẮT.

1. **Thêm page** (cột trái) → tìm page → Chọn. Page mới chọn để **TẮT**. Page vừa nối Pancake chưa có → "Tải lại từ Pancake".
2. **Kiến thức**: tải file Trả lời nhanh Pancake (Cài đặt page → Trả lời nhanh → Xuất) + thêm Sản phẩm (nhập tay: công dụng,
   thành phần… — giá / tồn kho chính thức lấy từ POS), Dịch vụ, Chính sách, Hướng dẫn sử dụng, FAQ. Mục áp dụng cho "riêng page
   này" / "mọi page nước X" / "mọi page". Sản phẩm POS + chính sách theo nước tự dùng chung.
3. **Ảnh**: tải ảnh sản phẩm (GẮN với mục sản phẩm — AI chỉ gửi khi câu trả lời nói đúng sản phẩm đó) + ảnh phản hồi của khách
   (che tên / ảnh đại diện / SĐT khách khác trước khi tải).
4. **Cài đặt** (mục không đánh dấu "đặt riêng" = theo Cài đặt chung): chế độ thử / gửi thật + hội thoại thử, mô tả shop, giọng
   (xưng hô, ngôn ngữ chính, lời chào, câu kết, emoji), giờ AI làm việc (giờ VN), câu báo khách khi chuyển Sale, tag, chủ đề không
   trả lời, luật gửi ảnh.
5. **Chạy thử**: chat thử như khách (không gửi) + lưu **Bộ câu hỏi mẫu**, sửa kiến thức xong "Chạy cả bộ" xem câu nào trả lời khác.
6. Bật công tắc AI của page. Page die → tạo page mới → **Sao chép từ page khác** (cài đặt + kiến thức + ảnh + câu hỏi mẫu).
   "Xoá khỏi danh sách" = bỏ chọn (kiến thức, nhật ký giữ nguyên — thêm lại là có lại).

**Khi AI không trả lời được** (chế độ gửi thật): khách nhận **câu chờ** viết như người của shop ("đợi em kiểm tra rồi báo ngay" — mặc
định theo ngôn ngữ khách, `talpha_rules.json → ai_chatbot.handoff_messages`; page sửa / tắt ở tab Cài đặt) → Sale nhận Telegram + tag
→ AI im ở hội thoại đó để Sale trả lời. Cần cài **Telegram** (mục 3) thì Sale mới biết ngay. AI không bao giờ nói "nhân viên sẽ…" / "tôi là
AI" — câu có cụm trong `reveal_phrases` bị chặn.

**Ảnh** (migration 0013): ảnh sản phẩm chưa gắn mục = ảnh chung của page, AI gửi khi khách xin xem ảnh; bấm "Học từ tin nhắn" (tab
Kiến thức) để máy tải ảnh trong tin chào hàng của page về tab Ảnh — xem lại, ảnh nào không phải ảnh sản phẩm thì đổi loại / xoá. Mặc
định tối đa 10 ảnh / lượt (tab Cài đặt → Gửi ảnh). Gửi nhiều ảnh trong một tin chưa đo trên page thật — thử trên hội thoại thử trước.

**AI tự lên đơn** (migration 0012, mặc định TẮT — bật từng page ở tab Cài đặt → "AI tự lên đơn"):
1. Tab Kiến thức → mục dùng chung → **Đồng bộ sản phẩm POS ngay** (lần đầu sau deploy — để sản phẩm có mã biến thể).
2. Tab Cài đặt → bật, **chọn sản phẩm page bán + đặt tên gọi với khách** (tên POS thường là mã), phí ship nếu có. Nước của page phải có
   luật ở `talpha_rules.json → ai_chatbot.order_countries` (đã có JP, TW, SG, AE, AEL, VN).
   **Có giá combo thì PHẢI khai "Giá khi mua nhiều"** cho sản phẩm (vd 2 cái = 15999): AI không lấy giá khuyến mãi từ kiến thức để tính
   tiền đơn. Không khai = giá lẻ POS × số lượng (khách sẽ thấy tổng cao hơn giá quảng cáo). Đã khai bảng mà khách đặt số lượng không có
   trong bảng → chuyển Sale.
3. **Chạy thử** vài kịch bản (chốt đơn, thiếu SĐT, địa chỉ sai) — không tạo đơn POS.
4. Lần đầu gửi thật: chế độ gửi thật cho MỘT hội thoại thử (nick của mình), đặt một đơn → xem đơn trong POS (kho, giá, tổng COD, địa chỉ,
   quảng cáo / marketer) → xoá đơn thử → mới mở rộng. Tạo đơn trên POS thật CHƯA được đo khi phát triển.
5. Sale: nhận Telegram "AI đã lên đơn POS — kiểm tra rồi xác nhận"; đơn ở trạng thái "Mới" có ghi chú AI lên đơn. Telegram có "⚠" = POS ghi
   thu hộ / tiền hàng khác số khách đã xác nhận, shop nhiều kho chưa chọn kho, hoặc AI còn nghi địa chỉ.
   Mã bưu chính (Nhật): máy tự tra từ địa chỉ — sau deploy worker tự tải file Japan Post (~1 phút, cần máy chủ ra được
   www.post.japanpost.jp); xem trạng thái + nút "Nạp lại" ở Cài đặt chung → "Mã bưu chính". Chưa nạp được thì AI hỏi mã của khách như cũ.
6. Mỗi hội thoại AI chỉ lên MỘT đơn: trong `orders.reorder_block_hours` (24) giờ sau đó khách nhắn đặt thêm / sửa đơn / "đặt lại" → Sale
   nhận (lý do "Khách nhắn tiếp về đơn đã có"). Lý do "Không rõ POS đã tạo đơn chưa" = POS hết giờ hoặc tiến trình dừng giữa lúc tạo —
   Sale tìm đơn theo SĐT trong POS trước khi tạo tay.

Sổ luật POS **đã bỏ** (29/11/2026 — migration 0011 tắt mọi luật, trang không còn mục này): AI trả lời được cả tin đầu tiên và câu
hỏi giá khi có dữ liệu. Chống trả lời trùng vẫn còn: AI chờ `pos_grace_seconds` (mặc định 45 giây) rồi đọc lại hội thoại — POS /
Botcake / Sale đã trả lời thì AI im. POS trả lời chậm hơn khoảng chờ thì có thể trùng — tăng `pos_grace_seconds` ở Cài đặt chung.

## 4b. Bật an toàn

1. **Thử (shadow)**: bật công tắc tổng ở Cài đặt chung, giữ chế độ thử; bật AI cho MỘT page. AI đọc + soạn (không gửi) → TỐN TIỀN
   AI theo số tin khách của page đó (trần mặc định $2 / ngày chung mọi page).
2. Đọc **Nhật ký AI** vài ngày (có cả ảnh định gửi); trả lời câu hỏi ở **AI Learning**.
3. **Gửi thật với hội thoại thử**: Cài đặt theo page → Cài đặt → Chế độ "Gửi thật" + điền mã hội thoại (lấy ở Nhật ký AI).
   Gửi thật cần token page — page chưa đọc được token tự nghỉ.
4. **Gửi thật cả page**: bỏ danh sách hội thoại thử. Theo dõi Tổng quan AI + chi phí. Làm tiếp từng page.

**Dừng khẩn cấp**: tắt công tắc tổng (≤ 10 giây). Một hội thoại: Nhật ký AI → "Sale tiếp nhận (dừng AI 24h)", hoặc sale gắn tag
`AI CHAT` trên Pancake. Một page: tắt công tắc của page.

## 5. Quay lui

* Tắt: công tắc tổng → AI tắt (không cần deploy).
* Gỡ code: revert commit → dashboard không còn tab / worker. Bảng `ai_*` để nguyên không ảnh hưởng gì.
* Gỡ hẳn bảng (mất nhật ký AI, kiến thức, Learning — sao lưu trước):
  `pg_dump -t 'ai_*' "$DATABASE_URL" > ai_chatbot_backup.sql` rồi `DROP TABLE` các bảng `ai_*` và
  `DELETE FROM schema_migrations WHERE name IN ('0009_ai_chatbot.sql', '0010_ai_chatbot_auto_pages.sql', '0011_ai_chatbot_page_selection.sql')`;
  xoá khoá `AI_*` ở Khoá kết nối.
* Quay lại bản trước 0011 (page tự động) chỉ bằng code: cột `selected` / `settings` và bảng `ai_kb_images` / `ai_test_cases` để nguyên
  không ảnh hưởng bản cũ; luật POS bật lại bằng `UPDATE ai_bot_pos_rules SET enabled = true WHERE updated_by = 'migration 0011'`.

## 6. Phân quyền

Từ 21/12/2026 (Tuân: "cho tất cả mn dùng AI chatbot đi") leader, marketer, sale có `"ai-overview", "ai-knowledge", "ai-logs"` trong
`talpha_rules.json → access.roles.*.tabs` (route tự cắt theo nước): xem page nước mình, chạy thử, câu hỏi mẫu, Nhật ký AI (cả nút Sale tiếp
nhận / Bật lại AI / Xét lại ngay), chọn món cho camp mình thấy (marketer chỉ camp mang tên mình). Chọn / xoá / bật tắt page, món + cài đặt
riêng của page, nước, token page: chỉ giám đốc. "Cài đặt chung" luôn chỉ giám đốc (`DIRECTOR_ONLY_TABS`).

## 7. Chạy test

```bash
cd dashboard-ui && npm test                                    # gồm 98 phép thử AI (lõi, router, bộ chuyển đổi)
DATABASE_URL=postgresql://talpha:talpha@127.0.0.1:5433/talpha npm run test:ai-pg   # Postgres thật, tự dọn dữ liệu thử
```
