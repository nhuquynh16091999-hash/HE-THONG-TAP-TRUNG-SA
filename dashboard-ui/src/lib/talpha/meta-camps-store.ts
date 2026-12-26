// ═══════════════════════════════════════════════════════════════════
// CAMP TẢI THẲNG TỪ META — ghi / đọc bảng ai_meta_camps (migration 0026, 25/12/2026). Phần thuần + gọi Graph ở meta-camps.ts.
//   • loadLiveCamps()  — nút "Tải camp mới" (tab "Sản phẩm & camp" của page): hỏi mọi TKQC còn hoạt động camp nào đang bật, ghi camp
//                        NHẮN TIN + mã quảng cáo của camp. Nhiều người bấm cùng lúc dùng chung MỘT lượt hỏi.
//   • liveCampOfAd()   — luồng chat: quảng cáo khách bấm mà fb_ads_all chưa có → camp đã tải; chưa tải thì hỏi Meta quảng cáo đó
//                        ngay rồi ghi lại (camp vừa lên, không ai bấm nút, AI vẫn chat đúng món của camp).
// Bảng chỉ thêm / cập nhật (không xoá): camp không còn bật thì Meta thôi trả, seen_at đứng yên, quá số ngày của màn là hết hiện.
// ═══════════════════════════════════════════════════════════════════
import { query } from "@/lib/db";
import { metaTokens } from "./ad-accounts";
import { getCredential } from "./credentials";
import { fetchAccountCamps, fetchAdCamp, isChatCamp, MetaRefused, type MetaCamp } from "./meta-camps";

export type LiveCampLoad = {
    accounts: number;      // TKQC đã hỏi
    failed: number;        // trong đó: TKQC không token nào đọc được
    camps: number;         // camp nhắn tin đang bật Meta trả
    added: number;         // camp chưa từng có trong bảng
    warnings: string[];    // TKQC đọc lỗi, camp quá nhiều quảng cáo
};

type AccountRow = { account_id: string; name: string | null; token_env_var: string | null };

const PARALLEL = 5;
// TKQC bị Meta vô hiệu hoá (2) / đã đóng (101) không chạy được camp nào — không hỏi (danh bạ: ad_accounts.account_status).
const DEAD_ACCOUNT_STATUSES = [2, 101];

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Ghi camp vào bảng: camp mới thì thêm, camp cũ cập nhật tên / trạng thái / lần thấy và GỘP mã quảng cáo. Trả số camp mới thêm. */
async function saveCamps(camps: MetaCamp[]): Promise<number> {
    const byId = new Map<string, MetaCamp>();
    for (const c of camps) {
        const old = byId.get(c.campaign_id);
        byId.set(c.campaign_id, old ? { ...c, ad_ids: [...new Set([...old.ad_ids, ...c.ad_ids])] } : c);
    }
    if (!byId.size) return 0;
    const rows = [...byId.values()].map(({ campaign_id, campaign_name, account_id, status, created_time, ad_ids }) =>
        ({ campaign_id, campaign_name, account_id, status, created_time, ad_ids }));
    const r = await query<{ inserted: boolean }>(
        `INSERT INTO ai_meta_camps (campaign_id, campaign_name, account_id, status, created_time, ad_ids, seen_at)
         SELECT r.campaign_id, COALESCE(r.campaign_name, ''), COALESCE(r.account_id, ''), r.status, r.created_time, COALESCE(r.ad_ids, '{}'), now()
           FROM jsonb_to_recordset(@rows::jsonb)
                AS r(campaign_id text, campaign_name text, account_id text, status text, created_time timestamptz, ad_ids text[])
         ON CONFLICT (campaign_id) DO UPDATE SET
             campaign_name = CASE WHEN EXCLUDED.campaign_name <> '' THEN EXCLUDED.campaign_name ELSE ai_meta_camps.campaign_name END,
             account_id    = CASE WHEN EXCLUDED.account_id <> '' THEN EXCLUDED.account_id ELSE ai_meta_camps.account_id END,
             status        = COALESCE(EXCLUDED.status, ai_meta_camps.status),
             created_time  = COALESCE(EXCLUDED.created_time, ai_meta_camps.created_time),
             ad_ids        = ARRAY(SELECT DISTINCT x FROM unnest(ai_meta_camps.ad_ids || EXCLUDED.ad_ids) AS x ORDER BY x),
             seen_at       = now()
         RETURNING (xmax = 0) AS inserted`,
        { rows: JSON.stringify(rows) });
    return r.filter((x) => x.inserted).length;
}

