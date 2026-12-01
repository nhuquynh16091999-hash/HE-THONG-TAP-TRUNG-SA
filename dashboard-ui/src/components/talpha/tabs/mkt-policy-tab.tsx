import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// ═══════════════════════════════════════════════════════════════════
// Quy chế → Cơ chế MKT (Sỹ Anh yêu cầu 30/11/2026, mục 📜 Quy chế dưới Chấm công).
// Bản đọc trên dashboard của văn bản "Cơ chế nhân sự MKT ANTALO T12.2026.docx" — cơ chế Sỹ Anh chốt qua phiếu
// trắc nghiệm ngày 30/11/2026 (hoa hồng 0,8–1,5% làm tròn một chữ số, KPI 150tr DS giao TC, ads ≤ 40%; thưởng tối ưu
// ads < 25% / < 30%; thưởng vượt KPI ads < 35%). Đổi cơ chế thì sửa CẢ file Word lẫn trang này — hai bản phải giống nhau.
// Lương cứng (Sỹ Anh đổi 01/12/2026): chính thức 6.000.000đ → 7.000.000đ; thử việc giữ 85% lương chính thức nên
// 5.100.000đ → 5.950.000đ. Đổi lương chính thức thì tính lại lương thử việc theo 85%.
// Văn bản, không đọc kho số; ai đăng nhập cũng xem (PERSONAL_TABS).
// ═══════════════════════════════════════════════════════════════════

const CARD = "rounded-xl border border-border bg-card p-4 shadow-sm md:p-6";
const NOTE = "rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300";

function SectionTitle({ children }: { children: ReactNode }) {
    return <h2 className="text-base font-semibold text-foreground md:text-lg">{children}</h2>;
}

function SubTitle({ children }: { children: ReactNode }) {
    return <h3 className="text-sm font-semibold text-foreground md:text-base">{children}</h3>;
}

function Bullets({ items }: { items: ReactNode[] }) {
    return (
        <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-foreground marker:text-muted-foreground">
            {items.map((it, i) => <li key={i}>{it}</li>)}
        </ul>
    );
}

