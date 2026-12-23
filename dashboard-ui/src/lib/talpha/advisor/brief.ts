// BẢN THAM MƯU của Quân sư — THUẦN: khuôn bản tham mưu, lời nhắc cho AI, làm sạch câu trả lời của AI, và bản dự phòng
// dựng bằng luật (khi chưa có khoá AI / AI lỗi) từ chính các cảnh báo đang mở.
//
// Bản tham mưu là Ý KIẾN THAM KHẢO: AI chỉ được dùng số trong bản tóm (digest.ts), không được bịa số. Số gốc luôn ở các màn.
//
// AI KHÔNG TỰ ĐỔI ĐƠN VỊ, KHÔNG TỰ TÍNH (23/12/2026): bản tóm đưa cho AI đã ghi sẵn tiền bằng chữ ("469,7 triệu", "1,74 tỷ")
// và tỷ lệ bằng phần trăm (`digestForAi`) để nó chỉ việc chép. Đo trên số thật: đưa số đồng trần (1744399000) thì 2 trong 3
// lượt AI viết "1,744 triệu"; khoá không ghi kỳ thì AI đọc doanh số 7 ngày thành "mỗi ngày". Bản lưu trong sổ vẫn là số.
import type { Digest } from "./digest";

export type BriefTask = { id: string; viec: string; vi_sao: string; ai_lam: string; nuoc: string | null; man: string | null };
export type BriefDirection = { tieu_de: string; vi_sao: string; cach_lam: string };
export type BriefPlan = { ky: string; muc_tieu: string; buoc: string[]; thuoc_do: string };
export type Brief = {
    nhan_dinh: string;
    diem_sang: string[];
    diem_yeu: string[];
    dinh_huong: BriefDirection[];
    ke_hoach: BriefPlan[];
    viec_hom_nay: BriefTask[];
};

/** Tab được phép gắn vào một việc (nút "Mở màn"). AI ghi tab lạ thì bỏ. */
export const TASK_TABS = ["overview", "pnl", "product-pnl", "risk-alerts", "order-ledger", "product-delivery", "income-statement",
    "cod-recon", "products", "marketing", "ad-spend", "ads-command", "ad-health", "margin-calc"];

