/**
 * SỔ ĐƠN HÀNG — THỊ TRƯỜNG NGOÀI ĐÀI (Singapore, UAE). Sỹ Anh yêu cầu 29/09/2026.
 *
 * Sổ Đài dựng từ bảng đơn NAZA + sao kê NAZA (lib/talpha/order-ledger.ts). Singapore và UAE
 * CHƯA có sao kê, nên sổ của hai nước này trả lời câu "đơn nào đang ở đâu, cần làm gì":
 * đơn + khách + hàng + trạng thái giao, đọc CHUNG nguồn với Theo dõi vận đơn và Đối soát COD
 * (lib/talpha/tracking-market.ts) — ba màn không lệch nhau được.
 *
 * Đèn màu cùng nghĩa với sổ Đài:
 *   đỏ   = phải xử (giao hỏng, đứng im, chưa gửi hàng quá hạn) — theo cảnh báo buildAlerts;
 *   vàng = đang chờ (đang đi, hoặc đã giao nhưng tiền còn ở bên giao hàng — chưa có sao kê);
 *   xám  = không đòi (hoàn, huỷ);
 *   xanh = tiền đã về — chưa có dòng nào cho tới khi có sao kê.
 *
 * Đơn "Mới" trên POS (chưa xác nhận) hiện thêm ở sổ từ 02/12/2026 — Sỹ Anh: "Có, hiện đơn Mới". Chúng đi riêng
 * (posDraftShipment, mã trạng thái DRAFT_STATUS), không qua buildAlerts, đèn vàng, ô chặng "Chưa xác nhận".
 *
 * Hàm thuần — để test được.
 */
import { TERMINAL, type Shipment, type TrackAlert } from "./tracking";
import { shipmentWaInput, shipmentWaLink, type PhoneRule } from "./whatsapp";
import { DRAFT_STATUS } from "./delivery-stage";
import { productCodes } from "./order-ledger-keys";
import type { PosOrderRow } from "./weship";

export type Light = "xanh" | "vang" | "do" | "xam";

export type MarketLedgerRow = {
    key: string;
    order_no: string;
    order_date: string | null;
    ship_date: string | null;
    tracking: string;
    carrier: string;
    status: string | null;
    /** Chữ trạng thái — chọn chữ khớp nhóm màu statusCls (thành công / hoàn / chờ / đang giao…). */
    status_vi: string;
    raw_status: string | null;
    last_event: string | null;
    last_event_time: string | null;
    fail_count: number | null;
    sku: string;
    quantity: number | null;
    customer: string;
    phone: string;
    /** Link WhatsApp kèm tin soạn sẵn THEO TRẠNG THÁI GIAO (01/12/2026; trước đó luôn là tin xác nhận
     *  đơn) — chỉ nước bật whatsapp (UAE, UAE LDP); còn lại null. */
    wa: string | null;
    /** Loại tin trong `wa`, tiếng Việt ("Giao hỏng lần 2 · ngoài vùng giao — xin địa chỉ khác"). */
    wa_kind: string | null;
    /** Mã sản phẩm cần gửi kèm ảnh (20/12/2026) — theo hàng THỰC GỬI trong đơn. Rỗng = tin không kèm ảnh. */
    wa_photo: string[];
    city: string;
    address: string;
    note: string;
    marketer: string;
    cod_local: number;
    cod_vnd: number | null;
    light: Light;
    light_note: string;
};

export type ProductInfo = { sku: string; quantity: number | null };

/** Dòng hàng POS (order_items) → mã đơn → "Tên · biến thể ×SL, …" + tổng số lượng. Sổ UAE / Việt Nam / Saudi và đơn Mới
 *  của mọi nước gộp hàng cùng một cách. */
export function mergePosItems(
    rows: { order_id: string | number | null; product_name: string | null; variation_name: string | null; quantity: number | null }[],
): Map<string, ProductInfo> {
    const merged = new Map<string, { ten: string[]; sl: number }>();
    for (const r of rows) {
        const k = String(r.order_id ?? "");
        const g = merged.get(k) || { ten: [], sl: 0 };
        const qty = Number(r.quantity) || 0;
        const label = [r.product_name, r.variation_name].filter(Boolean).join(" · ") || "(không tên)";
        g.ten.push(qty > 1 ? `${label} ×${qty}` : label);
        g.sl += qty;
        merged.set(k, g);
    }
    const map = new Map<string, ProductInfo>();
    for (const [k, g] of merged) map.set(k, { sku: g.ten.join(", "), quantity: g.sl || null });
    return map;
}

