/**
 * SAO KÊ COD CỦA D&T FULFILLMENT (UAE, UAE LDP; cùng mẫu nếu D&T gửi cho Saudi) — 28/12/2026.
 *
 * Mẫu đọc từ 11 file thật kỳ 07/10 → 23/12/2026, mỗi file hai sheet:
 *   • DATA ĐƠN HÀNG — mỗi dòng một vận đơn. MỘT vận đơn nằm ở NHIỀU kỳ: kỳ gửi hàng (thu phí FF), rồi kỳ
 *     trả tiền (phí VC + phí thu COD). Cột "COD" có số ở MỌI dòng, kể cả đơn hoàn và đơn chưa trả; đơn ĐÃ
 *     TRẢ là dòng có số ở cột "COD NHẬN VỀ" — đọc nhầm cột là đơn hoàn cũng thành đã trả.
 *   • SUMMARY — cộng từng cột, trừ ra COD THANH TOÁN, × tỷ giá = TỔNG TT VNĐ. Khoản "thu hồi COD đơn khách
 *     complain" CHỈ nằm ở đây, kèm bảng nhỏ mã vận đơn bên cạnh.
 *
 * KHÔNG đọc ngày trong ô: Excel của D&T đảo ngày/tháng khi ngày ≤ 12 (07/10 thành 10/07). Ngày kỳ lấy theo tên file.
 *
 * Soát phí theo `shipping_fees.<mã shop>` (bảng giá D&T). Phí FF và phụ phí phải soát XUYÊN KỲ: kỳ 16/12/2026
 * thu phí FF lần hai cho 32 đơn hoàn đã thu ở kỳ trước — nhìn riêng một file thì không thấy.
 *
 * Hàm thuần — không đọc file, không gọi mạng — để test được (tests/dnt-statement.test.cjs).
 */
import { RULES } from "./rules";
import type { StatementRow } from "./cod-recon";
import type { DntFees } from "./dnt-fees";

export type DntLine = {
    tracking: string; order_id: string; status: string;
    /** Tiền ghi trên đơn. */
    cod: number;
    /** Tiền D&T trả kỳ này; null = kỳ này không trả đơn này. */
    paid: number | null;
    ship: number; cod_fee: number; return_fee: number; telesale: number; fulfill: number; extra: number;
};
export type DntSummary = {
    cod: number | null; ship: number | null; return_fee: number | null; cod_fee: number | null; telesale: number | null;
    fulfill: number | null; extra: number | null; net: number | null; clawback: number; rate: number | null; payable_vnd: number | null;
};
export type DntPart = { lines: DntLine[]; summary: DntSummary; clawbacks: { tracking: string; amount: number }[] };

const round2 = (n: number) => Math.round(n * 100) / 100;
const plain = (s: unknown) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d").replace(/[^a-z0-9]+/g, " ").trim();

/** Ô số của file (dấu chấm thập phân, "1.98" · "-486" · "11356446.8"); ô trống / chữ → null. */
function cellNumber(raw: unknown): number | null {
    const s = String(raw ?? "").trim().replace(/,(?=\d{3}(\D|$))/g, "");
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
}

const COLUMNS = {
    tracking: "ma van don", order: "ma don hang", status: "trang thai cuoi", cod: "cod", paid: "cod nhan ve",
    ship: "phi vc", cod_fee: "phi thu cod", return_fee: "phi hoan", telesale: "phi tls", fulfill: "phi ff", extra: "phu phi khac",
} as const;
type Col = keyof typeof COLUMNS;
/** Thiếu một trong các cột này thì không phải mẫu D&T. */
const REQUIRED: Col[] = ["tracking", "cod", "paid", "ship", "cod_fee", "fulfill"];

const TRACKING_RE = /^[A-Z]{2}\d{6,}$/;
/** "AF101090498O24" → shop POS 101090498, đơn 24. */
const ORDER_RE = /^[A-Z]*?(\d{6,})O(\d+)$/i;

