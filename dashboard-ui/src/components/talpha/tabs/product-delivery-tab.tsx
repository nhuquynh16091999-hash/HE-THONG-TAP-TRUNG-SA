"use client";

import { useEffect, useState } from "react";
import { format } from "date-fns";
import TabSkeleton, { ErrorState } from "@/components/ui/tab-skeleton";
import type { ProductDeliveryRow } from "@/lib/talpha/product-delivery";
import { useUrlParam } from "../url-state";
import { useMarkets } from "../markets-context";
import { cn, formatMoney, formatNumber, formatVNDCompact } from "../utils";
import { ReportTable, DASH, type Column } from "../report";

/*
 * Giao hàng theo sản phẩm (Sỹ Anh yêu cầu 17/12/2026, thay tab Theo dõi vận đơn): mỗi sản phẩm của một nước giao được bao
 * nhiêu, hoàn bao nhiêu, tốn bao nhiêu tiền ads — để quyết định chạy tiếp hay dừng. Số từ /api/talpha/product-delivery;
 * cách tính ở lib/talpha/product-delivery.ts. Tra từng kiện thì sang Sổ đơn hàng, bấm ô chặng.
 */

/** Dưới ngần này đơn đã có kết quả thì một đơn hoàn cũng đổi tỷ lệ cả chục điểm — hiện mờ, không tô màu. */
const MIN_DONE = 10;
/** Lệch trung bình cả nước từ ngần này thì tô xanh / đỏ. */
const GAP = 0.1;

interface Data {
    from: string; to: string;
    market: { code: string; display: string };
    rows: ProductDeliveryRow[]; tong: ProductDeliveryRow;
    /** null = người xem không có quyền xem tiền ads. */
    ads: { chua_noi: { ten: string; spend: number }[] } | null;
}

const pct = (n: number | null) => (n === null ? DASH : `${(n * 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`);
const count = (n: number) => (n ? formatNumber(n) : DASH);
const money = (n: number | null) => (n ? formatMoney(n) : DASH);

/** Mẫu số của tỷ lệ thận trọng: đơn đã có kết quả + đơn hỏng. */
const tried = (r: ProductDeliveryRow) => r.co_ket_qua + r.hong;

function rateTone(r: ProductDeliveryRow, avg: number | null): string {
    if (r.ti_le_than_trong === null || tried(r) < MIN_DONE) return "text-muted-foreground";
    if (avg === null) return "text-foreground";
    if (r.ti_le_than_trong <= avg - GAP) return "text-rose-600 dark:text-rose-400";
    if (r.ti_le_than_trong >= avg + GAP) return "text-emerald-600 dark:text-emerald-400";
    return "text-foreground";
}

function buildColumns(data: Data): Column<ProductDeliveryRow>[] {
    const avg = data.tong.ti_le_than_trong;
    const columns: Column<ProductDeliveryRow>[] = [
        {
            key: "ten", label: "Sản phẩm", cellClassName: "font-medium text-foreground",
            render: (r) => <>{r.ten}{r.don === 0 && <span className="block text-[11px] font-normal text-rose-600 dark:text-rose-400">có ads, kỳ này chưa ra đơn</span>}</>,
        },
        { key: "don", label: "Đơn", align: "right", title: "Đơn đã chốt, trừ đơn huỷ và đơn Mới chưa xác nhận", render: (r) => count(r.don) },
        {
            key: "ti_le_giao", label: "Tỷ lệ giao", align: "right", title: "Giao thành công ÷ (giao thành công + hoàn)",
            render: (r) => (
                <>
                    {pct(r.ti_le_giao)}
                    <span className="block whitespace-nowrap text-[11px] font-normal text-muted-foreground">
                        {r.co_ket_qua ? `${r.giao}/${r.co_ket_qua} đơn` : r.don ? "chưa có kết quả" : ""}
                    </span>
                </>
            ),
        },
        {
            key: "ti_le_than_trong", label: "Thận trọng", align: "right",
            title: "Giao thành công ÷ (giao thành công + hoàn + hỏng / sự cố): coi đơn đang hỏng là sẽ hoàn. Đơn đang đi vẫn có thể hoàn thêm",
            render: (r) => (
                <>
                    <span className={cn("font-semibold", rateTone(r, avg))}>{pct(r.ti_le_than_trong)}</span>
                    <span className="block whitespace-nowrap text-[11px] font-normal text-muted-foreground">
                        {tried(r) ? `${r.giao}/${tried(r)} đơn${tried(r) < MIN_DONE ? " · còn ít" : ""}` : ""}
                    </span>
                </>
            ),
        },
        { key: "giao", label: "Giao được", align: "right", render: (r) => count(r.giao) },
        { key: "hoan", label: "Hoàn", align: "right", title: "Đã hoàn hoặc đang hoàn về kho", render: (r) => count(r.hoan) },
        { key: "hong", label: "Hỏng / sự cố", align: "right", title: "Giao chưa được, chờ giao lại, hoặc hãng báo sự cố — còn cứu được", render: (r) => count(r.hong) },
        { key: "dang_di", label: "Đang đi", align: "right", title: "Đang trung chuyển, đang giao, đợi khách lấy", render: (r) => count(r.dang_di) },
        { key: "chua_di", label: "Chưa đi", align: "right", title: "Đã lên đơn nhưng hãng chưa lấy hàng, hoặc chưa có vận đơn", render: (r) => count(r.chua_di) },
        { key: "doanh_so", label: "Tiền COD", align: "right", title: "Tiền COD của mọi đơn ở cột Đơn, quy VND", render: (r) => money(r.doanh_so) },
    ];
    // Nhóm ads đứng ngay sau tỷ lệ giao: hai số này đọc cạnh nhau mới quyết được, để cuối bảng là bị cắt khỏi màn.
    if (data.ads) columns.splice(4, 0,
        {
            key: "ti_le_ads", label: "% Ads", align: "right", cellClassName: "font-semibold",
            title: "Tiền ads ÷ doanh thu ước tính. Doanh thu ước tính = tiền đơn đã giao + tiền đơn đang đi / chưa đi × tỷ lệ thận trọng; đơn hỏng tính 0",
            render: (r) => (r.ads ? pct(r.ti_le_ads) : DASH),
        },
        { key: "ads", label: "Tiền ads", align: "right", render: (r) => money(r.ads) },
        { key: "ads_moi_don", label: "Ads / đơn", align: "right", render: (r) => money(r.ads_moi_don) },
    );
    return columns;
}

