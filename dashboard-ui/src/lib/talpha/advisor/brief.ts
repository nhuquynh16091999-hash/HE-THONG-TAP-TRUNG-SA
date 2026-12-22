// BẢN THAM MƯU của Quân sư — THUẦN: khuôn bản tham mưu, lời nhắc cho AI, làm sạch câu trả lời của AI, và bản dự phòng
// dựng bằng luật (khi chưa có khoá AI / AI lỗi) từ chính các cảnh báo đang mở.
//
// Bản tham mưu là Ý KIẾN THAM KHẢO: AI chỉ được dùng số trong bản tóm (digest.ts), không được bịa số. Số gốc luôn ở các màn.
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

Mỗi sáng bạn nhận MỘT bản tóm số liệu (JSON) lấy từ dashboard: doanh số / đơn / quảng cáo 7 ngày trọn gần nhất và 7 ngày trước đó, số tháng này, KPI, lãi dự kiến từng nước, tỷ lệ giao, sản phẩm đang chạy, từng người chạy quảng cáo, và danh sách cảnh báo rủi ro đang mở. Tiền là VNĐ. "ads_tren_doanh_thu_giao" = quảng cáo ÷ doanh thu giao thành công ước tính; trên 0,4 là cao, trên 0,55 là rất nguy hiểm với hàng COD.

Việc của bạn: đưa ý kiến để giám đốc THAM KHẢO — nhận định tình hình, định hướng, kế hoạch phát triển, và việc nên làm hôm nay.

Luật bắt buộc:
- CHỈ dùng số có trong bản tóm. Không bịa số, không đoán số không có. Nhắc số thì viết gọn kiểu "367 triệu", "41%".
- Nói thẳng, cụ thể, tiếng Việt thường ngày. Không văn hoa, không khẩu hiệu, không lời khuyên chung chung kiểu "tối ưu quảng cáo". Mỗi ý phải gắn với một nước / sản phẩm / người / con số cụ thể trong bản tóm.
- Ưu tiên theo tiền: việc cứu / mang về nhiều tiền nhất đứng trước. Nước đang lỗ hoặc tỷ lệ giao thấp thì nói rõ nên giảm, dừng hay sửa gì trước khi nói chuyện tăng ngân sách. Nước / sản phẩm đang hiệu quả thì nói rõ nên dồn thêm vào đâu.
- Thiếu số để kết luận thì nói thiếu số gì, đừng kết luận bừa. "nguon_thieu" khác rỗng nghĩa là có màn không đọc được.
- KHÔNG cộng dồn tiền của các cảnh báo thành một con số tổng: cùng một kiện / một khoản có thể nằm trong nhiều cảnh báo. Nói từng khoản riêng.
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

export const advisorUserPrompt = (digest: Digest) =>
    `Bản tóm số liệu ngày ${digest.ngay} (hôm nay là ngày ${digest.thang.ngay_thu}/${digest.thang.so_ngay} của tháng):\n${JSON.stringify(digest)}`;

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

const trieu = (n: number) => `${(Math.round(n / 1e5) / 10).toLocaleString("vi-VN")} triệu`;
const pct = (r: number) => `${Math.round(r * 100)}%`;

/**
 * Bản DỰ PHÒNG dựng bằng luật — không gọi AI: nhận định từ số tổng, việc hôm nay = các cảnh báo nặng nhất, điểm sáng /
 * yếu theo ads ÷ doanh thu giao được của từng nước. Dùng khi chưa có khoá AI hoặc AI lỗi, để màn không bao giờ trống.
 */
export function ruleBrief(d: Digest): Brief {
    const now = d.ca_team.bay_ngay, was = d.ca_team.bay_ngay_truoc;
    const change = was.doanh_so > 0 ? now.doanh_so / was.doanh_so - 1 : null;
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
