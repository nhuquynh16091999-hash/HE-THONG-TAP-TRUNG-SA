/**
 * SỔ TIỀN COD MỘT NƯỚC NGOÀI ĐÀI — dựng đúng các khối của màn Đài.
 *
 * 08/10/2026 Sỹ Anh: "sao giao diện phần đối soát COD Sing không giống như Đài Loan". Màn Đài dựng
 * từ order-ledger + cod-actions, gắn chặt với NAZA Đài (NT$, bảng giá Đài, file tiền hàng Đài).
 * Ở đây dựng lại CÙNG các khối từ kho sao kê + kho việc của từng nước, CÙNG luật:
 *
 *   Σ  tiền về          — đã gửi về · còn phải gửi (đơn đã giao) · chưa giao xong · ngân hàng
 *   ①  việc hôm nay     — hỏi khoản lệch, tra đơn lạ, phí sai bảng giá, nhập tiền về, thiếu sao kê
 *   ②  bảng các kỳ      — phải nhận · thực nhận (ngân hàng) · lệch · tình trạng (periodState)
 *   ③  kỳ đang mở       — luồng tiền theo đúng thứ tự sheet TỔNG + máy soát hai nhóm A/B
 *   ④  tỷ giá           — fxLoss, mốc là kỳ tốt nhất NAZA từng đặt
 *
 * Mẫu NAZA Sing (thật, kỳ 05/10/2026) đi: COD S$ × tỷ giá từng đơn → ¥ − phí thu hộ − phí ship
 * − phí hàng hoàn lên kệ → × tỷ giá → đ − tiền hàng Sing = phải nhận. Luồng tiền đọc các dòng trừ
 * thẳng từ sheet TỔNG (dòng có "RMB" mang số âm), nên NAZA thêm loại phí mới thì màn tự hiện.
 *
 * Hàm thuần — để test được.
 */
import { RULES } from "./rules";
import {
    BANK_TOLERANCE_VND, STATE_LABEL, bankKey, doneKey, fxLoss, periodState,
    type BankEntry, type CodActions, type FxRow, type PeriodState,
} from "./cod-actions";
import { statementOverdue, STATEMENT_CYCLE_DAYS } from "./order-ledger";
import type { CodOrder } from "./cod-market";
import { normTracking } from "./naza-statement";
import { dntDeliveredFee } from "./dnt-fees";
import { feeLineKey, type MarketMatchResult, type MarketPeriod, type MarketStatement } from "./cod-statement-market";
import { auditDntPeriods, dntFeeTotal, dntScheduleFor, dntSummaryGaps, dntTotals } from "./dnt-statement";
import { marketCodComposition, marketMoneyAge, type CodComposition, type MoneyAge } from "./cod-money-age";

const round2 = (n: number) => Math.round(n * 100) / 100;
const vnd = (n: number) => Math.round(n).toLocaleString("vi-VN");
const so2 = (n: number) => round2(n).toLocaleString("vi-VN");
const dmy = (s?: string | null) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : "—");
const gon = (s: string) => s.replace(/\s+/g, "");

// ─────────────────────────────────────────────────────────────────────────
// ③ Luồng tiền một kỳ
// ─────────────────────────────────────────────────────────────────────────

/** `ky_truoc` = khoản âm của kỳ trước NAZA trừ vào kỳ này — không phải tiền hàng. */
export type DeductionLine = { nhan: string; so: number; ghi?: string; loai?: "ky_truoc" | "thu_hoi" };
export type MarketCashFlow = {
    so_don: number;
    cod_local: number;
    ty_gia_rmb: number | null;
    /** COD quy ra tệ theo tỷ giá từng đơn. */
    rmb: number | null;
    /** Các khoản NAZA trừ bằng tệ (số dương = bị trừ): phí thu hộ, phí ship, phí hàng hoàn… */
    tru_rmb: DeductionLine[];
    rmb_rong: number | null;
    ty_gia_vnd: number | null;
    vnd: number | null;
    /** Các khoản trừ bằng tiền Việt: tiền hàng. */
    tru_vnd: DeductionLine[];
    /** Phải nhận − (quy ra đ − khoản trừ): điều chỉnh NAZA ghi mà sheet TỔNG không tách dòng. */
    chenh_vnd: number;
    phai_nhan_vnd: number | null;
    /** true = phí trừ ngay bằng tiền nước đó (D&T: AED), không qua tệ: `rmb` / `tru_rmb` / `rmb_rong` là tiền nước đó, ty_gia_rmb = 1. */
    phi_noi_te?: boolean;
};

/** Nhãn tiếng Việt của dòng sheet TỔNG, bỏ đuôi "(RMB)"/"(VND)"/"(JPY)" — không có thì nhãn Trung. */
const lineLabel = (x: { zh: string; vi: string }) =>
    x.vi.replace(/\(\s*(RMB|VND|JPY)\s*\)/gi, "").replace(/\s+/g, " ").trim() || x.zh;

/**
 * Dòng tiền ròng sau khi trừ: mẫu Sing ghi '本期应退金额RMB', mẫu Nhật ghi '应退金额（RMB）' (không có
 * 本期). Dòng ròng bằng yên '应退日币' không chứa '应退金额' nên không lọt vào đây.
 */
const isNetLine = (zh: string) => gon(zh).includes("应退金额");

/** Phí trong sheet TỔNG — mẫu Sing gộp hết vào dòng 速递运费, mẫu Nhật tách 操作费 ra dòng riêng. */
export const isFeeLine = (zh: string) => /速递运费|快递运费|操作费|打包费|头程运费/.test(gon(zh)) && !/JPY|日币/i.test(zh);

