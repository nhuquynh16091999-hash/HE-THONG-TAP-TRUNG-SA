import { NextRequest } from "next/server";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { bad, ok, readJson, scopeOf } from "@/lib/ai-chatbot/route-helpers";
import { campOwner, campPlace, campUnmatched, campVisible, knowsCampName, marketerName, matchCamp, pageOfCamp } from "@/lib/talpha/camp-match";
import { campProductText } from "@/lib/talpha/camp-product";
import {
    activeCamps, activeDays, aiPages, campById, campMappings, CAMP_NOTE_MAX, knownPages, productOptions, rememberCampName, saveCampMapping,
} from "@/lib/talpha/camp-products-store";
import { loadLiveCamps } from "@/lib/talpha/meta-camps-store";
import { profileCountries } from "@/lib/talpha/product-profile";
import { RULES } from "@/lib/talpha/rules";

export const dynamic = "force-dynamic";

// Camp → Sản phẩm (21/12/2026) — mỗi camp chạy MỘT món; AI chat theo món của camp khách bấm vào. Màn: 🧠 Cài đặt theo page → tab
// "Sản phẩm & camp" của từng page (?page_id=); màn "Camp → Sản phẩm" riêng bỏ cùng ngày (user: trùng tab page). Quyền theo tab
// ai-knowledge (access-rules.ts) — leader / marketer / sale có tab này từ 21/12/2026.
//   GET → camp đang chạy tin nhắn người xem thấy + món máy nhận ra / người chọn + nội dung riêng; các món chọn được.
//       Camp = có khách nhắn trong `days` ngày (fb_ads_all) + camp đang bật tải thẳng từ Meta (`loaded`, bảng ai_meta_camps).
//       Không có page_id: camp chạy về page DÙNG AI (page có trong Cài đặt theo page — so ô trang của tên camp với tên page).
//       ?page_id= → chỉ camp của page đó + `unmatched`: camp nhắn tin cùng nước với page mà tên không chỉ ra page nào trên Pancake
//       (camp-match.ts → campUnmatched — chọn món được dù ghi sai tên page).
//   PUT {campaign_id, product_key|null, note, remember?} → chọn tay (null = để máy tự nhận) + nội dung riêng của camp;
//       remember = thêm chữ ở ô sản phẩm của tên camp vào "Tên gọi trong camp" của món (camp sau cùng tên tự nhận).
//   POST → nút "Tải camp mới" (25/12/2026 — Tuân: camp vừa lên không thấy trong màn): hỏi Meta camp nhắn tin đang bật của mọi
//       TKQC còn hoạt động + mã quảng cáo của camp, ghi ai_meta_camps (meta-camps-store.ts). Trả số TKQC / camp / camp mới / cảnh báo.
// Giám đốc thấy / sửa mọi camp · leader camp của nước được xem · marketer chỉ camp mang tên mình (camp-match.ts → campVisible).

function fail(e: unknown, where: string) {
    const status = (e as { status?: number })?.status;
    const msg = e instanceof Error ? e.message : String(e);
    if (status) return bad(msg, status);
    console.error(`[camp-sp] ${where}:`, msg);
    if (/ai_meta_camps/.test(msg)) return bad("Kho số chưa có bảng camp tải từ Meta (migration 0026)", 500);
    return bad(/ai_camp_products/.test(msg) ? "Kho số chưa có bảng nối camp (migration 0019)" : "Lỗi máy chủ khi xử lý camp", 500);
}

