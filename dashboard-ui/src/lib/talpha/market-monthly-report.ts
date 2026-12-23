// ═══════════════════════════════════════════════════════════════════
// Bản số theo NƯỚC × NGÀY × NGƯỜI — vòng ghi Sheet (ops/talpha_reports/format_all.py) ghi mỗi giờ
// vào bảng market_monthly_reports (15/11/2026 — trước đó file data/bao_cao_nuoc/<YYYY-MM>.json),
// mỗi tháng một dòng, CÙNG lúc với bảng TỔNG TEAM:
//   { thang, ghi_luc, khong_gan, nuoc: { "Japan": { "2026-10-12": { "SAnh": { ads, mess, don,
//     doanh_so, ds_giao_tc } } } } }
// Số tin nhắn của nước Meta không báo (Nhật) trong bản này đã là số Pancake — nên màn nào tự tính
// từ kho số (số Meta) mà cần mess Nhật thì lấy ở đây cho khớp Sheet (Sỹ Anh 13/10/2026).
// ═══════════════════════════════════════════════════════════════════
// Phần THUẦN (có test, tests/pancake.test.cjs). Phần đọc kho (docBan, messPancakeTuBan) ở
// ./market-report-store.ts — tách riêng để bản build test không kéo theo lib/db.ts.
//
// 23/12/2026 — bản này là nguồn số TỪNG NGƯỜI của mọi tab ngoài Tổng quan (Chi phí quảng cáo → Theo marketer,
// Marketing & Ads khi xem theo team): cộng bằng sumByPerson() bên dưới, KHÔNG tự tính lại từ kho số. Trước đó
// mỗi tab một cách tính nên cùng một người ra ba con số (Sỹ Anh tháng 12: Tổng quan 57,9tr ads, Chi phí quảng
// cáo 7,9tr; Chinh: Tổng quan 383 đơn, màn nhân viên 27 đơn). Bản ghi từ ngày này có thêm:
//   • ô người có `ads_tiktok` — phần TikTok nằm TRONG `ads` (không cộng thêm);
//   • `chuyen_so: { "Japan": { "2026-12-06": [{ tu, sang, ads, mess, don, doanh_so, ds_giao_tc }] } }` — phần số
//     đã đổi tên ở bước credited_marketer (người ngừng chạy → người cầm nước). Số này ĐÃ nằm trong ô của người
//     `sang`; ghi ra để màn hình chú thích "camp Thương chạy — tính cho Sỹ Anh", không cộng thêm lần nữa.

/** Một ô (nước × ngày × người). */
export type PersonCell = {
    ads?: number | null; ads_tiktok?: number | null; mess?: number | null; don?: number | null;
    doanh_so?: number | null; ds_giao_tc?: number | null;
};
/** Một dòng "chuyển số": số mang tên `tu` (khoá người) đã tính cho `sang`. */
export type TransferCell = Omit<PersonCell, "ads_tiktok"> & { tu: string; sang: string };
export type MarketMonthlyReport = {
    thang: string; ghi_luc?: string | null; khong_gan?: string;
    nuoc: Record<string, Record<string, Record<string, PersonCell>>>;
    chuyen_so?: Record<string, Record<string, TransferCell[]>>;
};

/** Tổng của một người (hoặc ô "(không gán)") — cùng tên cột với một dòng của bảng TỔNG TEAM (team-summary-sheet.ts). */
export type PersonTotals = { ads: number; ads_tiktok: number; mess: number; don: number; doanh_so: number; ds_giao_tc: number };
export type PersonTransfer = Omit<PersonTotals, "ads_tiktok"> & { tu: string; sang: string; market: string };
export type PersonSums = {
    /** Khoá người ("SAnh"…) → tổng trên các nước được cộng. KHÔNG gồm ô "(không gán)". */
    people: Record<string, PersonTotals>;
    /** Ô "(không gán)" — đơn của shop chưa nối được với ai; null khi không có số. */
    unassigned: PersonTotals | null;
    /** Phần số đã đổi tên, gom theo (từ, sang, nước), tiền ads lớn trước. Rỗng khi bản chưa ghi `chuyen_so`. */
    transfers: PersonTransfer[];
    /** false = có ô tiêu tiền trong khoảng chưa ghi `ads_tiktok` (bản ghi trước 23/12/2026) → không tách được Facebook / TikTok. */
    tiktok_split: boolean;
};