/** Bảng của văn bản: hàng đầu là tiêu đề, cột đầu in đậm. `red` = ô chữ đỏ (Không nhận). */
function PolicyTable({ head, rows, red = [] }: { head: string[]; rows: string[][]; red?: string[] }) {
    return (
        <div className="overflow-x-auto">
            <table className="w-full min-w-[28rem] border-collapse text-sm">
                <thead>
                    <tr>
                        {head.map((h) => (
                            <th key={h} className="border border-border bg-muted/50 px-3 py-2 text-center font-semibold text-foreground">{h}</th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((r) => (
                        <tr key={r[0]}>
                            {r.map((c, i) => (
                                <td
                                    key={i}
                                    className={cn(
                                        "border border-border px-3 py-2 text-center tabular-nums",
                                        i === 0 ? "font-semibold text-foreground" : "text-foreground",
                                        red.includes(c) && "text-rose-600 dark:text-rose-400",
                                    )}
                                >
                                    {c}
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function Clause({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div className="space-y-1.5">
            <p className="text-sm font-semibold text-foreground">{title}</p>
            <div className="text-sm leading-relaxed text-foreground">{children}</div>
        </div>
    );
}

const Term = ({ children }: { children: ReactNode }) => <strong className="font-semibold">{children}</strong>;

export default function MktPolicyTab() {
    return (
        <div className="mx-auto max-w-4xl space-y-4 md:space-y-6">
            <section className={cn(CARD, "space-y-1")}>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Quy chế · Bộ phận Marketing</p>
                <h1 className="text-xl font-bold text-foreground md:text-2xl">Cơ chế nhân sự Marketing ANTALO</h1>
                <p className="text-sm text-muted-foreground">Áp dụng từ ngày 01/12/2026 · bản tháng 12/2026</p>
            </section>

            {/* ── Phần I ── */}
            <section className={cn(CARD, "space-y-4")}>
                <SectionTitle>Phần I · Những quy định chung</SectionTitle>
                <Clause title="Điều 1. Phạm vi điều chỉnh">
                    Cơ chế này quy định nội dung, cách tính, mức lương, mức thưởng cho nhân viên marketing của ANTALO tại mọi thị trường
                    công ty đang bán (Đài Loan, Singapore, UAE, Nhật Bản, Việt Nam và các thị trường mở thêm).
                </Clause>
                <Clause title="Điều 2. Đối tượng áp dụng">Các nhân viên bộ phận MKT.</Clause>
                <Clause title="Điều 3. Cách xác định số liệu tính lương, thưởng">
                    <Bullets items={[
                        <><Term>Doanh số sau hoàn (DS giao TC):</Term> tổng tiền các đơn chốt trong tháng đã được hãng vận chuyển báo giao
                            thành công và đã thu tiền COD từ khách, quy ra VNĐ theo tỷ giá trên Dashboard. Đơn huỷ, đơn hoàn, đơn đang giao
                            không tính. Mọi mốc doanh số trong cơ chế này đều là DS giao TC.</>,
                        <><Term>% Ads:</Term> tổng chi tiêu quảng cáo của các chiến dịch mang tên nhân viên, kể cả chiến dịch TEST, chia cho
                            DS giao TC của nhân viên đó (cột “% Ads/DT giao” trên Dashboard).</>,
                        <><Term>Nguồn số liệu:</Term> Dashboard ANTALO và file TỔNG TEAM của tháng. Đơn phải gắn đúng tên MKT trên POS,
                            chiến dịch phải đặt tên đúng quy ước (NƯỚC/TÊN MKT/…); đơn và chi tiêu không gán được cho ai thì không tính
                            doanh số cho cá nhân.</>,
                        <><Term>Chốt số:</Term> số tháng nào chốt vào ngày 20 tháng kế tiếp. Đơn giao thành công sau ngày chốt được cộng vào
                            kỳ sau. Hoa hồng chỉ tính trên đơn đã giao thành công và đã thu tiền, nên không bị trừ lại về sau.</>,
                    ]} />
                </Clause>
                <Clause title="Điều 4. Hiệu lực">
                    Cơ chế áp dụng từ ngày 01/12/2026: lương, hoa hồng và thưởng tháng 12/2026 tính theo cơ chế này.
                </Clause>
            </section>

            {/* ── Phần II ── */}
            <section className={cn(CARD, "space-y-5")}>
                <SectionTitle>Phần II · Cơ chế lương, thưởng bộ phận MKT</SectionTitle>
                <Bullets items={[
                    "Tiền lương tháng = (Lương cứng / Công định mức) × số ngày làm việc thực tế + hoa hồng + thưởng.",
                    "Thời hạn trả lương: lương cứng trả ngày mùng 5 hàng tháng; % hoa hồng và thưởng của tháng trước trả ngày 25 hàng tháng, "
                    + "sau khi chốt số ngày 20 (đơn COD nước ngoài cần khoảng 3 tuần mới có kết quả giao).",
                ]} />
                <p className={NOTE}>Lưu ý: Cơ chế thay đổi theo tình hình kinh doanh thực tế của công ty.</p>

                <div className="space-y-2">
                    <SubTitle>Trả lương cho nhân viên dừng hợp tác</SubTitle>
                    <Bullets items={[
                        "Báo trước 1 tháng: thanh toán đủ lương.",
                        "Tự ý dừng hợp tác (không báo trước): được trả lương những ngày đã làm, không được nhận hoa hồng và thưởng chưa chốt.",
                    ]} />
                </div>

                <div className="space-y-2">
                    <SubTitle>Làm việc tại nhà và ngày phép</SubTitle>
                    <Bullets items={[
                        "Ngày làm việc tại nhà được trả 50% ngày công bình thường, không áp KPI doanh số trong ngày.",
                        "Nhân viên làm online tại nhà vẫn bắt buộc duy trì ngân sách chạy nhưng không yêu cầu phải lên chiến dịch mới.",
                        <><Term>Nhân viên chính thức có 1 ngày phép và 1 ngày làm online tại nhà mỗi tháng; ngày nào không dùng được cộng dồn
                            sang tháng sau.</Term> Yêu cầu báo quản lý trước 2 ngày (vẫn phải care ads và báo cáo như bình thường).</>,
                    ]} />
                </div>
            </section>

            <section className={cn(CARD, "space-y-3")}>
                <SectionTitle>1. Lương cơ bản Marketing</SectionTitle>
                <PolicyTable
                    head={["", "Thử việc", "Chính thức", "Điều kiện lên chính thức"]}
                    rows={[["Nhân viên", "5.950.000đ (có nhận % HH)", "7.000.000đ", "DS giao TC ≥ 150tr/tháng · Ads ≤ 40%"]]}
                />
                <Bullets items={[
                    "Thời gian thử việc 2 tháng, lương bằng 85% lương chính thức và vẫn nhận % hoa hồng như nhân viên chính thức. "
                    + "Tháng nào đạt KPI thì lên chính thức và nhận lương chính thức ngay từ tháng đó.",
                    "Nhân viên thử việc không đạt sau 2 tháng sẽ xem xét dừng hợp tác nếu không đạt KPI, ý thức kém.",
                ]} />
            </section>

            <section className={cn(CARD, "space-y-3")}>
                <SectionTitle>2. Hoa hồng Marketing</SectionTitle>
                <p className="text-sm text-foreground">Nhân viên MKT (thử việc và chính thức) nhận % hoa hồng trên doanh số sau hoàn (DS giao TC):</p>
                <PolicyTable
                    head={["Doanh số giao TC", "Ads ≤ 30%", "Ads ≤ 35%", "Ads ≤ 40%", "Ads > 40%"]}
                    rows={[
                        ["150 – 300tr", "1,2%", "1,0%", "0,8%", "Không nhận"],
                        ["Trên 300 – 600tr", "1,4%", "1,2%", "1,0%", "Không nhận"],
                        ["Trên 600tr", "1,5%", "1,3%", "1,1%", "Không nhận"],
                    ]}
                    red={["Không nhận"]}
                />
                <Bullets items={[
                    "Cách tính: tìm hàng theo DS giao TC cả tháng, tìm cột theo % Ads cả tháng, lấy % ở ô giao nhau nhân với toàn bộ DS giao TC.",
                    "Ví dụ: DS giao TC 250tr, ads 28% → 250tr × 1,2% = 3.000.000đ. DS giao TC 320tr, ads 33% → 320tr × 1,2% = 3.840.000đ.",
                    "Không có hoa hồng khi DS giao TC dưới 150tr hoặc % Ads trên 40%.",
                ]} />
                <p className={NOTE}>LƯU Ý: Nhân viên chính thức liên tiếp 2 tháng không đạt KPI (DS giao TC ≥ 150tr/tháng, ads ≤ 40%) sẽ dừng hợp tác.</p>
            </section>

            <section className={cn(CARD, "space-y-4")}>
                <SectionTitle>3. Thưởng Marketing</SectionTitle>
                <div className="space-y-2">
                    <SubTitle>Thưởng tối ưu % Ads cá nhân (sau hoàn)</SubTitle>
                    <PolicyTable
                        head={["Doanh số giao TC", "Ads < 25%", "Ads < 30%"]}
                        rows={[
                            ["200 – 300tr", "1.000.000đ", "500.000đ"],
                            ["Trên 300 – 600tr", "2.000.000đ", "1.000.000đ"],
                            ["Trên 600tr", "3.000.000đ", "2.000.000đ"],
                        ]}
                    />
                </div>
                <div className="space-y-2">
                    <SubTitle>Thưởng vượt KPI doanh số (sau hoàn)</SubTitle>
                    <PolicyTable
                        head={["Doanh số giao TC", "Thưởng"]}
                        rows={[
                            ["Trên 300tr (ads < 35%)", "1.000.000đ"],
                            ["Từ 600tr (ads < 35%)", "2.000.000đ"],
                        ]}
                    />
                </div>
            </section>
        </div>
    );
}
