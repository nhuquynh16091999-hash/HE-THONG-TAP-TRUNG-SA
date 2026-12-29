// ═══════════════════════════════════════════════════════════════════
// Chatbot Sỹ Anh — đọc LANDING PAGE của page thành kiến thức (phần mạng + DB; phần thuần ở ldp.ts). 29/12/2026.
// Tải trang (chỉ tên miền công khai, có hạn giờ và hạn cỡ) → chữ → AI rút ý bán hàng (lỗi / chưa có khoá AI thì cắt đoạn) →
// ai_kb_entries phạm vi PAGE, source 'admin', source_ref "ldp:<page>:<hash link>:<n>". Đọc lại = cập nhật theo trang mới, ý không
// còn thì TẮT (không xoá). Gỡ link = tắt mọi mục của link đó.
// ═══════════════════════════════════════════════════════════════════
import { lookup } from "node:dns/promises";
import { query } from "@/lib/db";
import type { Scope } from "./admin-store";
import type { QueryFn } from "./store-pg";
import {
    buildLdpPrompt, chunkLdpText, htmlToText, isPrivateAddress, ldpEntries, ldpUrlKey, LDP_REF_PREFIX, normalizeLdpUrl, parseLdpResult,
    type LdpSection,
} from "./ldp";
import { aiPort, loadSettings, providerKey, runtime } from "./runtime";

const MAX_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 20_000;
export class LdpError extends Error {}

async function assertPublicHost(host: string): Promise<void> {
    let addrs: { address: string }[];
    try { addrs = await lookup(host, { all: true }); } catch { throw new LdpError(`Không tìm thấy tên miền ${host}`); }
    if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new LdpError("Link này không trỏ ra trang web công khai");
}

/** Tải HTML của landing page. Tự đi theo chuyển hướng (tối đa 4 lần), mỗi chặng soát lại tên miền. */
export async function fetchLdpHtml(url: string): Promise<{ html: string; finalUrl: string }> {
    let cur = url;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
        for (let hop = 0; hop < 5; hop++) {
            const clean = normalizeLdpUrl(cur);
            if (!clean) throw new LdpError("Link chuyển hướng tới địa chỉ không dùng được");
            await assertPublicHost(new URL(clean).hostname);
            const r = await fetch(clean, { redirect: "manual", signal: ctl.signal,
                headers: { "user-agent": "Mozilla/5.0 (compatible; LandingPageReader/1.0)", accept: "text/html,application/xhtml+xml" } });
            if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { cur = new URL(r.headers.get("location")!, clean).toString(); continue; }
            if (!r.ok) throw new LdpError(`Trang trả lỗi ${r.status}. Kiểm tra link đã xuất bản chưa`);
            if (!/html/i.test(r.headers.get("content-type") || "")) throw new LdpError("Link này không phải trang web (không phải HTML)");
            const reader = r.body?.getReader();
            if (!reader) throw new LdpError("Trang không có nội dung");
            const parts: Uint8Array[] = [];
            let size = 0;
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                size += value.byteLength;
                parts.push(value);
                if (size > MAX_BYTES) { await reader.cancel().catch(() => undefined); break; }     // trang quá nặng: đọc 3 MB đầu là đủ chữ
            }
            return { html: Buffer.concat(parts).toString("utf8"), finalUrl: clean };
        }
        throw new LdpError("Link chuyển hướng quá nhiều lần");
    } catch (e) {
        if (e instanceof LdpError) throw e;
        throw new LdpError(ctl.signal.aborted ? "Trang tải quá lâu (hơn 20 giây)" : "Không tải được trang. Kiểm tra lại link");
    } finally { clearTimeout(timer); }
}

export type LdpImportResult = { url: string; title: string; notes: number; disabled: number; by_ai: boolean; chars: number };