async function loadOnce(): Promise<LiveCampLoad> {
    const tokens = metaTokens();
    if (!tokens.length) throw Object.assign(new Error("Chưa có token Meta — nhập ở /admin → Khoá kết nối"), { status: 400 });
    const accounts = await query<AccountRow>(
        `SELECT account_id, name, token_env_var FROM ad_accounts WHERE NOT (COALESCE(account_status, 1) = ANY(@dead)) ORDER BY name`,
        { dead: DEAD_ACCOUNT_STATUSES });
    if (!accounts.length) throw Object.assign(new Error("Danh bạ TKQC đang trống — bấm Quét TKQC ở /admin → TKQC trước"), { status: 400 });

    const warnings: string[] = [];
    const found: MetaCamp[] = [];
    let failed = 0;
    const queue = [...accounts];
    await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
        for (let acc = queue.shift(); acc; acc = queue.shift()) {
            const label = acc.name || acc.account_id;
            // Token đã đọc được TK này ở vòng sync trước; Meta từ chối token đó (app bị chặn, mất quyền) thì thử các token còn lại.
            const own = acc.token_env_var ? getCredential(acc.token_env_var) : "";
            const tries = [...new Set([own, ...tokens.map(([, t]) => t)].filter(Boolean))];
            let firstError = "";
            for (const token of tries) {
                try {
                    const { camps, truncated } = await fetchAccountCamps(acc.account_id, token);
                    found.push(...camps.filter(isChatCamp));
                    if (truncated) warnings.push(`${label}: quá nhiều camp đang bật — chưa đọc hết`);
                    for (const c of camps) if (c.more_ads && isChatCamp(c)) warnings.push(`${label}: camp "${c.campaign_name}" có quá nhiều quảng cáo — chưa đọc hết`);
                    firstError = "";
                    break;
                } catch (e) {
                    firstError = firstError || errText(e);
                    if (!(e instanceof MetaRefused)) break;   // lỗi mạng / quá hạn: token khác cũng vậy
                }
            }
            if (firstError) { failed++; warnings.push(`${label}: không đọc được — ${firstError}`); }
        }
    }));
    // Không TK nào đọc được = token hỏng, không phải "không có camp mới".
    if (failed >= accounts.length) throw Object.assign(new Error(`Meta không cho đọc TKQC nào — ${warnings[0]}`), { status: 502 });
    const added = await saveCamps(found);
    return { accounts: accounts.length, failed, camps: new Set(found.map((c) => c.campaign_id)).size, added, warnings };
}

let running: Promise<LiveCampLoad> | null = null;

/** Hỏi Meta camp nhắn tin đang bật của mọi TKQC còn hoạt động và ghi vào ai_meta_camps. */
export function loadLiveCamps(): Promise<LiveCampLoad> {
    if (!running) running = loadOnce().finally(() => { running = null; });
    return running;
}

type CampRef = { campaign_id: string; campaign_name: string };

/** Camp đã tải theo id (để soát quyền trước khi ghi món cho camp chưa có chi tiêu trong kho). */
export async function liveCampById(campaignId: string): Promise<CampRef | null> {
    const r = await query<CampRef>(`SELECT campaign_id, campaign_name FROM ai_meta_camps WHERE campaign_id = @id`, { id: campaignId });
    return r[0] || null;
}

// Quảng cáo Meta không trả (token không đọc được TK đó, mã lạ) — nhớ trong tiến trình để mỗi tin của khách không hỏi lại.
const MISS_MINUTES = 30;
const misses = new Map<string, number>();
const asking = new Map<string, Promise<CampRef | null>>();

async function askMeta(adId: string): Promise<CampRef | null> {
    let reason = "chưa có token Meta";
    for (const [, token] of metaTokens()) {
        try {
            const camp = await fetchAdCamp(adId, token);
            if (camp) {
                await saveCamps([camp]);
                console.log(`[camp-sp] quảng cáo ${adId} chưa có trong kho — Meta trả camp ${camp.campaign_id} "${camp.campaign_name}"`);
                return { campaign_id: camp.campaign_id, campaign_name: camp.campaign_name };
            }
            reason = "Meta không trả camp";
        } catch (e) {
            reason = errText(e);
            if (!(e instanceof MetaRefused)) break;   // lỗi mạng / quá hạn: token khác cũng vậy — thôi, lượt sau hỏi lại
        }
    }
    if (misses.size > 500) misses.clear();
    misses.set(adId, Date.now());
    console.warn(`[camp-sp] quảng cáo ${adId}: không tra được camp (${reason}) — ${MISS_MINUTES} phút nữa mới hỏi lại`);
    return null;
}

/**
 * Quảng cáo khách bấm → camp, cho quảng cáo fb_ads_all chưa có: đọc bảng đã tải, chưa có thì hỏi Meta. KHÔNG ném lỗi — hỏng ở đâu
 * cũng trả null (luồng chat dùng món mặc định của page như trước khi có bảng này).
 */
export async function liveCampOfAd(adId: string): Promise<CampRef | null> {
    if (!/^\d{5,30}$/.test(adId)) return null;
    try {
        const r = await query<CampRef>(
            `SELECT campaign_id, campaign_name FROM ai_meta_camps WHERE ad_ids @> ARRAY[@ad]::text[] ORDER BY seen_at DESC LIMIT 1`, { ad: adId });
        if (r[0]) return r[0];
        const missAt = misses.get(adId);
        if (missAt && Date.now() - missAt < MISS_MINUTES * 60_000) return null;
        let p = asking.get(adId);
        if (!p) {
            p = askMeta(adId).finally(() => asking.delete(adId));
            asking.set(adId, p);
        }
        return await p;
    } catch (e) {
        console.error(`[camp-sp] tra camp của quảng cáo ${adId} lỗi:`, errText(e));
        return null;
    }
}