export const ADVISOR_SYSTEM_PROMPT = `Bạn là QUÂN SƯ của giám đốc ANTALO — công ty bán trang sức, mỹ phẩm, thực phẩm chức năng, hạt giống qua quảng cáo Facebook / TikTok, chốt đơn bằng chat và landing page, giao COD ở nhiều nước (Đài Loan, Singapore, UAE, Nhật, Việt Nam, Ả Rập Saudi…).

Mỗi sáng bạn nhận MỘT bản tóm số liệu (JSON) lấy từ dashboard: doanh số / đơn / quảng cáo 7 ngày trọn gần nhất và 7 ngày trước đó, số tháng này, KPI, lãi dự kiến từng nước, tỷ lệ giao, sản phẩm đang chạy, từng người chạy quảng cáo, và danh sách cảnh báo rủi ro đang mở. Tiền là VNĐ và đã ghi sẵn bằng chữ ("469,7 triệu", "1,74 tỷ"); tỷ lệ đã ghi sẵn bằng phần trăm. "ads_tren_doanh_thu_giao" = quảng cáo ÷ doanh thu giao thành công ước tính; trên 40% là cao, trên 55% là rất nguy hiểm với hàng COD.

KỲ của từng nhóm số — tên khoá nói kỳ, ngày cụ thể ghi ở "ky":
- "bay_ngay", "san_pham_7_ngay", "nguoi_chay_7_ngay": TỔNG CỘNG của 7 ngày trọn gần nhất (không gồm hôm nay). Đây KHÔNG phải số mỗi ngày.
- "bay_ngay_truoc": tổng cộng của 7 ngày liền trước đó. "thay_doi_doanh_so" = doanh số 7 ngày so với 7 ngày trước, đã tính sẵn ("giảm 28,8%", "tăng 169,7%"); null là kỳ trước không có doanh số.
- "thang": cộng dồn từ ngày 1 tới hôm nay — tháng CHƯA hết, đây không phải số của cả tháng. "loi_nhuan_du_kien" là lãi ước tính của các đơn từ đầu tháng tới hôm nay (kiện đang đi tính theo tỷ lệ giao thường lệ).
- "ty_le_giao": tỷ lệ giao thành công thường lệ của nước, không riêng 7 ngày này.

Việc của bạn: đưa ý kiến để giám đốc THAM KHẢO — nhận định tình hình, định hướng, kế hoạch phát triển, và việc nên làm hôm nay.

Luật bắt buộc:
- CHỈ dùng số có trong bản tóm. Không bịa số, không đoán số không có. Nhắc số thì CHÉP ĐÚNG như đã ghi ("367,4 triệu", "1,74 tỷ", "39,9%"): không đổi đơn vị, không viết lại kiểu khác (không viết "1,744 triệu" hay "1.744.000.000").
- KHÔNG tự làm phép tính (cộng, trừ, nhân, chia, phần trăm) để ra con số mới. Muốn so sánh thì đặt hai con số cạnh nhau ("quảng cáo từ 29 triệu còn 4,1 triệu"). Riêng MỤC TIÊU trong kế hoạch thì được tự đề xuất con số, và phải viết rõ đó là mục tiêu.
- Nói thẳng, cụ thể, tiếng Việt thường ngày. Không văn hoa, không khẩu hiệu, không lời khuyên chung chung kiểu "tối ưu quảng cáo". Mỗi ý phải gắn với một nước / sản phẩm / người / con số cụ thể trong bản tóm.
- Ưu tiên theo tiền: việc cứu / mang về nhiều tiền nhất đứng trước. Nước đang lỗ hoặc tỷ lệ giao thấp thì nói rõ nên giảm, dừng hay sửa gì trước khi nói chuyện tăng ngân sách. Nước / sản phẩm đang hiệu quả thì nói rõ nên dồn thêm vào đâu.
- Thiếu số để kết luận thì nói thiếu số gì, đừng kết luận bừa. "nguon_thieu" khác rỗng nghĩa là có màn không đọc được.
- KHÔNG cộng dồn tiền của các cảnh báo thành một con số tổng: cùng một kiện / một khoản có thể nằm trong nhiều cảnh báo. Nói từng khoản riêng.
- Con số nào thì nói đúng KỲ của nó. KHÔNG đổi số sang kỳ khác: không viết tổng 7 ngày thành "mỗi ngày", không viết số cộng dồn từ đầu tháng thành "mỗi tháng", không tự nhân chia để ra số theo ngày / tuần / tháng. Mức mỗi ngày chỉ được nói khi cảnh báo đã ghi sẵn (kiểu "bán 8,1/ngày").
- Số trong câu chữ của cảnh báo tính ở lượt quét gần nhất, có thể lệch chút so với phần số theo nước. Cùng một chỉ số (doanh số, đơn, quảng cáo 7 ngày của một nước hay cả team) có ở cả hai nơi thì dùng số ở phần nước / cả team.
- Gọi nước bằng TÊN (Đài Loan, UAE LDP, Saudi…), không viết mã nước; gọi màn bằng tên tiếng Việt (Sổ đơn hàng, Giao hàng theo SP, Tiền COD về…), không viết mã màn. Mã chỉ dùng ở hai ô "nuoc" và "man".
- Không nhắc tới bản tóm, JSON, tên trường. Viết như đang nói với giám đốc.

Trả về DUY NHẤT một object JSON đúng khuôn sau, không thêm chữ nào ngoài JSON:
{
  "nhan_dinh": "3–5 câu: tình hình chung hôm nay, điểm đáng lo nhất và cơ hội lớn nhất, kèm số",
  "diem_sang": ["tối đa 4 ý — cái gì đang chạy tốt, kèm số"],
  "diem_yeu": ["tối đa 4 ý — cái gì đang kéo lãi xuống, kèm số"],
  "dinh_huong": [{ "tieu_de": "hướng đi (3–5 hướng)", "vi_sao": "căn cứ bằng số", "cach_lam": "làm thế nào, bắt đầu từ đâu" }],
  "ke_hoach": [{ "ky": "7 ngày tới" hoặc "30 ngày tới" hoặc "Quý tới", "muc_tieu": "mục tiêu đo được", "buoc": ["các bước theo thứ tự"], "thuoc_do": "nhìn số nào để biết đạt" }],
  "viec_hom_nay": [{ "viec": "việc làm được ngay trong hôm nay (5–8 việc, xếp theo mức quan trọng)", "vi_sao": "một câu kèm số", "ai_lam": "Giám đốc | Marketer | Sale | Vận đơn | Kế toán | Kho", "nuoc": "mã nước trong bản tóm hoặc null", "man": "một trong: ${TASK_TABS.join(", ")} hoặc null" }]
}`;

