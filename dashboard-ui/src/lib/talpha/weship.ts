/**
 * WESHIP — trang tra đơn của hãng giao UAE (D&T Fulfillment gửi qua WeShip, POS ghi "UAE EXP").
 * Sỹ Anh chốt 28/09/2026: theo dõi vận đơn UAE bằng trang này.
 *
 * Vì sao tự tra mà không qua 17TRACK: 17TRACK không có hãng này (soát 3.523 hãng). Trang
 * WeShip thì tra được không cần đăng nhập, không giới hạn — mỗi lượt tra lại MỌI đơn chưa
 * kết thúc, không có chuyện quota.
 *
 * Trang không có API, chỉ có form: POST trackno=<AWB> → HTML. Mỗi lượt MỘT mã. Đọc HTML bằng
 * regex vì trang nhỏ và cố định; trang đổi cấu trúc thì parseWeshipPage NÉM lỗi (chứ không
 * trả "không thấy đơn") để lượt đồng bộ báo hỏng thật.
 *
 * Hàm thuần trừ fetchWeship — để test được.
 *
 * Ả RẬP SAUDI (14/12/2026 — Sỹ Anh gửi link https://weship.dispatchex.com/home/tracking): cùng hãng WeShip nhưng
 * cổng khác (phần mềm DispatchEx), mã dạng KSA + 11 số (POS ghi hãng "AYM LOGISTICS"). Cổng này có sẵn đường JSON
 * mà chính trang tra gọi: POST /Home/GetShipmentTrackingInfo {trackingNo, barcode:null} → {result, ShipmentTrackingInfo:
 * [{CreatedOn "/Date(ms)/", TrackingStatus_Name…}]} — parseDispatchex đổi về cùng khuôn WeshipPage, từ đó trở đi
 * (weshipTrack, sổ, màn hình, bot) dùng chung với UAE. Cổng nào do tracking.markets.<mã>.weship.portal chọn.
 */
import type { Shipment, StatusRule } from "./tracking";
import { TERMINAL, type WeshipConfig } from "./tracking-config";

export type WeshipEvent = {
    /** ISO UTC; null nếu chữ ngày giờ lạ. */
    at: string | null;
    location: string;
    activity: string;
};

export type WeshipPage = {
    found: boolean;
    awb: string;
    /** "AF101090498O8" = shop POS 101090498 + đơn 8 — soát đơn khớp đúng. */
    ref: string | null;
    /** Ô "Current Status" (Delivered, REFUSED, Rescheduled…). */
    status_text: string | null;
    to_city: string | null;
    /** Mới nhất trước, đúng thứ tự trên trang. */
    events: WeshipEvent[];
    weight: string | null;
    pieces: string | null;
};

const MONTHS: Record<string, number> = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

const stripHtml = (html: string) => html
    .replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&#0?39;|&apos;/gi, "'").replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ").trim();

