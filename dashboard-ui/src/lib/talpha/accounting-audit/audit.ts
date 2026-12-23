// ═══════════════════════════════════════════════════════════════════
// AGENT KẾ TOÁN — bộ soát (Sỹ Anh yêu cầu 23/12/2026: "xây dựng cho tao 1 Agent độc lập đi phân tích, tìm lỗi và báo cho tao về
// phần kế toán"). Mục 📒 Sổ tay quản lí → Agent kế toán.
//
// HÀM THUẦN: nhận JSON của chính các màn Kế toán + Sổ đơn hàng (engine.ts gọi route), trả danh sách lỗi có bằng chứng và cách
// tính. Khác bộ cảnh báo rủi ro (risk/): bộ kia nhắc việc kinh doanh mỗi giờ; agent này đối chiếu CHÉO các màn với nhau, soát
// lại phép tính của MỌI kỳ sao kê (màn Tiền COD về chỉ soát kỳ mới nhất) và soát độ tin được của Lãi lỗ.
// Không đưa tên / SĐT khách vào kết quả — kết quả còn được gửi cho AI viết tóm tắt.
// ═══════════════════════════════════════════════════════════════════
import { dayDiff, listSome, num, pct, vnd } from "../risk/format";
import type { MarketRef, Sources } from "../risk/types";
import type { AuditConfig } from "./config";

export type AuditGroup = "khop_man" | "sao_ke" | "tien_ve" | "lai_lo";
export const GROUP_LABEL: Record<AuditGroup, string> = {
    khop_man: "Các màn có khớp nhau không", sao_ke: "Sao kê đối tác", tien_ve: "Tiền về tay", lai_lo: "Lãi lỗ có tin được không",
};
export type AuditSeverity = "critical" | "warning" | "info";
export type AuditFinding = {
    /** Khoá đứng yên qua các lượt: "<loại>:<nước>". */
    id: string; group: AuditGroup; severity: AuditSeverity; market: string | null;
    title: string; detail: string;
    /** Con số trên ra từ đâu — để người đọc tự kiểm được. */
    how: string;
    action: string;
    /** Mã đơn / kỳ cụ thể. */
    evidence: string[];
    money_vnd: number | null;
    tab: string; tab_query?: string;
};
export type AuditPass = { group: AuditGroup; title: string };
/** Một dòng bảng "Đơn đã giao đang ở đâu" — đã giao = đã trả + chờ trả. */
export type DeliveredRow = {
    market: string; name: string; ledger_delivered: number; delivered: number; paid: number; waiting: number; waiting_vnd: number | null;
    periods: number; last_period: string | null; bank_unchecked: number;
};
export type AuditResult = { findings: AuditFinding[]; passed: AuditPass[]; delivered: DeliveredRow[]; missing_sources: string[] };

const RANK: Record<AuditSeverity, number> = { critical: 3, warning: 2, info: 1 };
const dm = (iso?: string | null) => (iso && iso.length >= 10 ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "?");
const count = (n: number) => Math.round(n).toLocaleString("vi-VN");
const so2 = (n: number) => (Math.round(n * 100) / 100).toLocaleString("vi-VN");
const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((t, x) => t + (num(f(x)) || 0), 0);

/** Một kỳ sao kê, chung một dạng cho Đài và các nước khác. */
type Period = {
    date: string | null; payable: number | null; status: string; orders: number;
    gross_rmb: number | null; deducted_rmb: number; net_rmb: number | null; vnd_gap: number;
    fee_rmb: number; fee_parcels: number; carried: number[]; merged_into_tw: boolean; bank_gap: number | null; overcharged: any[];
};

function marketPeriods(body: any): Period[] {
    return (body?.so?.ky || []).map((k: any): Period => ({
        date: k.ngay, payable: k.phai_nhan_vnd ?? null, status: k.trang_thai, orders: num(k.so_dong),
        gross_rmb: k.luong?.rmb ?? null, deducted_rmb: sum(k.luong?.tru_rmb || [], (x: any) => x.so), net_rmb: k.luong?.rmb_rong ?? null,
        vnd_gap: num(k.luong?.chenh_vnd),
        fee_rmb: num(k.phi_rmb), fee_parcels: num(k.don_phi),
        carried: (k.luong?.tru_vnd || []).filter((x: any) => x.loai === "ky_truoc").map((x: any) => num(x.so)),
        merged_into_tw: !!k.tru_vao_dai, bank_gap: k.lech_bank_vnd ?? null, overcharged: (k.phi_sai || []).filter((x: any) => num(x.chenh) > 0),
    }));
}

