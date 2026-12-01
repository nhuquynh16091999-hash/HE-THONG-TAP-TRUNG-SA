// Lệnh gõ trong nhóm (Telegram từ 30/11/2026 — bấm nút dưới tin cũng chạy đúng các lệnh này). Sỹ Anh chốt 15/09/2026: tự động CHỈ gửi mốc 8h30, còn lại
// gửi "khi có ai đó yêu cầu". Hàm thuần — chữ người gõ → việc bot phải làm — không đụng
// mạng, không đụng Telegram, để test được.
//
//   /baocao               đưa TIN NGÀY (một tin nhiều màn, mọi thị trường) xuống cuối nhóm
//   /baocao homqua        số hôm qua          /baocao 14/09   số ngày đó
//   /baocao Lộc           chi tiết campaign của một người (ghép ngày: /baocao homqua Lộc)
//   /baocao team          chỉ số TỔNG TEAM, không kèm campaign
//   /canhbao              camp đốt tiền 0 tin nhắn + chi tiêu bất thường, ngay lúc gõ
//   /vandon               vận đơn cần xử lý của nước của nhóm (nhóm "ADS + VẬN ĐƠN <nước>", 08/10/2026)
//   /vandon sg · tw · uae · jp · vn   (dòng lệnh) chọn nước
//   /gio                  tin mỗi giờ (ads + tin nhắn Pancake + đơn theo page) ngay lúc gõ — nước có moiGio
//   /bot                  cách dùng
// Có dấu hay không dấu, hoa hay thường đều được. Không bắt đầu bằng "/" → không phải lệnh,
// bot im — tin báo cáo của chính bot cũng đi qua đây nên điều này là bắt buộc.
const { B, I, F } = require("./tg_text");
const { RULES } = require("./rules");

const stripAccents = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
const compact = (s) => stripAccents(s).replace(/[\s.]/g, "");

// Tên nước gõ sau /vandon → mã shop (TW, SG…). Sinh từ talpha_rules.json: mã shop, khoá nước, tên
// hiển thị và mọi cách viết ở market_aliases (04/11/2026) — thêm nước ở config là lệnh nhận ngay.
const MARKET_BY_NAME = (() => {
    const mk = RULES.markets || {};
    const shopCode = (v) => (v && typeof v === "object" && v.shop_label ? String(v.shop_label).toUpperCase() : null);
    const out = {};
    for (const [key, v] of Object.entries(mk)) {
        if (shopCode(v)) for (const name of [v.shop_label, key, v.display]) if (name) out[compact(name)] = shopCode(v);
    }
    for (const [name, key] of Object.entries(RULES.market_aliases || {})) {
        if (!name.startsWith("_") && shopCode(mk[key])) out[compact(name)] = shopCode(mk[key]);
    }
    return out;
})();

const COMMAND_ALIASES = {
    baocao: "baocao", bc: "baocao",
    canhbao: "canhbao", cb: "canhbao",
    vandon: "vandon", vd: "vandon",
    gio: "gio",
    bot: "trogiup", lenh: "trogiup", help: "trogiup",
};

