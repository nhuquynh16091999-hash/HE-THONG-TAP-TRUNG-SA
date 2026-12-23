import { NextRequest, NextResponse } from "next/server";
import { getAccess } from "@/lib/talpha/access";
import { needsRestart, scheduleRestart } from "@/lib/talpha/market-store";
import { latestRulesWithStaff, saveStaffEntry } from "@/lib/talpha/staff-store";
import {
    applyStaffDirectory, entryFromInput, keyFromDisplay, parseListInput, staffFingerprint, staffInputErrors, staffRows,
    type StaffInput, type StaffRole,
} from "@/lib/talpha/staff-directory";
import { loadCampSpend, loadPeopleHealth } from "@/lib/talpha/people-health-sources";
import { orphanedCamps, type HealthRules } from "@/lib/talpha/people-health";
import type { RulesWithPeople } from "@/lib/talpha/staff-directory";

export const dynamic = "force-dynamic";

// Nhân sự (23/12/2026) — trang /admin → Nhân sự. Chỉ người có quyền Quản trị (API_RULES: admin).
//
//   GET                  → mọi người (config + khai trên trang), tên lạ 30 ngày gần đây (mã người chạy trên camp, tag
//                          POS, tài khoản lên đơn chưa có trong danh bạ), có đang chờ khởi động lại không
//   POST {nguoi, la_moi} → thêm / sửa một người: tên, vai (MKT / Sale), mã trên tên camp, tên tài khoản POS, ngày vào,
//                          ngày ngừng chạy. Soát xong mới lưu; không khác config thì bỏ khỏi danh bạ
//   DELETE ?key=         → bỏ phần khai trên trang của một người (người có trong config quay về config; người thêm
//                          trên trang thì không còn trong luật — camp / đơn mang tên họ thành "tên lạ")
//
// Lưu ở kho `staff_directory` (lib/talpha/staff-store.ts), PHỦ lên talpha_rules.json ở dashboard, vòng kéo số, vòng báo
// cáo và bot (lib/talpha/staff-directory.ts · sync/core/staff_directory.py · ops/zalo-alerts/staff_directory.js). Lưu xong
// dashboard tự khởi động lại; số từng người đổi từ vòng báo cáo kế tiếp (phút :20). KHÔNG xoá số liệu nào.

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => String(v ?? "").trim();
const dateOrNull = (v: unknown) => (str(v) ? str(v) : null);

/** Khoá nước ("Taiwan") và mã shop ("TW") → tên hiển thị ("Đài Loan") cho danh sách tên lạ. */
function marketNames(rules: RulesWithPeople) {
    const byKey = new Map<string, string>(), byShop = new Map<string, string>();
    for (const [key, m] of Object.entries(rules.markets || {})) {
        if (key.startsWith("_") || !isPlainObject(m)) continue;
        const display = typeof m.display === "string" && m.display ? m.display : key;
        byKey.set(key, display);
        if (typeof m.shop_label === "string") byShop.set(m.shop_label.toUpperCase(), display);
    }
    return { key: (k: string) => byKey.get(k) || k, shop: (k: string) => byShop.get(k.toUpperCase()) || k };
}

async function listStaff() {
    const { base, rules, doc } = await latestRulesWithStaff();
    const names = marketNames(rules);
    // Tên lạ hỏng (kho bận, bảng chưa có) không được làm trang trống: danh bạ vẫn hiện, phần gợi ý báo lỗi riêng.
    let health = null;
    let healthError: string | null = null;
    try {
        health = await loadPeopleHealth({ rules: rules as HealthRules });
    } catch (e) {
        healthError = e instanceof Error ? e.message : String(e);
        console.error("staff: không soát được tên lạ:", e);
    }
    return {
        people: staffRows(base, doc),
        unknown: health ? {
            days: health.days,
            runners: health.unknown_runners.map((r) => ({ ...r, markets: r.markets.map(names.key) })),
            pos_tags: health.unknown_pos_tags.map((r) => ({ ...r, shops: r.shops.map(names.shop) })),
            sellers: health.unknown_sellers.map((r) => ({ ...r, shops: r.shops.map(names.shop) })),
        } : null,
        unknown_error: healthError,
        cho_khoi_dong_lai: await needsRestart(),
        updated_at: doc.updated_at || null,
        updated_by: doc.updated_by || null,
    };
}

function parseStaffInput(b: Record<string, unknown>): StaffInput {
    const roles = (Array.isArray(b.roles) ? b.roles : []).map((r) => str(r).toLowerCase()) as StaffRole[];
    return {
        key: str(b.key),
        display: str(b.display),
        full: str(b.full),
        roles: [...new Set(roles)],
        camp_tokens: parseListInput(b.camp_tokens),
        pos_names: parseListInput(b.pos_names, true),
        joined: dateOrNull(b.joined),
        inactive_from: dateOrNull(b.inactive_from),
    };
}

