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
/**
 * landing: false — tab này KHÔNG làm trang mở đầu khi người đó còn tab khác (văn bản để đọc như Cơ chế MKT: nằm trong mục Kế
 * toán ở nửa trên menu nhưng nhân viên vào dashboard vẫn phải ra màn làm việc của họ) — xem `landingTabId()`.
 */
export interface NavTab { id: string; label: string; slug: string; access?: "personal" | "director"; lockNote?: string; landing?: false }
/**
 * Thư mục con của một mục (23/12/2026, Sỹ Anh: "tin nhắn với chatbot Sỹ Anh và AI chatbot thành 1 và tách thành 3 thư mục
 * con"): mục gộp nhiều nhóm màn — hàng trên chọn thư mục con, hàng dưới chọn tab của thư mục đang mở.
 */
export interface NavSection { id: string; emoji?: string; label: string; tabs: NavTab[] }
/**
 * folder = mục kiểu thư mục: luôn hiện hàng mục con (pill) kể cả khi mới có một mục con — Quy chế (30/11/2026).
 * sections = mục có THƯ MỤC CON; khi đó `tabs` là mọi tab của các thư mục con theo đúng thứ tự (dựng bằng `sectioned()`),
 * nên chỗ nào chỉ cần danh sách tab (luật quyền, đường dẫn, trang Phân quyền) vẫn đọc `tabs` như mọi mục khác.
 */
export interface NavGroup { id: string; emoji: string; label: string; tabs: NavTab[]; folder?: boolean; sections?: NavSection[] }