/**
 * Đơn "Mới" trên POS (DON_THO — chưa xác nhận) → Shipment của Sổ đơn. Mã trạng thái DRAFT_STATUS: sổ ghi "Chưa xác nhận",
 * ô chặng riêng, nút WhatsApp soạn tin xác nhận đơn. Khoá dòng "MOI-<mã đơn>" — không đè dòng "DON-<mã>" của nước đọc bảng
 * đối tác (Sing, Nhật: mã đơn NAZA và mã đơn POS là hai dãy số khác nhau). Hàng của đơn đi kèm (`items`) vì nước đọc bảng
 * đối tác lấy cột Hàng ở bảng đối tác — đơn Mới chưa có ở đó.
 */
export function posDraftShipment(row: PosOrderRow, marketer: string | null = null, items?: ProductInfo | null): Shipment {
    const orderDate = row.order_date ? String(row.order_date).slice(0, 10) : null;
    const anchor = orderDate ? `${orderDate}T00:00:00Z` : null;
    const place = [...new Set([row.district, row.province].map((x) => String(x || "").trim()).filter(Boolean))].join(", ");
    return {
        tracking: `MOI-${row.order_id ?? "?"}`,
        track17_code: null,
        order_uid: null,
        order_id: String(row.order_id ?? ""),
        order_date: orderDate,
        customer: String(row.customer || ""),
        phone: String(row.phone || ""),
        store_name: "", store_code: "", ship_method: "",
        marketer,
        sale: null,
        cod_local: Number(row.cod) || 0,
        status: DRAFT_STATUS,
        sub_status: null,
        status_since: anchor,
        last_event_time: anchor,
        last_event: "Đơn Mới trên POS — chưa xác nhận",
        registered: false,
        source: "pos",
        raw_status: String(row.status_name || "").trim() || null,
        ship_date: null,
        note: String(row.note || "").trim() || null,
        city: place || null,
        address: String(row.address || "").replace(/\s+/g, " ").trim() || null,
        fail_count: null,
        sku: items?.sku || null,
        quantity: items?.quantity ?? null,
    };
}

const isReturned = (s: Shipment) =>
    (!!s.status && TERMINAL.has(s.status) && s.status !== "Delivered")
    || (s.status === "Exception" && /Return/i.test(String(s.sub_status || "")));

/** Chữ trạng thái cho sổ — ngắn, và rơi đúng nhóm màu của statusCls. */
export function ledgerStatusLabel(s: Shipment): string {
    const st = s.status;
    if (st === DRAFT_STATUS) return "Chưa xác nhận";
    if (st === "Delivered") return "Giao thành công";
    if (st === "Returned" || st === "Expired") return "Đã hoàn";
    if (st === "Cancelled") return "Đã huỷ";
    if (st === "Destroyed") return "Đã tiêu huỷ (hoàn)";
    if (st === "Exception" && /Returned/i.test(String(s.sub_status || ""))) return "Đã hoàn về kho";
    if (st === "Exception" && /Return/i.test(String(s.sub_status || ""))) return "Đang hoàn";
    // Bảng NAZA Sing/Nhật ghi "Đang hoàn" → mã Exception KHÔNG kèm sub_status (30/11/2026): giữ đúng chữ
    // đối tác, kẻo sổ hiện "Sự cố" và ô Hoàn bỏ sót đơn đang quay về (Lãi lỗ vẫn tính là hoàn).
    if (st === "Exception" && s.source === "doi_tac" && /hoàn/i.test(String(s.raw_status || ""))) return "Đang hoàn";
    if (st === "DeliveryFailure") return "Giao hỏng, chờ giao lại";
    if (st === "Exception") return "Sự cố, chờ xử lý";
    if (st === "OutForDelivery") return "Đang giao";
    if (st === "AvailableForPickup") return "Đợi khách lấy";
    if (st === "InTransit") return "Đang trung chuyển";
    if (st === "InfoReceived" || st === "NotFound") return s.track17_code ? "Đã lên đơn" : "Chờ gửi hàng";
    // Dòng đối tác mới lên, chưa ghi trạng thái: chưa có mã vận đơn nghĩa là hàng chưa rời kho.
    return String(s.raw_status || "").trim() || (s.track17_code ? "Chưa có tin" : "Chờ gửi hàng");
}

