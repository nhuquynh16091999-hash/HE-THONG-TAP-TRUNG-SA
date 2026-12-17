/**
 * GIAO HÀNG THEO SẢN PHẨM — một nước, đơn lên trong khoảng ngày đang chọn (Sỹ Anh yêu cầu 17/12/2026: "thêm vào phần
 * thông số giao hàng của từng sản phẩm để tao ra quyết định chạy quảng cáo", thay tab Theo dõi vận đơn).
 *
 * Chặng của từng đơn lấy từ deliveryStage — ĐÚNG luật của hàng ô "Theo hãng vận chuyển" ở Sổ đơn, nên hai màn cùng
 * một con số. Sáu nhóm ở đây chỉ gộp các chặng đó lại cho vừa một dòng bảng.
 *
 *   Tỷ lệ giao  = giao thành công ÷ (giao thành công + hoàn). Đơn chưa có kết quả KHÔNG vào mẫu số: tính vào thì sản
 *                 phẩm mới chạy mấy ngày nào cũng trông như giao kém.
 *   Tỷ lệ thận trọng = giao thành công ÷ (giao thành công + hoàn + hỏng / sự cố). Đo 17/12/2026: đơn giao được báo về
 *                 sớm, đơn hoàn báo về muộn, nên tỷ lệ giao của đơn MỚI đẹp giả — UAE LDP đơn lên tháng 12 ra 97,2% trong
 *                 khi đơn lên tháng 11 là 43,9%; coi đơn hỏng là hoàn thì ra 40,7%. KHÔNG phải mức sàn: đơn đang đi vẫn có thể hoàn.
 *   Doanh thu ước tính = tiền đơn đã giao + tiền đơn đang đi / chưa đi × tỷ lệ thận trọng (đơn hỏng tính 0).
 *   % ads       = tiền quảng cáo ÷ doanh thu ước tính. Chưa đơn nào có kết quả → null, không đoán.
 *
 * Đơn ghép nhiều sản phẩm đếm vào TỪNG sản phẩm (kiện đó hoàn là cả hai món cùng hoàn), tiền đơn thì chia ra; dòng
 * tổng đếm mỗi đơn một lần. Đơn huỷ và đơn Mới chưa xác nhận không tính.
 *
 * Hàm thuần — để test được.
 */
import type { DeliveryStage } from "./delivery-stage";
import type { ProductRef } from "./product-key";

export type DeliveryGroup = "giao" | "hoan" | "hong" | "dang_di" | "chua_di";

const GROUP_OF: Record<DeliveryStage, DeliveryGroup | null> = {
    da_nhan: "giao", hoan: "hoan", giao_hut: "hong", su_co: "hong",
    dang_giao: "dang_di", cho_lay: "dang_di", dang_di: "dang_di",
    da_len_don: "chua_di", chua_gui: "chua_di",
    chua_xac_nhan: null, huy: null,
};

export type DeliveryOrder = {
    stage: DeliveryStage;
    /** Tiền COD quy VND. */
    vnd: number;
    /** Hàng trong đơn; qty chỉ dùng để chia tiền đơn. */
    products: { ref: ProductRef; qty: number }[];
};

export type ProductDeliveryRow = Record<DeliveryGroup, number> & {
    sp: string; ma: string | null; ten: string;
    don: number;
    /** Đơn đã có kết quả cuối (giao + hoàn) — mẫu số của tỷ lệ giao. */
    co_ket_qua: number;
    ti_le_giao: number | null;
    ti_le_than_trong: number | null;
    doanh_so: number;
    doanh_thu_uoc: number | null;
    /** null = người xem không có quyền xem tiền ads. */
    ads: number | null;
    ads_moi_don: number | null;
    ti_le_ads: number | null;
};

type Acc = Record<DeliveryGroup, number> & { don: number; doanh_so: number; vnd_giao: number; vnd_cho: number };
const emptyAcc = (): Acc => ({ giao: 0, hoan: 0, hong: 0, dang_di: 0, chua_di: 0, don: 0, doanh_so: 0, vnd_giao: 0, vnd_cho: 0 });

function add(a: Acc, g: DeliveryGroup, vnd: number) {
    a[g]++; a.don++; a.doanh_so += vnd;
    if (g === "giao") a.vnd_giao += vnd;
    else if (g !== "hoan" && g !== "hong") a.vnd_cho += vnd;
}