export async function importLdp(scope: Scope, page: { page_id: string; name: string; market: string | null }, url: string,
    script?: { key: string; name: string } | null): Promise<LdpImportResult> {
    const { html } = await fetchLdpHtml(url);
    const { title, text } = htmlToText(html);
    if (text.length < 200) throw new LdpError("Trang gần như không có chữ (nội dung nằm trong ảnh hoặc trang cần trình duyệt mới hiện). Bot không đọc được trang này");
    let sections: LdpSection[] | null = null;
    const S = await loadSettings(true);
    if (providerKey(S.generator.provider)) {
        try {
            const p = buildLdpPrompt(page.name, url, text);
            const ai = aiPort(() => S, { pageId: page.page_id, purposeOverride: "kb_extract" });
            const res = await ai.chat({ purpose: "kb_extract", system: p.system, messages: [{ role: "user", content: p.user }], json: true, temperature: 0, maxTokens: 4500 });
            sections = parseLdpResult(res.text);
        } catch (e) { console.error(`[ai-chatbot] AI đọc landing page ${url} lỗi:`, e instanceof Error ? e.message : e); }
    }
    const byAi = !!sections?.length;
    if (sections && !sections.length) throw new LdpError("Trang không có thông tin bán hàng nào đọc được");
    const entries = ldpEntries(page.page_id, url, title, sections?.length ? sections : chunkLdpText(text), byAi, script);
    if (!entries.length) throw new LdpError("Trang không có thông tin bán hàng nào đọc được");
    const at = new Date().toISOString();
    for (const e of entries) {
        const metadata = JSON.stringify({ ...e.metadata, fetched_at: at, fetched_by: scope.actor });
        // Mục đã có (đọc lại trang, kể cả mục từng tắt / gỡ) → ghi đè theo trang mới và bật lại. Mục người đã XOÁ hẳn thì giữ xoá.
        await query(`INSERT INTO ai_kb_entries (scope, market, page_id, kind, source, source_ref, is_official, title, content, keywords, metadata,
                enabled, synced_at, created_by, updated_by)
            VALUES ('page', @market, @pageId, 'faq', 'admin', @ref, false, @title, @content, @keywords, @metadata::jsonb, true, now(), @actor, @actor)
            ON CONFLICT (source_ref) WHERE source_ref IS NOT NULL DO UPDATE SET title = EXCLUDED.title, content = EXCLUDED.content,
                keywords = EXCLUDED.keywords, metadata = EXCLUDED.metadata, market = EXCLUDED.market, enabled = true, disabled_reason = NULL,
                synced_at = now(), updated_at = now(), updated_by = EXCLUDED.updated_by
            WHERE ai_kb_entries.deleted_at IS NULL`,
        { market: page.market, pageId: page.page_id, ref: e.ref, title: e.title, content: e.content, keywords: e.keywords, metadata, actor: scope.actor });
    }
    const stale = await query<{ id: number }>(`UPDATE ai_kb_entries SET enabled = false, disabled_reason = 'không còn trên landing page', updated_at = now(), updated_by = @actor
        WHERE source_ref LIKE @prefix AND page_id = @pageId AND deleted_at IS NULL AND enabled AND NOT (source_ref = ANY(@refs::text[])) RETURNING id`,
    { actor: scope.actor, prefix: `${ldpUrlKey(page.page_id, url)}%`, pageId: page.page_id, refs: entries.map((e) => e.ref) });
    runtime().pg.invalidateKb();
    return { url, title, notes: entries.length, disabled: stale.length, by_ai: byAi, chars: text.length };
}

/** Gỡ một landing page khỏi page: tắt mọi mục kiến thức của link đó (dán lại link là dùng lại được). */
export async function removeLdp(pageId: string, url: string, actor: string): Promise<number> {
    const off = await query<{ id: number }>(`UPDATE ai_kb_entries SET enabled = false, disabled_reason = 'đã gỡ landing page khỏi page', updated_at = now(), updated_by = @actor
        WHERE source_ref LIKE @prefix AND page_id = @pageId AND deleted_at IS NULL AND enabled RETURNING id`,
    { actor, prefix: `${ldpUrlKey(pageId, url)}%`, pageId });
    for (const r of off) await query(`INSERT INTO ai_kb_revisions (entry_id, action, actor) VALUES (@id, 'disable', @actor)`, { id: r.id, actor });
    runtime().pg.invalidateKb();
    return off.length;
}

export type PageLdp = { url: string; title: string; notes: number; fetched_at: string | null; by_ai: boolean; script_name: string | null };

/** Landing page đang dùng của từng page (mỗi link một dòng) cho box page ở Tổng quan. */
export async function pageLdps(q: QueryFn, pageIds: string[]): Promise<Map<string, PageLdp[]>> {
    const out = new Map<string, PageLdp[]>();
    if (!pageIds.length) return out;
    const rows = await q<{ page_id: string; url: string; title: string | null; n: number; at: string | null; by_ai: boolean | null; script_name: string | null }>(
        `SELECT page_id, metadata->>'url' AS url, max(metadata->>'page_title') AS title, count(*)::int AS n, max(metadata->>'fetched_at') AS at,
                bool_or(COALESCE((metadata->>'by_ai')::boolean, false)) AS by_ai, max(metadata->>'script_name') AS script_name
           FROM ai_kb_entries WHERE source_ref LIKE '${LDP_REF_PREFIX}%' AND page_id = ANY(@pageIds::text[]) AND deleted_at IS NULL AND enabled
            AND metadata->>'url' IS NOT NULL GROUP BY 1, 2 ORDER BY 1, min(id)`, { pageIds });
    for (const r of rows) {
        const list = out.get(String(r.page_id)) || [];
        list.push({ url: r.url, title: r.title || "", notes: Number(r.n), fetched_at: r.at || null, by_ai: !!r.by_ai, script_name: r.script_name || null });
        out.set(String(r.page_id), list);
    }
    return out;
}