export async function GET(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    try {
        const sp = req.nextUrl.searchParams;
        const onlyPage = (sp.get("page_id") || "").trim();
        const [camps, maps, options, pages, known] = await Promise.all([
            activeCamps(), campMappings(), productOptions(), aiPages(), onlyPage ? knownPages() : Promise.resolve([])]);
        const markets = RULES.markets as unknown as Record<string, { display?: string; flag?: string }>;
        const visible = camps.filter((c) => campVisible(a, c.campaign_name)).map((c) => ({ c, page: pageOfCamp(c.campaign_name, pages) }));
        const toRow = ({ c, page }: (typeof visible)[number]) => {
            const m = maps.get(c.campaign_id);
            const auto = matchCamp(c.campaign_name, options);
            const eff = matchCamp(c.campaign_name, options, m?.product_key);
            const { market, marketer } = campOwner(c.campaign_name);
            const text = campProductText(c.campaign_name);
            return {
                ...c, market, market_name: market ? markets[market]?.display || market : null, flag: market ? markets[market]?.flag || "" : "",
                country: campPlace(c.campaign_name).country, marketer: marketerName(marketer), text,
                auto_key: auto.key, auto_how: auto.how, product_key: eff.key, how: eff.how,
                manual_key: m?.product_key || null, note: m?.note || "", updated_by: m?.updated_by || null, updated_at: m?.updated_at || null,
                remembered: knowsCampName(options.find((o) => o.key === eff.key), text),
                page_id: page?.page_id || null, page_name: page?.name || null,
            };
        };
        // Camp chưa nhận ra món lên đầu; trong mỗi nhóm camp vừa tải (chưa có tin nhắn) trước, rồi camp nhiều tin nhắn.
        const order = (x: ReturnType<typeof toRow>, y: ReturnType<typeof toRow>) =>
            Number(!!x.product_key) - Number(!!y.product_key) || Number(x.messages > 0) - Number(y.messages > 0) || y.messages - x.messages;
        const rows = visible.filter(({ page }) => (onlyPage ? page?.page_id === onlyPage : !!page)).map(toRow).sort(order);
        const shop = onlyPage ? known.find((p) => p.page_id === onlyPage)?.market : null;
        const unmatched = shop ? visible.filter(({ c, page }) => !page && campUnmatched(c.campaign_name, shop, known)).map(toRow).sort(order) : [];
        const countries = new Set([...rows, ...unmatched].map((r) => r.country).filter(Boolean));
        return ok({
            camps: rows, unmatched, days: activeDays(), countries: profileCountries().filter((c) => countries.has(c.code)),
            products: options.filter((o) => o.countries.some((c) => countries.has(c))).map(({ key, name, countries: cs }) => ({ key, name, countries: cs })),
            can_edit: a.kind === "user", note_max: CAMP_NOTE_MAX,
        });
    } catch (e) { return fail(e, "GET"); }
}

export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    try {
        const r = await loadLiveCamps();
        console.log(`[camp-sp] ${scopeOf(a).actor} tải camp từ Meta: ${r.accounts} TKQC (${r.failed} không đọc được) · ${r.camps} camp nhắn tin đang bật · ${r.added} camp mới`
            + (r.warnings.length ? ` · ${r.warnings.length} cảnh báo: ${r.warnings.slice(0, 3).join(" | ")}` : ""));
        return ok(r);
    } catch (e) { return fail(e, "POST"); }
}

export async function PUT(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (a.kind !== "user") return bad("Chỉ người dùng đăng nhập sửa được", 403);
    const actor = scopeOf(a).actor;
    try {
        const b = await readJson(req);
        const id = String(b?.campaign_id || "").trim();
        const camp = id ? await campById(id) : null;
        if (!camp || !campVisible(a, camp.campaign_name)) return bad("Không có camp này", 404);
        const options = await productOptions();
        const key = b?.product_key ? String(b.product_key) : null;
        const country = campPlace(camp.campaign_name).country;
        if (key) {
            const opt = options.find((o) => o.key === key);
            if (!opt) return bad("Không có sản phẩm này");
            if (country && !opt.countries.includes(country)) return bad("Món này không bán ở nước của camp");
        }
        const note = String(b?.note || "").trim();
        if (note.length > CAMP_NOTE_MAX) return bad(`Nội dung riêng dài quá ${CAMP_NOTE_MAX} ký tự`);
        await saveCampMapping(id, camp.campaign_name, key, note, actor);
        const text = campProductText(camp.campaign_name);
        if (b?.remember === true && key && text) await rememberCampName(key, text, actor);
        console.log(`[camp-sp] ${actor} nối camp ${id} → ${key || "(tự nhận)"}${b?.remember ? ` · nhớ "${text}"` : ""}`);
        return ok({ ok: true });
    } catch (e) { return fail(e, "PUT"); }
}