function dayBefore(today) {
    const d = new Date(today + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
}

/**
 * @param text   chữ người gõ
 * @param today  "YYYY-MM-DD" giờ VN
 * @param nguoi  [{ key: "Loc", ten: "Lộc" }, …] — marketer đang khai trong rules
 * @returns null (không phải lệnh) · { lenh: "canhbao" | "trogiup" }
 *        · { lenh: "baocao", ngay, homNay, loc: null | "team" | "chitiet" | tên hiển thị } · { loi }
 */
function parseCommand(text, { today, nguoi: marketers = [] }) {
    const s = String(text || "").trim();
    if (!s.startsWith("/")) return null;
    const [head, ...rest] = s.split(/\s+/);
    const command = COMMAND_ALIASES[stripAccents(head.slice(1))];
    if (!command) return null;
    if (command === "vandon") {
        const market = compact(rest.join(" "));
        if (!market) return { lenh: command };
        if (MARKET_BY_NAME[market]) return { lenh: command, nuoc: MARKET_BY_NAME[market] };
        // Mang theo lenh "vandon" để lỗi được trả lời ở nhóm VẬN ĐƠN (lỗi trơn bị bỏ ở đó).
        return { lenh: command, loi: `Không hiểu "${rest.join(" ")}". Gõ /vandon (vận đơn của nước của nhóm này).` };
    }
    if (command !== "baocao") return { lenh: command };

    const original = rest.join(" ");
    let remainder = ` ${stripAccents(original)} `;
    let date = today;
    if (/\bhom\s*qua\b/.test(remainder)) {
        date = dayBefore(today);
        remainder = remainder.replace(/\bhom\s*qua\b/, " ");
    } else if (/\bhom\s*nay\b/.test(remainder)) {
        remainder = remainder.replace(/\bhom\s*nay\b/, " ");
    }
    const d = remainder.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/);
    if (d) {
        const iso = `${d[3] || today.slice(0, 4)}-${d[2].padStart(2, "0")}-${d[1].padStart(2, "0")}`;
        const parsedDate = new Date(iso + "T00:00:00Z");
        if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== iso) {
            return { loi: `Ngày "${d[0]}" không có thật. Viết kiểu /baocao 14/09.` };
        }
        if (iso > today) return { loi: `Ngày ${d[0]} chưa tới — chưa có số.` };
        date = iso;
        remainder = remainder.replace(d[0], " ");
    }

    const scopeText = remainder.replace(/\s+/g, " ").trim();
    let scope = null;
    if (scopeText) {
        if (["team", "tong", "tongteam"].includes(compact(scopeText))) scope = "team";
        // /baocao chitiet: bản đủ kèm chi tiết từng camp (nút "📋 Chi tiết camp" dưới thẻ ngày, 30/11/2026).
        else if (["chitiet", "camp", "chitietcamp", "day du", "daydu"].map(compact).includes(compact(scopeText))) scope = "chitiet";
        else {
            const match = marketers.find((n) => compact(n.ten) === compact(scopeText) || compact(n.key) === compact(scopeText));
            if (!match) return { loi: `Không hiểu "${original}". Gõ /bot xem cách dùng.` };
            scope = match.ten;
        }
    }
    return { lenh: command, ngay: date, homNay: date === today, loc: scope };
}

function adsHelpMessage({ at, toi: eveningAt, nguoi: marketers = [] } = {}) {
    const example = marketers[0] ? marketers[0].ten : "Lộc";
    return `🤖 ${B("Bot TALPHA — báo cáo ads")}\n`
        + `Tự gửi ${at || "08:30"} (kết quả hôm qua)${eveningAt ? ` và ${eveningAt} (kết quả hôm nay)` : ""}: số tổng, theo nước, xếp hạng và chi tiết từng camp.\n\n`
        + `${B("Gõ trong nhóm để lấy số:")}\n`
        + `• /baocao — số đang chạy hôm nay (1 tin)\n`
        + `• /baocao homqua — số hôm qua\n`
        + `• /baocao 14/09 — số một ngày\n`
        + `• /baocao ${example} — chi tiết campaign của một người (ghép được: /baocao homqua ${example})\n`
        + `• /baocao team — chỉ số TỔNG TEAM\n`
        + `• /canhbao — camp đốt tiền không ra tin nhắn, chi tiêu bất thường\n`
        + `${I("Có dấu hay không dấu đều được.")}`;
}

function shipmentHelpMessage({ at, toi: eveningAt, nuoc: market, nguon: source } = {}) {
    return `📦 ${B(`Bot TALPHA — vận đơn${market ? ` ${market}` : ""}`)}\n`
        + `Tự gửi ${at || "08:30"}: hôm qua ra sao + khách phải gọi, nhắn hôm nay (đủ tên, SĐT, chỗ lấy hàng, tin nhắn soạn sẵn).\n`
        + (eveningAt ? `Tự gửi ${eveningAt}: hôm nay làm được gì — khách đã lấy chưa, khách còn treo sang mai.\n` : "")
        + `Trạng thái lấy từ ${source || "bảng đối tác + 17TRACK"} (cập nhật 6h và 21:30).\n\n`
        + `${B("Gõ trong nhóm:")}\n`
        + `• /vandon — danh sách mới nhất ngay lúc gõ\n`
        + `• /bot — cách dùng\n`
        + `${I("Có dấu hay không dấu đều được.")}`;
}

/**
 * Tin hướng dẫn của nhóm MỘT nước — lệnh /bot và tin giới thiệu khi bot mới vào nhóm.
 * @param o { nuoc: {ten, flag, sapChay}, at, capNhat (chữ lịch tự cập nhật | ""), coPage, vanDon: {at, toi, nguon} | null, nguoi }
 */