/**
 * Shipment (cùng nguồn Theo dõi vận đơn) + hàng của đơn + cảnh báo → dòng sổ.
 * @param products  mã đơn → sản phẩm, số lượng (Sing: bảng đối tác; UAE: dòng hàng POS)
 * @param alerts    buildAlerts(shipments) — đơn có cảnh báo Gấp/Cảnh báo là đèn đỏ
 */
export function buildMarketLedger(
    shipments: Shipment[],
    products: Map<string, ProductInfo>,
    alerts: TrackAlert[],
    opt: { rateVnd: number; phone?: PhoneRule | null; carrier?: string; currency?: string; tzOffset?: string },
): MarketLedgerRow[] {
    const alertByTracking = new Map<string, TrackAlert>();
    for (const a of alerts) {
        if (a.level === "nhac") continue;
        const k = a.shipment.tracking;
        if (!alertByTracking.has(k)) alertByTracking.set(k, a);   // alerts đã xếp gấp trước
    }
    const rows = shipments.map((s): MarketLedgerRow => {
        const a = alertByTracking.get(s.tracking);
        const draft = s.status === DRAFT_STATUS;
        // Đơn Mới mang sẵn hàng (dòng hàng POS) — bảng hàng `products` của Sing / Nhật là bảng đối tác, chưa có đơn này.
        const p = draft ? { sku: s.sku || "", quantity: s.quantity ?? null } : products.get(String(s.order_id || ""));
        const wa = shipmentWaLink(s.phone, opt.phone, {
            ...shipmentWaInput(s, opt.currency), product: p?.sku, quantity: p?.quantity,
        }, { tzOffset: opt.tzOffset });
        let light: Light, note: string;
        if (draft) {
            light = "vang"; note = "Đơn Mới trên POS — chưa xác nhận: gọi khách rồi xác nhận (hoặc huỷ) đơn trên POS";
        } else if (isReturned(s)) {
            light = "xam"; note = "Hoàn / huỷ — không có tiền về";
        } else if (a) {
            light = "do"; note = `${a.title}${a.detail ? ` — ${a.detail}` : ""}`;
        } else if (s.status === "Delivered") {
            light = "vang"; note = "Khách đã nhận — tiền đang ở bên giao hàng, chờ sao kê";
        } else if (!s.track17_code) {
            light = "vang"; note = "Chưa gửi hàng — chờ bên giao hàng lên vận đơn";
        } else {
            light = "vang"; note = `Đang đi — ${ledgerStatusLabel(s).toLowerCase()}`;
        }
        return {
            key: s.tracking,
            order_no: String(s.order_id || ""),
            order_date: s.order_date ?? null,
            ship_date: s.ship_date ?? null,
            tracking: s.track17_code || "",
            carrier: opt.carrier || s.ship_method || "",
            status: s.status,
            status_vi: ledgerStatusLabel(s),
            raw_status: s.raw_status ?? null,
            last_event: s.last_event ?? null,
            last_event_time: s.last_event_time ?? null,
            fail_count: s.fail_count ?? null,
            sku: p?.sku || "",
            quantity: p?.quantity ?? null,
            customer: s.customer || "",
            phone: s.phone || "",
            wa: wa?.href ?? null,
            wa_kind: wa?.kind ?? null,
            wa_photo: wa?.photo ? productCodes(p?.sku) : [],
            city: s.city || "",
            address: s.address || "",
            note: s.note || "",
            marketer: s.marketer || "",
            cod_local: Number(s.cod_local) || 0,
            cod_vnd: opt.rateVnd > 0 ? Math.round((Number(s.cod_local) || 0) * opt.rateVnd) : null,
            light, light_note: note,
        };
    });
    // Mới nhất lên đầu — cùng thứ tự đọc với sổ Đài (lên đơn gần nhất trước).
    return rows.sort((x, y) => String(y.order_date || "").localeCompare(String(x.order_date || ""))
        || y.order_no.localeCompare(x.order_no, "vi", { numeric: true }));
}