export type DntParsed = DntPart & { shop_ids: string[] };

/** Bảng chữ các sheet → sao kê D&T; không đúng mẫu thì null (để bộ đọc khác thử). */
export function parseDntStatement(sheets: { name: string; rows: string[][] }[]): DntParsed | null {
    let lines: DntLine[] | null = null;
    const shopIds = new Set<string>();
    for (const s of sheets) {
        for (let r = 0; r < Math.min(8, s.rows.length) && !lines; r++) {
            const header = (s.rows[r] || []).map(plain);
            const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, name]) => [k, header.indexOf(name)])) as Record<Col, number>;
            if (REQUIRED.some((k) => at[k] < 0)) continue;
            lines = [];
            for (const row of s.rows.slice(r + 1)) {
                const text = (k: Col) => (at[k] < 0 ? "" : String(row[at[k]] ?? "").trim());
                const num = (k: Col) => (at[k] < 0 ? null : cellNumber(row[at[k]]));
                const tracking = text("tracking").toUpperCase();
                if (!TRACKING_RE.test(tracking)) continue;
                const order = text("order").match(ORDER_RE);
                if (order) shopIds.add(order[1]);
                lines.push({
                    tracking, order_id: order ? order[2] : text("order"), status: text("status").toUpperCase(),
                    cod: num("cod") ?? 0, paid: num("paid"),
                    ship: num("ship") ?? 0, cod_fee: num("cod_fee") ?? 0, return_fee: num("return_fee") ?? 0,
                    telesale: num("telesale") ?? 0, fulfill: num("fulfill") ?? 0, extra: num("extra") ?? 0,
                });
            }
        }
    }
    if (!lines) return null;

    const summary: DntSummary = {
        cod: null, ship: null, return_fee: null, cod_fee: null, telesale: null, fulfill: null, extra: null,
        net: null, clawback: 0, rate: null, payable_vnd: null,
    };
    const clawbacks: DntPart["clawbacks"] = [];
    const LABELS: [string, Exclude<keyof DntSummary, "clawback">][] = [
        ["tong cod thu ve", "cod"], ["tong phi van chuyen", "ship"], ["tong phi hoan", "return_fee"], ["tong phi thu cod", "cod_fee"],
        ["tong phi telesale", "telesale"], ["tong phi ff", "fulfill"], ["phu phi khac", "extra"], ["cod thanh toan", "net"],
        ["ti gia", "rate"], ["ty gia", "rate"], ["tong tt vnd", "payable_vnd"],
    ];
    const sum = sheets.find((s) => s.rows.some((r) => plain(r[0]) === "cod thanh toan"));
    for (const row of sum?.rows || []) {
        const label = plain(row[0]), value = cellNumber(row[1]);
        const key = LABELS.find(([l]) => l === label)?.[1];
        if (key) summary[key] = value;
        // Dòng thu hồi ghi số ÂM (cộng vào COD thanh toán); giữ số dương = bị trừ.
        else if (label.startsWith("thu hoi") && value != null) summary.clawback += Math.abs(value);
        // Bảng nhỏ bên cạnh: mã vận đơn, ô ngay sau là tiền.
        for (let i = 2; i < row.length; i++) {
            const code = String(row[i] ?? "").trim().toUpperCase();
            if (TRACKING_RE.test(code)) clawbacks.push({ tracking: code, amount: cellNumber(row[i + 1]) ?? 0 });
        }
    }
    return { lines, summary, clawbacks, shop_ids: [...shopIds] };
}

/** Dòng sao kê để khớp đơn: CHỈ đơn đã trả. `date` = ngày kỳ theo tên file. */
export function dntPaidRows(p: DntPart, date: string | null): StatementRow[] {
    return p.lines.filter((l) => l.paid != null && l.paid !== 0).map((l) => ({
        tracking: l.tracking, order_id: l.order_id, amount: l.paid!, fee: round2(l.ship + l.cod_fee),
        paid_date: date || "", status: "paid",
    }));
}