/** Luồng tiền file D&T: COD (AED) − từng khoản phí − COD bị thu hồi → × tỷ giá → đ. Không qua tệ, không tiền hàng. */
function dntCashFlow(s: MarketStatement): MarketCashFlow {
    const part = s.dnt!, t = dntTotals(part), sum = part.summary;
    const net = round2(t.cod - dntFeeTotal(t) - sum.clawback);
    const count = (f: (l: (typeof part.lines)[number]) => number) => `${part.lines.filter((l) => f(l) !== 0).length} đơn`;
    const deductions: DeductionLine[] = [
        { nhan: "Phí vận chuyển", so: t.ship, ghi: count((l) => l.ship) },
        { nhan: "Phí thu COD", so: t.cod_fee, ghi: count((l) => l.cod_fee) },
        { nhan: "Phí đóng hàng (FF)", so: t.fulfill, ghi: count((l) => l.fulfill) },
        { nhan: "Phí hoàn", so: t.return_fee, ghi: count((l) => l.return_fee) },
        { nhan: "Phí telesale", so: t.telesale, ghi: count((l) => l.telesale) },
        { nhan: "Phụ phí khác", so: t.extra, ghi: `${count((l) => l.extra)} · không có trong bảng giá` },
        { nhan: "Thu hồi COD khách khiếu nại", so: sum.clawback, ghi: part.clawbacks.map((c) => c.tracking).join(" · ") || undefined, loai: "thu_hoi" as const },
    ].filter((x) => x.so !== 0);
    const converted = sum.rate != null ? net * sum.rate : null;
    const gap = converted != null && sum.payable_vnd != null ? sum.payable_vnd - converted : 0;
    return {
        so_don: s.rows.length, cod_local: t.cod, ty_gia_rmb: 1, rmb: t.cod, tru_rmb: deductions, rmb_rong: net,
        ty_gia_vnd: sum.rate, vnd: converted, tru_vnd: [], chenh_vnd: Math.abs(gap) < 1.5 ? 0 : Math.round(gap),
        phai_nhan_vnd: sum.payable_vnd, phi_noi_te: true,
    };
}

export function periodCashFlow(s: MarketStatement): MarketCashFlow | null {
    if (s.dnt) return dntCashFlow(s);
    const n = s.naza;
    if (!n || !n.tong_dong || !n.tong_dong.length) return null;
    const d = n.tong_dong;
    const rateRmb = n.ty_gia_rmb ?? null;
    const rmbDeductions: DeductionLine[] = [];
    const codFeeRmb = n.quy_te_rmb != null && n.ve_rmb != null ? n.quy_te_rmb - n.ve_rmb : 0;
    if (codFeeRmb > 0.005) {
        rmbDeductions.push({
            nhan: "Phí thu hộ COD", so: round2(codFeeRmb),
            ghi: n.quy_te_rmb ? `${(codFeeRmb / n.quy_te_rmb * 100).toFixed(1).replace(".", ",")}% tiền COD` : undefined,
        });
    }
    // Mẫu Nhật: NAZA trừ phí bằng YÊN (thu hộ, hàng bị từ chối, chuyển tiếp…) TRƯỚC khi đổi ra tệ.
    // Đổi từng dòng ra tệ theo tỷ giá kỳ để luồng tiền đi một mạch: COD × tỷ giá − phí = còn lại.
    if (rateRmb != null) {
        for (const x of d) {
            if (!/JPY/i.test(x.zh) || x.so >= 0 || gon(x.zh).includes("回款")) continue;
            rmbDeductions.push({ nhan: lineLabel(x), so: round2(-x.so * rateRmb), ghi: `${(-x.so).toLocaleString("vi-VN")} yên × ${rateRmb}` });
        }
    }
    for (const x of d) {
        if (!/RMB/i.test(x.zh) || x.so >= 0 || isNetLine(x.zh)) continue;
        rmbDeductions.push({ nhan: lineLabel(x), so: round2(-x.so) });
    }
    const netRmb = d.find((x) => isNetLine(x.zh) && /RMB/i.test(x.zh))?.so ?? null;
    const tyVnd = n.ty_gia_vnd ?? null;
    const convertedVnd = netRmb != null && tyVnd != null ? netRmb * tyVnd : null;
    const vndDeductions: DeductionLine[] = d.filter((x) => gon(x.zh).includes("采购费") && x.so !== 0)
        .map((x) => ({ nhan: lineLabel(x), so: x.so }));
    // Mẫu Nhật 06/11/2026: kỳ 23/10 âm 14.027.698đ → NAZA ghi dòng '10月23号的回款金额(VND)' (số
    // DƯƠNG) rồi trừ vào kỳ này. Không tách dòng này ra là phép tính tiền Việt lệch đúng bằng nó.
    for (const x of d) {
        if (!/VND/i.test(x.zh) || !gon(x.zh).includes("回款金额") || isNetLine(x.zh) || x.so === 0) continue;
        vndDeductions.push({ nhan: lineLabel(x), so: Math.abs(x.so), ghi: "kỳ trước âm — NAZA trừ vào kỳ này", loai: "ky_truoc" });
    }
    const phai = n.phai_nhan_vnd ?? null;
    const difference = phai != null && convertedVnd != null ? phai - (convertedVnd - vndDeductions.reduce((t, x) => t + x.so, 0)) : 0;
    const codLocal = round2(s.rows.reduce((t, r) => t + (Number(r.amount) || 0), 0));
    return {
        so_don: s.rows.length,
        cod_local: codLocal,
        ty_gia_rmb: rateRmb,
        // Mẫu Nhật không ghi tỷ giá trên từng đơn nên quy_te_rmb trống → quy bằng tỷ giá kỳ.
        rmb: n.quy_te_rmb ?? (rateRmb != null ? round2(codLocal * rateRmb) : null),
        tru_rmb: rmbDeductions,
        rmb_rong: netRmb,
        ty_gia_vnd: tyVnd,
        vnd: convertedVnd,
        tru_vnd: vndDeductions,
        chenh_vnd: Math.abs(difference) < 1 ? 0 : Math.round(difference),
        phai_nhan_vnd: phai,
    };
}

// ─────────────────────────────────────────────────────────────────────────
// Bảng giá (chỉ nước khai đủ kiểu Singapore: chặng cuối + chặng đầu + đóng gói + thu hộ)
// ─────────────────────────────────────────────────────────────────────────

type FeeSchedule = {
    last_leg?: { first_2kg?: number; extra_per_kg?: number };
    first_leg_per_100g?: { thuong?: number; dac_thu?: number };
    single_parcel_fee?: number;
    cod_fee?: { pct?: number; min?: number };
};
const feeScheduleFor = (code: string): FeeSchedule | null => {
    const fees = (RULES as unknown as { shipping_fees?: Record<string, FeeSchedule & { declared?: boolean }> }).shipping_fees || {};
    const b = fees[code];
    return b && b.declared && b.last_leg && b.first_leg_per_100g ? b : null;
};

export type FeeMismatch = { tracking: string; order_id: string; kg: number | null; thu: number; dung: number; chenh: number; ly_do: string; /** Khoá "đã hỏi" riêng (D&T: một vận đơn sai ở hai kỳ là hai việc). */ khoa?: string };