export async function GET() {
    try {
        return NextResponse.json(await listStaff());
    } catch (e) {
        return NextResponse.json({ error: `Không đọc được danh bạ nhân sự: ${e instanceof Error ? e.message : e}` }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    // Chỉ nhận JSON: trang lạ không gửi được JSON kèm cookie đăng nhập mà không qua bước hỏi trước.
    if (!(req.headers.get("content-type") || "").includes("application/json")) {
        return NextResponse.json({ error: "Chỉ nhận JSON" }, { status: 415 });
    }
    const body = await req.json().catch(() => null);
    if (!isPlainObject(body?.nguoi)) return NextResponse.json({ error: "Thiếu thông tin người" }, { status: 400 });
    const isNew = body.la_moi === true;
    try {
        const { base, rules, doc } = await latestRulesWithStaff();
        const n = parseStaffInput(body.nguoi);
        // Thêm người mà để trống mã: tự đặt từ tên hiển thị ("Xuyến" → "Xuyen"), tránh mã đang có.
        if (isNew && !n.key && n.display) {
            n.key = keyFromDisplay(n.display, [
                ...Object.keys(rules.marketers || {}), ...Object.keys(rules.sales || {}), ...Object.keys(base.markets || {}),
            ]);
        }
        const errors = staffInputErrors(n, base, doc, isNew);
        if (errors.length) return NextResponse.json({ error: errors.join(" · "), loi: errors }, { status: 400 });

        const a = await getAccess(req);
        const actor = a?.email || a?.name || "?";
        const before = staffFingerprint(doc);
        const saved = await saveStaffEntry(n.key, entryFromInput(n, base), actor);
        const changed = staffFingerprint(saved) !== before;
        if (changed) console.log(`[staff] ${actor} ${isNew ? "thêm" : "sửa"} ${n.key} (${n.display})`);
        // Người vừa lưu sau khi phủ — trang báo lại đúng cái máy hiểu (mã bị bỏ vì trùng thì thấy ngay).
        const applied = staffRows(base, saved).find((p) => p.key === n.key) || null;
        return NextResponse.json({ ok: true, key: n.key, nguoi: applied, khoi_dong_lai: changed ? scheduleRestart() : "khong_can", ...(await listStaff()) });
    } catch (e) {
        console.error("staff POST lỗi:", e);
        return NextResponse.json({ error: `Chưa lưu — ${e instanceof Error ? e.message : e}` }, { status: 500 });
    }
}

export async function DELETE(req: NextRequest) {
    const key = req.nextUrl.searchParams.get("key") || "";
    try {
        const { base, rules, doc } = await latestRulesWithStaff();
        if (!isPlainObject(doc.people) || !isPlainObject(doc.people[key])) {
            return NextResponse.json({ error: `Người mang mã "${key}" không có phần khai trên trang` }, { status: 404 });
        }
        // Bỏ phần khai mà camp đã tiêu tiền mất chủ thì vòng báo cáo bỏ cả camp (tiền ads biến khỏi TỔNG TEAM) — chặn,
        // chỉ cách đúng: dừng tính số bằng ngày "Ngừng chạy từ".
        const after = applyStaffDirectory(base, { people: Object.fromEntries(Object.entries(doc.people).filter(([k]) => k !== key)) });
        const lost = orphanedCamps(await loadCampSpend(), rules as HealthRules, after as HealthRules, key);
        if (lost.campaigns > 0) {
            const person = staffRows(base, doc).find((p) => p.key === key);
            return NextResponse.json({
                error: `${person?.display || key} đang đứng tên ${lost.campaigns} camp đã tiêu ${lost.spend_vnd.toLocaleString("vi-VN")}đ (vd "${lost.example}") theo mã khai trên trang — bỏ đi thì số tiền này rơi khỏi báo cáo. Muốn dừng tính số cho người này: bấm Sửa rồi nhập "Ngừng chạy từ".`,
            }, { status: 409 });
        }
        const a = await getAccess(req);
        const actor = a?.email || a?.name || "?";
        await saveStaffEntry(key, null, actor);
        console.log(`[staff] ${actor} bỏ phần khai trên trang của ${key}`);
        return NextResponse.json({ ok: true, khoi_dong_lai: scheduleRestart(), ...(await listStaff()) });
    } catch (e) {
        console.error("staff DELETE lỗi:", e);
        return NextResponse.json({ error: `Chưa bỏ được — ${e instanceof Error ? e.message : e}` }, { status: 500 });
    }
}