function marketHelpMessage({ nuoc: market, at, vanDon: shipmentCfg, nguoi: marketers = [], coPage: hasPageView = false, capNhat: refresh = "" } = {}) {
    const example = marketers[0] ? marketers[0].ten : "Lộc";
    const marketTitle = market ? `${market.flag} ${market.ten}` : "";
    const lines = [
        `🤖 ${B(`BOT BÁO CÁO · ${marketTitle}`)}`,
        I(`Nhóm này chỉ nhận số của ${marketTitle}.`),
        "",
        B("🗓 MỖI NGÀY MỘT TIN"),
        `Một tin duy nhất gộp ${B("ads + vận đơn")} của ${marketTitle}: gửi ${at || "08:30"} (lần duy nhất trong ngày nhóm nghe chuông)`
            + `${refresh ? `, sau đó ${refresh} bot ${B("tự cập nhật tại chỗ")}` : ""} — không bắn thêm tin.`,
        F("📊", "Ads", `số hôm nay đang chạy (▲▼ so cùng giờ hôm qua)${market && market.sapChay ? "" : ", xếp hạng từng người"}, kết quả hôm qua, camp đốt tiền.`),
    ];
    if (market && market.sapChay) lines.push(I(`${market.ten} chưa nối shop POS — tin chỉ có tiền ads và tin nhắn, chưa có đơn/doanh số.`));
    lines.push(shipmentCfg
        ? F("📦", "Vận đơn", `số hôm qua · hôm nay, bao nhiêu khách phải gọi / nhắn, vài khách gấp nhất; trạng thái lấy từ ${shipmentCfg.nguon || "bảng đối tác + 17TRACK"}.`)
        : `📦 ${I(`Vận đơn ${market ? market.ten : "nước này"} chưa theo dõi — làm khi có đơn và biết hãng giao.`)}`);
    lines.push("", B("🔘 NÚT DƯỚI TIN — bấm là CHÍNH tin đó đổi màn, không sinh tin mới"),
        `• 📊 Tổng quan${shipmentCfg ? " · 📦 Vận đơn (danh sách khách + câu nhắn soạn sẵn; dài thì lật trang ◀ ▶)" : ""} · 📋 Camp · 🔥 Đốt tiền · 📅 Hôm qua${hasPageView ? " · ⏰ Theo page" : ""}`);
    lines.push("", B("⌨️ GÕ TRONG NHÓM — trả lời bằng một tin riêng, đứng yên khi người khác bấm nút"),
        "• /baocao — đưa tin hôm nay xuống cuối nhóm (tin cũ tự xoá)",
        "• /baocao chitiet — bản đủ kèm chi tiết từng camp · /baocao homqua · /baocao 14/09 — một ngày đã qua",
        `• /baocao ${example} — chi tiết campaign của một người · /baocao team — chỉ số tổng`,
        "• /canhbao — camp đốt tiền không ra tin nhắn");
    if (shipmentCfg) lines.push("• /vandon — danh sách khách cần gọi, nhắn + câu nhắn soạn sẵn",
        "• /phutrach — tin nhắc tên (@) người gõ lệnh này ở phần vận đơn");
    if (hasPageView) lines.push("• /gio — ads, tin nhắn Pancake, đơn theo từng page");
    // Telegram chỉ coi chữ không dấu sau "/" là lệnh (và chỉ chuyển lệnh cho bot) — tên lệnh gõ không dấu; phần sau lệnh thì tuỳ.
    lines.push("", I("Số điện thoại, mã vận đơn, tên camp, câu nhắn khách: chạm vào là chép. Tên lệnh gõ không dấu (gõ / là hiện danh sách); phần sau lệnh có dấu hay không đều được."));
    return lines.join("\n");
}

// ─── NHÓM CHUNG (01/12/2026): một nhóm nhận số của nhiều nước ───
/**
 * Tách tên nước khỏi lệnh gõ: "/vandon tw" → { nuoc: "TW", text: "/vandon" } · "/baocao việt nam homqua" → { nuoc: "VN", text: "/baocao homqua" }.
 * Chỉ nhận nước có trong `codes` (các nước của nhóm); nhận mọi cách viết của talpha_rules.json (mã shop, tên, market_aliases).
 * Không có tên nước → { nuoc: null, text: lệnh nguyên }.
 */
function splitMarket(text, codes = []) {
    const words = String(text || "").trim().split(/\s+/);
    const allowed = new Set(codes.map((c) => String(c).toUpperCase()));
    for (const size of [2, 1]) {                       // hai chữ trước: "uae ldp", "việt nam" không bị bắt thành "uae", "việt"
        for (let i = 1; i + size <= words.length; i++) {
            const code = MARKET_BY_NAME[compact(words.slice(i, i + size).join(" "))];
            if (code && allowed.has(code)) return { nuoc: code, text: [...words.slice(0, i), ...words.slice(i + size)].join(" ") };
        }
    }
    return { nuoc: null, text: String(text || "").trim() };
}