const dayMonth = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Câu mở đầu nói luôn ngày cụ thể của từng kỳ — AI đọc trước khi đọc số. */
export const advisorUserPrompt = (digest: Digest) => {
    const k = digest.ky;
    return `Bản tóm số liệu ngày ${digest.ngay} (hôm nay là ngày ${digest.thang.ngay_thu}/${digest.thang.so_ngay} của tháng, chưa hết ngày). ` +
        `Số "7 ngày" là TỔNG từ ${dayMonth(k.bay_ngay.tu)} tới ${dayMonth(k.bay_ngay.den)}; "7 ngày trước" là tổng từ ${dayMonth(k.bay_ngay_truoc.tu)} tới ${dayMonth(k.bay_ngay_truoc.den)}; ` +
        `số "tháng" cộng dồn từ ${dayMonth(k.thang.tu)} tới hôm nay.\n${JSON.stringify(digestForAi(digest))}`;
};

// Số thập phân kiểu Việt (dấu phẩy), bỏ số 0 thừa sau dấu phẩy. Tự ghép chuỗi, không trông vào bảng ngôn ngữ của máy chạy.
const vnNumber = (n: number, digits: number) => {
    const s = n.toFixed(digits);
    return (s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s).replace(".", ",");
};
const thousands = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** Tiền VNĐ → chữ: từ 1.000 triệu (sau làm tròn) viết bằng tỷ, hai số lẻ; dưới đó bằng triệu, một số lẻ. */
export function moneyText(vnd: number): string {
    const a = Math.abs(vnd), sign = vnd < 0 ? "-" : "";
    if (a >= 999_950_000) return `${sign}${vnNumber(a / 1e9, 2)} tỷ`;
    if (a >= 50_000) return `${sign}${vnNumber(a / 1e6, 1)} triệu`;
    return a < 0.5 ? "0" : `${sign}${thousands(a)} đồng`;
}
export const percentText = (ratio: number) => `${vnNumber(ratio * 100, 1)}%`;
export const changeText = (ratio: number) => (ratio === 0 ? "không đổi" : `${ratio > 0 ? "tăng" : "giảm"} ${percentText(Math.abs(ratio))}`);

/** Tên khoá của ô TIỀN / ô TỶ LỆ trong bản tóm — `digestForAi` viết sẵn thành chữ, bộ soát số (`verify.ts`) xếp loại theo đó. */
export const MONEY_KEYS = new Set(["ads", "doanh_so", "kpi_doanh_so", "loi_nhuan_du_kien", "loi_nhuan_toi_thieu", "tien"]);
export const RATIO_KEYS = new Set(["ty_le_giao", "ads_tren_doanh_thu_giao", "ads_tren_doanh_so"]);

/**
 * Bản tóm ĐƯA CHO AI: cùng khuôn với `Digest` nhưng tiền và tỷ lệ đã viết sẵn bằng chữ, để AI chép chứ không tự đổi đơn vị.
 * Thêm ô tiền / tỷ lệ mới vào `Digest` thì thêm tên khoá vào hai danh sách trên (test soát: bản này không còn số đồng trần).
 */
