// Tab của RIÊNG người dùng, không có số của nước nào — ai đăng nhập cũng thấy, kể cả người chưa được giao team / vai lạ.
// Từ 22/12/2026 danh sách sinh từ nav-config.ts (tab khai `access: "personal"`) — muốn thêm / bớt thì sửa ở đó.
// nav-config.ts không import gì nên trình duyệt (dashboard-shell.tsx) lẫn máy chủ (access-rules.ts) cùng đọc được.
import { NAV_GROUPS } from "./nav-config";

export const PERSONAL_TABS: readonly string[] =
    NAV_GROUPS.flatMap((g) => g.tabs).filter((t) => t.access === "personal").map((t) => t.id);
