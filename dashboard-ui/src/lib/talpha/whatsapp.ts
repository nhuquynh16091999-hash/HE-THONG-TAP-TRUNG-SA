/**
 * Link WhatsApp của khách (Sỹ Anh yêu cầu 29/09/2026) — Sổ đơn hàng và Theo dõi vận đơn.
 *
 * Số khách trong POS và bảng đối tác thường THIẾU mã nước: Đài "9xxxxxxxx", Singapore
 * "8xxxxxxx", UAE "5xxxxxxxx"; vài số có số 0 đầu, vài số đã có mã nước. wa.me cần số quốc
 * tế viết liền, không dấu "+": https://wa.me/886912345678.
 *
 * Luật từng nước khai ở talpha_rules.json → markets.*.phone. Số không khớp luật thì KHÔNG
 * dựng link — link sai là nhắn nhầm người lạ, tệ hơn không có link.
 *
 * Hàm thuần — để test được.
 */

export type PhoneRule = {
    cc: string; national_len: number; trunk?: string;
    /** Regex đầu số di động (đã bỏ số 0 đầu). Nhật: số bàn "048…" cũng dài 10 chữ số — không chặn là ra link sai. */
    mobile?: string;
    /** "jp" = bộ câu riêng cho Japan Post (jpWaMessage). */
    wa_style?: "jp";
};

/** Một cụm chữ số → số quốc tế, hoặc null nếu không chắc. Nước khai `mobile` thì số của nước đó phải là di động. */
function toIntlNumber(digits: string, coPlus: boolean, r: PhoneRule): string | null {
    const n = normalizeNumber(digits, coPlus, r);
    if (n && r.mobile && n.startsWith(r.cc) && !new RegExp(r.mobile).test(n.slice(r.cc.length))) return null;
    return n;
}

function normalizeNumber(digits: string, coPlus: boolean, r: PhoneRule): string | null {
    let d = digits;
    if (d.startsWith("00")) { d = d.slice(2); coPlus = true; }
    const trunk = r.trunk || "";
    // Đã có mã nước của chính nước này — kể cả kiểu ghi thừa số 0: +886 0912…
    if (d.startsWith(r.cc)) {
        const nationalPart = d.slice(r.cc.length);
        if (nationalPart.length === r.national_len) return d;
        if (trunk && nationalPart.startsWith(trunk) && nationalPart.length === trunk.length + r.national_len) {
            return r.cc + nationalPart.slice(trunk.length);
        }
    }
    // Ghi "+" rõ ràng mà không phải mã nước này: số nước khác (vd +63 của Philippines) — giữ
    // nguyên nếu độ dài hợp lệ theo chuẩn quốc tế (8–15 số).
    if (coPlus) return d.length >= 8 && d.length <= 15 ? d : null;
    if (trunk && d.startsWith(trunk) && d.length === trunk.length + r.national_len) d = d.slice(trunk.length);
    return d.length === r.national_len ? r.cc + d : null;
}

/** Số điện thoại thô → số quốc tế cho WhatsApp ("886912345678"), hoặc null. */
export function waNumber(raw: string | null | undefined, r: PhoneRule | null | undefined): string | null {
    if (!r) return null;
    const s = String(raw ?? "").trim();
    if (!s) return null;
    // Một ô có khi ghi hai số: "0912345678 / 0987654321" — lấy số hợp lệ đầu tiên.
    for (const part of s.split(/[/,;|]+/)) {
        const digits = part.replace(/\D/g, "");
        if (!digits) continue;
        const n = toIntlNumber(digits, /^\s*\+/.test(part), r);
        if (n) return n;
    }
    // Hai số dính liền không dấu ngăn (gặp thật: 20 chữ số "09…09…") → thử số đầu.
    const all = s.replace(/\D/g, "");
    const trunk = r.trunk || "";
    const fullLen = trunk.length + r.national_len;
    if (trunk && all.startsWith(trunk) && all.length >= 2 * fullLen) return toIntlNumber(all.slice(0, fullLen), false, r);
    return null;
}