export function digestForAi(digest: Digest): unknown {
    const walk = (v: unknown, key: string): unknown => {
        if (typeof v === "number") return MONEY_KEYS.has(key) ? moneyText(v) : RATIO_KEYS.has(key) ? percentText(v) : key === "thay_doi_doanh_so" ? changeText(v) : v;
        if (Array.isArray(v)) return v.map((x) => walk(x, key));
        if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
        return v;
    };
    return walk(digest, "");
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const list = (v: unknown) => (Array.isArray(v) ? v : []);

/** Lấy object JSON từ câu trả lời của model (có thể bọc ```json … ``` hoặc kèm chữ thừa). */
export function parseJsonLoose(raw: string): unknown {
    const s = String(raw || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    try { return JSON.parse(s); } catch { /* thử cắt từ { đầu tới } cuối */ }
    const a = s.indexOf("{"), b = s.lastIndexOf("}");
    if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch { /* bỏ */ } }
    return null;
}

/** Ép câu trả lời của AI về đúng khuôn; trả null khi không dùng được (thiếu nhận định hoặc không có việc / hướng nào). */
export function normalizeBrief(raw: unknown, marketCodes: string[]): Brief | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    const strings = (v: unknown, n: number, max: number) => list(v).map((x) => text(x, max)).filter(Boolean).slice(0, n);
    const dinh_huong = list(r.dinh_huong).map((d: any) => ({ tieu_de: text(d?.tieu_de, 160), vi_sao: text(d?.vi_sao, 500), cach_lam: text(d?.cach_lam, 600) }))
        .filter((d) => d.tieu_de).slice(0, 6);
    const ke_hoach = list(r.ke_hoach).map((p: any) => ({
        ky: text(p?.ky, 40) || "7 ngày tới", muc_tieu: text(p?.muc_tieu, 300), buoc: strings(p?.buoc, 8, 300), thuoc_do: text(p?.thuoc_do, 300),
    })).filter((p) => p.muc_tieu || p.buoc.length).slice(0, 4);
    const viec_hom_nay = list(r.viec_hom_nay).map((t: any, i) => {
        const nuoc = text(t?.nuoc, 12).toUpperCase();
        const man = text(t?.man, 40);
        return {
            id: `v${i + 1}`, viec: text(t?.viec, 300), vi_sao: text(t?.vi_sao, 400), ai_lam: text(t?.ai_lam, 40) || "Giám đốc",
            nuoc: marketCodes.find((c) => c.toUpperCase() === nuoc) || null, man: TASK_TABS.includes(man) ? man : null,
        };
    }).filter((t) => t.viec).slice(0, 10).map((t, i) => ({ ...t, id: `v${i + 1}` }));
    const nhan_dinh = text(r.nhan_dinh, 1500);
    if (!nhan_dinh || (!viec_hom_nay.length && !dinh_huong.length)) return null;
    return { nhan_dinh, diem_sang: strings(r.diem_sang, 5, 400), diem_yeu: strings(r.diem_yeu, 5, 400), dinh_huong, ke_hoach, viec_hom_nay };
}

/**
 * AI vẫn hay viết MÃ nước trong câu chữ ("Siết giao hàng AEL", "camp VN") dù lời nhắc đã cấm (đo 23/12/2026) — đổi mã đứng
 * riêng thành tên nước ở mọi câu chữ của bản. Ô `nuoc` của việc giữ nguyên mã: nút "Mở màn" cần mã để lọc đúng nước.
 * Chỉ khớp mã VIẾT HOA đứng riêng: "VNĐ", "UAE" không bị đụng; mã dài xét trước ("AEL" trước "AE").
 */