export default function ProductDeliveryTab({ dateRange }: { dateRange: { from: Date; to: Date } }) {
    const { loaded, markets } = useMarkets();
    const [marketParam, setMarketParam] = useUrlParam("market");
    const [result, setResult] = useState<{ url: string; data?: Data; error?: string } | null>(null);
    const [attempt, setAttempt] = useState(0);

    const list = markets.filter((m) => m.status === "active" && m.co_van_don !== false);
    const requested = (marketParam || "").toUpperCase();
    const market = list.some((m) => m.code === requested) ? requested : list[0]?.code;
    const url = market
        ? `/api/talpha/product-delivery?market=${market}&from=${format(dateRange.from, "yyyy-MM-dd")}&to=${format(dateRange.to, "yyyy-MM-dd")}`
        : null;

    useEffect(() => {
        if (!url) return;
        let cancelled = false;
        fetch(url)
            .then(async (r) => {
                const d = await r.json();
                if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
                if (!cancelled) setResult({ url, data: d });
            })
            .catch((e) => { if (!cancelled) setResult({ url, error: e instanceof Error ? e.message : "Lỗi không rõ" }); });
        return () => { cancelled = true; };
    }, [url, attempt]);

    if (!loaded) return <TabSkeleton cards={0} rows={10} showChart={false} />;
    if (!url) return <p className="text-sm text-muted-foreground">Chưa có nước nào khai hãng vận chuyển nên chưa có số giao hàng.</p>;

    // Đổi nước / đổi ngày: số của lượt trước không được nằm dưới tên nước mới.
    const current = result?.url === url ? result : null;
    const data = current?.data;

    return (
        <div className="space-y-4">
            {list.length > 1 && (
                <div className="flex w-fit max-w-full overflow-x-auto rounded-lg border border-border bg-muted/40 p-1">
                    {list.map((m) => (
                        <button key={m.code} onClick={() => setMarketParam(m.code)} aria-pressed={market === m.code}
                            className={cn("shrink-0 whitespace-nowrap rounded-md px-3.5 py-1 text-sm font-medium transition-colors",
                                market === m.code ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                            {m.display}
                        </button>
                    ))}
                </div>
            )}
            {current?.error ? (
                <ErrorState message={current.error} onRetry={() => { setResult(null); setAttempt((n) => n + 1); }} />
            ) : !data ? (
                <TabSkeleton cards={0} rows={10} showChart={false} />
            ) : (
                <DeliveryTable data={data} />
            )}
        </div>
    );
}

function DeliveryTable({ data }: { data: Data }) {
    const columns = buildColumns(data);
    const { tong: total, ads } = data;
    const unlinked = ads?.chua_noi ?? [];
    return (
        <>
            <ReportTable
                title={`Giao hàng theo sản phẩm · ${data.market.display}`}
                note={<>
                    Đơn giao được báo về sớm, đơn hoàn báo về muộn, nên Tỷ lệ giao của đơn mới thường đẹp hơn thật. Quyết định ads
                    thì nhìn cột Thận trọng (coi đơn đang hỏng là hoàn); % Ads cũng tính theo cột này. Đỏ / xanh là thấp / cao hơn
                    trung bình cả nước từ {GAP * 100} điểm; dưới {MIN_DONE} đơn thì để mờ, chưa nên dựa vào.
                </>}
                columns={columns}
                rows={data.rows}
                rowKey={(r) => r.sp}
                empty="Khoảng ngày này chưa có đơn nào"
                minWidth={ads ? 1040 : 900}
                footer={data.rows.length > 0 && (
                    <tr className="border-t-2 border-amber-500/30 bg-amber-500/5 font-bold">
                        {columns.map((c) => (
                            <td key={c.key} className={cn("px-3 py-2 tabular-nums", c.align === "right" ? "text-right" : "text-left")}>
                                {c.render?.(total, -1)}
                            </td>
                        ))}
                    </tr>
                )}
            />
            <ul className="space-y-1 text-xs leading-relaxed text-muted-foreground">
                {ads && <li>Tiền ads nối về sản phẩm bằng mã trong tên camp; camp không ghi mã thì chia theo các đơn camp đó mang về.</li>}
                {unlinked.length > 0 && (
                    <li>
                        {formatVNDCompact(unlinked.reduce((s, c) => s + c.spend, 0))} tiền ads chưa biết chạy món nào, chỉ cộng vào dòng tổng:{" "}
                        {unlinked.slice(0, 5).map((c) => `${c.ten} (${formatVNDCompact(c.spend)})`).join(" · ")}
                        {unlinked.length > 5 && ` · và ${unlinked.length - 5} camp nữa`}
                    </li>
                )}
                <li>Đơn ghép nhiều sản phẩm được đếm ở từng sản phẩm, còn dòng tổng đếm một lần, nên cộng các dòng có thể lớn hơn tổng.</li>
            </ul>
        </>
    );
}
