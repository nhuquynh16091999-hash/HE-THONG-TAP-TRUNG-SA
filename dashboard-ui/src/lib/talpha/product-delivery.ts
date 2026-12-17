/**
 * GIAO HÀNG THEO SẢN PHẨM — một nước, đơn lên trong khoảng ngày đang chọn (Sỹ Anh yêu cầu 17/12/2026: "thêm vào phần
 * thông số giao hàng của từng sản phẩm để tao ra quyết định chạy quảng cáo", thay tab Theo dõi vận đơn).
 *
 * Chặng của từng đơn lấy từ deliveryStage — ĐÚNG luật của hàng ô "Theo hãng vận chuyển" ở Sổ đơn, nên hai màn cùng
 * một con số. Sáu nhóm ở đây chỉ gộp các chặng đó lại cho vừa một dòng bảng.
 *
 *   Tỷ lệ giao  = giao thành công ÷ (giao thành công + hoàn). Đơn chưa có kết quả KHÔNG vào mẫu số: tính vào thì sản
 *                 phẩm mới chạy mấy ngày nào cũng trông như giao kém.
 *   Doanh thu ước tính = tiền đơn đã giao + tiền đơn chưa có kết quả × tỷ lệ giao của chính sản phẩm đó.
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
    doanh_so: number;
    doanh_thu_uoc: number | null;
    /** null = không nối được tiền ads với dòng này (xem matchAds). */
    ads: number | null;
    ads_moi_don: number | null;
    ti_le_ads: number | null;
};

type Acc = Record<DeliveryGroup, number> & { don: number; doanh_so: number; vnd_giao: number; vnd_cho: number };
const emptyAcc = (): Acc => ({ giao: 0, hoan: 0, hong: 0, dang_di: 0, chua_di: 0, don: 0, doanh_so: 0, vnd_giao: 0, vnd_cho: 0 });

function add(a: Acc, g: DeliveryGroup, vnd: number) {
    a[g]++; a.don++; a.doanh_so += vnd;
    if (g === "giao") a.vnd_giao += vnd;
    else if (g !== "hoan") a.vnd_cho += vnd;
}

function finish(ref: ProductRef, a: Acc, ads: number | null): ProductDeliveryRow {
    const done = a.giao + a.hoan;
    const rate = done ? a.giao / done : null;
    const revenue = rate === null ? null : a.vnd_giao + a.vnd_cho * rate;
    return {
        ...ref, giao: a.giao, hoan: a.hoan, hong: a.hong, dang_di: a.dang_di, chua_di: a.chua_di,
        don: a.don, co_ket_qua: done, ti_le_giao: rate, doanh_so: a.doanh_so, doanh_thu_uoc: revenue, ads,
        ads_moi_don: ads !== null && a.don ? ads / a.don : null,
        ti_le_ads: ads !== null && revenue ? ads / revenue : null,
    };
}

/**
 * @param ads  tiền quảng cáo theo mã 3 số + tổng cả nước. null = người xem không có quyền xem tiền ads.
 *             `noi_duoc` false = shop không đặt tên hàng theo mã 3 số (UAE, Saudi, Việt Nam) nên không biết camp nào
 *             chạy món nào: chỉ dòng tổng có tiền ads.
 */
export function buildProductDelivery(
    orders: DeliveryOrder[],
    ads: { theo_ma: Map<string, number>; tong: number; noi_duoc: boolean } | null,
    nameOf: (code: string) => string = (c) => c,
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
    const linked = ads?.noi_duoc ? ads.theo_ma : null;
    // Camp có mã mà chưa ra đơn nào: vẫn phải hiện — đang đốt tiền.
    if (linked) for (const [ma, spend] of linked) {
        if (spend > 0 && !acc.has(ma)) acc.set(ma, { ref: { sp: ma, ma, ten: nameOf(ma) }, a: emptyAcc() });
    }
    const rows = [...acc.values()]
        .map(({ ref, a }) => finish(ref, a, linked && ref.ma ? linked.get(ref.ma) ?? 0 : null))
        .sort((x, y) => y.don - x.don || (y.ads ?? 0) - (x.ads ?? 0) || x.ten.localeCompare(y.ten, "vi"));
    return { rows, tong: finish({ sp: "TONG", ma: null, ten: "TỔNG" }, total, ads ? ads.tong : null) };
}
