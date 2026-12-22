// ═══════════════════════════════════════════════════════════════════
// Menu dashboard: mục → tab, mỗi tab một đường dẫn /talpha/<slug> (15/11/2026). File THƯỜNG (không
// "use client") để cả khung trang (dashboard-shell.tsx) lẫn route phía máy chủ
// (app/talpha/(dashboard)/[tab]/page.tsx → tên thẻ trình duyệt) cùng đọc.
// ═══════════════════════════════════════════════════════════════════

/**
 * Điều hướng gom về 5 mục theo đúng cấu trúc AUUS1 (Báo cáo · Sản phẩm ·
 * Marketer · Quảng cáo · Khách hàng). 9 tab cũ không mất tab nào — tab nào cùng
 * chủ đề thì nằm chung một mục và chọn bằng hàng pill ở đầu vùng nội dung.
 */
/** slug = đường dẫn của tab (/talpha/<slug>) — đổi slug là link cũ người ta đã gửi nhau hết mở được. */
/**
 * access (22/12/2026) — MỘT chỗ khai tab này thuộc loại quyền nào; access-rules.ts và trang /admin → Phân quyền đọc từ đây:
 *   • bỏ trống     = tab THƯỜNG: vai trò nào được tích ở /admin → Phân quyền thì thấy (kèm nước của team người đó);
 *   • "personal"   = ai đăng nhập cũng thấy (việc của riêng người đó, không có số bán);
 *   • "director"   = KHOÁ: chỉ vai "xem toàn bộ" (giám đốc…) thấy, không tích cho vai khác được — route phía sau chưa lọc
 *                    theo nước hoặc là số chung cả công ty. Muốn mở cho vai khác: sửa route cho lọc theo nước TRƯỚC, rồi
 *                    mới bỏ chữ "director" ở đây và sửa luật route ở access-rules.ts → API_RULES. `lockNote` = lý do khoá.
 * Thêm tab mới: thêm MỘT dòng ở NAV_GROUPS dưới đây (+ khai route ở API_RULES) rồi vào /admin → Phân quyền tích cho vai
 * cần thấy. Chưa tích thì chỉ vai xem toàn bộ thấy (mặc định đóng).
 */
export interface NavTab { id: string; label: string; slug: string; access?: "personal" | "director"; lockNote?: string }
/** folder = mục kiểu thư mục: luôn hiện hàng mục con (pill) kể cả khi mới có một mục con — Quy chế (30/11/2026). */
export interface NavGroup { id: string; emoji: string; label: string; tabs: NavTab[]; folder?: boolean }

