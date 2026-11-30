# AI Chatbot — Sổ tiến độ

Cập nhật sau mỗi phase. Phiên bị ngắt: đọc file này → kiểm code thật → làm tiếp phần dang dở, không làm lại phần đã xong.

| Phase | Trạng thái | Bằng chứng |
|:--|:--|:--|
| 1. Phân tích hệ thống + tài liệu API | ✅ xong | `ANALYSIS.md`, `API-INTEGRATION.md`, `reference/pancake-api-research-2026-11-25.md` (OpenAPI chính thức Pancake) |
| 2. Kiến trúc + CSDL + kế hoạch | ✅ xong | `ARCHITECTURE.md`, `DATABASE-DESIGN.md`, `IMPLEMENTATION-PLAN.md` |
| 3. AI Provider + lõi AI | ✅ xong | `lib/ai-chatbot/{providers,classifier,generator,confidence,settings,json,text}.ts` — `tests/ai-chatbot-core.test.cjs` 43/43 |
| 4. Knowledge Base + RAG | ✅ code xong | `retrieval.ts`, `kb-pos.ts`, `kb-sync.ts`, `admin-store.ts` (CRUD + lịch sử + xoá mềm); migration `0009` chạy trên Postgres local |
| 5. Tích hợp Pancake | ✅ code xong (chưa thử Pancake thật — token local hết quyền) | `pancake-parse.ts`, `pancake-client.ts`, `worker.ts` (poller + job), `store-pg.ts` (hàng đợi + khoá thuê) |
| 6. Message Router | ✅ xong | `router.ts` — `tests/ai-chatbot-router.test.cjs` 46/46 (đủ 18 tình huống Phần XII) |
| 7. Telegram + AI Learning | ✅ xong (Telegram chưa thử bot thật) | `telegram.ts`, `learning.ts`, route + tab AI Learning |
| 8. Giao diện quản trị | ✅ xong | 5 tab 🧠 AI Chatbot — build production + xem trên trình duyệt |
| 9. Testing | ✅ xong | lõi 43 · router 46 · bộ chuyển đổi 19 · Postgres thật 18 + test cũ + 211 pytest — TEST-REPORT.md |
| 10. Security audit | ✅ xong | review độc lập: 15 mục, đã sửa hết — FINAL-AUDIT.md |
| 11. Tối ưu + tài liệu | ✅ xong | DEPLOYMENT.md, FINAL-REPORT.md, CHANGELOG.md; CLAUDE.md + DASHBOARD_MAP.md có mục AI Chatbot |

| 12. Page tự động (yêu cầu 26/11) | ✅ xong (thay bởi 13) | migration 0010, `page-policy.ts`, token tự đọc, page lỗi tự nghỉ, né bot khác — test lõi 49 · router 49 · Postgres 19 |
| 13. Cài đặt theo page (yêu cầu 29/11) | ✅ xong, chưa deploy | migration 0011: chọn page mới quản lý (page rác bỏ qua), xoá page, cài đặt riêng từng page (giọng, giờ làm việc, câu báo chuyển Sale, chủ đề cấm, chế độ thử / gửi thật), ảnh sản phẩm + phản hồi (gửi qua upload_contents), sản phẩm / hướng dẫn sử dụng nhập tay, sao chép từ page khác, bộ câu hỏi mẫu; bỏ sổ luật POS — CHANGELOG 29/11 · review độc lập đã sửa · test lõi 56 · router 67 · bộ chuyển đổi 21 · Postgres 21 |

