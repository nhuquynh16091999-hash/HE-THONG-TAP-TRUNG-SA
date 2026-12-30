// PHẦN AI CỦA AGENT CHỐT ĐƠN — THUẦN (có test): lời nhắc, chia lô, làm sạch câu trả lời, bản dự phòng dựng bằng luật.
// Hai bước: (1) AI đọc từng hội thoại, ghi vì sao khách rớt + bot sai ở đâu (ghi chú, nhớ lại theo mã băm nên hội thoại cũ
// không phải đọc lại); (2) AI gom ghi chú + số máy đếm thành bản đề xuất. AI KHÔNG được tự đếm: tỷ lệ % lạ thì bỏ cả câu.
// Câu trích, câu "nên nói", câu mẫu giữ NGUYÊN như AI viết, máy không soát (Sỹ Anh bảo bỏ khâu soát 31/12/2026) — mã dẫn chứng
// vẫn phải là mã của một hội thoại đã đọc, vì mã lạ thì không có hội thoại nào để mở.
import { DROP_LABELS, OUTCOME_LABELS, fnv, wellFormed, type ConvView, type Metrics } from "./analyze";

export type ConvNote = { hash: string; source: "ai" | "rule"; rot_o: string; ly_do: string; loi_bot: string; nen_noi: string; trich: string };
export const FIX_WHERE = ["kịch bản chào hàng", "luật chat của bot", "cài đặt bot", "quy trình sale", "sản phẩm, giá, landing page"] as const;
export type Priority = "cao" | "vừa" | "thấp";
export type Suggestion = {
    id: string; tieu_de: string; van_de: string; cach_sua: string; cau_mau: string[]; sua_o: string; uu_tien: Priority; ky_vong: string;
    /** Mã hội thoại dẫn chứng — đã lọc, chỉ còn mã có thật. */
    bang_chung: string[];
};
export type Report = { source: "ai" | "rule"; nhan_dinh: string; diem_manh: string[]; de_xuat: Suggestion[] };

const STAGES = ["chào hỏi", "báo giá", "tư vấn sản phẩm", "xử lý băn khoăn", "xin thông tin đặt hàng", "sau khi chốt", "không rớt"];
const str = (x: unknown, max: number) => (typeof x === "string" ? wellFormed(x.replace(/\s+/g, " ").trim().slice(0, max)) : "");
const squash = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const pct = (a: number, b: number) => (b > 0 ? `${String(Math.round((a / b) * 1000) / 10).replace(".", ",")}%` : "—");

// ─── Bước 1: đọc từng hội thoại ──────────────────────────────────────

export const NOTE_SYSTEM_PROMPT = `Bạn là chuyên gia marketing và sale chốt đơn qua tin nhắn Messenger, 10 năm bán hàng COD (trang sức, mỹ phẩm, sức khoẻ) cho khách ở UAE, Saudi, Nhật, Đài Loan, Singapore — phần lớn là người lao động xa nhà gốc Philippines, Indonesia, Việt Nam, mua bằng điện thoại, hay hỏi cộc lốc.

Bạn nhận một lô hội thoại giữa khách và chatbot của page. Ký hiệu: KHÁCH = khách; BOT = chatbot AI; PAGE = tin khác của page (sale người thật hoặc kịch bản tự động); [n ảnh] = ảnh đính kèm; [sđt] = số điện thoại đã che; (+2 giờ) = khoảng lặng. Dòng "kết cục" do máy đối chiếu đơn POS mà ra — tin nó, không đoán lại.

Với MỖI hội thoại, soi như một trưởng nhóm sale chấm bài nhân viên: khách muốn gì, tới bước nào thì rớt, câu nào của bot làm mất đơn (trả lời lạc câu hỏi, lặp bảng giá, không hỏi lại, không xin SĐT/địa chỉ đúng lúc, để khách chờ, sai ngôn ngữ, quá dài, không gỡ băn khoăn về giá / hàng thật / giao hàng…), và đúng chỗ đó nên nói câu gì.

Luật:
- Chỉ dựa vào chữ trong hội thoại. Không rõ thì ghi "không rõ", không suy diễn.
- "nen_noi" viết bằng đúng ngôn ngữ khách đang dùng, tối đa 2 câu ngắn, KHÔNG nêu giá / quà / giảm giá / chính sách nào chưa xuất hiện trong hội thoại.
- "trich" CHÉP NGUYÊN VĂN tối đa 120 ký tự liền nhau của tin then chốt (không sửa, không dịch, không thêm nhãn KHÁCH/BOT).
- Hội thoại có đơn: "rot_o" = "không rớt", "ly_do" ghi điều đã làm khách chốt.

Trả về DUY NHẤT JSON:
{"hoi_thoai":[{"ma":"mã hội thoại","rot_o":"một trong: ${STAGES.join(" | ")}","ly_do":"1 câu tiếng Việt","loi_bot":"1 câu tiếng Việt, không có lỗi thì để rỗng","nen_noi":"câu nên nói, không cần thì để rỗng","trich":"nguyên văn"}]}`;

