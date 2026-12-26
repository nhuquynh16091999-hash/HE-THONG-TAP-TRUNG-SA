// ═══════════════════════════════════════════════════════════════════
// Danh bạ Nhân sự nhập ở /admin → Nhân sự (23/12/2026) — phần ĐỤNG KHO: ghi một người, luật mới nhất đã phủ danh bạ.
// Phần thuần (phủ, soát, dựng bảng) ở lib/talpha/staff-directory.ts; đọc danh bạ + vân tay + khởi động lại dùng chung
// với Thị trường ở lib/talpha/market-store.ts.
//
// Danh bạ là MỘT dòng của bảng app_documents (kho `staff_directory`, không cần migration — vai chỉ đọc vốn không thấy
// bảng này). RULES trong rules.ts đọc một lần lúc khởi động nên lưu xong dashboard tự khởi động lại, như Thị trường;
// vòng sync / vòng báo cáo là tiến trình mới mỗi lượt nên dùng ngay ở lượt kế tiếp; bot thấy vân tay đổi thì tự
// khởi động lại.
// ═══════════════════════════════════════════════════════════════════
import { updateStore } from "./store";
import { latestRules, readStaffDoc } from "./market-store";
import { STAFF_STORE, applyStaffDirectory, type StaffDoc, type StaffEntry, type RulesWithPeople } from "./staff-directory";

const EMPTY: StaffDoc = { people: {} };

/** Đặt (`entry`) hoặc bỏ (`null`) phần khai trên trang của một người. Trả danh bạ sau khi ghi. */
export async function saveStaffEntry(key: string, entry: StaffEntry | null, by: string): Promise<StaffDoc> {
    return updateStore<StaffDoc>(STAFF_STORE, EMPTY, (current) => {
        const people = { ...((current && typeof current === "object" && current.people) || {}) };
        if (entry === null) delete people[key];
        else people[key] = entry;
        return { people, updated_at: new Date().toISOString(), updated_by: by };
    });
}

/** Luật mới nhất ĐÃ phủ thị trường + danh bạ trong kho (có thể mới hơn RULES đang chạy), kèm bản chưa phủ danh bạ. */
export async function latestRulesWithStaff(): Promise<{ base: RulesWithPeople; rules: RulesWithPeople; doc: StaffDoc }> {
    const [base, doc] = await Promise.all([latestRules() as Promise<RulesWithPeople>, readStaffDoc()]);
    return { base, rules: applyStaffDirectory(base, doc), doc };
}