/** Một dòng phí đúng bảng giá chưa: chặng cuối 2 kg đầu + kg thêm, chặng đầu theo từng 0,1 kg, đóng gói. */
export function auditFeeLine(
    d: { tracking: string; order_id: string; kg: number | null; ship: number; first_leg: number; op: number },
    b: FeeSchedule,
): FeeMismatch | null {
    const kg = d.kg ?? 0;
    const lastLeg = Number(b.last_leg?.first_2kg ?? 0) + Math.max(0, Math.ceil(kg - 2 - 1e-9)) * Number(b.last_leg?.extra_per_kg ?? 0);
    const firstLeg = Math.ceil(Math.round(kg * 1000) / 100 - 1e-9) * Number(b.first_leg_per_100g?.thuong ?? 0);
    const parcelFee = Number(b.single_parcel_fee ?? 0);
    const expected = round2(lastLeg + firstLeg + parcelFee), charged = round2(d.ship + d.first_leg + d.op);
    if (Math.abs(charged - expected) < 0.01) return null;
    const reason = [
        Math.abs(d.ship - lastLeg) >= 0.01 ? `chặng cuối ${so2(d.ship)}¥ (bảng ${so2(lastLeg)}¥)` : "",
        Math.abs(d.first_leg - firstLeg) >= 0.01 ? `chặng đầu ${so2(d.first_leg)}¥ (bảng ${so2(firstLeg)}¥` +
            (b.first_leg_per_100g?.dac_thu && Math.abs(d.first_leg - firstLeg / Number(b.first_leg_per_100g.thuong) * Number(b.first_leg_per_100g.dac_thu)) < 0.01
                ? ` — bằng giá hàng đặc thù ${so2(Number(b.first_leg_per_100g.dac_thu))}¥/0,1 kg` : "") + ")" : "",
        Math.abs(d.op - parcelFee) >= 0.01 ? `đóng gói ${so2(d.op)}¥ (bảng ${so2(parcelFee)}¥)` : "",
    ].filter(Boolean).join(" · ");
    return { tracking: d.tracking, order_id: d.order_id, kg: d.kg, thu: charged, dung: expected, chenh: round2(charged - expected), ly_do: reason };
}

// ─────────────────────────────────────────────────────────────────────────
// Sổ một nước
// ─────────────────────────────────────────────────────────────────────────

export type PeriodStatus = PeriodState | "am";
export type PeriodView = MarketPeriod & {
    luong: MarketCashFlow | null;
    bank: BankEntry | null;
    trang_thai: PeriodStatus;
    trang_thai_chu: string;
    lech_bank_vnd: number | null;
    lech_tien: { order_no: string; tracking: string; cod: number; tra: number; chenh: number }[];
    thua_sao_ke: { order_no: string; tracking: string; so_tien: number }[];
    phi_sai: FeeMismatch[];
    /** D&T: phụ phí không có trong bảng giá, và COD đã trả rồi bị thu hồi. */
    phu_phi?: { so_don: number; tien: number };
    thu_hoi?: { tracking: string; amount: number }[];
};
export type Check = { nhom: "A" | "B"; ten: string; ok: boolean | null; chi_tiet: string };
export type Task = {
    id: string; muc: "gap" | "soat" | "ghi"; tieu_de: string;
    so: number; don_vi: string; chi_tiet: string;
    done_key: string; nut: ("da_hoi" | "bo_qua" | "nhap_bank")[]; ghi_chu: string;
    /** Mọi khoá của nhóm — bấm "Đã hỏi" / "Bỏ qua" một lần là ghi cả nhóm (một tin hỏi NAZA cho cả
     *  12 đơn phí sai, không phải bấm 12 lần). */
    done_keys?: string[];
};
export type Estimate = { so_don: number; cod_local: number; don_chua_tru_phi: number; phi_uoc_rmb: number; vnd_uoc: number | null };
export type CodMarketLedger = {
    ky: PeriodView[];
    viec: Task[];
    checks: Check[];
    tien_ve: {
        da_gui_ve_vnd: number; co_uoc: boolean; so_ky: number; ky_am: number; am_vnd: number;
        ky_da_doi_chieu_bank: number; thuc_nhan_vnd: number;
        ty_gia: { rmb: number | null; vnd: number | null; thu_ho_pct: number | null; ngay: string | null };
        /** "naza" = đi đúng luồng NAZA kỳ gần nhất; "dnt" = COD − phí theo bảng giá D&T, × tỷ giá kỳ gần nhất; "ty_gia_khai" = tiền COD × markets.*.rate_vnd. */
        cach_uoc: "naza" | "dnt" | "ty_gia_khai";
        con_lai_da_giao: Estimate; con_lai_chua_giao: Estimate;
        /** Tiền đang chờ bao lâu — cùng dạng màn Đài (13/11/2026, lib/talpha/cod-money-age.ts). */
        tuoi: MoneyAge;
        /** COD các kỳ NAZA đi đâu; có kỳ không đọc được luồng (WeShip, mẫu bảng) thì null. */
        co_cau: CodComposition | null;
    };
    tong_quan: { ky_cho_nhap: number; tien_cho_nhap_vnd: number; ky_lech: number; tien_lech_vnd: number; ky_khop: number; bank_tolerance_vnd: number };
    fx: { best_vnd_per_twd: number | null; best_period: string | null; total_thiet_vnd: number; rows: FxRow[] };
};

/**
 * Dựng cả sổ. `k` là kết quả khopSaoKeNuoc (đơn nào đã trả, lệch, đơn lạ) — hàm này thêm phần
 * NGƯỜI ghi (tiền về ngân hàng, đã hỏi / bỏ qua) và phần máy soát.
 */