const convBlock = (v: ConvView) => `### ${v.code} · ${v.page_name}${v.market ? ` · ${v.market}` : ""} · kết cục: ${OUTCOME_LABELS[v.outcome]}${v.drop ? ` (${DROP_LABELS[v.drop]})` : ""}\n${v.transcript}`;
export const noteUserPrompt = (batch: ConvView[]) => batch.map(convBlock).join("\n\n");

/** Hội thoại không có gì để AI đọc (khách chưa gõ chữ nào, hoặc page chưa trả lời câu nào) → ghi chú bằng luật. */
export const needsAi = (v: ConvView) => v.customer_msgs > 0 && v.bot_msgs + v.page_msgs > 0 && /KHÁCH: .*[\p{L}\p{N}]/u.test(v.transcript);
export function ruleNote(v: ConvView): ConvNote {
    const noReply = v.bot_msgs + v.page_msgs === 0;
    return {
        hash: v.hash, source: "rule", rot_o: v.outcome === "co_don" ? "không rớt" : "chào hỏi",
        ly_do: noReply ? "Khách nhắn nhưng page chưa trả lời câu nào." : "Khách chỉ gửi ảnh / biểu tượng, chưa gõ chữ.",
        loi_bot: noReply ? "Không ai trả lời khách." : "", nen_noi: "", trich: "",
    };
}

/** Chia lô theo số ký tự — mỗi lô một lượt gọi AI. */
export function batchConvs(views: ConvView[], maxChars: number, maxCount = 30): ConvView[][] {
    const out: ConvView[][] = [];
    let cur: ConvView[] = [], size = 0;
    for (const v of views) {
        const n = v.transcript.length + 120;
        if (cur.length && (size + n > maxChars || cur.length >= maxCount)) { out.push(cur); cur = []; size = 0; }
        cur.push(v); size += n;
    }
    if (cur.length) out.push(cur);
    return out;
}

/** Nhận ghi chú AI của một lô: bỏ mã không thuộc lô. Câu trích và câu "nên nói" giữ nguyên như AI viết. */
export function acceptNotes(raw: unknown, batch: ConvView[]): Record<string, ConvNote> {
    const rows = (raw as { hoi_thoai?: unknown } | null)?.hoi_thoai;
    const byCode = new Map(batch.map((v) => [v.code, v]));
    const out: Record<string, ConvNote> = {};
    for (const r of Array.isArray(rows) ? rows as Record<string, unknown>[] : []) {
        const v = byCode.get(str(r?.ma, 12).toUpperCase());
        if (!v || out[v.code]) continue;
        const stage = str(r.rot_o, 40).toLowerCase();
        const quote = str(r.trich, 160).replace(/^(KHÁCH|BOT|PAGE):\s*/i, "");
        const lyDo = str(r.ly_do, 300);
        if (!lyDo) continue;
        out[v.code] = {
            hash: v.hash, source: "ai", rot_o: STAGES.includes(stage) ? stage : "không rõ", ly_do: lyDo, loi_bot: str(r.loi_bot, 300),
            nen_noi: str(r.nen_noi, 400), trich: quote,
        };
    }
    return out;
}

// ─── Bước 2: bản đề xuất ─────────────────────────────────────────────