/** Tin hướng dẫn của NHÓM CHUNG. @param o { cacNuoc: [{ma, ten, flag}], at, capNhat ("mỗi giờ (phút 30, …)" | ""), nguoi, coVanDon, coMoiGio } */
function sharedHelpMessage({ cacNuoc: markets = [], at, capNhat: refresh = "", nguoi: marketers = [], coVanDon: hasShipments = true, coMoiGio: hasHourly = false } = {}) {
    const example = marketers[0] ? marketers[0].ten : "Lộc";
    const code = markets[0] ? markets[0].ma.toLowerCase() : "tw";
    const lines = [
        `🤖 ${B("BOT BÁO CÁO · TẤT CẢ THỊ TRƯỜNG")}`,
        I(`Nhóm này nhận số của ${markets.length} thị trường: ${markets.map((n) => `${n.flag} ${n.ten}`).join(" · ")}.`),
        "",
        B("🗓 MỖI NGÀY MỘT TIN"),
        `Một tin duy nhất gộp ${B("ads + vận đơn")} của mọi thị trường: gửi ${at || "08:30"} (lần duy nhất trong ngày nhóm nghe chuông)`
            + `${refresh ? `, sau đó ${refresh} bot ${B("tự cập nhật tại chỗ")}` : ""} — không bắn thêm tin.`,
        "",
        B("🔘 NÚT DƯỚI TIN — bấm là CHÍNH tin đó đổi màn, không sinh tin mới"),
        "• 📊 Ads tổng — số tổng của mọi thị trường: hôm nay (▲▼ so cùng giờ hôm qua) và hôm qua. Tin mở ở màn này mỗi sáng",
        ...(hasShipments ? ["• 📦 Vận đơn tổng — số tổng: đơn giao / lấy xong, hàng đang đi, khách cần gọi (số sau tên thị trường trên nút = khách cần gọi)"] : []),
        `• ${markets.slice(0, 3).map((n) => `${n.flag} ${n.ten}`).join(" · ")}${markets.length > 3 ? " …" : ""} — vào riêng một thị trường (số của từng thị trường chỉ nằm ở đây)`,
        `• Trong một thị trường: 📊 Tổng quan${hasShipments ? " · 📦 Vận đơn (danh sách khách + câu nhắn soạn sẵn; dài thì lật trang ◀ ▶)" : ""} · 📋 Camp · 🔥 Đốt tiền · 📅 Hôm qua${hasHourly ? " · ⏰ Theo page" : ""}; ⬅️ Tổng để quay lại`,
        I("Cả nhóm nhìn chung một tin: người này bấm sang màn khác thì người kia cũng thấy tin đổi. Cần một danh sách đứng yên thì gõ lệnh."),
        "",
        B("⌨️ GÕ TRONG NHÓM — trả lời bằng một tin riêng; thêm tên thị trường sau lệnh"),
        "• /baocao — đưa tin hôm nay xuống cuối nhóm (tin cũ tự xoá)",
        `• /baocao ${code} — bản đủ của một thị trường kèm chi tiết từng camp · /baocao ${code} homqua · /baocao ${code} 14/09`,
        `• /baocao ${code} ${example} — chi tiết campaign của một người · /baocao ${code} team — chỉ số tổng`,
        `• /canhbao ${code} — camp đốt tiền không ra tin nhắn`,
    ];
    if (hasShipments) lines.push(`• /vandon ${code} — danh sách khách cần gọi, nhắn + câu nhắn soạn sẵn`,
        `• /phutrach ${code} — tin nhắc tên (@) người gõ lệnh ở phần vận đơn của thị trường đó`);
    if (hasHourly) lines.push("• /gio jp — số theo từng page (thị trường có bật)");
    lines.push("", I(`Tên thị trường gõ kiểu nào cũng được: ${markets.map((n) => n.ma.toLowerCase()).join(" · ")}, hoặc tên đầy đủ (đài loan, singapore…). Số điện thoại, tên camp, câu nhắn khách: chạm vào là chép.`));
    return lines.join("\n");
}

module.exports = { parseCommand, adsHelpMessage, shipmentHelpMessage, marketHelpMessage, sharedHelpMessage, splitMarket, dayBefore, stripAccents };