type Totals = Pick<DntLine, "ship" | "cod_fee" | "return_fee" | "telesale" | "fulfill" | "extra"> & { cod: number };
/** Cộng lại từ từng dòng — không tin số cộng sẵn ở SUMMARY. */
export function dntTotals(p: DntPart): Totals {
    const add = (f: (l: DntLine) => number) => round2(p.lines.reduce((t, l) => t + f(l), 0));
    return {
        cod: add((l) => l.paid ?? 0), ship: add((l) => l.ship), cod_fee: add((l) => l.cod_fee), return_fee: add((l) => l.return_fee),
        telesale: add((l) => l.telesale), fulfill: add((l) => l.fulfill), extra: add((l) => l.extra),
    };
}
export const dntFeeTotal = (t: Totals) => round2(t.ship + t.cod_fee + t.return_fee + t.telesale + t.fulfill + t.extra);

/** Chi tiết cộng ra khác SUMMARY ở khoản nào — mỗi khoản một câu; rỗng = khớp hết. */
export function dntSummaryGaps(p: DntPart): string[] {
    const t = dntTotals(p), s = p.summary, out: string[] = [];
    const fmt = (n: number) => round2(n).toLocaleString("vi-VN");
    const cmp = (name: string, mine: number, file: number | null, tolerance = 0.05) => {
        if (file == null) out.push(`${name}: sheet SUMMARY không ghi`);
        else if (Math.abs(mine - file) > tolerance) out.push(`${name}: từng đơn cộng ra ${fmt(mine)}, SUMMARY ghi ${fmt(file)}`);
    };
    cmp("COD thu về", t.cod, s.cod); cmp("Phí vận chuyển", t.ship, s.ship); cmp("Phí thu COD", t.cod_fee, s.cod_fee);
    cmp("Phí hoàn", t.return_fee, s.return_fee ?? 0); cmp("Phí telesale", t.telesale, s.telesale ?? 0);
    cmp("Phí FF", t.fulfill, s.fulfill); cmp("Phụ phí", t.extra, s.extra ?? 0);
    const net = t.cod - dntFeeTotal(t);
    cmp("COD thanh toán", net, s.net);
    const listed = p.clawbacks.reduce((n, c) => n + c.amount, 0);
    if (Math.abs(listed - s.clawback) > 0.05) out.push(`Thu hồi COD: các mã cộng ra ${fmt(listed)}, SUMMARY trừ ${fmt(s.clawback)}`);
    if (s.rate != null) cmp("Tổng tiền Việt", (net - s.clawback) * s.rate, s.payable_vnd, 1.5);
    return out;
}

// ─────────────────────────────────────────────────────────────────────────
// Soát phí với bảng giá
// ─────────────────────────────────────────────────────────────────────────

export type DntSchedule = DntFees & { partner?: string; cod_overdue_periods?: number };
/** Bảng giá D&T của một nước (nhận bằng bậc phí đóng hàng); nước dùng NAZA → null. */
export function dntScheduleFor(code: string): DntSchedule | null {
    const fees = (RULES as unknown as { shipping_fees?: Record<string, DntSchedule & { declared?: boolean }> }).shipping_fees || {};
    const b = fees[code];
    return b?.declared && b.fulfillment_fee_tiers?.length ? b : null;
}

export type DntFeeIssue = { tracking: string; order_id: string; thu: number; dung: number; chenh: number; ly_do: string };
export type DntPeriodAudit = {
    /** Sai so với bảng giá, một dòng mỗi vận đơn: chenh > 0 = thu dư, < 0 = thu thiếu. */
    issues: DntFeeIssue[];
    /** Phụ phí không có trong bảng giá (lần đầu của mỗi đơn — lần hai đã nằm ở `issues`). */
    extra: { so_don: number; tien: number };
};

