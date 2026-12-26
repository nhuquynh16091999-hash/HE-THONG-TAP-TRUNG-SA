// ═══════════════════════════════════════════════════════════════════
// PHÂN QUYỀN — kho vai trò sửa trên trang /admin → Phân quyền (22/12/2026).
//
// Luật quyền (./access-rules.ts) THUẦN, không đụng database; file này là phần đọc / ghi:
//   • kho `access_roles` trong bảng app_documents (lib/talpha/store.ts — không cần migration);
//   • `roles: null` (hoặc chưa có dòng) = chưa ai sửa → dùng vai mặc định của config/talpha_rules.json → access.roles;
//   • ensureRolesLoaded() — access.ts gọi mỗi lượt tính quyền; nhớ tạm ROLES_TTL_MS nên kho chỉ bị hỏi vài giây một lần.
//     Lưu ở trang thì tiến trình này thấy NGAY (saveRoles tự nạp lại), tiến trình khác (nếu có) chậm nhất ROLES_TTL_MS.
//   • Kho lỗi → giữ bản đang dùng (lần đầu: vai mặc định của file luật) và kêu ra log, không chặn cả dashboard.
// ═══════════════════════════════════════════════════════════════════
import { readStoreFresh, updateStore } from "./store";
import { setRoleOverrides, type RoleCfg } from "./access-rules";

const STORE = "access_roles";
const ROLES_TTL_MS = 5_000;

export type RolesDoc = {
    /** null = dùng vai mặc định của file luật. */
    roles: Record<string, RoleCfg> | null;
    updated_at: string | null;
    updated_by: string | null;
};
const EMPTY: RolesDoc = { roles: null, updated_at: null, updated_by: null };

// globalThis: proxy.ts và các route có thể nạp module này thành hai bản — dùng chung một mốc nhớ tạm.
const SLOT = Symbol.for("talpha.accessRolesCache");
type Cache = { loadedAt: number; loading: Promise<void> | null; doc: RolesDoc };
const cache = (): Cache => {
    const g = globalThis as { [SLOT]?: Cache };
    return (g[SLOT] ||= { loadedAt: 0, loading: null, doc: EMPTY });
};

function apply(doc: RolesDoc) {
    const c = cache();
    c.doc = doc;
    c.loadedAt = Date.now();
    setRoleOverrides(doc.roles);
}

async function reload(): Promise<void> {
    try {
        apply(await readStoreFresh<RolesDoc>(STORE, EMPTY));
    } catch (e) {
        cache().loadedAt = Date.now();   // đừng hỏi dồn khi kho đang lỗi — thử lại sau ROLES_TTL_MS
        console.error("access-roles: KHÔNG đọc được kho vai trò — giữ bản đang dùng:", e);
    }
}

/** Bảo đảm vai trò đang dùng không cũ quá ROLES_TTL_MS. Không có DATABASE_URL (phép thử) thì dùng file luật. */
export async function ensureRolesLoaded(): Promise<void> {
    if (!process.env.DATABASE_URL) return;
    const c = cache();
    if (Date.now() - c.loadedAt < ROLES_TTL_MS) return;
    c.loading ||= reload().finally(() => { cache().loading = null; });
    await c.loading;
}

/** Bản đang lưu (đọc thẳng kho) — cho trang Phân quyền. */
export async function readRolesDoc(): Promise<RolesDoc> {
    const doc = await readStoreFresh<RolesDoc>(STORE, EMPTY);
    apply(doc);
    return doc;
}

/** Ghi danh sách vai trò (đã qua normalizeRoles) — null = khôi phục mặc định. Có hiệu lực ngay. */
export async function saveRoles(roles: Record<string, RoleCfg> | null, by: string): Promise<RolesDoc> {
    const doc = await updateStore<RolesDoc>(STORE, EMPTY, () => ({ roles, updated_at: new Date().toISOString(), updated_by: by }));
    apply(doc);
    return doc;
}
