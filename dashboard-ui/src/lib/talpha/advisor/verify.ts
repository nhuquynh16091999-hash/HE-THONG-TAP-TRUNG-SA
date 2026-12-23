// SOÁT SỐ bản AI viết — THUẦN (23/12/2026, Sỹ Anh duyệt: "con số nào AI viết mà không có trong số gốc thì đánh dấu ngay trên màn").
//
// Mỗi con số trong câu chữ của bản tham mưu được đối với BẢN TÓM đã đưa cho AI (lưu cùng bản — `advisor_briefs.digest`):
//   • không thấy trong bản tóm              → "khong_co": AI tự đề ra (mục tiêu, hạn) hoặc tự tính
//   • có trong bản tóm nhưng bị gắn kỳ khác → "sai_ky":   "33,4 triệu/ngày" trong khi 33,4 triệu là TỔNG 7 ngày (lỗi thật 23/12/2026)
//
// Máy CHỈ trả lời được hai câu đó. Số đúng mà gắn nhầm nước / nhầm sản phẩm thì KHÔNG bắt được — màn hình phải nói rõ, đừng
// viết thành "đã soát đúng". Chạy lúc ĐỌC bản (route), không lưu kết quả: bản cũ cũng được soát, sửa luật soát không phải lập lại bản.
//
// LUẬT KHỚP (chỉnh trên 10 bản AI thật, 1.163 con số — 23/12/2026):
//   • theo cách LÀM TRÒN, lệch không quá 5%: "470 triệu" khớp 469,7 triệu; "60%" KHÔNG khớp 59,3%, "2 tỷ" KHÔNG khớp 1,74 tỷ
//     (một mục tiêu trùng gần một số thật vẫn phải đánh dấu);
//   • số viết NHIỀU số lẻ hơn bản tóm thì phải khớp số thật: "1,200 triệu" không khớp một ô 1,2 triệu;
//   • cùng loại mới so: tiền với tiền, % với tỷ lệ, số trơ với số đếm. Số bỏ lửng đơn vị mượn đơn vị của số liền sau / liền
//     trước ("294,8 → 76,6 triệu", "22–37%");
//   • số đếm nhỏ (0–10), ngày tháng (16/12), giờ (07:50) không soát và không tính vào tổng.
// Số trong TÊN sản phẩm ("SET 30") cũng nằm trong bản tóm nên một số đếm trùng nó sẽ lọt — chấp nhận, đừng tách tên ra: AI
// viết tắt tên ("Jewelry - 08, 07, 05") nên tách là đánh dấu nhầm cả loạt.
import { MONEY_KEYS, RATIO_KEYS, moneyText, percentText, type Brief } from "./brief";

export type FlagKind = "khong_co" | "sai_ky";
export type BriefFlag = {
    /** Ô chữ chứa con số: "nhan_dinh", "diem_sang.0", "viec_hom_nay.2.vi_sao", "ke_hoach.0.buoc.1"… — màn hình ghép đúng tên này. */
    path: string;
    /** Tên ô cho người đọc: "Kế hoạch 7 ngày tới — mục tiêu". */
    where: string;
    start: number; end: number; text: string; kind: FlagKind; note: string;
};
export type BriefCheck = { total: number; matched: number; flags: BriefFlag[] };

type Per = "ngày" | "tuần" | "tháng";
type Unit = "tỷ" | "triệu" | "nghìn" | "đồng" | "%" | "";
type Cls = "money" | "ratio" | "count";
type Period = "7d" | "7d_truoc" | "mtd" | "month";
type Token = { start: number; end: number; values: number[]; dec: number; unit: Unit };
/**
 * Một con số của bản tóm: `raw` số thật, `shown` số đúng như đã viết cho AI (đã làm tròn tới `step`). Đơn vị gốc: đồng /
 * tỷ lệ 0–1 / số đếm.
 */
type Source = { cls: Cls; raw: number; shown: number; step: number; per: Per | null; period: Period | null; label: string };