/** Số máy đếm, viết sẵn thành câu — AI chỉ được chép số từ đây. */
export function metricsText(m: Metrics): string[] {
    const f = m.funnel, o = m.outcomes, d = m.drops;
    const lines = [
        `Đọc ${m.convs} hội thoại bot đã chat${m.from ? `, từ ${m.from} tới ${m.to}` : ""}; ${m.open} hội thoại còn đang chat nên chưa tính, còn ${m.closed} hội thoại đã kết thúc.`,
        `Phễu trên ${m.closed} hội thoại đã kết thúc: ${f.khach_nhan} khách có nhắn → ${f.duoc_bao_gia} được báo giá → ${f.nhan_tiep_sau_gia} nhắn tiếp sau khi biết giá → ${f.de_sdt} để lại SĐT → ${f.co_don} có đơn POS.`,
        `Tỷ lệ chốt (có đơn POS trên hội thoại đã kết thúc): ${pct(f.co_don, m.closed)}. Tỷ lệ để lại SĐT: ${pct(f.de_sdt, m.closed)}.`,
        `Kết cục: ${o.co_don} có đơn; ${o.de_sdt} để SĐT nhưng chưa thấy đơn; ${o.chuyen_sale} chuyển sale mà chưa có SĐT; ${o.cho_tra_loi} khách hỏi câu cuối không ai trả lời; ${o.khach_im} khách im sau câu của page.`,
        `Chỗ rớt: ${d.chua_bao_gia} chưa kịp báo giá; ${d.sau_bao_gia} im ngay sau khi báo giá; ${d.dang_tu_van} đang hỏi thêm thì bỏ; ${d.luc_xin_thong_tin} bỏ lúc xin thông tin; ${d.co_sdt_chua_don} đã để SĐT nhưng chưa có đơn.`,
        `${m.repeated_convs} hội thoại page gửi lặp cùng một câu dài từ 2 lần; ${m.slow_convs} hội thoại có lần để khách chờ lâu${m.reply_median_seconds != null ? `; một nửa số lần page trả lời khách trong vòng ${m.reply_median_seconds} giây` : ""}.`,
    ];
    if (m.escalation_reasons.length) lines.push(`Lý do bot chuyển sale: ${m.escalation_reasons.map((r) => `${r.reason} (${r.convs} hội thoại)`).join("; ")}.`);
    for (const p of m.pages) lines.push(`Page ${p.page_name}${p.market ? ` (${p.market})` : ""}: ${p.convs} hội thoại, ${p.phone} để SĐT, ${p.orders} có đơn, ${p.silent_after_price} im ngay sau báo giá, ${p.unanswered} khách hỏi không ai trả lời.`);
    return lines;
}

export const REPORT_SYSTEM_PROMPT = `Bạn là chuyên gia marketing và sale chốt đơn qua tin nhắn, đang cố vấn cho giám đốc một công ty bán hàng COD (trang sức, mỹ phẩm, sức khoẻ) ở UAE, Saudi, Nhật, Đài Loan, Singapore. Chatbot AI của công ty tự chat với khách trên Messenger. Nhiệm vụ: chỉ ra vì sao bot chưa chốt được đơn và đề xuất sửa gì để tăng tỷ lệ chốt.

Bạn nhận JSON gồm: "so_lieu" (số máy đã đếm, viết thành câu), "ghi_chu" (nhận xét từng hội thoại: mã, page, kết cục, rớt ở đâu, vì sao, lỗi của bot, câu nên nói), "da_ap_dung" (đề xuất giám đốc đã làm rồi).

Cách làm: gom các ghi chú cùng một kiểu lỗi thành MỘT đề xuất. Ưu tiên lỗi gặp ở nhiều hội thoại và lỗi nằm sát lúc chốt (khách đã hỏi giá, đã chọn món, đã định đặt mà rớt). Mỗi đề xuất phải làm được ngay: nói rõ sửa câu nào thành câu gì, thêm luật gì cho bot, hay sale phải làm gì trong bao lâu.

Luật:
- "bang_chung" là mã hội thoại lấy từ "ghi_chu", ít nhất 2 mã (chỉ có 1 hội thoại thì ghi 1), tối đa 12. Không có hội thoại dẫn chứng thì không được nêu đề xuất đó.
- KHÔNG tự đếm, KHÔNG viết tỷ lệ % hay con số thống kê nào ngoài số chép đúng từ "so_lieu". Không hứa tăng bao nhiêu %.
- "cau_mau" là câu bot / sale nên nói, viết bằng ngôn ngữ khách dùng trong các hội thoại dẫn chứng, mỗi câu kèm nghĩa tiếng Việt trong ngoặc đơn. KHÔNG bịa giá, quà, giảm giá, chính sách. Nếu thấy cần ưu đãi mới thì viết rõ trong "cach_sua": "cần giám đốc quyết".
- Đừng lặp lại điều trong "da_ap_dung"; nếu lỗi đó vẫn còn ở hội thoại mới thì nói rõ là đã áp dụng mà vẫn gặp.
- Tiếng Việt thường ngày, câu ngắn, không thuật ngữ tiếng Anh, không nhắc JSON hay tên trường.

Trả về DUY NHẤT JSON:
{"nhan_dinh":"3–5 câu: bot đang mất đơn nhiều nhất ở đâu, vì sao","diem_manh":["tối đa 3 điều bot đang làm tốt, nên giữ"],"de_xuat":[{"tieu_de":"việc cần sửa, 1 câu","van_de":"đang sai thế nào, khách phản ứng ra sao","bang_chung":["mã"],"cach_sua":"sửa cụ thể thế nào","cau_mau":["tối đa 3 câu mẫu"],"sua_o":"một trong: ${FIX_WHERE.join(" | ")}","uu_tien":"cao | vừa | thấp","ky_vong":"làm xong thì điều gì đổi, đo bằng số nào trên màn này"}]}`;

