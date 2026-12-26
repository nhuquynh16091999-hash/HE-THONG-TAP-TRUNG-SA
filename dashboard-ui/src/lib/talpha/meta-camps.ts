// ═══════════════════════════════════════════════════════════════════
// CAMP TẢI THẲNG TỪ META cho AI Chatbot (25/12/2026 — Tuân: "vừa lên camp mới nhưng trong cài đặt camp & sp không thấy … cần thêm
// nút load"). Danh sách camp của tab "Sản phẩm & camp" đọc fb_ads_all (chi tiêu vòng sync kéo theo giờ, chỉ camp ĐÃ có khách nhắn) —
// camp vừa lên không có dòng nào ở đó. File này hỏi Meta CẤU TRÚC (camp đang bật + quảng cáo của camp), không hỏi số chi tiêu:
// camp chưa chạy, quảng cáo chờ duyệt / bị từ chối vẫn thấy.
// Phần thuần + gọi Graph (fetch truyền vào được — test không ra mạng). Ghi / đọc kho ở meta-camps-store.ts.
// ═══════════════════════════════════════════════════════════════════
import { campIsLanding } from "./camp-match";

const GRAPH = "https://graph.facebook.com/v21.0";

/** Camp "đang bật" theo Meta: đang chạy, đang xử lý, hoặc bật mà quảng cáo có vấn đề (chờ duyệt lại, bị từ chối). Camp tắt không tải. */
export const LIVE_CAMP_STATUSES = ["ACTIVE", "IN_PROCESS", "WITH_ISSUES"];
const CAMPS_PER_PAGE = 50;
const ADS_PER_CAMP = 200;
const MAX_PAGES = 10;

export type MetaCamp = {
    campaign_id: string; campaign_name: string; account_id: string;
    status: string | null; created_time: string | null; ad_ids: string[];
    /** Quảng cáo của camp đưa khách vào khung chat (Messenger / WhatsApp / Instagram)? null = camp chưa có quảng cáo nào. */
    messaging: boolean | null;
    /** Camp có hơn ADS_PER_CAMP quảng cáo — phần sau chưa đọc. */
    more_ads: boolean;
};

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
type GraphAd = { id?: string; adset?: { destination_type?: string } | null };
type GraphCamp = { id?: string; name?: string; effective_status?: string; created_time?: string; ads?: { data?: GraphAd[]; paging?: { next?: string } } | null };

/** Điểm đến của nhóm quảng cáo là khung chat: MESSENGER, WHATSAPP, INSTAGRAM_DIRECT, MESSAGING_… (web / chưa đặt = UNDEFINED, WEBSITE). */
export function isMessagingDestination(d: unknown): boolean {
    return /MESSENGER|MESSAGING|WHATSAPP|INSTAGRAM_DIRECT/.test(String(d || "").toUpperCase());
}

/** Một dòng camp Meta trả (kèm ads lồng trong) → MetaCamp. Thiếu id → null. */
export function campFromMeta(accountId: string, row: GraphCamp | null | undefined): MetaCamp | null {
    const id = String(row?.id || "").trim();
    if (!id) return null;
    const ads = row?.ads?.data || [];
    return {
        campaign_id: id, campaign_name: String(row?.name || "").trim(), account_id: String(accountId).replace(/^act_/, ""),
        status: row?.effective_status || null, created_time: row?.created_time || null,
        ad_ids: [...new Set(ads.map((a) => String(a?.id || "").trim()).filter(Boolean))],
        messaging: ads.length ? ads.some((a) => isMessagingDestination(a?.adset?.destination_type)) : null,
        more_ads: !!row?.ads?.paging?.next,
    };
}

/**
 * Camp này khách có chat với page không — chỉ camp đó mới cần nối món cho AI. Có quảng cáo: theo điểm đến của nhóm quảng cáo.
 * Chưa có quảng cáo nào: theo tên (ô đầu LDP / LADI = landing page, docs/CAMPAIGN_NAMING.md).
 */
export function isChatCamp(c: Pick<MetaCamp, "messaging" | "campaign_name">): boolean {
    return c.messaging === null ? !campIsLanding(c.campaign_name) : c.messaging;
}

/** Lỗi Meta trả trong JSON → câu gọn (KHÔNG kèm đường dẫn — đường dẫn có token). */
function graphError(j: unknown, status: number): string | null {
    const e = (j as { error?: { code?: number; message?: string } } | null)?.error;
    if (e) return `Meta từ chối (mã ${e.code ?? "?"}): ${String(e.message || "").slice(0, 160)}`;
    return status >= 400 ? `Meta trả HTTP ${status}` : null;
}

/** Lỗi do Meta TRẢ LỜI từ chối (token không đọc được món này) — khác lỗi mạng / quá hạn: thử token khác mới có nghĩa. */
export class MetaRefused extends Error {}

async function graphGet(url: string, fetcher: Fetcher, timeoutMs: number): Promise<any> {
    const r = await fetcher(url, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
    const j = await r.json().catch(() => null);
    const err = graphError(j, r.status);
    if (err) throw new MetaRefused(err);
    return j || {};
}

/** Camp đang bật của MỘT TKQC, kèm quảng cáo của từng camp. `truncated`: chạm trần trang, còn camp chưa đọc. */
export async function fetchAccountCamps(accountId: string, token: string, fetcher: Fetcher = fetch): Promise<{ camps: MetaCamp[]; truncated: boolean }> {
    const acc = String(accountId).replace(/^act_/, "");
    let url: string | null = `${GRAPH}/act_${acc}/campaigns?${new URLSearchParams({
        fields: `id,name,effective_status,created_time,ads.limit(${ADS_PER_CAMP}){id,adset{destination_type}}`,
        effective_status: JSON.stringify(LIVE_CAMP_STATUSES), limit: String(CAMPS_PER_PAGE), access_token: token,
    })}`;
    const camps: MetaCamp[] = [];
    let pages = 0;
    while (url && pages < MAX_PAGES) {
        const j = await graphGet(url, fetcher, 30_000);
        for (const row of (j.data || []) as GraphCamp[]) {
            const c = campFromMeta(acc, row);
            if (c) camps.push(c);
        }
        url = j.paging?.next || null;
        pages++;
    }
    return { camps, truncated: !!url };
}

/** Một quảng cáo → camp của nó (hỏi thẳng /{ad_id} — quảng cáo chưa chạy, đã tắt, đã xoá Meta vẫn trả). Không có → null. */
export async function fetchAdCamp(adId: string, token: string, fetcher: Fetcher = fetch, timeoutMs = 6_000): Promise<MetaCamp | null> {
    const url = `${GRAPH}/${encodeURIComponent(adId)}?${new URLSearchParams({
        fields: "id,account_id,campaign{id,name,effective_status,created_time},adset{destination_type}", access_token: token,
    })}`;
    return campFromAd(adId, await graphGet(url, fetcher, timeoutMs));
}

/** Câu trả lời /{ad_id} → MetaCamp chỉ gồm quảng cáo đó. */
export function campFromAd(adId: string, j: { account_id?: string; campaign?: GraphCamp | null; adset?: GraphAd["adset"] } | null | undefined): MetaCamp | null {
    const camp = j?.campaign;
    if (!camp?.id) return null;
    return campFromMeta(String(j?.account_id || ""), { ...camp, ads: { data: [{ id: adId, adset: j?.adset }] } });
}