export const NAV_GROUPS: NavGroup[] = [
    {
        id: "bao-cao", emoji: "📋", label: "Báo cáo",
        tabs: [
            { id: "overview", label: "Tổng quan", slug: "overview" },
            { id: "pnl", label: "P&L", slug: "pnl" },
            { id: "product-pnl", label: "P&L theo SP", slug: "product-pnl" },
        ],
    },
    // Thông báo (22/12/2026, Sỹ Anh: "hệ thống Agent tự động cảnh báo tất cả các rủi ro … tích hợp vào phần thông báo (thư mục
    // mới trên antalo)"): thư mục các loại thông báo, mục con đầu "Cảnh báo rủi ro" — 7 agent quét mỗi giờ
    // (lib/talpha/risk/). Đặt NGAY SAU Báo cáo, không đặt đầu: mục đầu menu là trang mở ra khi vào /talpha. Chỉ giám đốc.
    {
        id: "thong-bao", emoji: "🔔", label: "Thông báo", folder: true,
        tabs: [{ id: "risk-alerts", label: "Cảnh báo rủi ro", slug: "risk-alerts", access: "director", lockNote: "Một màn gộp tiền COD, lãi lỗ, ads của mọi nước, chưa cắt theo team" }],
    },
    // Sổ tay quản lí (22/12/2026, Sỹ Anh: "làm 1 thư mục mới tên là sổ tay quản lí, tạo thư mục con trong đó tên là quân sư AI"):
    // thư mục các công cụ riêng cho người quản lí. Mục con đầu "Quân sư AI" (Sỹ Anh: "làm quân sư… đưa ra các định hướng, kế
    // hoạch phát triển, nhiệm vụ hằng ngày để tham khảo") — AI đọc số các màn + cảnh báo đang mở, mỗi sáng lập một bản tham
    // mưu (lib/talpha/advisor/). Chỉ giám đốc.
    {
        id: "so-tay-quan-li", emoji: "📒", label: "Sổ tay quản lí", folder: true,
        tabs: [{ id: "advisor", label: "Quân sư AI", slug: "advisor", access: "director", lockNote: "Bản tham mưu gộp lãi lỗ, tiền COD, ads của mọi nước" }],
    },
    // Sổ đơn hàng gánh mọi việc THEO TỪNG ĐƠN — kể cả đòi NAZA tiền đơn quá hạn.
    //
    // Bản đầu tách Đơn hàng / Đối soát, người dùng phải nhảy qua nhảy lại: thấy
    // một đơn quá hạn ở tab Đối soát rồi lại sang tab Đơn hàng tra tên khách và
    // số điện thoại để đi đòi. Cùng một đơn, hai màn hình. Vì thế khi tách mục
    // Kế toán (07/10/2026) phần đòi tiền theo đơn Ở LẠI đây (khung "Đòi tiền
    // NAZA" trong Sổ đơn), chỉ phần tiền theo KỲ sang Kế toán.
    // "Danh sách đơn" đã BỎ, gộp vào Sổ đơn hàng.
    //
    // Hai tab đó chỉ khác nhau ở nguồn: tab cũ đọc POS (200 đơn, mà chỉ 5 đơn
    // có trạng thái giao đúng), Sổ đơn hàng đọc file đối tác (656 đơn, đủ vòng
    // đời tiền). Ba cột riêng của tab cũ thì: Marketer nay đã có trong Sổ,
    // Sale rỗng cho MỌI đơn vì sale_assignment chưa khai, còn Doanh thu VND
    // tính từ POS nên chỉ đúng cho 5 đơn — Sổ tính lại từ tiền 3PL trả thật.
    {
        id: "don-hang", emoji: "🧾", label: "Đơn hàng",
        tabs: [
            { id: "order-ledger", label: "Sổ đơn hàng", slug: "order-ledger" },
            // Thay tab "Theo dõi vận đơn" (17/12/2026, Sỹ Anh: xoá nó, thêm thông số giao hàng từng sản phẩm để quyết định chạy ads).
            { id: "product-delivery", label: "Giao hàng theo SP", slug: "product-delivery" },
        ],
    },
    // KẾ TOÁN (Sỹ Anh chốt 07/10/2026): hai màn cùng trả lời "tiền thật có khớp không", cùng
    // một cách làm — tải file sao kê, máy soát, gõ số ngân hàng vào — và cùng tính theo KỲ.
    // CẢ MỤC CHỈ GIÁM ĐỐC (Sỹ Anh chốt 18/12/2026 — access-rules.ts → DIRECTOR_ONLY_TABS); các dòng dưới
    // mô tả từng màn, phần "ai xem" của bản 07/10 và 04/11 đã hết hiệu lực.
    //   • Tiền COD về: tiền VÀO — sao kê NAZA từng kỳ, đối chiếu ngân hàng, tỷ giá.
    //   • Thanh toán quảng cáo: tiền RA — file thanh toán TKQC đối chiếu sao kê thẻ. Thẻ và
    //     TKQC chạy chung cả công ty, không chia được theo team → chỉ giám đốc (CHI_GIAM_DOC).
    // Không gọi là "Chi phí quảng cáo": trùng tên tab trong mục Quảng cáo (tiêu bao nhiêu,
    // ROAS) — trùng tên là sớm muộn có người đem số đối soát đi tính ROAS.
    //   • Lãi lỗ (04/11/2026) đứng ĐẦU mục: kết quả kinh doanh đủ mọi khoản — doanh số → doanh
    //     thu (kiện giao thật, kiện đang đi theo tỉ lệ giao) → giá vốn → chi phí 3PL → chi phí
    //     khai thác (ads + vận hành) → lợi nhuận sau cùng.
    {
        id: "ke-toan", emoji: "💼", label: "Kế toán",
        tabs: [
            { id: "income-statement", label: "Lãi lỗ", slug: "income-statement", access: "director", lockNote: "Số tiền chung cả công ty — Sỹ Anh chốt 18/12/2026: mục Kế toán chỉ giám đốc" },
            { id: "cod-recon", label: "Tiền COD về", slug: "cod-recon", access: "director", lockNote: "Số tiền chung cả công ty — Sỹ Anh chốt 18/12/2026: mục Kế toán chỉ giám đốc" },
            { id: "ads-recon", label: "Thanh toán quảng cáo", slug: "ads-recon", access: "director", lockNote: "Thẻ và TKQC chạy chung cả công ty, không chia được theo team" },
        ],
    },
    { id: "san-pham", emoji: "📦", label: "Sản phẩm", tabs: [{ id: "products", label: "Sản phẩm & Kho", slug: "products" }] },
    { id: "marketer", emoji: "👤", label: "Marketer", tabs: [{ id: "marketing", label: "Marketing & Ads", slug: "marketing" }] },
    {
        id: "quang-cao", emoji: "🎯", label: "Quảng cáo",
        tabs: [
            { id: "ad-spend", label: "Chi phí quảng cáo", slug: "ad-spend" },
            { id: "ads-command", label: "Ads Command Center", slug: "ads-command" },
            { id: "ad-health", label: "Sức khoẻ quảng cáo", slug: "ad-health" },
        ],
    },
    {
        id: "khach-hang", emoji: "👥", label: "Khách hàng",
        tabs: [
            { id: "customers", label: "Khách hàng", slug: "customers" },
            // Chân dung khách (21/12/2026): ai mua, tuổi (Meta), ở đâu, giờ nào, ai dễ hoàn, khách quay lại — mọi nước, cùng một
            // cách tính. Giới tính / nhóm khách đoán theo họ tên (lib/talpha/customer-portrait.ts).
            { id: "customer-portrait", label: "Chân dung khách", slug: "customer-portrait" },
            { id: "market-intel", label: "Market Intel", slug: "market-intel" },
            // Tệp khách (14/11/2026): số THAM CHIẾU về người Việt / Phi / Indo ở từng nước —
            // thống kê nhà nước + quy mô đối tượng Facebook, lưu ở config/customer_segments.json.
            { id: "customer-segments", label: "Tệp khách", slug: "customer-segments" },
            // Soi đối thủ (15/11/2026): kết quả soi nhóm bán khác — kho POS, kênh TikTok, Ad Library —
            // kèm thư viện sản phẩm có ảnh + link spy, lưu ở config/competitor_research.json.
            { id: "competitor-research", label: "Soi đối thủ", slug: "competitor-research" },
        ],
    },
    // Hỏi AI (15/11/2026) — trước là một ô nhỏ ở cuối Tổng quan. Chỉ giám đốc (CHI_GIAM_DOC).
    // Tin nhắn (17/11/2026): hộp thư Pancake kéo về database 5 phút một lần — chỉ đọc; leader + giám đốc.
    { id: "tin-nhan", emoji: "💬", label: "Tin nhắn", tabs: [{ id: "messages", label: "Tin nhắn", slug: "messages" }] },
    { id: "hoi-ai", emoji: "🤖", label: "Hỏi AI", tabs: [{ id: "ask-ai", label: "Hỏi AI", slug: "ask-ai", access: "director", lockNote: "AI truy vấn số của mọi nước, chưa lọc theo team" }] },
    // Chatbot Sỹ Anh (22/12/2026, docs/ai-chatbot/CHATBOT-SY-ANH.md): AI chat thay Botcake — chào khách mới, trả lời, nhắc khách, bình luận,
    // hàng chờ sale. Dùng chung bộ máy với AI Chatbot bên dưới (nơi chỉnh sâu). Mặc định chỉ giám đốc — muốn nhân viên xem
    // Hàng chờ thì tích ở /admin → Phân quyền (route tự cắt theo nước).
    {
        id: "chatbot-sy-anh", emoji: "💁", label: "Chatbot Sỹ Anh", folder: true,
        tabs: [
            { id: "chatbot-overview", label: "Tổng quan", slug: "chatbot-overview" },
            { id: "chatbot-queue", label: "Hàng chờ sale", slug: "chatbot-queue" },
            { id: "chatbot-pages", label: "Page", slug: "chatbot-pages" },
            { id: "chatbot-rules", label: "Luật chat chung", slug: "chatbot-rules", access: "director", lockNote: "Có thể ghi điều nội bộ (giá sàn, cách xử lý khách)" },
            { id: "chatbot-test", label: "Chạy thử", slug: "chatbot-test" },
            { id: "chatbot-learning", label: "Dạy AI", slug: "chatbot-learning" },
            { id: "chatbot-logs", label: "Nhật ký", slug: "chatbot-logs" },
        ],
    },
    // AI Chatbot (25/11/2026, docs/ai-chatbot/): AI trả lời tin nhắn Pancake mà luật POS không xử lý — chỉ khi có dữ liệu.
    // Mặc định chỉ giám đốc (vai khác: thêm id tab vào talpha_rules.json → access.roles.*.tabs). Cài đặt AI: chỉ giám đốc.
    {
        id: "ai-chatbot", emoji: "🧠", label: "AI Chatbot",
        tabs: [
            { id: "ai-overview", label: "Tổng quan AI", slug: "ai-overview" },
            { id: "ai-knowledge", label: "Cài đặt theo page", slug: "ai-knowledge" },
            { id: "ai-learning", label: "AI Learning", slug: "ai-learning" },
            { id: "ai-logs", label: "Nhật ký AI", slug: "ai-logs" },
            { id: "ai-settings", label: "Cài đặt chung", slug: "ai-settings", access: "director", lockNote: "Cài đặt AI dùng chung cho mọi page, mọi nước" },
        ],
    },
    // Chấm công (20/11/2026): ai đăng nhập cũng thấy (PERSONAL_TABS) — tự chấm vào / ra, lịch tháng; giám đốc xem cả công ty.
    { id: "cham-cong", emoji: "🕒", label: "Chấm công", tabs: [{ id: "attendance", label: "Chấm công", slug: "attendance", access: "personal" }] },
    // Quy chế (30/11/2026, Sỹ Anh yêu cầu đặt dưới Chấm công): thư mục văn bản quy chế công ty, mỗi văn bản một mục con.
    // Ai đăng nhập cũng đọc được (PERSONAL_TABS) — không có số bán của nước nào. Mục con đầu: Cơ chế MKT.
    {
        id: "quy-che", emoji: "📜", label: "Quy chế", folder: true,
        tabs: [{ id: "mkt-policy", label: "Cơ chế MKT", slug: "mkt-policy", access: "personal" }],
    },
    // Tính biên lợi nhuận (28/11/2026, Sỹ Anh yêu cầu đặt dưới Chấm công): bảng tính một combo COD trước khi chạy — giá bán
    // theo nước (quy VNĐ), tiền hàng theo số lượng combo, phí FFM, tỷ lệ giao ước tính → biên lợi nhuận. Không đọc số bán
    // thật; số mặc định từ talpha_rules.json (shipping_fees + margin_calculator). Chỉ giám đốc (Sỹ Anh chốt 18/12/2026).
    {
        id: "bien-loi-nhuan", emoji: "🧮", label: "Tính biên lợi nhuận",
        tabs: [{ id: "margin-calc", label: "Tính biên lợi nhuận", slug: "margin-calc", access: "director", lockNote: "Sỹ Anh chốt 18/12/2026: chỉ giám đốc" }],
    },
];

/** Đường dẫn → tab, tab → (nhãn, đường dẫn, mục). */
export const TAB_BY_SLUG: Record<string, string> = {
    ...Object.fromEntries(NAV_GROUPS.flatMap(g => g.tabs.map(t => [t.slug, t.id]))),
    tracking: "product-delivery",   // link cũ của tab Theo dõi vận đơn (bỏ 17/12/2026)
};
export const TAB_INFO: Record<string, NavTab & { nhom: string }> = Object.fromEntries(
    NAV_GROUPS.flatMap(g => g.tabs.map(t => [t.id, { ...t, nhom: g.id }])));

/** Tên thẻ trình duyệt của một đường dẫn tab. */
export function tabTitle(slug: string): string {
    const id = TAB_BY_SLUG[slug];
    return id ? `${TAB_INFO[id].label} · ANTALO` : "ANTALO Dashboard";
}