const NUM = /(?<![\p{L}\p{N}.,])(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)(?:\s*(tỷ(?!\s*lệ)|tỉ(?!\s*lệ)|triệu|tr|nghìn|ngàn|%|đồng|đ|vnđ|vnd)(?![\p{L}]))?/giu;
// Ngày (16/12, 23/12/2026, 2026-12-16) và giờ (07:50, 8h30) — không phải số liệu, bỏ qua.
const NOT_DATA = /(?<![\p{L}\p{N}.,/])(?:\d{4}-\d{2}-\d{2}|(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?|\d{1,2}:\d{2}|\d{1,2}h(?:\d{2})?)(?![\p{L}\p{N}/]|[.,]\d)/gu;
// "…/ngày", "… đơn/ngày", "… mỗi ngày" ngay SAU con số; "mỗi ngày mất …" ngay TRƯỚC con số. Đứng trước chỉ nhận "mỗi" / "hằng":
// "đơn hàng tháng này đạt 1,74 tỷ", "trong một tháng qua…" không phải nói số mỗi tháng.
const PER_AFTER = /^\s*(?:(?:[\p{L}]+\s*){0,2}\/\s*|(?:mỗi|một|hằng|hàng)\s+)(ngày|tuần|tháng)(?![\p{L}])/iu;
const PER_BEFORE = /(?<![\p{L}])(?:mỗi|hằng)\s+(ngày|tuần|tháng)\s+(?:[\p{L}]+\s+){0,3}$/iu;
// Chữ nối hai con số chung một đơn vị: "294,8 → 76,6 triệu", "từ 29 còn 4,1 triệu", "22–37%".
const JOINER = /^\s*(?:->|=>|→|–|—|-|đến|tới|còn|lên|xuống|về|so với)\s*$/iu;

const UNITS: Record<string, Unit> = { "tỷ": "tỷ", "tỉ": "tỷ", "triệu": "triệu", "tr": "triệu", "nghìn": "nghìn", "ngàn": "nghìn", "%": "%", "đồng": "đồng", "đ": "đồng", "vnđ": "đồng", "vnd": "đồng" };
const FACTOR: Record<Unit, number> = { "tỷ": 1e9, "triệu": 1e6, "nghìn": 1e3, "đồng": 1, "%": 0.01, "": 1 };
const GROUPED = /^\d{1,3}(?:\.\d{3})+/;

/** Con số viết trong một câu, kèm vị trí. "1.744" đọc là 1744 (kiểu Việt); không khớp thì thử thêm 1,744 (kiểu Anh). */
function tokens(text: string): Token[] {
    const skip: [number, number][] = [];
    for (const m of text.matchAll(NOT_DATA)) {
        const isDate = m[1] !== undefined;
        if (isDate && !(Number(m[1]) >= 1 && Number(m[1]) <= 31 && Number(m[2]) >= 1 && Number(m[2]) <= 12)) continue;
        skip.push([m.index!, m.index! + m[0].length]);
    }
    const out: Token[] = [];
    for (const m of text.matchAll(NUM)) {
        const start = m.index!, end = start + m[0].length, s = m[1];
        if (skip.some(([a, b]) => start < b && end > a)) continue;
        const grouped = GROUPED.test(s);
        const main = Number(grouped ? s.replace(/\./g, "").replace(",", ".") : s.replace(",", "."));
        const dec = grouped ? (s.split(",")[1] || "").length : (s.split(/[.,]/)[1] || "").length;
        const values = grouped && /^\d{1,3}\.\d{3}$/.test(s) ? [main, main / 1000] : [main];
        out.push({ start, end, values, dec, unit: UNITS[(m[2] || "").toLowerCase()] || "" });
    }
    return out;
}

const perAfter = (text: string, end: number) => {
    const m = PER_AFTER.exec(text.slice(end, end + 48));
    return m ? { per: m[1].toLowerCase() as Per, length: m[0].length } : null;
};
const perBefore = (text: string, start: number) => (PER_BEFORE.exec(text.slice(Math.max(0, start - 64), start))?.[1].toLowerCase() as Per | undefined) || null;

const PERIOD_OF: Record<string, Period> = {
    bay_ngay: "7d", bay_ngay_truoc: "7d_truoc", san_pham_7_ngay: "7d", nguoi_chay_7_ngay: "7d", thang: "mtd",
    san_pham: "7d", nguoi_chay: "7d",       // tên khoá của các bản lập trước 23/12/2026
};
const KEY_VN: Record<string, string> = {
    ads: "quảng cáo", doanh_so: "doanh số", don: "số đơn", kpi_doanh_so: "KPI doanh số", loi_nhuan_du_kien: "lãi dự kiến", loi_nhuan_toi_thieu: "lãi tối thiểu",
    tien: "số tiền", ty_le_giao: "tỷ lệ giao", ads_tren_doanh_thu_giao: "quảng cáo ÷ doanh thu giao", ads_tren_doanh_so: "quảng cáo ÷ doanh số", thay_doi_doanh_so: "thay đổi doanh số",
};
/** Số KHÔNG mang kỳ dù nằm trong nhóm có kỳ (ngày thứ mấy của tháng, tỷ lệ thường lệ…). KPI là số của CẢ tháng. */
const NO_PERIOD = new Set(["ngay_thu", "so_ngay", "ty_le_giao", "ads_tren_doanh_thu_giao", "ads_tren_doanh_so", "thay_doi_doanh_so"]);

/** Mọi con số của bản tóm: ô số (theo tên khoá) + số nằm trong câu chữ (cảnh báo, tên sản phẩm). */
function collect(digest: unknown): Source[] {
    const out: Source[] = [];
    const fromText = (s: string, label: string) => {
        for (const t of tokens(s)) {
            const cls: Cls = t.unit === "%" ? "ratio" : t.unit === "" ? "count" : "money";
            const per = perAfter(s, t.end)?.per || null;
            const step = 10 ** -t.dec * FACTOR[t.unit];
            for (const v of t.values) out.push({ cls, raw: v * FACTOR[t.unit], shown: v * FACTOR[t.unit], step, per, period: null, label });
            if (t.unit === "nghìn") out.push({ cls: "count", raw: t.values[0] * 1e3, shown: t.values[0] * 1e3, step, per, period: null, label });
        }
    };
    const shownOf = (text: string) => { const t = tokens(text)[0]; return t ? { shown: t.values[0] * FACTOR[t.unit], step: 10 ** -t.dec * FACTOR[t.unit] } : { shown: 0, step: 1 }; };
    const walk = (v: unknown, key: string, period: Period | null, owner: string) => {
        if (typeof v === "number" && Number.isFinite(v)) {
            const a = Math.abs(v);
            const cls: Cls = MONEY_KEYS.has(key) ? "money" : RATIO_KEYS.has(key) || key === "thay_doi_doanh_so" ? "ratio" : a >= 100_000 ? "money" : "count";
            const { shown, step } = cls === "money" ? shownOf(moneyText(a)) : cls === "ratio" ? shownOf(percentText(a)) : { shown: a, step: 1 };
            const p = key === "kpi_doanh_so" ? "month" : NO_PERIOD.has(key) ? null : period;
            const when = p === "7d" ? " 7 ngày" : p === "7d_truoc" ? " 7 ngày trước" : p === "mtd" ? " cộng dồn tháng" : "";
            out.push({ cls, raw: a, shown, step, per: null, period: p, label: `${KEY_VN[key] || key}${when}${owner ? ` của ${owner}` : ""}` });
        } else if (typeof v === "string") fromText(v, owner || key);
        else if (Array.isArray(v)) v.forEach((x) => walk(x, key, period, owner));
        else if (v && typeof v === "object") {
            const o = v as Record<string, unknown>;
            const own = typeof o.tieu_de === "string" ? `cảnh báo “${o.tieu_de}”`
                : typeof o.ten === "string" ? (owner && owner !== "cả team" ? `${o.ten} (${owner})` : o.ten)
                : owner;
            for (const [k, x] of Object.entries(o)) walk(x, k, PERIOD_OF[k] ?? period, k === "ca_team" || (k === "thang" && !own) ? "cả team" : own);
        }
    };
    walk(digest, "", null, "");
    // Số nêu sẵn trong lời nhắc: ngưỡng ads ÷ doanh thu giao (40%, 55%) và hai kỳ kế hoạch (7 / 30 ngày tới).
    for (const r of [0.4, 0.55]) out.push({ cls: "ratio", raw: r, shown: r, step: 0.01, per: null, period: null, label: "ngưỡng nêu trong lời nhắc" });
    out.push({ cls: "count", raw: 30, shown: 30, step: 1, per: null, period: null, label: "kỳ kế hoạch 30 ngày" });
    return out;
}

/** Các ô chữ của bản tham mưu, theo thứ tự màn hình bày. */
export function briefTexts(b: Brief): { path: string; where: string; text: string }[] {
    return [
        { path: "nhan_dinh", where: "Nhận định", text: b.nhan_dinh },
        ...b.diem_sang.map((text, i) => ({ path: `diem_sang.${i}`, where: "Đang tốt", text })),
        ...b.diem_yeu.map((text, i) => ({ path: `diem_yeu.${i}`, where: "Đang kéo lãi xuống", text })),
        ...b.viec_hom_nay.flatMap((t, i) => [
            { path: `viec_hom_nay.${i}.viec`, where: `Việc hôm nay ${i + 1}`, text: t.viec },
            { path: `viec_hom_nay.${i}.vi_sao`, where: `Việc hôm nay ${i + 1}`, text: t.vi_sao },
        ]),
        ...b.dinh_huong.flatMap((d, i) => [
            { path: `dinh_huong.${i}.tieu_de`, where: `Định hướng ${i + 1}`, text: d.tieu_de },
            { path: `dinh_huong.${i}.vi_sao`, where: `Định hướng ${i + 1} — vì sao`, text: d.vi_sao },
            { path: `dinh_huong.${i}.cach_lam`, where: `Định hướng ${i + 1} — cách làm`, text: d.cach_lam },
        ]),
        ...b.ke_hoach.flatMap((p, i) => [
            { path: `ke_hoach.${i}.muc_tieu`, where: `Kế hoạch ${p.ky} — mục tiêu`, text: p.muc_tieu },
            ...p.buoc.map((text, j) => ({ path: `ke_hoach.${i}.buoc.${j}`, where: `Kế hoạch ${p.ky} — bước ${j + 1}`, text })),
            { path: `ke_hoach.${i}.thuoc_do`, where: `Kế hoạch ${p.ky} — thước đo`, text: p.thuoc_do },
        ]),
    ].filter((x) => x.text);
}

const dayMonth = (iso: unknown) => (typeof iso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "");

/**
 * Soát mọi con số trong câu chữ của `brief` với bản tóm `digest` đã đưa cho AI.
 * `trace` (để soát chính bộ soát): gọi cho từng con số được soát, kèm tên ô số của bản tóm mà nó khớp (null = không khớp).
 */
export function checkBrief(brief: Brief, digest: unknown, trace?: (path: string, written: string, matched: string | null) => void): BriefCheck {
    const sources = collect(digest);
    const ky = (digest as { ky?: Record<string, { tu?: string; den?: string }> } | null)?.ky;
    const span = (k: string) => (dayMonth(ky?.[k]?.tu) && dayMonth(ky?.[k]?.den) ? ` (${dayMonth(ky?.[k]?.tu)} – ${dayMonth(ky?.[k]?.den)})` : "");
    const periodText = (s: Source) =>
        s.period === "7d" ? `TỔNG 7 ngày${span("bay_ngay")}` : s.period === "7d_truoc" ? `TỔNG 7 ngày trước đó${span("bay_ngay_truoc")}`
            : s.period === "mtd" ? "số cộng dồn từ đầu tháng tới hôm nay, tháng chưa hết" : s.period === "month" ? "số của cả tháng" : "";

    const flags: BriefFlag[] = [];
    let total = 0;
    for (const { path, where, text } of briefTexts(brief)) {
        const all = tokens(text);
        for (let i = 0; i < all.length; i++) {
            const t = all[i];
            if (t.values[0] === 0 || (t.unit === "" && Number.isInteger(t.values[0]) && t.values[0] <= 10)) continue;
            total++;
            // số bỏ lửng đơn vị: mượn của số liền sau, không có thì của số liền trước
            const next = all[i + 1], prev = all[i - 1];
            const lent: Unit = t.unit !== "" ? "" : next && next.unit !== "" && JOINER.test(text.slice(t.end, next.start)) ? next.unit
                : prev && prev.unit !== "" && JOINER.test(text.slice(prev.end, t.start)) ? prev.unit : "";
            const half = 0.5 * 10 ** -t.dec, tol = half * (1 + 1e-6) + 1e-9;
            const loose: Source[] = [], exact: Source[] = [];
            for (const v of t.values) {
                // cùng loại mới so: tiền với tiền, % với tỷ lệ, số trơ với số đếm (số trơ từ 100.000 trở lên có thể là tiền viết
                // đủ số; số trơ dưới 1 có thể là tỷ lệ viết kiểu 0,273 — các bản lập trước 23/12/2026)
                const byUnit = (u: Unit): [Cls, number][] => (u === "%" ? [["ratio", 0.01]] : u === "nghìn" ? [["money", 1e3], ["count", 1e3]] : [["money", FACTOR[u]]]);
                const tries: [Cls, number][] = t.unit !== "" ? byUnit(t.unit)
                    : [["count", 1], ...(v >= 100_000 ? [["money", 1] as [Cls, number]] : []), ...(v < 1 ? [["ratio", 1] as [Cls, number]] : []), ...(lent ? byUnit(lent) : [])];
                for (const [cls, factor] of tries) for (const s of sources) {
                    if (s.cls !== cls) continue;
                    const coarse = 10 ** -t.dec * factor >= s.step * (1 - 1e-9);      // viết không chi tiết hơn bản tóm → được so với số đã làm tròn
                    const near = (x: number) => Math.abs(v - x) <= tol && Math.abs(v - x) <= 0.05 * Math.max(Math.abs(v), Math.abs(x));
                    if (near(s.raw / factor) || (coarse && near(s.shown / factor))) loose.push(s);
                    if (Math.abs(v - s.shown / factor) <= Math.max(1e-9, Math.abs(v) * 1e-9)) exact.push(s);
                }
            }
            const after = perAfter(text, t.end), before = after ? null : perBefore(text, t.start);
            const end = after ? t.end + after.length : t.end;
            const flag = (kind: FlagKind, note: string) => flags.push({ path, where, start: t.start, end, text: text.slice(t.start, end), kind, note });
            const backs = (s: Source, per: Per) => s.per === per || (per === "tuần" && (s.period === "7d" || s.period === "7d_truoc")) || (per === "tháng" && s.period === "month");
            const total7OrMonth = (s: Source) => s.period === "7d" || s.period === "7d_truoc" || s.period === "mtd";
            // chép một con số của bản tóm rồi gắn kỳ khác. Số viết từ 3 chữ số có nghĩa ("615 triệu") trùng một số TỔNG thì coi là
            // chép; số tròn ("2 triệu/ngày") trùng gần một ô nào đó nhiều khả năng là AI tự đề → để "khong_co" (tô cam), không tô đỏ.
            const digits = String(t.values[0]).replace(/\D/g, "").replace(/^0+|0+$/g, "").length;
            trace?.(path, text.slice(t.start, end), loose[0]?.label ?? null);

            if (!loose.length) {
                flag("khong_co", "Không thấy con số này trong số liệu đã đưa cho AI — AI tự đề ra hoặc tự tính.");
            } else if (after && !loose.some((s) => backs(s, after.per))) {
                const s = exact.find(total7OrMonth) || exact[0] || (digits >= 3 ? loose.find(total7OrMonth) : undefined);
                if (s) flag("sai_ky", `Trong số liệu gốc, ${text.slice(t.start, t.end)} là ${s.label}${periodText(s) ? ` — ${periodText(s)}` : ""}, không phải số mỗi ${after.per}.`);
                else flag("khong_co", `Số liệu đã đưa cho AI không có con số nào ghi theo ${after.per} như vậy — AI tự đề ra hoặc tự tính.`);
            } else if (before && !loose.some((s) => backs(s, before))) {
                // "mỗi ngày … 33,4 triệu": chỉ bắt khi đó đúng là một số TỔNG của bản tóm (câu "mỗi ngày xem lại 367 triệu…" thì không)
                const s = exact.find(total7OrMonth);
                if (s) flag("sai_ky", `Trong số liệu gốc, ${text.slice(t.start, t.end)} là ${s.label} — ${periodText(s)}, không phải số mỗi ${before}.`);
            }
        }
    }
    return { total, matched: total - flags.length, flags };
}