function offsetMinutes(tz: string): number {
    const m = /^([+-])(\d{2}):(\d{2})$/.exec(tz);
    if (!m) return 0;
    return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

function hour24(h: number, ap?: string): number {
    const x = (ap || "").toUpperCase();
    if (x === "PM" && h < 12) return h + 12;
    if (x === "AM" && h === 12) return 0;
    return h;
}

/**
 * Chữ ngày giờ của trang → ISO UTC. Hai dạng: bảng History "25 Sep 2026 05:40 PM" và ô tóm
 * tắt "25/09/2026 9:41 AM". Giờ trên trang là giờ địa phương (tz, UAE = +04:00).
 */
export function weshipTime(s: string | null | undefined, tz: string): string | null {
    const t = String(s || "").trim();
    let y: number, mo: number, d: number, h: number, mi: number;
    let m = /(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\s+(\d{4})\s+(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(t);
    if (m) {
        const monthIdx = MONTHS[m[2].toLowerCase()];
        if (monthIdx === undefined) return null;
        [y, mo, d] = [Number(m[3]), monthIdx, Number(m[1])];
        [h, mi] = [hour24(Number(m[4]), m[6]), Number(m[5])];
    } else {
        m = /(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(t);
        if (!m) return null;
        [y, mo, d] = [Number(m[3]), Number(m[2]) - 1, Number(m[1])];
        [h, mi] = [hour24(Number(m[4]), m[6]), Number(m[5])];
    }
    const ms = Date.UTC(y, mo, d, h, mi) - offsetMinutes(tz) * 60_000;
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** Đọc trang kết quả. Trang báo "Awb not found" → found=false. Trang lạ → NÉM lỗi. */
export function parseWeshipPage(html: string, awb: string, tz: string): WeshipPage {
    const emptyPage: WeshipPage = { found: false, awb, ref: null, status_text: null, to_city: null, events: [], weight: null, pieces: null };
    const hasTrackingNumber = /Tracking Number:/i.test(html);
    if (!hasTrackingNumber) {
        if (/Awb not found/i.test(html)) return emptyPage;
        throw new Error("trang WeShip không có kết quả lẫn thông báo 'Awb not found' — có thể trang đã đổi cấu trúc");
    }
    const ref = /\(Ref\s*:\s*([^)<]*)\)/i.exec(html)?.[1]?.trim() || null;

    const tbody = /<tbody>([\s\S]*?)<\/tbody>/i.exec(html)?.[1] || "";
    const o = [...tbody.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((x) => x[1]);
    const status = o[2] ? stripHtml(o[2]) || null : null;
    const toCity = o[1] ? stripHtml(/class="from-location">([\s\S]*?)<\/div>/i.exec(o[1])?.[1] || "") || null : null;

    const historyTable = /class="status-table"[^>]*>([\s\S]*?)<\/table>/i.exec(html)?.[1] || "";
    const events: WeshipEvent[] = [];
    for (const tr of historyTable.matchAll(/<tr>([\s\S]*?)<\/tr>/gi)) {
        const td = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((x) => stripHtml(x[1]));
        if (td.length < 3) continue;       // dòng tiêu đề (th)
        events.push({ at: weshipTime(td[0], tz), location: td[1], activity: td[2] });
    }

    const ct = [...html.matchAll(/class="shipment-details">([\s\S]*?)<\/div>/gi)].map((x) => stripHtml(x[1]));
    if (!status && !events.length) throw new Error("trang WeShip có mã nhưng không đọc được trạng thái — có thể trang đã đổi cấu trúc");
    return { found: true, awb, ref, status_text: status, to_city: toCity, events, weight: ct[1] || null, pieces: ct[2] || null };
}

// ─── Cổng DispatchEx (Ả Rập Saudi) ───────────────────────────────────────

/** "/Date(1765339787000)/" (kiểu ngày của ASP.NET) → mili giây; hỏng → null. */
function aspNetDateMs(v: unknown): number | null {
    const m = /\/Date\((-?\d+)(?:[+-]\d{4})?\)\//.exec(String(v ?? ""));
    const ms = m ? Number(m[1]) : NaN;
    return Number.isFinite(ms) ? ms : null;
}

/** Hai dòng LIỀN NHAU cùng chữ cách nhau dưới ngần này = nhân viên hãng bấm hai lần, không phải hai lần giao. */
const DISPATCHEX_DUPLICATE_MS = 10 * 60_000;
/** Dòng ngay sau một dòng "giờ thật" trong ngần này = cùng một loạt máy tự sinh → cũng là giờ thật. */
const DISPATCHEX_SERIES_MS = 90_000;
/** Sai số đồng hồ khi so "giờ của dòng này không thể sau dòng kế nó". */
const DISPATCHEX_ORDER_TOLERANCE_MS = 2 * 60_000;

export type DispatchexOptions = {
    /** Cộng bù cho sự kiện hãng ghi sớm (phút) — tracking.markets.<mã>.weship.time_shift_minutes. */
    shiftMinutes?: number;
    /** Chữ trạng thái hãng LUÔN ghi bằng giờ thật (không cộng bù) — weship.real_time_match. */
    realTime?: RegExp | null;
    /** Lúc tra (mili giây) — không sự kiện nào xảy ra sau lúc này. */
    now?: number;
};

/**
 * Đọc câu trả lời JSON của cổng DispatchEx → WeshipPage (sự kiện MỚI NHẤT TRƯỚC như trang UAE; cổng này không có ô
 * "Current Status" nên status_text = null, trạng thái lấy ở sự kiện mới nhất). Mã không có → found=false. Dạng lạ → NÉM lỗi.
 *
 * Đo trên cả shop ngày 14/12/2026 (158 mã, 1.100 sự kiện — số đo ghi ở tracking.markets.SA.weship._time_note):
 *   • THỨ TỰ: xếp theo ShipmentTracking_ID. Đó là số tăng dần của TOÀN hãng, cấp lúc sự kiện được ghi — tức đúng thứ tự
 *     thời gian thật, kể cả khi giờ ghi kèm lệch nhau.
 *   • GIỜ: hãng có HAI kiểu ghi giờ. Phần lớn sự kiện ghi SỚM hơn giờ thật đúng 4 tiếng (con số là ĐO được; vì sao lệch
 *     thì chưa rõ) → cộng bù `shiftMinutes`. Số ít ghi bằng giờ thật: mọi "Assigned to Courier" (khai ở `realTime`),
 *     dòng máy tự sinh cùng loạt ngay sau nó ("Out of Service Area" cùng giây), và MỘT PHẦN dòng "In OPS" (cùng chữ,
 *     cùng người ghi mà khi sớm khi đúng — không đoán được theo chữ). Loại sau nhận ra bằng thứ tự: giờ thật của một dòng
 *     không thể sau dòng kế nó (và không sau lúc tra `now`) — cộng bù mà vượt mốc đó thì dòng ấy vốn đã là giờ thật.
 *     Còn sót: dòng "In OPS" giờ thật mà sự kiện kế nó tới sau hơn 4 tiếng → vẫn bị cộng, hiện muộn 4 tiếng (4/756 dòng).
 *   • TRÙNG: nhân viên hãng hay bấm hai lần ("Delivered" ×2 cùng giây, "No Response" ×2 cách 2 phút) → gộp dòng liền
 *     nhau cùng chữ cách dưới 10 phút, kẻo đếm thành hai lần giao hỏng. Hai lần giao hỏng thật cách nhau cả ngày.
 */
export function parseDispatchex(body: unknown, awb: string, opt: DispatchexOptions = {}): WeshipPage {
    const emptyPage: WeshipPage = { found: false, awb, ref: null, status_text: null, to_city: null, events: [], weight: null, pieces: null };
    const b = body as { result?: unknown; ShipmentTrackingInfo?: unknown } | null;
    if (!b || typeof b !== "object" || typeof b.result !== "boolean") {
        throw new Error("cổng DispatchEx trả về không đúng dạng {result, ShipmentTrackingInfo} — có thể cổng đã đổi cấu trúc");
    }
    const info = b.ShipmentTrackingInfo;
    if (!b.result) {
        if (/not\s*found/i.test(String(info ?? ""))) return emptyPage;
        throw new Error(`cổng DispatchEx báo lỗi: ${String(info ?? "không rõ").slice(0, 120)}`);
    }
    if (info === null || info === undefined || info === "") return emptyPage;      // trang ghi "Not found history."
    if (!Array.isArray(info)) throw new Error("cổng DispatchEx trả ShipmentTrackingInfo không phải danh sách — có thể cổng đã đổi cấu trúc");

    type Row = { id: number; ms: number | null; name: string; realTime: boolean; atMs: number | null };
    const rows: Row[] = info
        .map((e): Row => ({
            id: Number((e as { ShipmentTracking_ID?: unknown } | null)?.ShipmentTracking_ID),
            ms: aspNetDateMs((e as { CreatedOn?: unknown } | null)?.CreatedOn),
            name: String((e as { TrackingStatus_Name?: unknown } | null)?.TrackingStatus_Name ?? "").replace(/\s+/g, " ").trim(),
            realTime: false, atMs: null,
        }))
        .filter((r) => r.name);
    if (!rows.length) {
        if (info.length) throw new Error("cổng DispatchEx có sự kiện nhưng không đọc được chữ trạng thái — có thể cổng đã đổi cấu trúc");
        return emptyPage;
    }
    if (rows.every((r) => Number.isFinite(r.id))) rows.sort((a, c) => a.id - c.id);

    const shiftMs = Math.round((opt.shiftMinutes ?? 0) * 60_000);
    // Lượt 1 (cũ → mới): dòng CHẮC CHẮN là giờ thật — chữ khai sẵn, và dòng cùng loạt ngay sau một dòng như vậy.
    let prev: Row | null = null;
    for (const r of rows) {
        if (r.ms === null) continue;
        const sincePrev: number = prev ? r.ms - (prev.ms as number) : NaN;
        r.realTime = shiftMs !== 0 && (
            (!!opt.realTime && opt.realTime.test(r.name))
            || (!!prev && prev.realTime && sincePrev >= 0 && sincePrev <= DISPATCHEX_SERIES_MS));
        prev = r;
    }
    // Lượt 2 (mới → cũ): cộng bù mà vượt giờ của dòng kế nó (hoặc vượt lúc tra) → dòng đó vốn đã là giờ thật.
    let ceiling = opt.now ?? Infinity;
    for (let i = rows.length - 1; i >= 0; i--) {
        const r = rows[i];
        if (r.ms === null) continue;
        const shifted = r.ms + shiftMs;
        r.atMs = r.realTime || shifted > ceiling + DISPATCHEX_ORDER_TOLERANCE_MS ? r.ms : shifted;
        ceiling = Math.min(ceiling, r.atMs);
    }

    const events: WeshipEvent[] = [];        // cũ → mới, đảo lại lúc trả
    let last: Row | null = null;
    for (const r of rows) {
        if (r.atMs === null) { events.push({ at: null, location: "", activity: r.name }); continue; }
        const duplicate = !!last && last.name.toLowerCase() === r.name.toLowerCase() && Math.abs(r.atMs - (last.atMs as number)) < DISPATCHEX_DUPLICATE_MS;
        last = r;
        if (duplicate) continue;
        events.push({ at: new Date(r.atMs).toISOString(), location: "", activity: r.name });
    }
    return { ...emptyPage, found: true, events: events.reverse() };
}

/** Chữ trạng thái WeShip → luật khớp đầu tiên (so không phân biệt hoa thường). */
export function mapWeshipStatus(text: string | null | undefined, rules: StatusRule[]): StatusRule | null {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (!t) return null;
    for (const r of rules) if (r.match.test(t)) return r;
    return null;
}

export type WeshipTrack = {
    status: string | null;
    sub_status: string | null;
    /** Lúc đơn vào trạng thái hiện tại (mốc cũ nhất của chuỗi sự kiện cùng trạng thái). */
    status_time: string | null;
    last_event_time: string | null;
    last_event: string | null;
    /** Chữ gốc của hãng — chữ lạ hiện ra để khai thêm luật. */
    raw_status: string | null;
    fail_count: number;
};

/** Trạng thái "đang trên đường" chung chung — ô Current Status mang chúng thì KHÔNG đè được một lần giao hỏng. */
const PROGRESS_STATUSES = new Set(["InfoReceived", "InTransit"]);

/**
 * Chọn luật cho một trang: ô Current Status trước, không khớp thì hoạt động mới nhất — TRỪ khi ô Current
 * Status chỉ là chữ đang trên đường (In Transit, Submitted…) mà hoạt động mới nhất là một lần giao hỏng: lấy
 * lần giao hỏng (04/12/2026). Đo trên trang thật VS1082115 (đơn UAE 642): History mới nhất "NO RESPONSE" 11:16
 * sau hai lần đi giao, ô Current Status "In Transit On 04/12 1:05 PM" — hàng giao không xong đang về lại kho
 * hãng, như "Return to Hub" (luật 28/11). Luật cũ hiện "Đã vào kho hãng", đơn rơi khỏi danh sách giao hụt
 * cần gọi khách (4 đơn ngày 04/12: UAE 642, UAE LDP 101 · 133 · 147). Ngược lại KHÔNG đổi: "Return to Hub"
 * (giao hỏng) + hoạt động mới nhất "Out for Delivery" vẫn là giao hỏng (11 đơn đã lưu như vậy).
 *
 * Luật mang `keep_failure` (Saudi "In OPS", 14/12/2026): cùng ý đó cho cổng không có ô Current Status — chữ này chỉ
 * nói hàng đã về lại kho hãng; sự kiện NGAY TRƯỚC nó là giao hỏng thì đơn vẫn là giao hỏng, lý do của lần đó (`kept`).
 * Đo thật: đơn Saudi 18 "Refused at Location" rồi 10 giây sau "In OPS"; đơn 10, 11 "No Response" → "In OPS" → đi giao lại.
 */
function pickWeshipRule(page: WeshipPage, rules: StatusRule[]): { rule: StatusRule | null; kept: StatusRule | null } {
    const fromBox = mapWeshipStatus(page.status_text, rules);
    const fromLatest = mapWeshipStatus(page.events[0]?.activity, rules);
    if (fromBox && PROGRESS_STATUSES.has(fromBox.status) && fromLatest?.status === "DeliveryFailure") return { rule: fromLatest, kept: null };
    const picked = fromBox || fromLatest;
    if (picked?.keep_failure) {
        const before = mapWeshipStatus(page.events[1]?.activity, rules);
        if (before?.status === "DeliveryFailure") return { rule: before, kept: picked };
    }
    return { rule: picked, kept: null };
}

/**
 * Trang đã đọc → trạng thái chuẩn.
 *   • Trạng thái: ô Current Status; không khớp luật nào thì lấy hoạt động mới nhất; ô ghi đang trên đường
 *     mà hoạt động mới nhất là giao hỏng thì giao hỏng thắng (pickWeshipRule).
 *   • Mốc vào trạng thái: đi từ sự kiện mới nhất lùi về, còn cùng trạng thái thì lùi tiếp —
 *     "hẹn lại 28/09, hẹn lại 26/09" là giao hỏng TỪ 26/09, không phải từ lượt tra.
 *   • Ô "Delivered On" của trang ghi sai giờ (lấy giờ OUT FOR DELIVERY) → không dùng nó
 *     khi bảng History có mốc.
 */
export function weshipTrack(page: WeshipPage, rules: StatusRule[]): WeshipTrack {
    const latest = page.events[0];
    const { rule, kept } = pickWeshipRule(page, rules);
    const status = rule?.status ?? null;
    let since: string | null = null;
    if (status) {
        // Giao hỏng giữ qua chữ "về kho hãng" (keep_failure): mốc bắt đầu tính từ lần giao hỏng ngay trước nó.
        for (const e of kept ? page.events.slice(1) : page.events) {
            if (mapWeshipStatus(e.activity, rules)?.status !== status) break;
            since = e.at ?? since;
        }
    }
    const fail = page.events.filter((e) => mapWeshipStatus(e.activity, rules)?.status === "DeliveryFailure").length;
    const attemptSuffix = status === "DeliveryFailure" && fail > 1 ? ` (lần ${fail})` : "";
    const original = latest?.activity || page.status_text || "";
    const vi = rule ? `${rule.vi}${attemptSuffix}${kept ? ` — ${kept.vi}` : ""}` : "";
    return {
        status,
        sub_status: rule?.sub_status ?? null,
        status_time: since ?? latest?.at ?? null,
        last_event_time: latest?.at ?? null,
        last_event: rule ? `${vi}${original ? ` · “${original}”` : ""}` : (original || null),
        raw_status: page.status_text || latest?.activity || null,
        fail_count: fail,
    };
}

/**
 * Mã AWB trong cột sale_order.partner của POS. Cột này là chuỗi kiểu dict Python
 * ("{'extend_code': 'VS1068347', 'partner_name': 'UAE EXP', …}") — không phải JSON, nên đọc
 * bằng regex. tracking_link của POS KHÔNG phải mã AWB (chỉ là trang pke.gg của POS).
 */
export function awbFromPartner(partner: string | null | undefined): string | null {
    const m = /['"]extend_code['"]\s*:\s*['"]([A-Za-z0-9-]{4,40})['"]/.exec(String(partner || ""));
    return m ? m[1].toUpperCase() : null;
}

/** Một đơn POS của thị trường source "pos" (vw_orders_std ⋈ sale_order). */
export type PosOrderRow = {
    order_id?: string | number | null; order_date?: string | null;
    status_name?: string | null; status_category?: string | null;
    cod?: number | null; partner?: string | null;
    customer?: string | null; phone?: string | null;
    province?: string | null; district?: string | null; note?: string | null; address?: string | null;
    marketer?: string | null; time_send_partner?: string | null;
    /** Mã quảng cáo / nhóm quảng cáo của đơn (vw_orders_std) và tên camp ghi ở UTM — để gán người khi không có tag POS. */
    resolved_ad_id?: string | null; resolved_adset_id?: string | null; p_utm_campaign?: string | null;
};

/** Trạng thái WeShip đã lưu trong sổ của thị trường. */
export type WeshipSaved = {
    status: string | null; sub_status?: string | null; status_since?: string | null;
    last_event_time?: string | null; last_event?: string | null; source?: string | null;
    raw_status?: string | null; fail_count?: number | null;
    /** 15 hoạt động mới nhất của bảng History, mới trước (sync lưu kèm — `syncWeshipMarket`). */
    events?: WeshipEvent[] | null;
};

/**
 * Trạng thái đã lưu → tính lại bằng luật HIỆN HÀNH từ chính lịch sử đã lưu (02/12/2026). Sổ chỉ đổi
 * khi có lượt tra WeShip mới, nên trước đây sửa luật (vd OUT OF DELIVERY AREA: giao hỏng → đang giao)
 * phải chờ lượt tra kế tiếp — mà hôm đó trang WeShip không vào được. Giữ nguyên bản lưu khi: đơn đã
 * kết thúc (đã giao / hoàn / huỷ — không cần xử lý nữa; tính lại chỉ làm đổi số lần hỏng của đơn cũ lưu
 * bằng luật tháng 9), không có lịch sử, lịch sử đã bị cắt ở 15 dòng (đếm lần hỏng không còn đủ), hoặc luật
 * mới không khớp gì.
 */
export function remapWeshipSaved<T extends WeshipSaved>(saved: T, rules: StatusRule[]): T {
    const events = saved.events;
    if (saved.source !== "weship" || (saved.status && TERMINAL.has(saved.status)) || !events?.length || events.length >= 15) return saved;
    const t = weshipTrack({ found: true, awb: "", ref: null, status_text: saved.raw_status ?? null, to_city: null, events, weight: null, pieces: null }, rules);
    if (!t.status) return saved;
    return {
        ...saved,
        status: t.status, sub_status: t.sub_status,
        status_since: t.status === saved.status ? (saved.status_since ?? t.status_time) : t.status_time,
        last_event: t.last_event, fail_count: t.fail_count,
    };
}

const toIsoMidnight = (d?: string | null) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? `${d.slice(0, 10)}T00:00:00Z` : null);

/**
 * Đơn POS + trạng thái WeShip đã lưu → Shipment (khuôn chung của màn Theo dõi vận đơn).
 *   • có mã AWB, đã tra: trạng thái WeShip;
 *   • có mã AWB, chưa tra lần nào: "Đã tạo vận đơn" tính từ lúc POS gửi đơn cho hãng;
 *   • CHƯA có mã AWB: hàng chưa rời kho D&T — "Đã tạo vận đơn" không mã, tính từ ngày tạo
 *     đơn; quá stale_days thì buildAlerts báo "Chưa gửi hàng N ngày — hỏi đối tác".
 * Trạng thái POS KHÔNG dùng cho đơn đã có mã: nó không theo kịp hãng (28/09/2026: 3 đơn khách
 * từ chối, POS vẫn ghi shipped).
 */
export function posWeshipShipment(row: PosOrderRow, saved: WeshipSaved | undefined, marketer: string | null = null): Shipment {
    const awb = awbFromPartner(row.partner);
    const co = !!awb && !!saved && saved.source === "weship";
    const orderDate = row.order_date ? String(row.order_date).slice(0, 10) : null;
    // POS ghi giờ UTC không kèm "Z" ("2026-09-28T08:00:37") — thêm vào, kẻo máy đọc thành giờ máy.
    const g = String(row.time_send_partner || "").trim();
    const sentMs = g ? Date.parse(/Z$|[+-]\d{2}:?\d{2}$/.test(g) ? g : `${g}Z`) : NaN;
    const sentAt = Number.isFinite(sentMs) ? new Date(sentMs).toISOString() : null;
    const anchor = awb ? (sentAt || toIsoMidnight(orderDate)) : toIsoMidnight(orderDate);
    const noi = [...new Set([row.district, row.province].map((x) => String(x || "").trim()).filter(Boolean))].join(", ");
    return {
        tracking: awb || `DON-${row.order_id ?? "?"}`,
        // Mã tra của hãng — cùng ô với mã 17TRACK để luật "chưa có mã = chưa gửi hàng" dùng chung.
        track17_code: awb,
        order_uid: null,
        order_id: String(row.order_id ?? ""),
        order_date: orderDate,
        customer: String(row.customer || ""),
        phone: String(row.phone || ""),
        store_name: "", store_code: "", ship_method: "",
        marketer,
        sale: null,
        cod_local: Number(row.cod) || 0,
        status: co ? saved!.status : "InfoReceived",
        sub_status: co ? (saved!.sub_status ?? null) : null,
        status_since: co ? (saved!.status_since ?? null) : anchor,
        last_event_time: co ? (saved!.last_event_time ?? null) : anchor,
        last_event: co ? (saved!.last_event ?? null)
            : awb ? "Có mã AWB, chưa tra WeShip lần nào"
                : `Chưa có mã vận đơn — POS: ${String(row.status_name || row.status_category || "?")}`,
        registered: co,
        source: co ? "weship" : null,
        raw_status: co ? (saved!.raw_status ?? null) : null,
        ship_date: sentAt ? sentAt.slice(0, 10) : null,
        note: String(row.note || "").trim() || null,
        city: noi || null,
        address: String(row.address || "").replace(/\s+/g, " ").trim() || null,
        fail_count: co ? (saved!.fail_count ?? null) : null,
    };
}

/** Tra MỘT mã trên cổng WeShip của nước đó (cfg.portal). Lỗi mạng/HTTP → ném; mã không có → found=false. */
export async function fetchWeship(
    awb: string, cfg: Pick<WeshipConfig, "url" | "tz_offset" | "timeout_ms"> & Partial<Pick<WeshipConfig, "portal" | "time_shift_minutes" | "real_time_match">>,
    f: typeof fetch = fetch, now: Date = new Date(),
): Promise<WeshipPage> {
    if (cfg.portal === "dispatchex") {
        const res = await f(cfg.url, {
            method: "POST",
            headers: { "Content-Type": "application/json; charset=utf-8", Accept: "application/json" },
            body: JSON.stringify({ trackingNo: awb, barcode: null }),
            signal: AbortSignal.timeout(cfg.timeout_ms),
            cache: "no-store",
        });
        if (!res.ok) throw new Error(`WeShip (DispatchEx) HTTP ${res.status}`);
        let body: unknown;
        try { body = JSON.parse(await res.text()); }
        catch { throw new Error("cổng DispatchEx không trả JSON — có thể cổng đã đổi cấu trúc hoặc đang chặn"); }
        return parseDispatchex(body, awb, { shiftMinutes: cfg.time_shift_minutes ?? 0, realTime: cfg.real_time_match ?? null, now: now.getTime() });
    }
    const res = await f(cfg.url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ trackno: awb }).toString(),
        signal: AbortSignal.timeout(cfg.timeout_ms),
        cache: "no-store",
    });
    if (!res.ok) throw new Error(`WeShip HTTP ${res.status}`);
    return parseWeshipPage(await res.text(), awb, cfg.tz_offset);
}

/** Chạy fn cho từng phần tử, tối đa n việc cùng lúc — giữ thứ tự kết quả. */
export async function mapPool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
    const out: R[] = new Array(items.length);
    let i = 0;
    const worker = async () => {
        while (i < items.length) {
            const k = i++;
            out[k] = await fn(items[k]);
        }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker));
    return out;
}