function finish(ref: ProductRef, a: Acc, ads: number | null): ProductDeliveryRow {
    const done = a.giao + a.hoan;
    const rate = done ? a.giao / done : null;
    const safeRate = done + a.hong ? a.giao / (done + a.hong) : null;
    const revenue = safeRate === null ? null : a.vnd_giao + a.vnd_cho * safeRate;
    return {
        ...ref, giao: a.giao, hoan: a.hoan, hong: a.hong, dang_di: a.dang_di, chua_di: a.chua_di,
        don: a.don, co_ket_qua: done, ti_le_giao: rate, ti_le_than_trong: safeRate, doanh_so: a.doanh_so, doanh_thu_uoc: revenue, ads,
        ads_moi_don: ads !== null && a.don ? ads / a.don : null,
        ti_le_ads: ads !== null && revenue ? ads / revenue : null,
    };
}

export type AdCampaign = { id: string; ten: string; spend: number };
export type LinkedAds = {
    /** Khoá sản phẩm → tiền ads. */
    theo_sp: Map<string, { ref: ProductRef; spend: number }>;
    tong: number;
    /** Camp không biết chạy món nào — chỉ cộng vào dòng tổng. Nhiều tiền nhất đứng đầu. */
    chua_noi: AdCampaign[];
};

const squash = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toUpperCase();

/**
 * Tiền camp → sản phẩm (17/12/2026: camp landing đặt tên "THÁNH GIÁ 2", không mã 3 số — Sing, Nhật gần như 100% tiền ads
 * rơi ở dòng tổng). Ba bậc, dừng ở bậc đầu tiên ra kết quả:
 *   1. mã 3 số trong tên camp (shop đặt tên hàng theo mã);
 *   2. đơn mà camp đó đã mang về: chia tiền theo số đơn từng sản phẩm. Đứng TRƯỚC tên camp: Saudi có camp ghi
 *      "Jewelry - 02" mà 24/24 đơn là Jewelry - 03 (đo 17/12/2026);
 *   3. camp không tra được đơn (UAE chat-sale không có mã quảng cáo): một ô của tên camp ghi đúng tên sản phẩm
 *      ("…/Jewelry - 05/…") hoặc tên + phần thêm ("… NỤ F1"), tên dài nhất thắng.
 */
export function linkAds(
    camps: AdCampaign[],
    ordersOf: Map<string, { ref: ProductRef; n: number }[]>,
    known: ProductRef[],
    codeOf: (campaign: string) => ProductRef | null,
): LinkedAds {
    const theo_sp: LinkedAds["theo_sp"] = new Map();
    const give = (ref: ProductRef, spend: number) => {
        const e = theo_sp.get(ref.sp);
        if (e) e.spend += spend; else theo_sp.set(ref.sp, { ref, spend });
    };
    // Chỉ hàng KHÔNG có mã mới nối bằng tên; tên quá ngắn dễ trùng chữ khác trong tên camp.
    const names = known.filter((r) => !r.ma).map((ref) => ({ ref, key: squash(ref.ten) }))
        .filter((x) => x.key.length >= 4).sort((a, b) => b.key.length - a.key.length);
    const chua_noi: AdCampaign[] = [];
    let tong = 0;
    for (const c of camps) {
        tong += c.spend;
        const coded = codeOf(c.ten);
        if (coded) { give(coded, c.spend); continue; }
        const mix = ordersOf.get(c.id) || [];
        const total = mix.reduce((s, x) => s + x.n, 0);
        if (total) {
            for (const x of mix) give(x.ref, c.spend * x.n / total);
            continue;
        }
        const segments = c.ten.split("/").map(squash);
        const named = names.find((x) => segments.some((g) => g === x.key || g.startsWith(`${x.key} `)))?.ref;
        if (named) give(named, c.spend); else chua_noi.push(c);
    }
    return { theo_sp, tong, chua_noi: chua_noi.sort((a, b) => b.spend - a.spend) };
}

/** Một đơn POS: camp mang nó về (null = không tra được) và hàng trong đơn. */
export type PosAdOrder = { campaign_id: string | null; phone: string; day: string; refs: ProductRef[] };
/** Một kiện trong bảng đối tác (Đài, Sing, Nhật). */
export type PartnerParcel = { phone: string; day: string; refs: ProductRef[] };

/** Camp → số đơn từng sản phẩm, đọc thẳng hàng trên đơn POS. */
export function campaignProducts(orders: { campaign_id: string | null; refs: ProductRef[] }[]): Map<string, { ref: ProductRef; n: number }[]> {
    const out = new Map<string, { ref: ProductRef; n: number }[]>();
    for (const o of orders) {
        if (!o.campaign_id) continue;
        let list = out.get(o.campaign_id);
        if (!list) out.set(o.campaign_id, list = []);
        for (const ref of new Map(o.refs.map((r) => [r.sp, r])).values()) {
            const e = list.find((x) => x.ref.sp === ref.sp);
            if (e) e.n++; else list.push({ ref, n: 1 });
        }
    }
    return out;
}