const sectioned = (g: Omit<NavGroup, "tabs"> & { sections: NavSection[] }): NavGroup => ({ ...g, tabs: g.sections.flatMap((s) => s.tabs) });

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
        // Tách 2 tab 23/12/2026 (Sỹ Anh: "phân thành 2 tab là cập nhật hệ thống và cảnh báo"): cùng sổ risk_alerts —
        // Cập nhật hệ thống = dòng của bộ canh gác máy chủ (agent guardian), Cảnh báo = dòng của 7 agent quét mỗi giờ.
        // 28/12/2026: Cập nhật hệ thống mở đầu bằng ghi chú BẢN CẬP NHẬT từng lượt deploy (tabs/system-updates-tab.tsx); sổ canh gác là màn thứ hai.
        tabs: [
            { id: "system-updates", label: "Cập nhật hệ thống", slug: "system-updates", access: "director", lockNote: "Bản cập nhật và tình trạng máy chủ, chỉ giám đốc" },
            { id: "risk-alerts", label: "Cảnh báo", slug: "risk-alerts", access: "director", lockNote: "Một màn gộp tiền COD, lãi lỗ, ads của mọi nước, chưa cắt theo team" },
        ],
    },
    // Sổ tay quản lí (22/12/2026, Sỹ Anh: "làm 1 thư mục mới tên là sổ tay quản lí, tạo thư mục con trong đó tên là quân sư AI"):
    // thư mục các công cụ riêng cho người quản lí. Mục con đầu "Quân sư AI" (Sỹ Anh: "làm quân sư… đưa ra các định hướng, kế
    // hoạch phát triển, nhiệm vụ hằng ngày để tham khảo") — AI đọc số các màn + cảnh báo đang mở, mỗi sáng lập một bản tham
    // mưu (lib/talpha/advisor/). Chỉ giám đốc.
    // Hỏi AI gộp vào đây 23/12/2026 (Sỹ Anh: "gộp sổ tay quản lí và hỏi AI thành 1") — trước là mục riêng 🤖 Hỏi AI (15/11/2026;
    // trước nữa là một ô nhỏ ở cuối Tổng quan). Đường dẫn /talpha/ask-ai giữ nguyên. Chỉ giám đốc.
    {
        id: "so-tay-quan-li", emoji: "📒", label: "Sổ tay quản lí", folder: true,
        tabs: [
            { id: "advisor", label: "Quân sư AI", slug: "advisor", access: "director", lockNote: "Bản tham mưu gộp lãi lỗ, tiền COD, ads của mọi nước" },
            { id: "accounting-audit", label: "Agent kế toán", slug: "accounting-audit", access: "director", lockNote: "Soát sao kê, tiền COD, lãi lỗ của mọi nước" },
            // Agent chốt đơn (30/12/2026, Sỹ Anh: "1 Agent độc lập… vai chuyên gia mkt sale chốt đơn để đọc toàn bộ lịch sử chat bot Sỹ Anh
            // chat và đề xuất tối ưu thêm để nâng cao tỉ lệ chốt đơn") — lib/talpha/closing-coach/. Chỉ giám đốc.
            { id: "closing-coach", label: "Agent chốt đơn", slug: "closing-coach", access: "director", lockNote: "Đọc hội thoại khách của mọi page, mọi nước" },
            { id: "ask-ai", label: "Hỏi AI", slug: "ask-ai", access: "director", lockNote: "AI truy vấn số của mọi nước, chưa lọc theo team" },
        ],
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
    // BA MÀN TIỀN CHỈ GIÁM ĐỐC (Sỹ Anh chốt 18/12/2026 — access-rules.ts → DIRECTOR_ONLY_TABS); các dòng dưới
    // mô tả từng màn, phần "ai xem" của bản 07/10 và 04/11 đã hết hiệu lực.
    // Quy chế gộp vào đây 23/12/2026 (Sỹ Anh: "gộp quy chế vào mục kế toán") — trước là mục riêng 📜 Quy chế dưới Chấm công
    // (30/11/2026). Văn bản "Cơ chế MKT" vẫn AI ĐĂNG NHẬP CŨNG ĐỌC (access "personal"): nhân viên thấy mục Kế toán nhưng
    // trong đó chỉ có Cơ chế MKT — vì thế mục để `folder` (luôn hiện hàng mục con, người chỉ thấy một mục vẫn biết đang ở
    // đâu) và tab này `landing: false`. Thêm văn bản quy chế mới: thêm một dòng cùng kiểu ngay dưới nó.
    //   • Tiền COD về: tiền VÀO — sao kê NAZA từng kỳ, đối chiếu ngân hàng, tỷ giá.
    //   • Thanh toán quảng cáo: tiền RA — file thanh toán TKQC đối chiếu sao kê thẻ. Thẻ và
    //     TKQC chạy chung cả công ty, không chia được theo team → chỉ giám đốc (CHI_GIAM_DOC).
    // Không gọi là "Chi phí quảng cáo": trùng tên tab trong mục Quảng cáo (tiêu bao nhiêu,
    // ROAS) — trùng tên là sớm muộn có người đem số đối soát đi tính ROAS.
    //   • Lãi lỗ (04/11/2026) đứng ĐẦU mục: kết quả kinh doanh đủ mọi khoản — doanh số → doanh
    //     thu (kiện giao thật, kiện đang đi theo tỉ lệ giao) → giá vốn → chi phí 3PL → chi phí
    //     khai thác (ads + vận hành) → lợi nhuận sau cùng.
    //   • Tính biên lợi nhuận (28/11/2026; gộp vào đây 23/12/2026, Sỹ Anh: "tính biên độ lợi nhuận cho vào mục kế toán" —
    //     trước là mục riêng 🧮 dưới Chấm công): bảng tính một combo COD trước khi chạy — giá bán theo nước (quy VNĐ), tiền
    //     hàng theo số lượng combo, phí FFM, tỷ lệ giao ước tính → biên lợi nhuận. Không đọc số bán thật, không theo kỳ;
    //     số mặc định từ talpha_rules.json (shipping_fees + margin_calculator).
    {
        id: "ke-toan", emoji: "💼", label: "Kế toán", folder: true,
        tabs: [
            { id: "income-statement", label: "Lãi lỗ", slug: "income-statement", access: "director", lockNote: "Số tiền chung cả công ty — Sỹ Anh chốt 18/12/2026: mục Kế toán chỉ giám đốc" },
            { id: "cod-recon", label: "Tiền COD về", slug: "cod-recon", access: "director", lockNote: "Số tiền chung cả công ty — Sỹ Anh chốt 18/12/2026: mục Kế toán chỉ giám đốc" },
            { id: "ads-recon", label: "Thanh toán quảng cáo", slug: "ads-recon", access: "director", lockNote: "Thẻ và TKQC chạy chung cả công ty, không chia được theo team" },
            { id: "margin-calc", label: "Tính biên lợi nhuận", slug: "margin-calc", access: "director", lockNote: "Sỹ Anh chốt 18/12/2026: chỉ giám đốc" },
            { id: "mkt-policy", label: "Cơ chế MKT", slug: "mkt-policy", access: "personal", landing: false },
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
    // Tin nhắn & Chatbot (23/12/2026, Sỹ Anh: "tin nhắn với chatbot Sỹ Anh và AI chatbot thành 1 và tách thành 3 thư mục con"):
    // ba mục menu cũ 💬 Tin nhắn · 💁 Chatbot Sỹ Anh · 🧠 AI Chatbot gộp thành MỘT mục, mỗi mục cũ là một thư mục con — tab,
    // đường dẫn /talpha/<slug> và quyền từng tab giữ nguyên.
    sectioned({
        id: "tin-nhan", emoji: "💬", label: "Tin nhắn & Chatbot",
        sections: [
            // Tin nhắn (17/11/2026): hộp thư Pancake kéo về database 5 phút một lần — chỉ đọc; leader + giám đốc.
            { id: "tin-nhan", emoji: "💬", label: "Tin nhắn", tabs: [{ id: "messages", label: "Tin nhắn", slug: "messages" }] },
            // Chatbot Sỹ Anh (22/12/2026, docs/ai-chatbot/CHATBOT-SY-ANH.md): AI chat thay Botcake — chào khách mới, trả lời, nhắc
            // khách, bình luận. Dùng chung bộ máy với AI Chatbot bên dưới (nơi chỉnh sâu). Mặc định chỉ giám đốc.
            // Gọn còn HAI tab 28/12/2026 (Sỹ Anh: "bỏ đi: hàng chờ sale, nhật kí, page tích hợp vào tổng quan, các mục còn lại
            // vào mục mới là cài đặt chung"): Tổng quan = số hôm nay + quản lý page; Cài đặt chung = Luật chat chung (phần này
            // route chỉ trả cho giám đốc) + Chạy thử + Dạy AI. Nhật ký đầy đủ vẫn ở 🧠 AI Chatbot → Nhật ký AI. Đường dẫn cũ
            // (/talpha/chatbot-pages, chatbot-rules…) vẫn mở đúng chỗ — xem TAB_BY_SLUG.
            {
                id: "chatbot-sy-anh", emoji: "💁", label: "Chatbot Sỹ Anh",
                tabs: [
                    { id: "chatbot-overview", label: "Tổng quan", slug: "chatbot-overview" },
                    { id: "chatbot-settings", label: "Cài đặt chung", slug: "chatbot-settings" },
                ],
            },
            // AI Chatbot (25/11/2026, docs/ai-chatbot/): AI trả lời tin nhắn Pancake mà luật POS không xử lý — chỉ khi có dữ liệu.
            // Vai khác: tích ở /admin → Phân quyền (route tự lọc theo nước). Cài đặt AI: chỉ giám đốc. Sửa page: route tự chặn, chỉ giám đốc.
            // Camp → Sản phẩm bỏ 21/12/2026 (Tuân: trùng tab page) — chọn món cho camp ở Cài đặt theo page → "Sản phẩm & camp".
            // AI Learning bỏ 21/12/2026 (Tuân): câu AI chưa trả lời được xem ở Nhật ký AI → lọc "AI chưa trả lời được"; màn đó vẫn
            // là "Dạy AI" của Chatbot Sỹ Anh ở trên.
            {
                id: "ai-chatbot", emoji: "🧠", label: "AI Chatbot",
                tabs: [
                    { id: "ai-overview", label: "Tổng quan AI", slug: "ai-overview" },
                    { id: "ai-knowledge", label: "Cài đặt theo page", slug: "ai-knowledge" },
                    { id: "ai-logs", label: "Nhật ký AI", slug: "ai-logs" },
                    { id: "ai-settings", label: "Cài đặt chung", slug: "ai-settings", access: "director", lockNote: "Cài đặt AI dùng chung cho mọi page, mọi nước" },
                    // Khách hẹn mua sau (21/12/2026 — Tuân): AI ghi khi khách hẹn mua sau; Sale lên đơn đúng ngày, xong thì xoá.
                    { id: "ai-reservations", label: "Khách hẹn", slug: "ai-reservations" },
                    // Chăm khách (22/12/2026 — Tuân): khách tỷ lệ chốt cao + tin chào tối / sáng, tin nhắc chờ thông tin.
                    { id: "ai-nurture", label: "Chăm khách", slug: "ai-nurture" },
                ],
            },
        ],
    }),
    // Chấm công (20/11/2026): ai đăng nhập cũng thấy (PERSONAL_TABS) — tự chấm vào / ra, lịch tháng; giám đốc xem cả công ty.
    { id: "cham-cong", emoji: "🕒", label: "Chấm công", tabs: [{ id: "attendance", label: "Chấm công", slug: "attendance", access: "personal" }] },
];

/** Đường dẫn → tab, tab → (nhãn, đường dẫn, mục). */
export const TAB_BY_SLUG: Record<string, string> = {
    ...Object.fromEntries(NAV_GROUPS.flatMap(g => g.tabs.map(t => [t.slug, t.id]))),
    tracking: "product-delivery",   // link cũ của tab Theo dõi vận đơn (bỏ 17/12/2026)
    // Link cũ của Chatbot Sỹ Anh trước khi gọn còn 2 tab (28/12/2026) — màn Cài đặt chung đọc đường dẫn để mở đúng phần.
    "chatbot-pages": "chatbot-overview", "chatbot-queue": "chatbot-overview",
    "chatbot-rules": "chatbot-settings", "chatbot-test": "chatbot-settings", "chatbot-learning": "chatbot-settings",
    "chatbot-logs": "ai-logs",
};
export const TAB_INFO: Record<string, NavTab & { nhom: string }> = Object.fromEntries(
    NAV_GROUPS.flatMap(g => g.tabs.map(t => [t.id, { ...t, nhom: g.id }])));

/** Menu của một người: bỏ tab không được xem, rồi bỏ thư mục con / mục không còn tab nào. */
export function visibleGroups(visibleTabIds: Iterable<string>): NavGroup[] {
    const visible = new Set(visibleTabIds);
    const keep = (tabs: NavTab[]) => tabs.filter((t) => visible.has(t.id));
    return NAV_GROUPS
        .map((g) => ({
            ...g, tabs: keep(g.tabs),
            ...(g.sections ? { sections: g.sections.map((sec) => ({ ...sec, tabs: keep(sec.tabs) })).filter((sec) => sec.tabs.length > 0) } : {}),
        }))
        .filter((g) => g.tabs.length > 0);
}

/** Thư mục con chứa tab đang xem (mục không có thư mục con → null). */
export const sectionOf = (g: NavGroup, tabId: string): NavSection | null =>
    g.sections?.find((sec) => sec.tabs.some((t) => t.id === tabId)) ?? g.sections?.[0] ?? null;

/**
 * Trang mở đầu khi vào /talpha trần (hoặc vào một tab không được xem): tab ĐẦU TIÊN người đó thấy theo thứ tự menu, bỏ qua
 * tab `landing: false` khi còn tab khác.
 */
export function landingTabId(groups: NavGroup[]): string | null {
    const tabs = groups.flatMap((g) => g.tabs);
    return (tabs.find((t) => t.landing !== false) ?? tabs[0])?.id ?? null;
}

/** Tên thẻ trình duyệt của một đường dẫn tab. */
export function tabTitle(slug: string): string {
    const id = TAB_BY_SLUG[slug];
    return id ? `${TAB_INFO[id].label} · ANTALO` : "ANTALO Dashboard";
}
