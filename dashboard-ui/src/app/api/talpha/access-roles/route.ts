import { NextResponse } from "next/server";
import { getAccess, forbidden, unauthorized } from "@/lib/talpha/access";
import {
    BASE_ROLES, PROTECTED_ROLES, TEAMS, MARKET_CODE, getRoles, mergeRoles, normalizeRoles, resolveRole, type RoleCfg,
} from "@/lib/talpha/access-rules";
import { NAV_GROUPS } from "@/lib/talpha/nav-config";
import { readRolesDoc, saveRoles } from "@/lib/talpha/access-roles-store";
import { loadUsers } from "@/lib/users";

export const dynamic = "force-dynamic";

// /admin → Phân quyền (22/12/2026): vai trò nào thấy tab nào — đọc, lưu, khôi phục mặc định.
// Cửa proxy đã chặn (API_RULES: admin); route kiểm lại và không nhận chìa nội bộ (bot không sửa quyền).
async function guard(req: Request) {
    const a = await getAccess(req);
    if (!a) return { a: null, res: unauthorized() };
    if (!a.admin || a.kind === "internal") return { a: null, res: forbidden("Chỉ tài khoản có quyền Quản trị sửa được phân quyền") };
    return { a, res: null };
}

const toList = (roles: Record<string, RoleCfg>) => Object.entries(roles).map(([key, r]) => ({
    key, label: r.label, desc: r.desc || "", full: !!r.full, admin: !!r.full && r.admin !== false,
    tabs: r.tabs || [], protected: PROTECTED_ROLES.includes(key),
}));

async function payload() {
    const [doc, users] = await Promise.all([readRolesDoc(), loadUsers()]);
    return {
        roles: toList(getRoles()),
        defaults: toList(BASE_ROLES),
        customized: !!doc.roles,
        updated_at: doc.updated_at,
        updated_by: doc.updated_by,
        // Danh mục tab theo đúng menu — loại quyền từng tab khai ở lib/talpha/nav-config.ts.
        // Mục có thư mục con (Tin nhắn & Chatbot): nhãn tab kèm tên thư mục con — "Tổng quan" của Chatbot Sỹ Anh và của
        // AI Chatbot nằm chung một mục, không kèm là không biết đang tích cái nào.
        groups: NAV_GROUPS.map((g) => ({
            id: g.id, label: g.label, emoji: g.emoji,
            tabs: g.tabs.map((t) => {
                const sec = g.sections?.find((x) => x.tabs.some((y) => y.id === t.id));
                return {
                    id: t.id, label: sec && sec.label !== t.label ? `${sec.label} › ${t.label}` : t.label,
                    access: t.access || "role", lock_note: t.lockNote || "",
                };
            }),
        })),
        teams: Object.entries(TEAMS).map(([key, t]) => ({
            key, name: t.name, markets: t.markets.map((m) => MARKET_CODE[m]).filter(Boolean),
        })),
        users: users.map((u) => ({ id: u.id, name: u.name, role: resolveRole(u.role), teams: u.teams || [], status: u.status || "active" })),
    };
}

export async function GET(req: Request) {
    const { res } = await guard(req);
    if (res) return res;
    return NextResponse.json(await payload());
}

/** Tài khoản đang mang vai sắp biến mất — không cho lưu, kẻo người đó đăng nhập vào trắng màn mà không ai hay. */
async function usersWithoutRole(next: Record<string, RoleCfg>): Promise<string | null> {
    const orphans = (await loadUsers()).filter((u) => !next[resolveRole(u.role)]);
    if (!orphans.length) return null;
    return `Còn tài khoản đang dùng vai sắp xoá: ${orphans.map((u) => `${u.name} (${u.role})`).join(", ")} — đổi vai cho họ ở Quản lý User trước`;
}

// PUT { roles: { <mã>: { label, desc, full, admin, tabs } } } — danh sách ĐẦY ĐỦ các vai sửa được.
export async function PUT(req: Request) {
    const { a, res } = await guard(req);
    if (res) return res;
    const body = await req.json().catch(() => null);
    const checked = normalizeRoles(body?.roles);
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
    const orphan = await usersWithoutRole(mergeRoles(checked.roles));
    if (orphan) return NextResponse.json({ error: orphan }, { status: 400 });
    await saveRoles(checked.roles, String(a.name || a.email || a.kind));
    return NextResponse.json(await payload());
}

// DELETE — bỏ bản sửa trên trang, quay về vai mặc định của config/talpha_rules.json.
export async function DELETE(req: Request) {
    const { a, res } = await guard(req);
    if (res) return res;
    const orphan = await usersWithoutRole(BASE_ROLES);
    if (orphan) return NextResponse.json({ error: orphan }, { status: 400 });
    await saveRoles(null, String(a.name || a.email || a.kind));
    return NextResponse.json(await payload());
}