/**
 * Soát mọi kỳ theo thứ tự thời gian. Phí FF, phụ phí: mỗi vận đơn chỉ một lần trong ĐỜI đơn. Phí VC + phí thu
 * COD: đúng bảng ở kỳ trả tiền. Đơn đã trả tiền mà chưa kỳ nào thu FF thì ghi thu thiếu ở kỳ trả — nhưng chỉ khi
 * đã thấy đơn ở kỳ trước đó, kẻo chưa tải file kỳ cũ mà báo giả.
 */
export function auditDntPeriods(periods: { id: string; ngay: string | null; part: DntPart }[], b: DntSchedule): Map<string, DntPeriodAudit> {
    const tiers = (b.fulfillment_fee_tiers || []).map((t) => Number(t.fee));
    const ship = round2(Number(b.delivered_ship_fee || 0) * (1 + Number(b.ship_vat_pct || 0)));
    const returnFee = Number(b.return_ship_fee || 0);
    const fmt = (n: number) => round2(n).toLocaleString("vi-VN");
    const dmy = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : "trước");
    const fulfillAt = new Map<string, string | null>(), extraAt = new Map<string, string | null>(), sentSeen = new Set<string>();
    const out = new Map<string, DntPeriodAudit>();
    for (const p of [...periods].sort((x, y) => (x.ngay || "").localeCompare(y.ngay || ""))) {
        const audit: DntPeriodAudit = { issues: [], extra: { so_don: 0, tien: 0 } };
        for (const l of p.part.lines) {
            const paid = l.paid != null && l.paid !== 0;
            let charged = 0, expected = 0;
            const reasons: string[] = [];
            const check = (thu: number, dung: number, why: string) => {
                charged += thu; expected += dung;
                if (Math.abs(thu - dung) >= 0.011) reasons.push(why);
            };
            if (l.fulfill) {
                if (fulfillAt.has(l.tracking)) check(l.fulfill, 0, `phí FF ${fmt(l.fulfill)} thu lần hai (đã thu kỳ ${dmy(fulfillAt.get(l.tracking)!)})`);
                else {
                    check(l.fulfill, tiers.includes(l.fulfill) ? l.fulfill : tiers[0], `phí FF ${fmt(l.fulfill)} (bảng ${fmt(tiers[0])})`);
                    fulfillAt.set(l.tracking, p.ngay);
                }
            }
            if (l.extra) {
                if (extraAt.has(l.tracking)) check(l.extra, 0, `phụ phí ${fmt(l.extra)} thu lần hai (đã thu kỳ ${dmy(extraAt.get(l.tracking)!)})`);
                else { extraAt.set(l.tracking, p.ngay); audit.extra.so_don++; audit.extra.tien = round2(audit.extra.tien + l.extra); }
            }
            const codFee = paid ? round2(Number(b.cod_fee_flat || 0) + Number(b.cod_fee_pct || 0) * l.paid!) : 0;
            check(l.ship, paid ? ship : 0, `phí VC ${fmt(l.ship)} (bảng ${fmt(paid ? ship : 0)})`);
            check(l.cod_fee, codFee, `phí thu COD ${fmt(l.cod_fee)} (bảng ${fmt(codFee)})`);
            if (l.return_fee) check(l.return_fee, l.status === "RETURNED" ? returnFee : 0, `phí hoàn ${fmt(l.return_fee)} (bảng ${fmt(returnFee)})`);
            if (l.telesale) check(l.telesale, 0, `phí telesale ${fmt(l.telesale)} (bảng không có)`);
            if (paid && !fulfillAt.has(l.tracking) && sentSeen.has(l.tracking)) check(0, tiers[0], `chưa kỳ nào thu phí FF (bảng ${fmt(tiers[0])})`);
            sentSeen.add(l.tracking);
            if (!reasons.length) continue;
            const diff = round2(charged - expected);
            audit.issues.push({ tracking: l.tracking, order_id: l.order_id, thu: round2(charged), dung: round2(expected), chenh: diff, ly_do: reasons.join(" · ") });
        }
        out.set(p.id, audit);
    }
    return out;
}