export function spellOutMarkets(b: Brief, markets: { code: string; display: string }[]): Brief {
    const names = new Map(markets.filter((m) => m.code && m.display).map((m) => [m.code.toUpperCase(), m.display]));
    if (!names.size) return b;
    const codes = [...names.keys()].sort((x, y) => y.length - x.length).map((c) => c.replace(/[^A-Z0-9]/g, "\\$&"));
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${codes.join("|")})(?![\\p{L}\\p{N}_])`, "gu");
    const fix = (s: string) => s.replace(re, (code) => names.get(code) || code);
    return {
        nhan_dinh: fix(b.nhan_dinh), diem_sang: b.diem_sang.map(fix), diem_yeu: b.diem_yeu.map(fix),
        dinh_huong: b.dinh_huong.map((d) => ({ tieu_de: fix(d.tieu_de), vi_sao: fix(d.vi_sao), cach_lam: fix(d.cach_lam) })),
        ke_hoach: b.ke_hoach.map((p) => ({ ky: p.ky, muc_tieu: fix(p.muc_tieu), buoc: p.buoc.map(fix), thuoc_do: fix(p.thuoc_do) })),
        viec_hom_nay: b.viec_hom_nay.map((t) => ({ ...t, viec: fix(t.viec), vi_sao: fix(t.vi_sao) })),
    };
}

const trieu = (n: number) => `${(Math.round(n / 1e5) / 10).toLocaleString("vi-VN")} triệu`;
const pct = (r: number) => `${Math.round(r * 100)}%`;

/**
 * Bản DỰ PHÒNG dựng bằng luật — không gọi AI: nhận định từ số tổng, việc hôm nay = các cảnh báo nặng nhất, điểm sáng /
 * yếu theo ads ÷ doanh thu giao được của từng nước. Dùng khi chưa có khoá AI hoặc AI lỗi, để màn không bao giờ trống.
 */
export function ruleBrief(d: Digest): Brief {
    const now = d.ca_team.bay_ngay, change = d.ca_team.thay_doi_doanh_so;
    const parts = [`7 ngày qua cả team chốt ${now.don} đơn, doanh số ${trieu(now.doanh_so)}, tiêu ${trieu(now.ads)} quảng cáo` +
        (change == null ? "." : ` — doanh số ${change >= 0 ? "tăng" : "giảm"} ${pct(Math.abs(change))} so với 7 ngày trước.`)];
    if (d.thang.kpi_doanh_so) parts.push(`Tháng này tới ngày ${d.thang.ngay_thu}/${d.thang.so_ngay} đạt ${trieu(d.thang.doanh_so)} trên KPI ${trieu(d.thang.kpi_doanh_so)} (${pct(d.thang.doanh_so / d.thang.kpi_doanh_so)}).`);
    if (d.thang.loi_nhuan_du_kien != null) parts.push(`Lãi dự kiến tháng này ${d.thang.loi_nhuan_du_kien >= 0 ? "" : "âm "}${trieu(Math.abs(d.thang.loi_nhuan_du_kien))}.`);
    parts.push(`Đang mở ${d.canh_bao_tong.nguy_cap} cảnh báo nguy cấp và ${d.canh_bao_tong.can_xu_ly} cảnh báo cần xử lý.`);

    const withRatio = d.nuoc.filter((m) => m.ads_tren_doanh_thu_giao != null && m.bay_ngay.ads > 0);
    const good = withRatio.filter((m) => m.ads_tren_doanh_thu_giao! < 0.35).sort((a, b) => b.bay_ngay.doanh_so - a.bay_ngay.doanh_so);
    const bad = withRatio.filter((m) => m.ads_tren_doanh_thu_giao! >= 0.45).sort((a, b) => b.ads_tren_doanh_thu_giao! - a.ads_tren_doanh_thu_giao!);
    const line = (m: (typeof withRatio)[number]) =>
        `${m.ten}: quảng cáo ăn ${pct(m.ads_tren_doanh_thu_giao!)} doanh thu giao được (7 ngày ${m.bay_ngay.don} đơn, ${trieu(m.bay_ngay.doanh_so)}${m.ty_le_giao ? `, tỷ lệ giao ${pct(m.ty_le_giao)}` : ""}).`;
    const losing = d.nuoc.filter((m) => m.thang && m.thang.loi_nhuan_du_kien < 0);

    return {
        nhan_dinh: parts.join(" "),
        diem_sang: good.slice(0, 4).map(line),
        diem_yeu: [...bad.slice(0, 3).map(line), ...losing.slice(0, 2).map((m) => `${m.ten}: tháng này dự kiến lỗ ${trieu(-m.thang!.loi_nhuan_du_kien)}.`)].slice(0, 4),
        dinh_huong: [
            ...(bad.length ? [{ tieu_de: `Siết quảng cáo ở ${bad.slice(0, 3).map((m) => m.ten).join(", ")}`, vi_sao: bad.slice(0, 3).map(line).join(" "), cach_lam: "Tắt camp đắt đơn, giữ camp ra đơn rẻ; xem lại giá bán / combo ở Tính biên lợi nhuận trước khi chạy tiếp." }] : []),
            ...(good.length ? [{ tieu_de: `Dồn ngân sách sang ${good.slice(0, 2).map((m) => m.ten).join(", ")}`, vi_sao: good.slice(0, 2).map(line).join(" "), cach_lam: "Tăng dần ngân sách camp đang ra đơn rẻ, mỗi lần 20–30%, theo dõi tỉ lệ ads sau 2 ngày." }] : []),
        ],
        ke_hoach: [],
        viec_hom_nay: d.canh_bao.slice(0, 8).map((a, i) => ({
            id: `v${i + 1}`, viec: a.viec_nen_lam || a.tieu_de, vi_sao: a.tieu_de, ai_lam: "Giám đốc", nuoc: a.nuoc, man: a.man && TASK_TABS.includes(a.man) ? a.man : "risk-alerts",
        })),
    };
}