function taiwanPeriods(body: any): Period[] {
    return (body?.periods || []).map((k: any): Period => {
        const l = k.luong || {};
        return {
            date: k.ngay_sao_ke || k.period_date || null, payable: k.settlement?.payable_vnd ?? l.phai_nhan_vnd ?? null,
            status: k.trang_thai, orders: num(k.orders_paid),
            gross_rmb: l.rmb ?? null, deducted_rmb: num(l.phi_ship_rmb) + num(l.phi_thao_tac_rmb), net_rmb: l.rmb_rong ?? null,
            // Đài đã có phép tự kiểm riêng của NAZA ở mỗi kỳ (settlement.math_ok) — dùng luôn, không tính lại lần hai.
            vnd_gap: 0, fee_rmb: 0, fee_parcels: 0, carried: [], merged_into_tw: false, bank_gap: k.lech_bank_vnd ?? null, overcharged: [],
        };
    });
}

export function auditAccounting(src: Sources, cfg: AuditConfig, ctx: { today: string; markets: MarketRef[] }): AuditResult {
    const findings: AuditFinding[] = [], passed: AuditPass[] = [], delivered: DeliveredRow[] = [];
    const add = (f: Omit<AuditFinding, "money_vnd" | "evidence"> & Partial<Pick<AuditFinding, "money_vnd" | "evidence">>) =>
        findings.push({ ...f, money_vnd: f.money_vnd ?? null, evidence: f.evidence ?? [] });
    const ok = (group: AuditGroup, title: string) => passed.push({ group, title });
    const bySize = (money: number): AuditSeverity => (Math.abs(money) >= cfg.critical_vnd ? "critical" : "warning");

    for (const m of ctx.markets) {
        const tw = m.code === "TW";
        const cod = tw ? src.ledger_TW : src[`cod_${m.code}`];
        const ledger = src[`ledger_${m.code}`];
        if (!cod?.ok) continue;
        const b = cod.body, name = m.display, q = `market=${m.code}`;
        const cash = tw ? b.tien_ve : b.so?.tien_ve, overview = tw ? b.tong_quan : b.so?.tong_quan;
        const rate = tw ? num(b.ty_gia_vnd) : num(b.market?.rate_vnd);
        const cur = tw ? "NT$" : b.market?.symbol || "";
        const periods = (tw ? taiwanPeriods(b) : marketPeriods(b)).sort((x, y) => String(y.date || "").localeCompare(String(x.date || "")));
        const hasStatements = periods.length > 0;

        // ── Đơn từng nước về một dạng: đã giao chưa, đã trả bao nhiêu ──
        const orders: { id: string; date: string; delivered: boolean; paid: number | null; cod: number; status: string }[] = tw
            ? (b.rows || []).map((r: any) => ({ id: r.order_no, date: r.order_date || "", delivered: r.status === "Delivered", paid: r.paid_twd ?? null, cod: num(r.cod_twd), status: r.status_raw || r.status || "" }))
            : (b.don || []).map((d: any) => ({ id: d.order_id, date: d.order_date || "", delivered: d.nhom === "da_giao", paid: d.da_tra ? num(d.da_tra.so_tien) : null, cod: num(d.cod_local), status: d.trang_thai || "" }));
        const done = orders.filter((o) => o.delivered);
        const waiting = done.filter((o) => o.paid == null).sort((x, y) => x.date.localeCompare(y.date));
        const waitingVnd = cash?.con_lai_da_giao?.vnd_uoc ?? null;
        const ledgerRows: any[] = ledger?.ok ? ledger.body?.rows || [] : [];
        const ledgerDone = ledgerRows.filter((r) => r.status === "Delivered");
        delivered.push({
            market: m.code, name, ledger_delivered: ledger?.ok ? ledgerDone.length : done.length, delivered: done.length, paid: done.length - waiting.length,
            waiting: waiting.length, waiting_vnd: waitingVnd, periods: periods.length, last_period: periods[0]?.date || null, bank_unchecked: num(overview?.ky_cho_nhap),
        });

        // ── ① Tiền COD về ↔ Sổ đơn hàng: cùng danh sách đơn đã giao, cùng tiền (Đài hai màn đọc chung một sổ) ──
        if (!tw && ledger?.ok) {
            // Một mã đơn có thể nằm trên hai kiện (Singapore S1041) — cộng theo mã rồi mới so, không thì báo lệch giả.
            const byId = (xs: { id: string; cod: number }[]) => {
                const out = new Map<string, { n: number; cod: number }>();
                for (const x of xs) { const v = out.get(x.id) || { n: 0, cod: 0 }; v.n++; v.cod += x.cod; out.set(x.id, v); }
                return out;
            };
            const a = byId(done), z = byId(ledgerDone.map((r) => ({ id: String(r.order_no), cod: num(r.cod_local) })));
            const onlyCod = [...a.keys()].filter((id) => !z.has(id)), onlyLedger = [...z.keys()].filter((id) => !a.has(id));
            const moneyOff = [...a].filter(([id, v]) => z.has(id) && (z.get(id)!.n !== v.n || Math.abs(z.get(id)!.cod - v.cod) > 0.01)).map(([id]) => id);
            const off = onlyCod.length + onlyLedger.length;
            if (off >= cfg.mismatch_orders || moneyOff.length) {
                add({
                    id: `khop-don:${m.code}`, group: "khop_man", severity: "critical", market: m.code,
                    title: `${name}: màn Tiền COD về và Sổ đơn hàng lệch nhau ${count(off + moneyOff.length)} đơn`,
                    detail: `Tiền COD về đếm ${count(done.length)} đơn đã giao, Sổ đơn hàng ${count(ledgerDone.length)}.` + (moneyOff.length ? ` ${count(moneyOff.length)} đơn ghi tiền COD khác nhau.` : ""),
                    how: "So từng mã đơn trạng thái Giao thành công ở hai màn, mọi ngày.",
                    action: "Đây là lỗi của dashboard, không phải của đối tác — báo sửa.",
                    evidence: [...onlyCod.map((x) => `${x}: chỉ có ở Tiền COD về`), ...onlyLedger.map((x) => `${x}: chỉ có ở Sổ đơn hàng`), ...moneyOff.map((x) => `${x}: tiền COD khác nhau`)].slice(0, 20),
                    tab: "order-ledger", tab_query: q,
                });
            } else ok("khop_man", `${name}: ${count(done.length)} đơn đã giao khớp giữa Tiền COD về và Sổ đơn hàng`);
        }
        const paidNotDone = orders.filter((o) => o.paid != null && !o.delivered);
        if (paidNotDone.length) {
            add({
                id: `tra-chua-giao:${m.code}`, group: "khop_man", severity: "info", market: m.code,
                title: `${name}: ${count(paidNotDone.length)} đơn đã được trả tiền mà trạng thái chưa phải Giao thành công`,
                detail: "Tiền về nghĩa là khách đã nhận, nên trạng thái vận đơn đang cũ hoặc sai. Tỷ lệ giao bị tính thấp hơn thật.",
                how: "Đơn có trên sao kê nhưng trạng thái ở Sổ đơn hàng khác Giao thành công.",
                action: "Tra lại vận đơn của các đơn này rồi sửa trạng thái.",
                evidence: paidNotDone.slice(0, 20).map((o) => `${o.id}: ${o.status}`), tab: "order-ledger", tab_query: q,
            });
        }

        // ── ② Sao kê ──
        if (!hasStatements) {
            const oldest = waiting[0]?.date, days = oldest ? dayDiff(oldest, ctx.today) : null;
            if (waiting.length && days != null && days >= cfg.no_statement_days) {
                add({
                    id: `chua-co-sao-ke:${m.code}`, group: "tien_ve", severity: bySize(num(waitingVnd)), market: m.code,
                    title: `${name}: ${count(waiting.length)} đơn đã giao, chưa có sao kê nào`,
                    detail: `Khoảng ${vnd(waitingVnd)} tiền khách đã trả. Đơn lâu nhất lên ngày ${dm(oldest)}. Máy không biết đối tác đã chuyển hay chưa.`,
                    how: "Đếm đơn Giao thành công chưa thấy trên kỳ sao kê nào; tiền quy theo tỷ giá, chưa trừ phí.",
                    action: "Xin đối tác file đối soát các kỳ đã chuyển, tải lên Tiền COD về.",
                    money_vnd: waitingVnd, tab: "cod-recon", tab_query: q,
                });
            }
        } else {
            const broken = periods.filter((p) => p.gross_rmb != null && p.net_rmb != null && !p.merged_into_tw && !tw
                && (Math.abs(p.gross_rmb - p.deducted_rmb - p.net_rmb) > cfg.math_tolerance_rmb || Math.abs(p.vnd_gap) > 1000));
            const twBroken = tw ? (b.periods || []).filter((k: any) => k.settlement?.math_ok === false) : [];
            if (broken.length || twBroken.length) {
                add({
                    id: `phep-tinh:${m.code}`, group: "sao_ke", severity: "critical", market: m.code,
                    title: `${name}: ${count(broken.length + twBroken.length)} kỳ sao kê cộng trừ không ra số phải nhận`,
                    detail: "Hoặc đối tác tính sai, hoặc máy đọc thiếu dòng trong file. Cả hai đều làm sai số đơn đã trả.",
                    how: "Tiền COD quy ra tệ − các khoản trừ, so với số tệ còn lại ghi ở sheet TỔNG của từng kỳ.",
                    action: "Tải lại file của kỳ này. Vẫn lệch thì mở file, so sheet TỔNG với sheet đơn rồi hỏi đối tác.",
                    evidence: [...broken.map((p) => `Kỳ ${dm(p.date)}: tính ra ${so2(p.gross_rmb! - p.deducted_rmb)}¥, file ghi ${so2(p.net_rmb!)}¥` + (Math.abs(p.vnd_gap) > 1000 ? ` · lệch ${vnd(p.vnd_gap)}` : "")),
                        ...twBroken.map((k: any) => `Kỳ ${dm(k.period_date)}: ${k.settlement.math_note}`)],
                    tab: "cod-recon", tab_query: q,
                });
            } else ok("sao_ke", `${name}: phép tính của ${count(periods.length)} kỳ đều tự khớp`);

            const oddFee = periods.filter((p) => p.fee_parcels > 0 && p.fee_rmb / p.fee_parcels > cfg.max_fee_rmb_per_parcel);
            if (oddFee.length) {
                add({
                    id: `phi-la:${m.code}`, group: "sao_ke", severity: "critical", market: m.code,
                    title: `${name}: phí một kiện cao bất thường ở ${count(oddFee.length)} kỳ`,
                    detail: `Trên ${cfg.max_fee_rmb_per_parcel} tệ một kiện là khó có thật — thường do máy đọc nhầm cột hoặc nhầm đơn vị tiền. Lãi lỗ của nước này sẽ sai theo.`,
                    how: "Tổng phí của kỳ ÷ số kiện có dòng phí.", action: "Mở file kỳ này xem sheet phí tính bằng tiền gì, tải lại file.",
                    evidence: oddFee.map((p) => `Kỳ ${dm(p.date)}: ${so2(p.fee_rmb)}¥ ÷ ${count(p.fee_parcels)} kiện = ${so2(p.fee_rmb / p.fee_parcels)}¥`), tab: "cod-recon", tab_query: q,
                });
            }

            // Kỳ âm: đối tác phải trừ lại ở kỳ sau. Chưa thấy dòng trừ thì "đã gửi về" trên màn đang cao hơn tiền thật.
            const negative = periods.filter((p) => num(p.payable) < 0 && !p.merged_into_tw);
            const pending = negative.filter((n) => !periods.some((p) => String(p.date) > String(n.date) && p.carried.some((c) => Math.abs(c - Math.abs(n.payable!)) <= 1000)));
            if (pending.length) {
                const total = Math.abs(sum(pending, (p) => num(p.payable)));
                const skipped = pending.filter((n) => periods.some((p) => String(p.date) > String(n.date) && num(p.payable) > 0));
                add({
                    id: `ky-am:${m.code}`, group: "sao_ke", severity: "warning", market: m.code,
                    title: `${name}: ${count(pending.length)} kỳ âm, tổng ${vnd(total)} chưa thấy trừ lại`,
                    detail: "Phí và tiền hàng của các kỳ này nhiều hơn tiền COD, nên mình đang nợ đối tác. Khoản này sẽ bị trừ vào kỳ sau, đừng tính nó là tiền sắp về." +
                        (skipped.length ? ` Sau kỳ ${skipped.map((p) => dm(p.date)).join(", ")} đã có kỳ dương mà file không ghi dòng trừ nào.` : ""),
                    how: "Cộng số phải nhận âm của các kỳ, bỏ kỳ nào có dòng trừ đúng số đó ở kỳ sau.",
                    action: "Hỏi đối tác các khoản âm này trừ vào kỳ nào, bằng tiền hay bằng hàng.",
                    evidence: pending.map((p) => `Kỳ ${dm(p.date)}: ${vnd(p.payable)}`), money_vnd: total, tab: "cod-recon", tab_query: q,
                });
            } else if (negative.length) ok("sao_ke", `${name}: kỳ âm đã được trừ lại đủ`);

            const dated = periods.filter((p) => p.date).reverse();
            const gaps = dated.slice(1).map((p, i) => ({ from: dated[i].date!, to: p.date!, days: dayDiff(dated[i].date!, p.date!) || 0 })).filter((g) => g.days >= cfg.period_gap_days);
            if (gaps.length) {
                add({
                    id: `thieu-ky:${m.code}`, group: "sao_ke", severity: "warning", market: m.code,
                    title: `${name}: có thể thiếu ${count(gaps.length)} file sao kê ở giữa`,
                    detail: `Đối tác gửi 7 ngày một kỳ, nhưng có quãng dài từ ${cfg.period_gap_days} ngày không có file nào.`,
                    how: "Đo số ngày giữa hai kỳ liền nhau.", action: "Hỏi đối tác quãng này có kỳ nào không; có thì xin file rồi tải lên.",
                    evidence: gaps.map((g) => `${dm(g.from)} → ${dm(g.to)}: ${g.days} ngày`), tab: "cod-recon", tab_query: q,
                });
            } else ok("sao_ke", `${name}: các kỳ sao kê liền mạch`);
            const age = periods[0].date ? dayDiff(periods[0].date, ctx.today) : null;
            if (age != null && age >= cfg.statement_late_days) {
                add({
                    id: `sao-ke-cu:${m.code}`, group: "sao_ke", severity: "warning", market: m.code,
                    title: `${name}: ${age} ngày chưa có sao kê mới`, detail: `Kỳ mới nhất là ${dm(periods[0].date)}.`,
                    how: "Hôm nay trừ ngày của kỳ mới nhất.", action: "Xin đối tác file kỳ mới rồi tải lên.", tab: "cod-recon", tab_query: q,
                });
            }

            // Trả sai tiền / trả hai lần / dòng lạ.
            const wrong: { id: string; expected: number; got: number }[] = tw
                ? (b.periods || []).flatMap((k: any) => (k.lech_tien || []).map((x: any) => ({ id: x.order_no, expected: num(x.cod_twd), got: num(x.paid_twd) })))
                : (b.lech || []).map((x: any) => ({ id: x.order_id, expected: num(x.cod_don), got: num(x.tra) }));
            if (wrong.length) {
                const doubled = wrong.filter((x) => x.expected > 0 && Math.abs(x.got - 2 * x.expected) < 0.01).length;
                add({
                    id: `tra-sai:${m.code}`, group: "sao_ke", severity: "warning", market: m.code,
                    title: `${name}: ${count(wrong.length)} đơn đối tác trả khác số ghi trên đơn`,
                    detail: `Tổng trả lệch ${so2(sum(wrong, (x) => x.got - x.expected))} ${cur}.` + (doubled ? ` ${count(doubled)} đơn được trả đúng gấp đôi — có thể gộp hai đơn, có thể trả nhầm và sẽ bị đòi lại.` : ""),
                    how: "So tiền trên sao kê với COD ghi trên đơn.", action: "Hỏi đối tác từng đơn, rồi sửa COD trên đơn hoặc chờ họ chỉnh kỳ sau.",
                    evidence: wrong.slice(0, 20).map((x) => `${x.id}: đơn ghi ${count(x.expected)}, trả ${count(x.got)} ${cur}`),
                    money_vnd: sum(wrong, (x) => Math.abs(x.got - x.expected)) * rate || null, tab: "cod-recon", tab_query: q,
                });
            } else ok("sao_ke", `${name}: mọi đơn được trả đúng số tiền`);
            const twice: any[] = b.tra_hai_lan || [];
            if (twice.length) {
                add({
                    id: `tra-hai-lan:${m.code}`, group: "sao_ke", severity: "warning", market: m.code, title: `${name}: ${count(twice.length)} đơn nằm trên hai kỳ sao kê`,
                    detail: "Một đơn chỉ được trả một lần. Đối tác sẽ đòi lại, hoặc hai đơn đang dùng chung một mã.", how: "Cùng một đơn khớp được ở từ hai kỳ.",
                    action: "Hỏi đối tác đơn này trả lần nào là đúng.", evidence: twice.slice(0, 20).map((x) => String(x.order_id)), tab: "cod-recon", tab_query: q,
                });
            }
            const strange: { id: string; money: number }[] = tw
                ? (b.extra || []).map((x: any) => ({ id: x.order_no || x.tracking, money: num(x.amount_twd) }))
                : (b.khong_co_don || []).map((x: any) => ({ id: x.order_id || x.tracking, money: num(x.so_tien) }));
            if (strange.length) {
                add({
                    id: `dong-la:${m.code}`, group: "sao_ke", severity: "info", market: m.code, title: `${name}: ${count(strange.length)} dòng sao kê không tìm ra đơn`,
                    detail: `Đối tác trả ${count(sum(strange, (x) => x.money))} ${cur} cho mã mà sổ đơn không có. Đơn thật có thể vẫn đang bị kê là chưa trả.`,
                    how: "Dò mã vận đơn trước, mã đơn sau, trên mọi đơn của nước này.", action: "Tìm đơn gốc của từng mã (thường là đơn giao lại) rồi điền mã vận đơn mới vào bảng đơn.",
                    evidence: strange.slice(0, 20).map((x) => `${x.id}: ${count(x.money)} ${cur}`), money_vnd: sum(strange, (x) => x.money) * rate || null, tab: "cod-recon", tab_query: q,
                });
            }
            const over = periods.flatMap((p) => p.overcharged.map((x: any) => ({ ...x, date: p.date })));
            if (over.length) {
                add({
                    id: `phi-cao:${m.code}`, group: "sao_ke", severity: "info", market: m.code, title: `${name}: ${count(over.length)} kiện bị thu phí cao hơn bảng giá`,
                    detail: `Thu dư ${so2(sum(over, (x) => x.chenh))}¥.`, how: "Tính lại phí từng kiện theo bảng giá đã khai rồi so với số đối tác thu.",
                    action: "Gửi danh sách hỏi đối tác, đòi trừ lại kỳ sau.",
                    evidence: over.slice(0, 20).map((x) => `${x.order_id || x.tracking} (kỳ ${dm(x.date)}): thu ${so2(num(x.thu))}¥, đúng ${so2(num(x.dung))}¥`), tab: "cod-recon", tab_query: q,
                });
            }
            const mix = cash?.co_cau;
            const feeShare = mix && num(mix.cod_quy_vnd) > 0 ? num(mix.phi_vnd) / num(mix.cod_quy_vnd) : null;
            if (feeShare != null && feeShare >= cfg.fee_share_warn) {
                add({
                    id: `phi-an-cod:${m.code}`, group: "sao_ke", severity: feeShare >= cfg.fee_share_critical ? "critical" : "warning", market: m.code,
                    title: `${name}: phí đang ăn ${pct(feeShare)} tiền COD`,
                    detail: `Thu COD ${vnd(mix.cod_quy_vnd)}, phí ${vnd(mix.phi_vnd)}. Phí gồm cả kiện hoàn và kiện mới gửi chưa thu được tiền.`,
                    how: `Tổng phí ÷ tổng COD của ${count(num(mix.so_ky))} kỳ đọc được đủ luồng tiền.`, action: "Xem tỷ lệ giao của nước này trước khi gửi thêm hàng: đơn hoàn vẫn mất phí.",
                    money_vnd: num(mix.phi_vnd), tab: "cod-recon", tab_query: q,
                });
            }

            // ── ③ Tiền về tay ──
            const late = cash?.tuoi?.da_giao?.qua_han;
            if (late && num(late.so_don) > 0) {
                add({
                    id: `qua-han:${m.code}`, group: "tien_ve", severity: bySize(num(late.vnd_uoc)), market: m.code,
                    title: `${name}: ${count(late.so_don)} đơn đã giao quá hạn chưa được trả`,
                    detail: `Khoảng ${vnd(late.vnd_uoc)}, đã qua từ 2 kỳ sao kê.`,
                    how: "Đơn Giao thành công, từ ngày lên đơn đã có ít nhất 2 kỳ sao kê chốt mà không kỳ nào có đơn này.",
                    action: "Gửi danh sách đơn cho đối tác đòi tiền.",
                    evidence: waiting.slice(0, Math.min(20, num(late.so_don))).map((o) => `${o.id}: lên ${dm(o.date)}, ${count(o.cod)} ${cur}`),
                    money_vnd: num(late.vnd_uoc), tab: "order-ledger", tab_query: q,
                });
            } else ok("tien_ve", `${name}: không đơn nào quá hạn trả tiền`);
            const off = periods.filter((p) => p.status === "lech");
            if (off.length) {
                const gap = sum(off, (p) => Math.abs(num(p.bank_gap)));
                add({
                    id: `lech-ngan-hang:${m.code}`, group: "tien_ve", severity: "critical", market: m.code, title: `${name}: ${count(off.length)} kỳ ngân hàng nhận khác sao kê`,
                    detail: `Tổng lệch ${vnd(gap)}.`, how: "Số đã gõ từ ngân hàng trừ số phải nhận trên sao kê.", action: "Gửi đối tác ảnh sao kê ngân hàng để đối chiếu.",
                    evidence: off.map((p) => `Kỳ ${dm(p.date)}: lệch ${vnd(p.bank_gap)}`), money_vnd: gap, tab: "cod-recon", tab_query: q,
                });
            }
            const unchecked = periods.filter((p) => p.status === "cho_nhap");
            if (unchecked.length) {
                const total = sum(unchecked, (p) => num(p.payable));
                add({
                    id: `chua-doi-ngan-hang:${m.code}`, group: "tien_ve", severity: "warning", market: m.code,
                    title: `${name}: ${count(unchecked.length)} kỳ chưa ai đối chiếu ngân hàng, ${vnd(total)}`,
                    detail: "Sao kê ghi đã chuyển, nhưng chưa ai xác nhận tiền thật vào tài khoản. Nếu thiếu thì chưa ai biết.",
                    how: "Các kỳ có số phải nhận dương mà ô tiền về còn trống.", action: "Mở app ngân hàng, gõ số thật nhận của từng kỳ vào Tiền COD về.",
                    evidence: unchecked.map((p) => `Kỳ ${dm(p.date)}: ${vnd(p.payable)}`), money_vnd: total, tab: "cod-recon", tab_query: q,
                });
            } else if (!off.length) ok("tien_ve", `${name}: mọi kỳ dương đã khớp ngân hàng`);
        }
    }

    // ── ④ Lãi lỗ ──
    const income = src.income;
    if (income?.ok) {
        const b = income.body;
        const noCost: { name: string; code: string; missing: number; total: number }[] = [];
        for (const n of b.nuoc || []) {
            if (n.loi) {
                add({
                    id: `lai-lo-loi:${n.code}`, group: "lai_lo", severity: "critical", market: n.code, title: `${n.ten}: màn Lãi lỗ không đọc được số`,
                    detail: String(n.loi).slice(0, 200), how: "Màn Lãi lỗ tự báo lỗi khi đọc nguồn.", action: "Đây là lỗi của dashboard — báo sửa.", tab: "income-statement",
                });
                continue;
            }
            const parcels = n.tk?.kien?.tong, total = num(parcels?.n);
            if (total > 0) {
                const fee = num(n.tk?.du_kien?.phi?.di) / total, avgCod = num(parcels.cod) / total;
                if (avgCod > 0 && fee / avgCod >= cfg.parcel_fee_share) {
                    add({
                        id: `phi-kien:${n.code}`, group: "lai_lo", severity: "critical", market: n.code, title: `${n.ten}: Lãi lỗ đang trừ phí ${vnd(fee)} một kiện`,
                        detail: `Bằng ${pct(fee / avgCod)} tiền COD trung bình một kiện (${vnd(avgCod)}). Mức này thường do đọc sai phí trong sao kê, lãi hiện ra sẽ thấp hơn thật.`,
                        how: "Tổng phí chặng đi trong tháng ÷ số kiện.", action: "Kiểm tra sheet phí của các kỳ sao kê gần nhất.", tab: "income-statement",
                    });
                }
                const missing = num(n.tk?.thieu_gia_von);
                if (missing >= cfg.missing_cost_parcels) noCost.push({ name: n.ten, code: n.code, missing, total });
            }
        }
        if (noCost.length) {
            const missing = sum(noCost, (x) => x.missing);
            add({
                id: "thieu-gia-von", group: "lai_lo", severity: missing >= 100 ? "critical" : "warning", market: null,
                title: `${count(missing)} kiện tháng này chưa trừ giá vốn`,
                detail: "Hàng của các kiện này đang được tính giá 0đ, nên lãi hiện ra cao hơn thật.",
                how: "Đếm kiện có mã hàng chưa khai giá nhập ở màn Lãi lỗ.", action: "Khai giá nhập cho các mã còn thiếu.",
                evidence: noCost.sort((x, y) => y.missing - x.missing).map((x) => `${x.name}: ${count(x.missing)}/${count(x.total)} kiện`), tab: "income-statement",
            });
        } else ok("lai_lo", "Hầu hết kiện tháng này đã có giá vốn");
        if (!(b.van_hanh?.items || []).length) {
            add({
                id: "thieu-van-hanh", group: "lai_lo", severity: "warning", market: null, title: "Tháng này chưa nhập chi phí vận hành nào",
                detail: "Lương, mặt bằng, phần mềm đang là 0đ trong Lãi lỗ, nên lãi hiện ra cao hơn thật.", how: "Danh sách chi phí vận hành của màn Lãi lỗ đang trống.",
                action: "Nhập lương, mặt bằng, phần mềm của tháng vào Lãi lỗ.", tab: "income-statement",
            });
        } else ok("lai_lo", "Đã có chi phí vận hành của tháng");
        if ((b.missing_months || []).length) {
            add({
                id: "thieu-thang", group: "lai_lo", severity: "warning", market: null, title: "Lãi lỗ thiếu số quảng cáo của tháng", detail: listSome(b.missing_months.map(String)),
                how: "Màn Lãi lỗ tự báo tháng thiếu báo cáo.", action: "Bấm Cập nhật ngay ở thanh đầu trang.", tab: "income-statement",
            });
        }
    }
    const ads = src.ads_recon;
    if (ads?.ok) {
        const runs: any[] = [...(ads.body?.periods || [])].sort((x, y) => String(y.chay_luc).localeCompare(String(x.chay_luc)));
        const stale = runs[0] ? dayDiff(String(runs[0].chay_luc), ctx.today) : null;
        if (!runs.length || (stale != null && stale >= cfg.ads_recon_stale_days)) {
            add({
                id: "ads-cu", group: "lai_lo", severity: "warning", market: null,
                title: runs.length ? `${stale} ngày chưa đối soát tiền thẻ với quảng cáo` : "Chưa từng đối soát tiền thẻ với quảng cáo",
                detail: "Không biết thẻ có bị trừ khoản nào ngoài hoá đơn quảng cáo hay không.", how: "Ngày chạy gần nhất ở Thanh toán quảng cáo.",
                action: "Tải sao kê thẻ và hoá đơn quảng cáo lên Thanh toán quảng cáo.", evidence: runs[0] ? [`Lần gần nhất: ${dm(String(runs[0].chay_luc))}`] : [], tab: "ads-recon",
            });
        } else ok("lai_lo", "Đối soát thẻ với quảng cáo còn mới");
        const absurd = runs.filter((r) => Math.abs(num(r.summary?.bank_total)) > 1e12);
        if (absurd.length) {
            add({
                id: "ads-so-la", group: "lai_lo", severity: "info", market: null, title: `Thanh toán quảng cáo: ${count(absurd.length)} kỳ có số tiền vô lý`,
                detail: "Tổng tiền thẻ trên một nghìn tỷ — máy đọc nhầm số tài khoản hoặc mã giao dịch thành tiền.", how: "Tổng tiền trừ thẻ của kỳ.",
                action: "Bỏ qua số của kỳ này; tải lại sao kê thẻ dạng Excel thay cho PDF.", evidence: absurd.map((r) => `Kỳ ${r.ky}`), tab: "ads-recon",
            });
        }
    }

    findings.sort((x, y) => RANK[y.severity] - RANK[x.severity] || num(y.money_vnd) - num(x.money_vnd));
    return { findings, passed, delivered, missing_sources: Object.entries(src).filter(([, s]) => !s?.ok).map(([k]) => k) };
}

/** Nguồn phải đọc. Sổ đơn các nước đọc từ xa về — so đơn đã giao phải so MỌI ngày, như màn Tiền COD về. */
export function auditSourcePaths(today: string, markets: MarketRef[]): Record<string, string> {
    const from = new Date(Date.parse(`${today}T00:00:00Z`) - 400 * 86_400_000).toISOString().slice(0, 10);
    const paths: Record<string, string> = { ledger_TW: `order-ledger?to=${today}`, income: `income-statement?from=${today.slice(0, 8)}01&to=${today}`, ads_recon: "ads-recon" };
    for (const m of markets) {
        if (m.code === "TW") continue;
        paths[`cod_${m.code}`] = `cod-recon/market?market=${m.code}`;
        paths[`ledger_${m.code}`] = `order-ledger/market?market=${m.code}&from=${from}&to=${today}`;
    }
    return paths;
}
