// Các mục Quản trị, mỗi mục một đường dẫn /admin/<slug> (15/11/2026). File THƯỜNG (không "use client")
// để cả khung (admin-shell.tsx) lẫn route phía máy chủ (app/admin/[section]/page.tsx → tên thẻ trình
// duyệt) cùng đọc. Đổi slug là link cũ người ta đã gửi nhau hết mở được.
export const ADMIN_SECTIONS = [
    { id: "ad-accounts", slug: "ad-accounts", label: "TKQC" },
    { id: "users", slug: "users", label: "Quản lý User" },
    // Phân quyền (22/12/2026): bảng vai trò × mục — tích ô, lưu là có hiệu lực, không phải sửa code.
    { id: "permissions", slug: "permissions", label: "Phân quyền" },
    // Nhân sự (23/12/2026): ai chạy quảng cáo / làm sale, mã trên tên camp, tên tài khoản POS — máy gán số theo bảng này.
    { id: "staff", slug: "staff", label: "Nhân sự" },
    { id: "markets", slug: "markets", label: "Thị trường" },
    { id: "credentials", slug: "credentials", label: "Khoá kết nối" },
    // Chấm công (20/11/2026): nơi được chấm (IP mạng văn phòng, điểm văn phòng + bán kính) và giờ làm.
    { id: "attendance", slug: "attendance", label: "Chấm công" },
] as const;

export type AdminSectionId = (typeof ADMIN_SECTIONS)[number]["id"];

export function adminSectionTitle(slug: string): string {
    const m = ADMIN_SECTIONS.find((x) => x.slug === slug) ?? ADMIN_SECTIONS[0];
    return `${m.label} · Quản trị · ANTALO`;
}