/**
 * Link mở khung chat WhatsApp với khách, hoặc null nếu số không chắc. Có `text` thì khung chat
 * mở sẵn tin soạn sẵn — người gửi vẫn sửa được trước khi bấm gửi. Link có chữ đi thẳng api.whatsapp.com: wa.me chuyển tiếp
 * làm hỏng emoji thành "�" (Sỹ Anh gặp 20/12/2026, đo bằng curl — 😊 ra %EF%BF%BD).
 */
export function waLink(raw: string | null | undefined, r: PhoneRule | null | undefined, text?: string | null): string | null {
    const n = waNumber(raw, r);
    if (!n) return null;
    return text ? `https://api.whatsapp.com/send?phone=${n}&text=${encodeURIComponent(text)}` : `https://wa.me/${n}`;
}

/**
 * Tin XÁC NHẬN ĐƠN gửi khách qua WhatsApp (Sỹ Anh 29/09/2026: "tao hay phải xác nhận lại với
 * khách"). Tiếng Anh — khách UAE phần lớn là lao động Philippines. Nhắc đủ thứ hay làm giao hỏng:
 * hàng gì, bao nhiêu tiền mặt phải trả, địa chỉ, giờ nhận. Thiếu ô nào thì bỏ dòng đó, không
 * viết "undefined".
 */