export type Applied = { title: string; at: string };
export function reportUserPrompt(views: ConvView[], notes: Record<string, ConvNote>, lines: string[], applied: Applied[], maxSuggestions: number): string {
    return JSON.stringify({
        so_lieu: lines,
        so_de_xuat_toi_da: maxSuggestions,
        da_ap_dung: applied.map((a) => `${a.title} (làm ngày ${a.at.slice(0, 10)})`),
        ghi_chu: views.filter((v) => notes[v.code]).map((v) => {
            const n = notes[v.code];
            return { ma: v.code, page: v.page_name, ngay: v.last_at?.slice(0, 10), ket_cuc: OUTCOME_LABELS[v.outcome], rot_o: n.rot_o, vi_sao: n.ly_do, loi_bot: n.loi_bot || undefined, nen_noi: n.nen_noi || undefined };
        }),
    });
}

const PRIORITIES: Record<string, Priority> = { cao: "cao", "vừa": "vừa", vua: "vừa", "thấp": "thấp", thap: "thấp" };
const RANK: Record<Priority, number> = { cao: 0, "vừa": 1, "thấp": 2 };
/** Bỏ câu có tỷ lệ % không nằm trong số máy đếm. */
function dropUnknownPercents(text: string, known: Set<string>): string {
    const norm = (p: string) => p.replace(/\s/g, "").replace(".", ",");
    return text.split(/(?<=[.!?])\s+/).filter((s) => (s.match(/\d+(?:[.,]\d+)?\s?%/g) || []).every((p) => known.has(norm(p)))).join(" ").trim();
}

/** Làm sạch bản AI viết; không còn đề xuất nào có dẫn chứng thật → null (dùng bản dựng bằng luật).
 *  `transcripts`: mã hội thoại → bản chép — mã dẫn chứng phải nằm trong đây (mã lạ thì không có hội thoại để mở). */
export function acceptReport(raw: unknown, transcripts: Map<string, string>, lines: string[], maxSuggestions: number): Report | null {
    const o = raw as { nhan_dinh?: unknown; diem_manh?: unknown; de_xuat?: unknown } | null;
    const known = new Set((lines.join(" ").match(/\d+(?:[.,]\d+)?\s?%/g) || []).map((p) => p.replace(/\s/g, "").replace(".", ",")));
    const clean = (x: unknown, max: number) => dropUnknownPercents(str(x, max), known);
    const list = (x: unknown, n: number, max: number) => (Array.isArray(x) ? x.map((s) => str(s, max)).filter(Boolean).slice(0, n) : []);
    const seen = new Set<string>();
    const deXuat: Suggestion[] = [];
    for (const s of Array.isArray(o?.de_xuat) ? o!.de_xuat as Record<string, unknown>[] : []) {
        const tieuDe = str(s?.tieu_de, 200), cachSua = clean(s?.cach_sua, 900);
        const codes = [...new Set(list(s?.bang_chung, 40, 12).map((c) => c.toUpperCase()))].filter((c) => transcripts.has(c)).slice(0, 12);
        const id = fnv(squash(tieuDe));
        if (!tieuDe || !cachSua || !codes.length || seen.has(id)) continue;
        seen.add(id);
        const where = str(s.sua_o, 60).toLowerCase();
        deXuat.push({
            id, tieu_de: tieuDe, van_de: clean(s.van_de, 700), cach_sua: cachSua, cau_mau: list(s.cau_mau, 3, 400),
            sua_o: FIX_WHERE.find((w) => w === where) || FIX_WHERE.find((w) => where && w.includes(where.split(",")[0])) || "luật chat của bot",
            uu_tien: PRIORITIES[str(s.uu_tien, 10).toLowerCase()] || "vừa", ky_vong: clean(s.ky_vong, 400), bang_chung: codes,
        });
    }
    if (!deXuat.length) return null;
    deXuat.sort((a, b) => RANK[a.uu_tien] - RANK[b.uu_tien] || b.bang_chung.length - a.bang_chung.length);
    return { source: "ai", nhan_dinh: clean(o?.nhan_dinh, 1200), diem_manh: list(o?.diem_manh, 3, 300), de_xuat: deXuat.slice(0, maxSuggestions) };
}