export function buildCodMarketLedger(o: {
    code: string; currency: string; symbol: string; rateVnd: number;
    don: CodOrder[]; kho: MarketStatement[]; k: MarketMatchResult; actions: CodActions; asOf: string;
}): CodMarketLedger {
    const { code, currency, symbol, kho: statements, k, actions } = o;
    const fmtMoney = (n: number) => `${so2(n)} ${symbol}`;
    const feeSchedule = feeScheduleFor(code);
    // Nước có sao kê D&T (UAE): phí soát xuyên kỳ theo bảng giá D&T, chữ trên màn gọi đúng tên họ.
    const dntStatements = statements.filter((s) => s.dnt);
    const dntFees = dntStatements.length ? dntScheduleFor(code) : null;
    const dntAudit = dntFees ? auditDntPeriods(dntStatements.map((s) => ({ id: s.id, ngay: s.ngay, part: s.dnt! })), dntFees) : null;
    const partner = dntStatements.length ? "D&T" : "NAZA";
    const feeUnit = dntStatements.length ? ` ${symbol}` : "¥";
    const doneOf = (key: string) => (actions.done || {})[key];
    const bankOf = (f: string) => (actions.bank || {})[bankKey(f)];

    // ── ② các kỳ, mới → cũ (k.ky đã xếp) ────────────────────────────
    const periods: PeriodView[] = k.ky.map((x) => {
        const s = statements.find((y) => y.id === x.id)!;
        const bank = bankOf(x.filename) || null;
        let status: PeriodStatus, statusText: string, diff: number | null = null;
        if (x.phai_nhan_vnd != null && x.phai_nhan_vnd < 0) {
            status = "am";
            statusText = x.tru_vao_dai ? "Âm · đã trừ ở Đài" : x.kieu === "dnt" ? "Âm · phí nhiều hơn COD" : "Âm · trừ kỳ sau";
        } else {
            const p = periodState(x.phai_nhan_vnd, bank || undefined);
            status = p.state; diff = p.lech_vnd;
            statusText = p.state === "thieu_file"
                ? (bank ? "Đã nhập tiền về" : x.kieu === "bang" ? "Sao kê không ghi số phải nhận" : STATE_LABEL.thieu_file)
                : STATE_LABEL[p.state];
        }
        const audit = dntAudit?.get(x.id);
        const feeMismatches: FeeMismatch[] = audit ? audit.issues.map((d) => ({ ...d, kg: null, khoa: `${d.tracking}@${x.ngay || x.filename}` }))
            : feeSchedule ? (s.naza?.phi_dong || []).map((d) => auditFeeLine(d, feeSchedule)).filter((d): d is FeeMismatch => !!d) : [];
        return {
            ...x,
            luong: periodCashFlow(s),
            bank, trang_thai: status, trang_thai_chu: statusText, lech_bank_vnd: diff,
            lech_tien: k.lech.filter((l) => l.ky === x.filename)
                .map((l) => ({ order_no: l.order_id, tracking: l.tracking, cod: l.cod_don, tra: l.tra, chenh: round2(l.tra - l.cod_don) })),
            thua_sao_ke: k.khong_co_don.filter((l) => l.ky === x.filename)
                .map((l) => ({ order_no: l.order_id, tracking: l.tracking, so_tien: l.so_tien })),
            phi_sai: feeMismatches,
            ...(s.dnt ? { phu_phi: audit?.extra, thu_hoi: s.dnt.clawbacks } : {}),
        };
    });

    // ── ④ tỷ giá ─────────────────────────────────────────────────────
    const fx = fxLoss(periods.filter((x) => x.so_dong > 0).map((x) => ({
        filename: x.filename, period_date: x.ngay || "",
        rate_twd_rmb: x.luong?.ty_gia_rmb ?? null, rate_rmb_vnd: x.luong?.ty_gia_vnd ?? null, cod_twd: x.cod_local,
    })));

    // ── Σ còn phải gửi — đi đúng luồng NAZA kỳ gần nhất có tỷ giá ────
    const ratePeriod = periods.find((x) => x.luong?.ty_gia_rmb != null && x.luong?.ty_gia_vnd != null);
    const rateStatement = ratePeriod ? statements.find((y) => y.id === ratePeriod.id) : undefined;
    const codFeePct = rateStatement?.naza?.quy_te_rmb && rateStatement.naza.ve_rmb != null
        ? (rateStatement.naza.quy_te_rmb - rateStatement.naza.ve_rmb) / rateStatement.naza.quy_te_rmb : null;
    // Đơn đã bị NAZA trừ phí ở kỳ nào đó thì không trừ lại; chưa thì trừ phí trung bình NAZA đã tính.
    const feeByTracking = new Map<string, number>();
    for (const s of statements) for (const d of s.naza?.phi_dong || []) feeByTracking.set(feeLineKey(d), d.ship + d.first_leg + d.op);
    // D&T: đơn đã thu phí FF thì chỉ còn phí giao thành công; chưa thu thì cộng thêm FF. Đi theo bảng giá, không lấy trung bình.
    const fulfillCharged = new Set(dntStatements.flatMap((s) => s.dnt!.lines.filter((l) => l.fulfill).map((l) => l.tracking)));
    const avgFee = feeByTracking.size ? [...feeByTracking.values()].reduce((a, b) => a + b, 0) / feeByTracking.size : 0;
    const hasNazaFlow = !!ratePeriod;
    const estimate = (ds: CodOrder[]): Estimate => {
        const cod = ds.reduce((t, d) => t + (Number(d.cod_local) || 0), 0);
        if (!hasNazaFlow) {
            return { so_don: ds.length, cod_local: round2(cod), don_chua_tru_phi: 0, phi_uoc_rmb: 0, vnd_uoc: o.rateVnd > 0 ? Math.round(cod * o.rateVnd) : null };
        }
        const r1 = ratePeriod!.luong!.ty_gia_rmb!, r2 = ratePeriod!.luong!.ty_gia_vnd!;
        if (dntFees) {
            const waiting = ds.filter((d) => !fulfillCharged.has(normTracking(d.tracking)));
            const perOrder = dntDeliveredFee(dntFees, 0, 0), ff = Number(dntFees.fulfillment_fee_tiers?.[0]?.fee || 0);
            const fee = ds.length * perOrder + waiting.length * ff + cod * Number(dntFees.cod_fee_pct || 0);
            return { so_don: ds.length, cod_local: round2(cod), don_chua_tru_phi: waiting.length, phi_uoc_rmb: round2(fee), vnd_uoc: Math.round((cod - fee) * r2) };
        }
        const notYetCharged = ds.filter((d) => !feeByTracking.has(feeLineKey(d)) && !feeByTracking.has(feeLineKey({ tracking: "", order_id: d.order_id })));
        const estFee = notYetCharged.length * avgFee;
        const rmb = cod * r1 * (1 - (codFeePct ?? 0)) - estFee;
        return { so_don: ds.length, cod_local: round2(cod), don_chua_tru_phi: notYetCharged.length, phi_uoc_rmb: round2(estFee), vnd_uoc: Math.round(rmb * r2) };
    };
    const remaining = k.don.filter((d) => !d.da_tra);

    // ── Tiền chờ bao lâu + COD đi đâu (13/11/2026) — cùng thước màn Đài ──
    const periodDates = periods.map((x) => x.ngay).filter((d): d is string => !!d);
    const overdueAt = dntFees?.cod_overdue_periods ?? 2;
    const { age, overdue } = marketMoneyAge(remaining, periodDates, o.asOf, estimate, overdueAt);
    const composition = marketCodComposition(periods);

    // ── Tổng quan ngân hàng ──────────────────────────────────────────
    const awaitingBank = periods.filter((x) => x.trang_thai === "cho_nhap");
    const bankMismatch = periods.filter((x) => x.trang_thai === "lech");
    const overview = {
        ky_cho_nhap: awaitingBank.length,
        tien_cho_nhap_vnd: Math.round(awaitingBank.reduce((t, x) => t + (x.phai_nhan_vnd ?? 0), 0)),
        ky_lech: bankMismatch.length,
        tien_lech_vnd: Math.round(bankMismatch.reduce((t, x) => t + Math.abs(x.lech_bank_vnd ?? 0), 0)),
        ky_khop: periods.filter((x) => x.trang_thai === "khop").length,
        bank_tolerance_vnd: BANK_TOLERANCE_VND,
    };

    // ── ① việc hôm nay ───────────────────────────────────────────────
    const tasks: Task[] = [];
    // Đơn đã giao qua ≥2 kỳ sao kê mà chưa thấy tiền — như màn Đài (13/11/2026). Tự hết khi tiền về.
    if (overdue.length) {
        tasks.push({
            id: "qua-han", muc: "gap", tieu_de: "Đơn đã giao quá hạn, chưa được trả", so: overdue.length, don_vi: "đơn",
            chi_tiet: `${fmtMoney(round2(overdue.reduce((t, d) => t + (Number(d.cod_local) || 0), 0)))} — đã qua từ ${overdueAt} kỳ sao kê mà chưa thấy tiền. `
                + overdue.slice(0, 3).map((d) => d.order_id).join(" · ") + (overdue.length > 3 ? " …" : "")
                + " — danh sách đủ ở khối “Đơn đã giao — chưa thấy tiền trên sao kê” bên dưới.",
            done_key: "", nut: [], ghi_chu: "",
        });
    }
    const openDiscrepancies = periods.flatMap((x) => x.lech_tien).filter((l) => !doneOf(doneKey("lech", l.tracking || l.order_no)));
    if (openDiscrepancies.length) {
        tasks.push({
            id: "lech-tien", muc: "soat", tieu_de: `${partner} trả khác số ghi trên đơn`, so: openDiscrepancies.length, don_vi: "đơn",
            chi_tiet: openDiscrepancies.slice(0, 3).map((l) => `${l.order_no}: đơn ghi ${fmtMoney(l.cod)} · họ trả ${fmtMoney(l.tra)}`).join(" · "),
            done_key: doneKey("lech", openDiscrepancies[0].tracking || openDiscrepancies[0].order_no), nut: ["da_hoi", "bo_qua"], ghi_chu: "",
            done_keys: openDiscrepancies.map((l) => doneKey("lech", l.tracking || l.order_no)),
        });
    }
    const thua = periods.flatMap((x) => x.thua_sao_ke).filter((t) => !doneOf(doneKey("thua", t.tracking || t.order_no)));
    if (thua.length) {
        tasks.push({
            id: "thua", muc: "soat", tieu_de: `Tra lại đơn ${partner} trả mà mình không có`, so: thua.length, don_vi: "dòng",
            chi_tiet: thua.slice(0, 3).map((t) => `${t.order_no} · ${t.tracking}`).join(" · "),
            done_key: doneKey("thua", thua[0].tracking || thua[0].order_no), nut: ["da_hoi", "bo_qua"], ghi_chu: "",
            done_keys: thua.map((t) => doneKey("thua", t.tracking || t.order_no)),
        });
    }
    const feeMismatches = periods.flatMap((x) => x.phi_sai).filter((f) => f.chenh > 0 && !doneOf(doneKey("phi", f.khoa || f.tracking || f.order_id)));
    if (feeMismatches.length) {
        tasks.push({
            id: "phi-sai", muc: "soat", tieu_de: `Hỏi ${partner} về phí thu cao hơn bảng giá`, so: feeMismatches.length, don_vi: "đơn",
            chi_tiet: `Thu dư ${so2(feeMismatches.reduce((t, f) => t + f.chenh, 0))}${feeUnit} — ${feeReasonSummary(feeMismatches)}.`,
            done_key: doneKey("phi", feeMismatches[0].khoa || feeMismatches[0].tracking || feeMismatches[0].order_id), nut: ["da_hoi", "bo_qua"], ghi_chu: "",
            done_keys: feeMismatches.map((f) => doneKey("phi", f.khoa || f.tracking || f.order_id)),
        });
    }
    // D&T: phụ phí ngoài bảng giá + COD trả rồi bị thu hồi — tiền bị trừ mà file không nói lý do.
    const extraKey = (x: PeriodView) => doneKey("phi", `PHU-PHI@${x.ngay || x.filename}`);
    const extraPeriods = periods.filter((x) => x.phu_phi?.tien && !doneOf(extraKey(x)));
    if (extraPeriods.length) {
        tasks.push({
            id: "phu-phi", muc: "soat", tieu_de: `Hỏi ${partner} phụ phí không có trong bảng giá`, so: extraPeriods.reduce((t, x) => t + x.phu_phi!.so_don, 0), don_vi: "đơn",
            chi_tiet: `${fmtMoney(extraPeriods.reduce((t, x) => t + x.phu_phi!.tien, 0))} ở cột “Phụ phí khác” — kỳ ${extraPeriods.map((x) => `${dmy(x.ngay).slice(0, 5)} (${so2(x.phu_phi!.tien)})`).join(", ")}.`,
            done_key: extraKey(extraPeriods[0]), nut: ["da_hoi", "bo_qua"], ghi_chu: "", done_keys: extraPeriods.map(extraKey),
        });
    }
    const clawKey = (t: string) => doneKey("lech", `THU-HOI-${t}`);
    const clawbacks = periods.flatMap((x) => (x.thu_hoi || []).map((c) => ({ ...c, ngay: x.ngay }))).filter((c) => !doneOf(clawKey(c.tracking)));
    if (clawbacks.length) {
        tasks.push({
            id: "thu-hoi", muc: "soat", tieu_de: `Xin ${partner} bằng chứng đơn bị thu hồi COD`, so: clawbacks.length, don_vi: "đơn",
            chi_tiet: `${fmtMoney(clawbacks.reduce((t, c) => t + c.amount, 0))} đã trả rồi trừ lại vì khách khiếu nại: `
                + clawbacks.map((c) => `${c.tracking} (${so2(c.amount)})`).join(" · ") + ".",
            done_key: clawKey(clawbacks[0].tracking), nut: ["da_hoi", "bo_qua"], ghi_chu: "", done_keys: clawbacks.map((c) => clawKey(c.tracking)),
        });
    }
    if (awaitingBank.length) {
        const oldest = awaitingBank[awaitingBank.length - 1];
        tasks.push({
            id: "bank", muc: "ghi",
            tieu_de: awaitingBank.length === 1 ? `Nhập tiền thật về của kỳ chốt ${dmy(oldest.ngay)}` : `Đối chiếu ngân hàng ${awaitingBank.length} kỳ chưa ai kiểm`,
            so: overview.tien_cho_nhap_vnd, don_vi: "đ",
            chi_tiet: (awaitingBank.length === 1 ? "File đã soát xong. " : `Từ kỳ chốt ${dmy(oldest.ngay)} tới nay. File kỳ nào cũng soát xong, nhưng `) +
                "mở app ngân hàng gõ số thật vào mới biết " + partner + " chuyển đủ chưa — đây là khâu duy nhất hệ thống không tự thấy được.",
            done_key: oldest.filename, nut: ["nhap_bank"], ghi_chu: "",
        });
    }
    for (const x of bankMismatch) {
        if (doneOf(doneKey("lech", `BANK-${x.filename}`))) continue;
        tasks.push({
            id: `bank-lech:${x.filename}`, muc: "gap", tieu_de: `Kỳ chốt ${dmy(x.ngay)} — tiền về không khớp`,
            so: Math.round(x.lech_bank_vnd ?? 0), don_vi: "đ",
            chi_tiet: `Sao kê tính phải nhận ${vnd(x.phai_nhan_vnd ?? 0)}đ, thực nhận ${vnd(x.bank?.thuc_nhan_vnd ?? 0)}đ ngày ${dmy(x.bank?.ngay_ve)}. ` +
                `${(x.lech_bank_vnd ?? 0) < 0 ? "Thiếu" : "Dư"} ${vnd(Math.abs(x.lech_bank_vnd ?? 0))}đ.`,
            done_key: doneKey("lech", `BANK-${x.filename}`), nut: ["da_hoi", "bo_qua"], ghi_chu: "",
        });
    }
    const tre = statementOverdue(periods.filter((x) => x.kieu !== "bang").map((x) => x.ngay), o.asOf);
    if (tre.tre) {
        tasks.push({
            id: "thieu-sao-ke", muc: "soat", tieu_de: "Chưa có sao kê kỳ mới", so: tre.tre_ngay, don_vi: "ngày",
            chi_tiet: `Kỳ gần nhất là ${dmy(tre.ky_gan_nhat)}. ${partner} gửi đều mỗi ${STATEMENT_CYCLE_DAYS} ngày nên kỳ tiếp theo ` +
                `đáng lẽ có từ ${dmy(tre.du_kien)}. Xin ${partner} file .xlsx rồi kéo vào màn.`,
            done_key: "", nut: [], ghi_chu: "",
        });
    }

    // ── ③ máy soát — kỳ MỚI NHẤT ─────────────────────────────────────
    const checks: Check[] = [];
    const m = periods[0];
    const sm = m ? statements.find((y) => y.id === m.id) : undefined;
    if (m && sm) {
        const l = m.luong;
        if (m.kieu === "bang") {
            checks.push({ nhom: "A", ten: "Phép tính trong file", ok: null, chi_tiet: "Sao kê dạng bảng — không có sheet TỔNG để soát phép tính." });
        } else if (sm.dnt) {
            const gaps = dntSummaryGaps(sm.dnt), sum = sm.dnt.summary;
            checks.push({
                nhom: "A", ten: "Phép tính trong file", ok: gaps.length === 0,
                chi_tiet: gaps.length ? `${gaps.join("; ")}.`
                    : `Cộng lại ${sm.dnt.lines.length} dòng: COD ${fmtMoney(l!.cod_local)} − trừ ${fmtMoney(l!.tru_rmb.reduce((t, x) => t + x.so, 0))} = ${fmtMoney(l!.rmb_rong!)}; × ${vnd(sum.rate ?? 0)} = phải nhận ${vnd(sum.payable_vnd ?? 0)}đ — khớp SUMMARY.`,
            });
        } else if (!l) {
            checks.push({ nhom: "A", ten: "Phép tính trong file", ok: null, chi_tiet: "Bản tải lên trước 08/10/2026 chưa lưu sheet TỔNG — tải lại file kỳ này để soát." });
        } else {
            const deductedRmb = l.tru_rmb.reduce((t, x) => t + x.so, 0);
            const grossRmb = l.rmb ?? 0;
            const g1 = l.rmb_rong != null ? grossRmb - deductedRmb - l.rmb_rong : null;
            const g2 = l.vnd != null && l.phai_nhan_vnd != null ? l.vnd - l.tru_vnd.reduce((t, x) => t + x.so, 0) - l.phai_nhan_vnd : null;
            const ok1 = g1 != null && Math.abs(g1) < 0.5, ok2 = g2 != null && Math.abs(g2) < 1.5;
            checks.push({
                nhom: "A", ten: "Phép tính trong file", ok: g1 == null || g2 == null ? null : ok1 && ok2,
                chi_tiet: g1 == null || g2 == null ? "Thiếu số ở sheet TỔNG, không kiểm được phép quyết toán."
                    : ok1 && ok2 ? `Quy ra tệ ${so2(grossRmb)}¥ − trừ ${so2(deductedRmb)}¥ = ${so2(l.rmb_rong!)}¥; × ${vnd(l.ty_gia_vnd!)} − tiền hàng` +
                        (l.tru_vnd.some((x) => x.loai === "ky_truoc") ? " − khoản âm kỳ trước" : "") + ` = phải nhận ${vnd(l.phai_nhan_vnd!)}đ — tự khớp.`
                    : !ok1 ? `Phần tệ không khớp: ${so2(grossRmb)}¥ − ${so2(deductedRmb)}¥ ra ${so2(grossRmb - deductedRmb)}¥, file ghi ${so2(l.rmb_rong!)}¥.`
                        : `Phần tiền Việt không khớp: tính ra ${vnd(l.vnd! - l.tru_vnd.reduce((t, x) => t + x.so, 0))}đ, file ghi ${vnd(l.phai_nhan_vnd!)}đ.`,
            });
            const summaryReceived = sm.naza?.tong_dong?.find((x) => gon(x.zh).includes("本期回款金额"))?.so;
            const detailFees = (sm.naza?.phi_dong || []).reduce((t, d) => t + d.ship + d.first_leg + d.op, 0);
            // Cộng MỌI dòng phí của sheet TỔNG: mẫu Nhật tách 操作费 ra dòng riêng — chỉ lấy dòng
            // 速递运费 là báo lệch giả đúng bằng phí thao tác (kỳ 06/11/2026: 912¥ vs 855¥, lệch 57¥).
            const summaryFees = (sm.naza?.tong_dong || []).filter((x) => isFeeLine(x.zh)).reduce((t, x) => t + Math.abs(x.so), 0);
            const receivedGap = summaryReceived != null && sm.naza?.ve_rmb != null ? sm.naza.ve_rmb - summaryReceived : null;
            const receivedOk = receivedGap == null || Math.abs(receivedGap) < 0.5, feesOk = Math.abs(detailFees - summaryFees) < 0.5;
            checks.push({
                nhom: "A", ten: "Chi tiết cộng ra đúng số tổng", ok: receivedOk && feesOk,
                chi_tiet: !receivedOk ? `Tiền về từng đơn cộng ra ${so2(sm.naza!.ve_rmb!)}¥ nhưng sheet TỔNG ghi ${so2(summaryReceived!)}¥. Hỏi lại NAZA.`
                    : !feesOk ? `Sheet phí cộng ra ${so2(detailFees)}¥ nhưng sheet TỔNG trừ ${so2(summaryFees)}¥ — lệch ${so2(detailFees - summaryFees)}¥.`
                        : `${m.so_dong} đơn COD${sm.naza?.ve_rmb != null ? ` (tiền về ${so2(sm.naza.ve_rmb)}¥)` : ""}, ` +
                          `phí ${(sm.naza?.phi_dong || []).length} đơn cộng ra ${so2(detailFees)}¥ — khớp sheet TỔNG.`,
            });
        }
        const latestFx = fx.rows.find((x) => x.filename === m.filename);
        const previous = periods.slice(1).find((x) => x.luong?.ty_gia_rmb != null);
        const describeRate = (label: string, rate: number | null | undefined, prevRate: number | null | undefined) => {
            if (rate == null) return `${label}: không đọc được.`;
            if (prevRate == null) return `${label} ${rate} — chưa có kỳ trước để so.`;
            const d = (rate / prevRate - 1) * 100;
            if (Math.abs(d) < 0.05) return `${label} ${rate} — giữ nguyên.`;
            return `${label} ${rate} — ${d > 0 ? "tăng" : "giảm"} ${Math.abs(d).toFixed(2)}% so kỳ trước, ${d > 0 ? "có lợi" : "BẤT LỢI"} cho mình.`;
        };
        if (m.so_dong > 0) {
            checks.push({
                nhom: "A", ten: "Tỷ giá kỳ này",
                ok: latestFx?.thiet_vnd != null && latestFx.thiet_vnd < 1 ? true : null,
                chi_tiet: (sm.dnt ? describeRate(`${currency}→VND`, m.luong?.ty_gia_vnd, previous?.luong?.ty_gia_vnd) : `${describeRate(`${currency}→RMB`, m.luong?.ty_gia_rmb, previous?.luong?.ty_gia_rmb)} ${describeRate("RMB→VND", m.luong?.ty_gia_vnd, previous?.luong?.ty_gia_vnd)}`) +
                    (latestFx?.thiet_vnd == null ? "" : latestFx.tot_nhat ? " Đây là tỷ giá TỐT NHẤT " + partner + " từng đặt." : ` So với kỳ tốt nhất ${partner} từng đặt, kỳ này nhận ít đi ${vnd(latestFx.thiet_vnd)}đ.`),
            });
        }
        if (m.kieu === "naza") {
            const dups = sm.naza?.trung_phi || [];
            checks.push({
                nhom: "A", ten: "Thu hai lần phí trên một đơn", ok: dups.length === 0,
                chi_tiet: dups.length === 0 ? "Không mã vận đơn nào bị tính phí quá một lần trong kỳ."
                    : `${dups.length} mã bị tính phí ${dups[0].times} lần — thu dư ${so2(dups.reduce((t, d) => t + d.extra_rmb, 0))}¥. ` +
                      dups.slice(0, 3).map((d) => `${d.order_ids.join("/")} · ${d.tracking}`).join(" · "),
            });
        }
        checks.push({
            nhom: "B", ten: `${partner} trả khác số trên đơn`, ok: m.lech_tien.length === 0,
            chi_tiet: !m.so_dong ? "Kỳ này chưa thu được COD đơn nào." : m.lech_tien.length === 0 ? "Mọi đơn trả đúng số."
                : m.lech_tien.slice(0, 3).map((x) => `${x.order_no}: đơn ghi ${fmtMoney(x.cod)} · họ trả ${fmtMoney(x.tra)}`).join(" · "),
        });
        checks.push({
            nhom: "B", ten: "Đơn trên sao kê đều là đơn của mình", ok: m.thua_sao_ke.length === 0,
            chi_tiet: m.thua_sao_ke.length === 0 ? (m.so_dong ? `${m.khop + m.lech}/${m.so_dong} đơn tìm thấy trong bảng đơn ${code === "SG" ? "đối tác" : "của mình"}.` : "Không có dòng COD nào.")
                : `${m.thua_sao_ke.length} dòng không tìm ra đơn: ` + m.thua_sao_ke.slice(0, 3).map((x) => x.tracking || x.order_no).join(" · "),
        });
        if (dntFees && sm.dnt) {
            const over = m.phi_sai.filter((f) => f.chenh > 0), under = m.phi_sai.filter((f) => f.chenh < 0);
            const total = (fs: FeeMismatch[]) => fmtMoney(fs.reduce((t, f) => t + Math.abs(f.chenh), 0));
            checks.push({
                nhom: "B", ten: "Phí đúng bảng giá D&T", ok: over.length === 0,
                chi_tiet: (over.length ? `${over.length} đơn thu dư ${total(over)} — ${feeReasonSummary(over)}.`
                    : `Không đơn nào thu dư: giao thành công ${so2(dntDeliveredFee(dntFees, 0, 0))} + thu COD ${so2(Number(dntFees.cod_fee_pct || 0) * 100)}% + đóng hàng ${so2(Number(dntFees.fulfillment_fee_tiers?.[0]?.fee || 0))} ${symbol}, mỗi đơn một lần.`)
                    + (under.length ? ` ${under.length} đơn thu THIẾU ${total(under)} — D&T có thể truy thu.` : ""),
            });
            checks.push({
                nhom: "B", ten: "Phụ phí ngoài bảng giá", ok: !m.phu_phi?.tien,
                chi_tiet: m.phu_phi?.tien ? `${m.phu_phi.so_don} đơn, ${fmtMoney(m.phu_phi.tien)} — bảng giá không có khoản này.` : "Kỳ này không thu phụ phí mới nào.",
            });
            checks.push({
                nhom: "B", ten: "COD bị thu hồi", ok: !m.thu_hoi?.length,
                chi_tiet: m.thu_hoi?.length ? m.thu_hoi.map((c) => `${c.tracking} ${fmtMoney(c.amount)}`).join(" · ") : "Kỳ này không trừ lại COD đơn nào.",
            });
        }
        if (feeSchedule && m.kieu === "naza") {
            const feeLines = sm.naza?.phi_dong || [];
            const overcharged = m.phi_sai.filter((f) => f.chenh > 0), undercharged = m.phi_sai.filter((f) => f.chenh < 0);
            checks.push({
                nhom: "B", ten: "Phí giao hàng đúng bảng giá",
                ok: feeLines.length === 0 ? null : overcharged.length === 0,
                chi_tiet: feeLines.length === 0 ? "Kỳ này không có dòng phí nào."
                    : overcharged.length === 0
                        ? `${feeLines.length - undercharged.length}/${feeLines.length} đơn đúng bảng giá — chặng cuối ${b2(feeSchedule.last_leg?.first_2kg)}¥ (2 kg đầu) · chặng đầu ${b2(feeSchedule.first_leg_per_100g?.thuong)}¥/0,1 kg · đóng gói ${b2(feeSchedule.single_parcel_fee)}¥.` +
                          (undercharged.length ? ` ${undercharged.length} đơn thu THẤP hơn bảng.` : "")
                        : `${overcharged.length} đơn thu cao hơn bảng, dư ${so2(overcharged.reduce((t, f) => t + f.chenh, 0))}¥ — ${overcharged[0].ly_do}.`,
            });
            const th = sm.naza?.thu_ho || [];
            const pct = Number(feeSchedule.cod_fee?.pct ?? 0), min = Number(feeSchedule.cod_fee?.min ?? 0);
            if (th.length && pct > 0) {
                const codFeeOvercharged = th.filter((x) => x.phi_rmb - Math.max(min, pct * x.cod_rmb) > 0.01);
                const codFeeRate = th.reduce((t, x) => t + x.phi_rmb, 0) / Math.max(1e-9, th.reduce((t, x) => t + x.cod_rmb, 0));
                checks.push({
                    nhom: "B", ten: "Phí thu hộ đúng bảng giá", ok: codFeeOvercharged.length === 0,
                    chi_tiet: codFeeOvercharged.length === 0
                        ? `NAZA thu ${(codFeeRate * 100).toFixed(1).replace(".", ",")}% tiền COD — không vượt bảng giá ${(pct * 100).toFixed(0)}% (tối thiểu ${b2(min)}¥/đơn).`
                        : `${codFeeOvercharged.length} đơn thu phí thu hộ cao hơn bảng (${(pct * 100).toFixed(0)}%, tối thiểu ${b2(min)}¥).`,
                });
            }
        }
        const goodsCost = m.tien_hang_vnd ?? 0;
        if (m.kieu === "naza") {
            checks.push({
                nhom: "B", ten: "Tiền hàng NAZA trừ", ok: null,
                chi_tiet: goodsCost ? `NAZA trừ ${vnd(goodsCost)}đ tiền hàng ${code === "SG" ? "Singapore" : ""} — chưa có file tiền hàng của nước này để so, đối chiếu tay với đơn mua hàng.`
                    : "Kỳ này NAZA không trừ tiền hàng.",
            });
        }
    }

    return {
        ky: periods, viec: tasks, checks,
        tien_ve: {
            da_gui_ve_vnd: k.da_gui_ve.vnd, co_uoc: k.da_gui_ve.co_uoc, so_ky: statements.length,
            ky_am: k.da_gui_ve.ky_am, am_vnd: k.da_gui_ve.am_vnd,
            ky_da_doi_chieu_bank: periods.filter((x) => x.bank).length,
            thuc_nhan_vnd: periods.reduce((t, x) => t + (x.bank?.thuc_nhan_vnd ?? 0), 0),
            ty_gia: { rmb: ratePeriod?.luong?.ty_gia_rmb ?? null, vnd: ratePeriod?.luong?.ty_gia_vnd ?? null, thu_ho_pct: dntFees ? Number(dntFees.cod_fee_pct || 0) : codFeePct, ngay: ratePeriod?.ngay ?? null },
            cach_uoc: dntFees && hasNazaFlow ? "dnt" : hasNazaFlow ? "naza" : "ty_gia_khai",
            con_lai_da_giao: estimate(remaining.filter((d) => d.nhom === "da_giao")),
            con_lai_chua_giao: estimate(remaining.filter((d) => d.nhom === "chua_giao")),
            tuoi: age, co_cau: composition,
        },
        tong_quan: overview, fx,
    };
}

/** Gộp lý do giống nhau: "phí FF 3 thu lần hai (32 đơn)". NAZA in lý do đơn đầu như cũ. */
function feeReasonSummary(fs: FeeMismatch[]): string {
    if (!fs[0]?.khoa) return fs[0]?.ly_do ?? "";
    const count = new Map<string, number>();
    for (const f of fs) for (const w of f.ly_do.split(" · ")) {
        const k = w.replace(/ \((đã thu|bảng).*\)$/, "");
        count.set(k, (count.get(k) || 0) + 1);
    }
    return [...count].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} (${n} đơn)`).join(" · ");
}

const b2 = (n?: number | null) => so2(Number(n ?? 0));