const emptyTotals = (): PersonTotals => ({ ads: 0, ads_tiktok: 0, mess: 0, don: 0, doanh_so: 0, ds_giao_tc: 0 });
const num = (v: unknown): number => { const n = Number(v ?? 0); return Number.isFinite(n) ? n : 0; };

/**
 * Cộng số theo NGƯỜI trên các nước `keys` trong khoảng [from, to]. THUẦN.
 * Cộng mọi nước = đúng tab từng người của bảng TỔNG TEAM (cùng một bộ ô của vòng báo cáo); cộng một phần nước =
 * số của người đó TRONG các nước ấy — thứ bảng TỔNG TEAM không có (tab người gộp mọi nước).
 */
export function sumByPerson(reports: MarketMonthlyReport[], from: string, to: string, keys: string[]): PersonSums {
    const people: Record<string, PersonTotals> = {};
    const unassigned = emptyTotals();
    const transfers = new Map<string, PersonTransfer>();
    let tiktokSplit = true;
    for (const b of reports) {
        const unassignedLabel = b.khong_gan || "(không gán)";
        for (const k of keys) {
            for (const [date, cells] of Object.entries(b.nuoc?.[k] || {})) {
                if (date < from || date > to) continue;
                for (const [nv, c] of Object.entries(cells || {})) {
                    const t = nv === unassignedLabel ? unassigned : (people[nv] = people[nv] || emptyTotals());
                    t.ads += num(c?.ads); t.mess += num(c?.mess); t.don += num(c?.don);
                    t.doanh_so += num(c?.doanh_so); t.ds_giao_tc += num(c?.ds_giao_tc);
                    if (c?.ads_tiktok === undefined || c?.ads_tiktok === null) { if (num(c?.ads) > 0) tiktokSplit = false; }
                    else t.ads_tiktok += num(c.ads_tiktok);
                }
            }
            for (const [date, rows] of Object.entries(b.chuyen_so?.[k] || {})) {
                if (date < from || date > to) continue;
                for (const r of rows || []) {
                    if (!r?.tu || !r?.sang) continue;
                    const id = [r.tu, r.sang, k].join("|");
                    const t = transfers.get(id) || { tu: r.tu, sang: r.sang, market: k, ads: 0, mess: 0, don: 0, doanh_so: 0, ds_giao_tc: 0 };
                    t.ads += num(r.ads); t.mess += num(r.mess); t.don += num(r.don);
                    t.doanh_so += num(r.doanh_so); t.ds_giao_tc += num(r.ds_giao_tc);
                    transfers.set(id, t);
                }
            }
        }
    }
    const hasUnassigned = unassigned.ads || unassigned.mess || unassigned.don || unassigned.doanh_so;
    return {
        people,
        unassigned: hasUnassigned ? unassigned : null,
        transfers: [...transfers.values()].sort((a, b) => b.ads - a.ads || b.don - a.don || a.tu.localeCompare(b.tu) || a.market.localeCompare(b.market)),
        tiktok_split: tiktokSplit,
    };
}

/** Các tháng "YYYY-MM" chạm khoảng [tu, den]. */
export function monthsInRange(from: string, to: string): string[] {
    const out: string[] = [];
    let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7));
    const yd = Number(to.slice(0, 4)), md = Number(to.slice(5, 7));
    while ((y < yd || (y === yd && m <= md)) && out.length < 36) {
        out.push(`${y}-${String(m).padStart(2, "0")}`);
        if (++m > 12) { m = 1; y++; }
    }
    return out;
}

/** Mess của các nước `keys` trong khoảng [tu, den], gom theo người (khoá tab: "SAnh"…). THUẦN. */
export function sumMessByPerson(bans: MarketMonthlyReport[], from: string, to: string, keys: string[]): { tong: number; theoNguoi: Record<string, number> } {
    const byPerson: Record<string, number> = {};
    let total = 0;
    for (const b of bans) {
        for (const k of keys) {
            for (const [date, people] of Object.entries(b.nuoc?.[k] || {})) {
                if (date < from || date > to) continue;
                for (const [nv, stats] of Object.entries(people || {})) {
                    const n = Number(stats?.mess || 0);
                    if (!n) continue;
                    byPerson[nv] = (byPerson[nv] || 0) + n;
                    total += n;
                }
            }
        }
    }
    return { tong: total, theoNguoi: byPerson };
}