export function orderConfirmationMessage(o: {
    customer?: string | null; product?: string | null; quantity?: number | null;
    cod?: number | null; currency?: string | null; address?: string | null; tracking?: string | null;
}): string {
    const firstName = String(o.customer || "").trim().split(/\s+/)[0] || "there";
    const lines = [`Hi ${firstName}, thank you for your order! Please confirm the details:`];
    const item = String(o.product || "").trim();
    if (item) lines.push(`- Item: ${item}${o.quantity && o.quantity > 1 && !/×\d/.test(item) ? ` x${o.quantity}` : ""}`);
    if (o.cod && o.cod > 0) {
        const total = Math.round(o.cod * 100) / 100;
        lines.push(`- Total: ${total} ${o.currency || ""} (cash on delivery)`.replace(/\s+\(/, " ("));
    }
    const dc = String(o.address || "").replace(/\s+/g, " ").trim();
    if (dc) lines.push(`- Address: ${dc}`);
    if (o.tracking) lines.push(`- Parcel: ${o.tracking}`);
    lines.push("", "Please reply YES to confirm, and tell us a good time for delivery. Thank you!");
    return lines.join("\n");
}

// ─── Tin soạn sẵn THEO TRẠNG THÁI GIAO (Sỹ Anh yêu cầu 01/12/2026) ──────────────────────────
// "ở mỗi trạng thái của đơn vị vận chuyển tao muốn mày soạn sẵn tin nhắn cho khách … trong nút
// whatsapp". Trước đó nút luôn mở tin XÁC NHẬN ĐƠN, kể cả đơn đã giao hỏng ba lần.
//
// Câu cho lý do chung (từ chối / không nghe máy / sai địa chỉ / hẹn lại) theo bộ câu UAE Sỹ Anh
// duyệt 01/10/2026 (ops/zalo-alerts/shipment_customer_messages.js → aeCustomerMessage), thêm nhắc
// số tiền mặt phải trả. Lý do riêng WeShip mới ghi từ 28/11/2026 (số không gọi được, đòi mở hàng,
// chưa chuẩn bị tiền, đổi địa điểm, đơn trùng, vắng mặt) có câu riêng.
// OUT OF DELIVERY AREA KHÔNG phải giao hỏng (02/12/2026 — FFM UAE: "là đang giao"; 4/4 đơn cũ mang
// chữ này đều giao được 1–3 ngày sau): luật xếp nó vào InTransit, tin báo khách chờ thêm vài ngày.

export type WaShipmentInput = {
    customer?: string | null; status?: string | null; sub_status?: string | null;
    /** Ô Current Status của hãng. */
    raw_status?: string | null;
    /** "Lý do tiếng Việt · “chữ gốc của hãng”" — weship.ts → weshipTrack. */
    last_event?: string | null; last_event_time?: string | null;
    fail_count?: number | null; tracking?: string | null;
    product?: string | null; quantity?: number | null;
    cod?: number | null; currency?: string | null; address?: string | null;
};
/** `kind` = loại tin bằng tiếng Việt, hiện ở nút cho anh em biết sẽ gửi gì. */
/** `photo` = tin nên gửi kèm ảnh sản phẩm: nút WhatsApp chép sẵn ảnh để dán (wa-photo.ts). */
export type WaMessage = { kind: string; text: string; photo?: boolean };

/** Lý do giao hỏng đọc từ chữ gốc của hãng — câu nào khớp trước thắng. */
const FAIL_REASONS: { key: string; re: RegExp }[] = [
    { key: "location_changed", re: /location\s*chang/i },
    // "Wrong Contact Number" là chữ của cổng WeShip Saudi (14/12/2026).
    { key: "phone_not_working", re: /not\s*working|(wrong|invalid)\s*(contact\s*)?(no\b|num|phone|mobile)/i },
    { key: "cod_not_ready", re: /cod\s*not\s*ready/i },
    { key: "open_package", re: /open\s*package/i },
    { key: "duplicate", re: /duplicate/i },
    { key: "not_available", re: /not\s*available|unavailable/i },
];

/** Chữ gốc trong ngoặc “…” của last_event (phần tiếng Việt phía trước không đem so). */
const originalText = (lastEvent?: string | null) => {
    const t = String(lastEvent || "");
    const m = /“([^”]*)”/.exec(t);
    return m ? m[1] : t;
};

function failReasonKey(s: WaShipmentInput): string {
    // Ô Current Status trước (cùng thứ tự weshipTrack chọn luật), rồi hoạt động mới nhất: Current
    // Status ghi "REFUSED" chung chung còn hoạt động ghi "Open Package Request" → lấy câu riêng.
    for (const text of [s.raw_status, originalText(s.last_event)]) {
        const hit = FAIL_REASONS.find((r) => r.re.test(String(text || "")));
        if (hit) return hit.key;
    }
    const sub = String(s.sub_status || "");
    if (/InvalidAddress/.test(sub)) return "bad_address";
    if (/NoResponse/.test(sub)) return "no_response";
    if (/NoBody/.test(sub)) return "not_available";
    if (/Rescheduled/.test(sub)) return "rescheduled";
    if (/Rejected/.test(sub)) return "refused";
    return "other";
}

const FAIL_KIND: Record<string, string> = {
    location_changed: "khách đổi địa điểm — xin địa chỉ mới",
    bad_address: "sai / thiếu địa chỉ — xin địa chỉ đủ",
    phone_not_working: "số không gọi được — xin số khác",
    no_response: "không nghe máy — nhắc mở máy",
    not_available: "khách vắng mặt — hỏi giờ nhận",
    cod_not_ready: "chưa có tiền mặt — nhắc chuẩn bị tiền",
    rescheduled: "hẹn giao lại — chốt giờ giao",
    open_package: "đòi mở hàng — gửi ảnh hàng",
    duplicate: "báo đơn trùng — hỏi giữ đơn nào",
    refused: "từ chối nhận — hỏi lý do, còn lấy không",
    other: "chưa giao được — nhắc mở máy, hỏi giờ",
};

/** Ngày giao = ngày của mốc "scheduled on next day" + 1, theo giờ nước giao ("+04:00"). */
function nextDayLabel(eventTime: string | null | undefined, tzOffset: string | undefined): string | null {
    const ms = Date.parse(String(eventTime || ""));
    const m = /^([+-])(\d{2}):(\d{2})$/.exec(String(tzOffset || ""));
    if (!Number.isFinite(ms) || !m) return null;
    const offsetMs = (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60_000;
    const d = new Date(ms + offsetMs + 86_400_000);
    // Tự ghép chữ — toLocaleDateString ra "Wednesday 2 December" hay "Wednesday, 2 December" tuỳ bản ICU của máy.
    return `${WEEKDAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS_EN[d.getUTCMonth()]}`;
}
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * Tin WhatsApp gửi khách hợp với trạng thái giao hiện tại của đơn. Tiếng Anh như tin xác nhận
 * (khách UAE phần lớn người Philippines). Người gửi vẫn đọc và sửa được trong WhatsApp trước khi bấm
 * gửi — link wa.me chỉ điền sẵn, không tự gửi.
 *
 *   chưa gửi hàng / đã lên đơn      → xác nhận đơn (orderConfirmationMessage)
 *   đang trung chuyển / hẹn ngày giao / đang đi giao → báo sắp giao, nhắc mở máy + chuẩn bị tiền
 *   giao hỏng                        → câu theo lý do; hỏng từ lần 2 thì nói rõ sắp bị hoàn
 *   đã giao                          → cảm ơn
 *   đang hoàn / đã hoàn / huỷ        → hỏi khách còn muốn nhận không
 */
export function shipmentWaMessage(s: WaShipmentInput, opt: { tzOffset?: string; name?: string } = {}): WaMessage {
    const name = opt.name || String(s.customer || "").trim().split(/\s+/)[0] || "there";
    const awb = String(s.tracking || "").trim();
    const order = awb ? `your order (parcel ${awb})` : "your order";
    const amount = s.cod && s.cod > 0 ? `${Math.round(s.cod * 100) / 100} ${s.currency || ""}`.trim() : null;
    const haveCash = amount ? ` and have ${amount} ready in cash` : "";
    const st = String(s.status || "");
    const sub = String(s.sub_status || "");

    // "Draft" = đơn Mới trên POS chưa xác nhận (Sổ đơn, 02/12/2026) — đúng lúc nhắn khách xác nhận đơn.
    if (!st || st === "InfoReceived" || st === "NotFound" || st === "Pending" || st === "Draft") {
        return {
            kind: "Xác nhận đơn",
            text: orderConfirmationMessage({ customer: s.customer, product: s.product, quantity: s.quantity, cod: s.cod, currency: s.currency, address: s.address, tracking: awb || null }),
        };
    }
    if (st === "Delivered") {
        return {
            kind: "Cảm ơn khách đã nhận hàng",
            text: `Hi ${name}, ${order} has been delivered — thank you so much for shopping with us! We hope you love it. If anything isn't right, just message us here and we'll help.`,
        };
    }
    if (st === "Cancelled") {
        return {
            kind: "Đơn huỷ — hỏi khách còn lấy không",
            text: `Hi ${name}, ${order} was cancelled. If you'd still like it, just reply with a good time for delivery and we'll set it up again for you. Thank you!`,
        };
    }
    if (st === "Returned" || st === "Expired" || st === "Destroyed" || (st === "Exception" && /Return/i.test(sub))) {
        const returned = st === "Exception" && !/Returned/i.test(sub) ? "is being returned to us" : "has been returned to us";
        return {
            kind: "Đơn hoàn — hỏi khách còn lấy không",
            text: `Hi ${name}, we're sorry — the courier couldn't deliver ${order} and it ${returned}. If you'd still like it, just reply with your full address and a good time for delivery, and we'll send it again. Thank you!`,
        };
    }
    const keepPhoneOn = `Please keep your phone on and answer calls from the delivery driver${haveCash}.`;
    if (st === "OutForDelivery") {
        return { kind: "Đang đi giao — nhắc mở máy, chuẩn bị tiền", text: `Hi ${name}, ${order} is out for delivery! ${keepPhoneOn} Thank you!` };
    }
    if (st === "InTransit") {
        // WeShip "OUT OF DELIVERY AREA" (UAE) / "Out of Service Area" (Saudi): vùng ngoài tuyến giao thường, hãng xếp
        // chuyến sau hoặc chuyển đơn vị khác giao — vẫn giao.
        if (/out\s*of\s*((delivery|service)\s*)?area/i.test(`${s.raw_status || ""} ${originalText(s.last_event)}`)) {
            return {
                kind: "Vùng ngoài tuyến — báo khách chờ thêm 1–3 ngày",
                text: `Hi ${name}, ${order} is on its way to you! Deliveries to your area can take 1–3 extra days, so please bear with us. ${keepPhoneOn} Thank you!`,
            };
        }
        if (/Scheduled/.test(sub) || /scheduled/i.test(String(s.raw_status || ""))) {
            const day = nextDayLabel(s.last_event_time, opt.tzOffset);
            return {
                kind: "Hẹn ngày giao — báo khách ngày giao",
                text: `Hi ${name}, ${order} is scheduled for delivery ${day ? `on ${day}` : "on the next working day"}. ${keepPhoneOn} If that day doesn't suit you, just reply with a better time. Thank you!`,
            };
        }
        return {
            kind: "Đang trung chuyển — báo sắp giao",
            text: `Hi ${name}, good news — ${order} is now with the courier and will be delivered soon, usually within 1–2 days. ${keepPhoneOn} Thank you!`,
        };
    }
    if (st === "DeliveryFailure") {
        const key = failReasonKey(s);
        const times = Number(s.fail_count) || 0;
        const urgent = times >= 2 ? ` The courier has already tried ${times} times — if it can't be delivered soon, the order will be returned.` : "";
        const payNote = amount ? ` The payment is ${amount} in cash.` : "";
        const body: Record<string, string> = {
            location_changed: `the courier said your delivery location has changed, so they couldn't deliver ${order}. Please reply with your current full address (building, flat number, area) or your location pin, plus a good time for delivery.`,
            bad_address: `the courier couldn't find your address for ${order}. Please reply with your full address (building, flat number, area) or send your location pin, plus a good time for delivery.`,
            phone_not_working: `the courier tried to deliver ${order} but couldn't get through to the phone number on your order. Please reply with a phone number the driver can call (and keep it on), plus a good time for delivery.`,
            no_response: `the courier tried to deliver ${order} but couldn't reach you by phone. Please check for missed calls or messages from the delivery driver and call them back, or reply to us with a good time for delivery. Please keep your phone on${haveCash}.`,
            not_available: `the courier came to deliver ${order} but you weren't available. Please reply with a day and time when you (or someone for you) can receive it.${payNote}`,
            cod_not_ready: amount
                ? `the courier said the cash payment wasn't ready when they came with ${order}. The total is ${amount} (cash on delivery). Please reply with a day and time when you'll have it ready, and we'll deliver again.`
                : `the courier said the cash payment wasn't ready when they came with ${order}. Please reply with a day and time when you'll have the cash ready, and we'll deliver again.`,
            rescheduled: `the delivery of ${order} has been rescheduled. Please check for missed calls or messages from the delivery driver and contact them to confirm a delivery time, or reply to us with a good time. Please keep your phone on${haveCash}.`,
            open_package: `the courier told us you wanted to open the parcel before paying, so ${order} wasn't delivered. We're happy to send you photos or a video of your item(s) right now so you can see exactly what you'll receive. Do you still want the order? If yes, just reply with a good time and we'll deliver it again.`,
            duplicate: `the courier told us you said ${order} is a duplicate. Could you check for us — do you want to receive this parcel? If you ordered twice by mistake, just tell us which order to keep.`,
            refused: `the courier told us ${order} was refused at delivery. Was there a problem with the order? If you still want it, just reply with a good time and we'll deliver it again.`,
            other: `the courier couldn't complete the delivery of ${order} and will try again. Please keep your phone on and answer calls from the delivery driver, or reply to us with a good time for delivery.${payNote}`,
        };
        return {
            kind: `Giao hỏng${times >= 2 ? ` lần ${times}` : ""} · ${FAIL_KIND[key]}`,
            text: `Hi ${name}, ${body[key]}${urgent} Thank you!`,
        };
    }
    // Sự cố khác (Exception không phải hoàn), "đợi khách lấy", trạng thái lạ: hỏi lại địa chỉ + giờ.
    return {
        kind: "Sự cố giao — hỏi lại địa chỉ, giờ nhận",
        text: `Hi ${name}, the courier reported a delivery issue with ${order}. Please reply with your full address and a good time for delivery so we can sort it out quickly. Thank you!`,
    };
}

/**
 * Bộ câu cho Nhật (Sỹ Anh 19/12/2026: "làm link như các thị trường trung đông"). Khách là người nhập cư
 * Philippines, Indonesia, Việt Nam; bảng đơn không ghi quốc tịch nên tin có tiếng Anh + một dòng Indonesia + một
 * dòng Việt, người gửi xoá bớt được trước khi gửi. Khác Trung Đông: Japan Post không gọi trước, vắng nhà thì để
 * phiếu trong hộp thư rồi giữ hàng ít ngày — nên hỏi ngày + khung giờ ở nhà, không nhắc "mở máy chờ tài xế".
 * Đã giao / huỷ / hoàn / sự cố dùng câu chung của shipmentWaMessage.
 */
export function jpWaMessage(s: WaShipmentInput, opt: { tzOffset?: string } = {}): WaMessage {
    // Tên Nhật viết họ trước — cắt lấy chữ đầu là gọi trống họ, nên giữ cả tên.
    const full = String(s.customer || "").trim().replace(/\s+/g, " ");
    const isKana = /[\u3040-\u30ff\u4e00-\u9fff]/.test(full);
    const name = (isKana ? full : full.split(" ")[0]) || "there";
    const awb = String(s.tracking || "").trim();
    const order = awb ? `your order (parcel ${awb})` : "your order";
    const amount = s.cod && s.cod > 0 ? `${Math.round(s.cod)} ${s.currency || "JPY"}` : null;
    const st = String(s.status || "");

    if (!st || st === "InfoReceived" || st === "NotFound" || st === "Pending" || st === "Draft") {
        const lines = [`Hi ${name}, thank you for your order! Please confirm the details:`];
        // Bảng đơn Nhật ghi mã nội bộ ("093 - SET 27", "011-ATTL …") — khách đọc không hiểu, bỏ dòng hàng.
        const item = String(s.product || "").trim();
        if (item && !/^\d{3}\s*-/.test(item)) lines.push(`- Item: ${item}${s.quantity && s.quantity > 1 && !/×\d/.test(item) ? ` x${s.quantity}` : ""}`);
        if (amount) lines.push(`- Total: ${amount} (cash on delivery)`);
        const address = String(s.address || "").replace(/\s+/g, " ").trim();
        if (address) lines.push(`- Address: ${address}`);
        if (awb) lines.push(`- Parcel: ${awb}`);
        lines.push("", "Please reply with: 1) YES to confirm, 2) your full address with postal code, building name and room number, 3) the day and time you will be at home.",
            "", "🇮🇩 Mohon balas YA, alamat lengkap (kode pos, nama gedung, nomor kamar), serta hari dan jam Anda ada di rumah.",
            "🇻🇳 Anh/chị trả lời giúp: đồng ý nhận, địa chỉ đầy đủ (mã bưu điện, tên toà nhà, số phòng), ngày giờ có nhà ạ.");
        return { kind: "Xác nhận đơn — xin địa chỉ đủ, giờ ở nhà", text: lines.join("\n") };
    }
    if (st === "InTransit" || st === "OutForDelivery") {
        const out = st === "OutForDelivery";
        return {
            kind: out ? "Đang đi giao — nhắc ở nhà, chuẩn bị tiền" : "Đang trung chuyển — nhắc ở nhà, chuẩn bị tiền",
            text: [
                `Hi ${name}, ${order} ${out ? "is out for delivery" : "is on the way"} with Japan Post. Please be at home to receive it${amount ? ` and have ${amount} ready in cash` : ""}. If you will be out, reply with a day and time that suits you. Thank you!`,
                "", `🇮🇩 Paket Anda sedang dikirim oleh Japan Post.${amount ? ` Mohon siapkan ${amount} tunai.` : ""} Jika tidak ada di rumah, balas hari dan jam yang cocok.`,
                `🇻🇳 Đơn của anh/chị đang được bưu điện Nhật giao.${amount ? ` Anh/chị chuẩn bị ${amount} tiền mặt giúp em.` : ""} Nếu không có nhà, anh/chị nhắn lại ngày giờ nhận được ạ.`,
            ].join("\n"),
        };
    }
    if (st === "DeliveryFailure" && ["not_available", "no_response", "other"].includes(failReasonKey(s))) {
        return {
            // Nguyên văn câu Sỹ Anh đưa 20/12/2026 (chỉ tiếng Anh); máy chỉ chèn thêm mã vận đơn.
            kind: "Giao hỏng · khách vắng nhà — nhắc quét QR hẹn giao lại",
            photo: true,
            text: [
                "Hello! 😊", "",
                "We would like to inform you that a delivery attempt was made for your order; however, it could not be completed as there was no one home to receive it.", "",
                "📦 The courier has left a delivery notice in your mailbox.", "",
                "Please check your mailbox and scan the QR code on the notice to reschedule your delivery for a more convenient date and time.", "",
                `Alternatively, you may use your tracking number${awb ? ` (${awb})` : ""} to request a redelivery.`, "",
                "⚠️ Please ensure you arrange to receive your package before the holding period expires—as indicated on the notice—to prevent the order from being returned to us.", "",
                "We truly want to ensure your package reaches you successfully! ❤️", "",
                "Thank you very much! 🙏",
            ].join("\n"),
        };
    }
    return shipmentWaMessage(s, { ...opt, name });
}

/** Kiện hàng (khuôn Shipment của Theo dõi vận đơn) → đầu vào của shipmentWaMessage. Sổ đơn và
 *  Theo dõi vận đơn cùng đi qua đây — hai màn mở cùng một câu cho cùng một đơn. */
export function shipmentWaInput(s: {
    customer?: string | null; status?: string | null; sub_status?: string | null; raw_status?: string | null;
    last_event?: string | null; last_event_time?: string | null; fail_count?: number | null;
    track17_code?: string | null; cod_local?: number | null; address?: string | null; city?: string | null;
}, currency?: string | null): WaShipmentInput {
    return {
        customer: s.customer, status: s.status, sub_status: s.sub_status, raw_status: s.raw_status,
        last_event: s.last_event, last_event_time: s.last_event_time, fail_count: s.fail_count,
        tracking: s.track17_code, cod: Number(s.cod_local) || 0, currency, address: s.address || s.city,
    };
}

/** Link WhatsApp + loại tin cho một kiện — null khi số không chắc (như waLink). */
export function shipmentWaLink(raw: string | null | undefined, r: PhoneRule | null | undefined, s: WaShipmentInput, opt: { tzOffset?: string } = {}): { href: string; kind: string; photo: boolean } | null {
    if (!waNumber(raw, r)) return null;
    const msg = r?.wa_style === "jp" ? jpWaMessage(s, opt) : shipmentWaMessage(s, opt);
    const href = waLink(raw, r, msg.text);
    return href ? { href, kind: msg.kind, photo: !!msg.photo } : null;
}