/** Bản dự phòng khi AI lỗi / chưa có khoá: đề xuất dựng thẳng từ số máy đếm, màn không bao giờ trống. */
export function ruleReport(views: ConvView[], m: Metrics): Report {
    const codes = (pick: (v: ConvView) => boolean) => views.filter(pick).sort((a, b) => String(b.last_at).localeCompare(String(a.last_at))).slice(0, 12).map((v) => v.code);
    const make = (tieuDe: string, vanDe: string, cachSua: string, suaO: string, uuTien: Priority, kyVong: string, pick: (v: ConvView) => boolean): Suggestion | null => {
        const bangChung = codes(pick);
        return bangChung.length ? { id: fnv(squash(tieuDe)), tieu_de: tieuDe, van_de: vanDe, cach_sua: cachSua, cau_mau: [], sua_o: suaO, uu_tien: uuTien, ky_vong: kyVong, bang_chung: bangChung } : null;
    };
    const o = m.outcomes, d = m.drops;
    const deXuat = [
        make("Gọi lại ngay khách đã để SĐT mà chưa có đơn", `${o.de_sdt} khách đã để lại số điện thoại nhưng chưa thấy đơn POS nào khớp số đó.`,
            "Sale gọi / nhắn lại trong ngày, lên đơn rồi ghi kết quả. Khách đã cho số là khách gần chốt nhất.", "quy trình sale", "cao", "Số “để SĐT, chưa thấy đơn” giảm, số có đơn tăng.", (v) => v.outcome === "de_sdt"),
        make("Không để câu hỏi cuối của khách bị bỏ trống", `${o.cho_tra_loi} hội thoại khách hỏi câu cuối mà không ai trả lời.`,
            "Mở từng hội thoại dẫn chứng xem bot im vì sao (thẻ tắt bot, sale đang giữ, bot không chắc câu trả lời) rồi sửa đúng nguyên nhân đó.", "cài đặt bot", "cao", "Số “khách hỏi câu cuối không ai trả lời” về gần 0.", (v) => v.outcome === "cho_tra_loi"),
        make("Giữ khách ngay sau khi báo giá", `${d.sau_bao_gia} khách im ngay sau khi nhận bảng giá.`,
            "Sau bảng giá, bot hỏi thêm một câu dễ trả lời (chọn mẫu nào, mua cho ai, tháng sinh) thay vì dừng ở giá.", "kịch bản chào hàng", "vừa", "Số “nhắn tiếp sau khi biết giá” trong phễu tăng.", (v) => v.drop === "sau_bao_gia"),
        make("Bỏ việc gửi lặp cùng một câu", `${m.repeated_convs} hội thoại page gửi lại nguyên một câu dài từ 2 lần.`,
            "Khách hỏi câu khác thì bot trả lời đúng câu đó, không gửi lại lời chào kèm bảng giá.", "luật chat của bot", "vừa", "Số hội thoại bị gửi lặp giảm.", (v) => v.repeated),
        make("Trả lời khách nhanh hơn", `${m.slow_convs} hội thoại có lần để khách chờ lâu mới được trả lời.`,
            "Xem các hội thoại dẫn chứng rơi vào giờ nào, ai đang giữ hội thoại lúc đó.", "quy trình sale", "thấp", "Số hội thoại để khách chờ lâu giảm.", (v) => v.slow_waits > 0),
    ].filter((x): x is Suggestion => !!x);
    return { source: "rule", nhan_dinh: "", diem_manh: [], de_xuat: deXuat };
}