| 14. AI tự lên đơn (yêu cầu 29/11) | ✅ xong, chưa deploy | migration 0012 `ai_order_drafts`; `order-rules.ts` · `order-flow.ts` · `order-step.ts` · `pos-orders.ts`; hỏi thiếu → soát SĐT / địa chỉ theo nước → hỏi lại chỗ nghi sai → đọc lại → khách xác nhận → tạo đơn POS "Mới" một lần + Telegram; mặc định tắt, bật từng page. Bản soát độc lập đã sửa (khối đơn đọc lại do code dựng, "ok" gắn đúng bản đọc lại đã gửi thật, giá combo theo bảng giá của page, một đơn / hội thoại, đơn kẹt → Sale). Đo AI thật ở Chạy thử; CHƯA đo tạo đơn POS thật — Bản soát độc lập lần 2 đã sửa (trần câu / giờ, địa chỉ gửi POS, bản đọc lại quá cũ, phải chọn sản phẩm…). CHANGELOG 29/11 · test lõi 91 · router 114 · Postgres 22 |
| 15. Ảnh: xin ảnh thì gửi + tự học ảnh tin chào hàng + 10 ảnh (yêu cầu 29/11) | ✅ xong, chưa deploy | migration 0013 `ai_kb_images.source_ref`; `image-step.ts`, `kb-chat-images.ts`; ảnh chưa gắn mục = ảnh chung, gửi khi khách xin ảnh; đo AI thật ở Chạy thử. Gửi 10 ảnh một tin CHƯA đo trên page thật |
| 16. Mã bưu chính tự tra từ địa chỉ (yêu cầu 29/11) | ✅ xong, chưa deploy | migration 0014 `postal_codes`; `postal.ts` (thuần) · `postal-store.ts`; dữ liệu Japan Post tự tải + làm mới; khách không phải gõ mã, gõ sai nhẹ thì đề xuất; đo AI thật ở Chạy thử |
| 17. Chọn nước tay cho page (yêu cầu 30/11) | ✅ xong | migration 0015 `pancake_pages.market_override`; Tổng quan → ô Nước; vòng kéo hộp thư giữ nước chọn tay (`save_page`) — test `TestPageMarketOverride` |

**Việc còn lại là QUYẾT ĐỊNH CỦA USER**: commit / push / deploy; chọn page + nhập kiến thức / ảnh + chạy thử rồi bật từng page theo
DEPLOYMENT.md §4 – §4b. Gửi ảnh qua Pancake (upload_contents) mới đo bằng phép thử giả — lần gửi thật đầu tiên nên làm trên hội thoại thử.

## Quyết định kỹ thuật

* Repo là Next.js + Postgres (không phải Laravel) → module TypeScript `dashboard-ui/src/lib/ai-chatbot/`, migration `0009`.
* Hàng đợi trên Postgres (`FOR UPDATE SKIP LOCKED` + khoá thuê), worker chạy trong tiến trình Next (instrumentation.ts) —
  không thêm Redis / dịch vụ (VPS 1 GB RAM).
* Chỉ Public API chính thức của Pancake + token page (không sinh token mới — vô hiệu token cũ). Không dùng `pancake.vn/api`.
* Mặc định AN TOÀN: AI tắt, không page nào bật, chế độ shadow (không gửi).
* "POS đã xử lý": sổ luật khai trên trang + ân hạn rồi đọc lại hội thoại (dấu `from.is_automated` OFFICIAL) + đọc lại trước khi gửi.

## Bị chặn / giới hạn

* Không có API đọc luật trả lời tự động của Pancake / Botcake (đã soát OpenAPI chính thức) → sổ luật nhập tay.
* Webhook Pancake không có chữ ký → chìa bí mật trên URL + IP nguồn `203.171.22.6`.
* Public API không tạo được tag → hai tag "Bot AI", "Bot AI - Cần hỗ trợ" phải tạo tay trên Pancake.
* Phiên đầu: công cụ WebFetch bị chặn quyền → đã mở quyền (user cho phép "yes hết") và chạy lại nghiên cứu.

## Lỗi gặp phải

* Bộ phân loại dự phòng không mở viết tắt ("ntn") → thêm `normalizeChat()`; câu chào "Chào shop ạ" không nhận → đổi sang tập từ chào.