/**
 * Nước đọc bảng đối tác: POS ghi "Gold Heart Chain Necklace" trong khi bảng đối tác ghi "052 - SET9" → đọc hàng ở POS là
 * tiền ads một dòng, đơn một dòng. Nên nối KIỆN với đơn POS theo số điện thoại (cùng luật tracking.order_match với
 * ops/talpha_reports/carrier_delivery.py: mấy số cuối, lệch ngày có hạn, gần nhất thắng) rồi lấy hàng của kiện.
 * Camp chưa có kiện nào (đơn vừa lên, đối tác chưa nhập) thì tạm lấy hàng trên POS, chỉ món có mã 3 số.
 */
export function campaignProductsByParcel(
    parcels: PartnerParcel[], orders: PosAdOrder[], opt: { digits: number; maxGapDays: number },
): Map<string, { ref: ProductRef; n: number }[]> {
    const phoneKey = (p: string) => { const d = p.replace(/\D/g, ""); return d.length >= 7 ? d.slice(-opt.digits) : ""; };
    const byPhone = new Map<string, PosAdOrder[]>();
    for (const o of orders) {
        const k = phoneKey(o.phone), list = byPhone.get(k);
        if (!k) continue;
        if (list) list.push(o); else byPhone.set(k, [o]);
    }
    const matched: { campaign_id: string | null; refs: ProductRef[] }[] = [];
    for (const p of parcels) {
        let best: { o: PosAdOrder; gap: number } | null = null;
        for (const o of byPhone.get(phoneKey(p.phone)) || []) {
            const gap = Math.abs(Date.parse(o.day) - Date.parse(p.day)) / 86_400_000;
            if (gap <= opt.maxGapDays && (!best || gap < best.gap)) best = { o, gap };
        }
        if (best) matched.push({ campaign_id: best.o.campaign_id, refs: p.refs });
    }
    const out = campaignProducts(matched);
    for (const [id, list] of campaignProducts(orders)) {
        const coded = list.filter((x) => x.ref.ma);
        if (!out.has(id) && coded.length) out.set(id, coded);
    }
    return out;
}

/** @param ads  tiền ads đã nối về sản phẩm (linkAds). null = người xem không có quyền xem tiền ads. */
export function buildProductDelivery(
    orders: DeliveryOrder[],
    ads: Pick<LinkedAds, "theo_sp" | "tong"> | null,
): { rows: ProductDeliveryRow[]; tong: ProductDeliveryRow } {
    const acc = new Map<string, { ref: ProductRef; a: Acc }>();
    const total = emptyAcc();
    for (const o of orders) {
        const g = GROUP_OF[o.stage];
        if (!g) continue;
        add(total, g, o.vnd);
        // Cùng một sản phẩm hai dòng (hai màu) trong một đơn vẫn là MỘT đơn của sản phẩm đó.
        const merged = new Map<string, { ref: ProductRef; qty: number }>();
        for (const p of o.products) {
            const m = merged.get(p.ref.sp);
            if (m) m.qty += p.qty; else merged.set(p.ref.sp, { ref: p.ref, qty: p.qty });
        }
        const qtyTotal = [...merged.values()].reduce((s, p) => s + p.qty, 0);
        for (const { ref, qty } of merged.values()) {
            let e = acc.get(ref.sp);
            if (!e) acc.set(ref.sp, e = { ref, a: emptyAcc() });
            add(e.a, g, o.vnd * (qtyTotal > 0 ? qty / qtyTotal : 1 / merged.size));
        }
    }
    // Sản phẩm có tiền ads mà kỳ này chưa ra đơn: vẫn phải hiện — đang đốt tiền.
    if (ads) for (const [sp, { ref }] of ads.theo_sp) if (!acc.has(sp)) acc.set(sp, { ref, a: emptyAcc() });
    const rows = [...acc.values()]
        .map(({ ref, a }) => finish(ref, a, ads ? ads.theo_sp.get(ref.sp)?.spend ?? 0 : null))
        .sort((x, y) => y.don - x.don || (y.ads ?? 0) - (x.ads ?? 0) || x.ten.localeCompare(y.ten, "vi"));
    return { rows, tong: finish({ sp: "TONG", ma: null, ten: "TỔNG" }, total, ads ? ads.tong : null) };
}
