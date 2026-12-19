"use client";

import { useEffect, useState } from "react";
import { format } from "date-fns";
import TabSkeleton, { ErrorState } from "@/components/ui/tab-skeleton";
import type { DeliveryGroup, ProductDeliveryRow } from "@/lib/talpha/product-delivery";
import { useUrlParam } from "../url-state";
import { useMarkets } from "../markets-context";
import { cn, formatMoney, formatNumber, formatVNDCompact } from "../utils";
import { ReportTable, DASH, type Column } from "../report";

/*
 * Giao hàng theo sản phẩm (Sỹ Anh yêu cầu 17/12/2026, thay tab Theo dõi vận đơn): mỗi sản phẩm ĐANG CHẠY TRÊN CAMP của một
 * nước (19/12/2026: chạy A ship B, nên hàng ship chỉ ghi nhỏ dưới tên) giao được bao
 * nhiêu, hoàn bao nhiêu, tốn bao nhiêu tiền ads — để quyết định chạy tiếp hay dừng. Số từ /api/talpha/product-delivery;
 * cách tính ở lib/talpha/product-delivery.ts. Tra từng kiện thì sang Sổ đơn hàng, bấm ô chặng.
 */

/** Dưới ngần này đơn đã đi giao thì một đơn hoàn cũng đổi tỷ lệ cả chục điểm — hiện mờ, không tô màu. */
const MIN_DONE = 10;
/** Lệch trung bình cả nước từ ngần này thì tô xanh / đỏ. */
const GAP = 0.1;

interface Data {
    from: string; to: string;
    market: { code: string; display: string };
    /** "camp" = gom theo sản phẩm trên camp; "hang" = nước này đơn không mang dấu camp, gom theo hàng ship. */
    gom: "camp" | "hang";
    rows: ProductDeliveryRow[]; tong: ProductDeliveryRow;
    /** null = người xem không có quyền xem tiền ads. */
    ads: { chua_noi: { ten: string; spend: number }[] } | null;
}

const pct = (n: number | null) => (n === null ? DASH : `${(n * 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`);
const money = (n: number | null) => (n ? formatMoney(n) : DASH);

/** Năm nhóm chặng, theo thứ tự vẽ trên thanh: kết quả trước, hàng còn đi sau. Màu ghi mã thẳng: bảng màu của giao
 *  diện đổi xanh dương thành xanh lá, "Đang đi" sẽ lẫn với "Giao được". */
const GROUPS: { key: DeliveryGroup; label: string; short: string; bar: string; hint: string }[] = [
    { key: "giao", label: "Giao được", short: "giao", bar: "#16a34a", hint: "Khách đã nhận hàng" },
    { key: "hoan", label: "Hoàn", short: "hoàn", bar: "#ef4444", hint: "Đã hoàn hoặc đang hoàn về kho" },
    { key: "hong", label: "Giao hỏng", short: "hỏng", bar: "#f59e0b", hint: "Đi giao chưa được (khách từ chối, không nghe máy, hẹn lại) hoặc hãng báo sự cố" },
    { key: "dang_di", label: "Đang đi", short: "đang đi", bar: "#3b82f6", hint: "Đang trung chuyển, đang giao, đợi khách lấy" },
    { key: "chua_di", label: "Chưa đi", short: "chưa đi", bar: "#cbd5e1", hint: "Hãng chưa lấy hàng hoặc chưa có vận đơn" },
];

function rateTone(r: ProductDeliveryRow, avg: number | null): string {
    if (r.ti_le_giao === null || r.co_ket_qua < MIN_DONE) return "text-muted-foreground";
    if (avg === null) return "text-foreground";
    if (r.ti_le_giao <= avg - GAP) return "text-rose-600 dark:text-rose-400";
    if (r.ti_le_giao >= avg + GAP) return "text-emerald-600 dark:text-emerald-400";
    return "text-foreground";
}

/** Thanh chia đơn theo chặng + dòng số bên dưới — nhìn một lần biết món này giao được nhiều hay hoàn nhiều. */
function StageBar({ r }: { r: ProductDeliveryRow }) {
    if (!r.don) return <span className="text-xs text-rose-600 dark:text-rose-400">có ads, kỳ này chưa ra đơn</span>;
    const parts = GROUPS.filter((g) => r[g.key] > 0);
    return (
        <div className="min-w-[240px]">
            <div className="flex h-2.5 overflow-hidden rounded-full bg-muted">
                {parts.map((g) => (
                    <div key={g.key} style={{ width: `${(r[g.key] / r.don) * 100}%`, backgroundColor: g.bar }} title={`${g.label}: ${r[g.key]} đơn`} />
                ))}
            </div>
            <div className="mt-1 flex flex-wrap gap-x-2.5 text-[11px] leading-tight text-muted-foreground">
                {parts.map((g) => (
                    <span key={g.key} className="whitespace-nowrap">
                        <b className="font-semibold text-foreground">{formatNumber(r[g.key])}</b> {g.short}
                    </span>
                ))}
            </div>
        </div>
    );
}

const sub = (text: string) => <span className="block whitespace-nowrap text-[11px] font-normal text-muted-foreground">{text}</span>;

/** Món ship thật của các đơn một camp; rê chuột xem đủ. */
function shipLine(r: ProductDeliveryRow) {
    if (!r.ship.length) return null;
    const text = (list: ProductDeliveryRow["ship"]) => list.map((x) => `${x.ten} (${x.n})`).join(" · ");
    const more = r.ship.length - 2;
    return (
        <span title={text(r.ship)} className="block text-[11px] font-normal leading-tight text-muted-foreground">
            ship {text(r.ship.slice(0, 2))}{more > 0 && ` · +${more} món`}
        </span>
    );
}

function buildColumns(data: Data): Column<ProductDeliveryRow>[] {
    const avg = data.tong.ti_le_giao;
    const columns: Column<ProductDeliveryRow>[] = [
        { key: "ten", label: data.gom === "camp" ? "Sản phẩm trên camp" : "Hàng ship", cellClassName: "min-w-[150px] max-w-[190px] font-medium text-foreground", render: (r) => <>{r.ten}{r.sp !== "TONG" && shipLine(r)}</> },
        { key: "don", label: "Đơn", align: "right", title: "Đơn đã chốt, trừ đơn huỷ và đơn Mới chưa xác nhận", render: (r) => (r.don ? formatNumber(r.don) : DASH) },
        { key: "chang", label: "Đơn đang ở đâu", render: (r) => <StageBar r={r} /> },
        {
            key: "ti_le_giao", label: "Tỷ lệ giao", align: "right",
            title: "Giao được ÷ (giao được + hoàn + giao hỏng). Đơn đang đi và chưa đi không tính",
            render: (r) => (
                <>
                    <span className={cn("text-base font-bold", rateTone(r, avg))}>{pct(r.ti_le_giao)}</span>
                    {sub(r.co_ket_qua ? `${r.giao}/${r.co_ket_qua} đơn đã đi giao${r.co_ket_qua < MIN_DONE ? " · còn ít" : ""}` : r.don ? "chưa đơn nào đi giao" : "")}
                </>
            ),
        },
        { key: "doanh_so", label: "Doanh số", align: "right", title: "Tiền COD của mọi đơn ở cột Đơn, quy VND", render: (r) => money(r.doanh_so) },
    ];
    if (data.ads) columns.push(
        {
            key: "ads", label: "Tiền ads", align: "right",
            render: (r) => <>{money(r.ads)}{r.ads && r.ads_moi_don ? sub(`${formatMoney(r.ads_moi_don)} / đơn`) : null}{r.don_tiktok ? sub("chưa gồm TikTok") : null}</>,
        },
        {
            key: "ti_le_ads_doanh_so", label: "% Ads / doanh số", align: "right",
            title: "Tiền ads ÷ cột Doanh số — coi như đơn nào cũng giao được",
            render: (r) => (r.ads ? pct(r.ti_le_ads_doanh_so) : DASH),
        },
        {
            key: "ti_le_ads", label: "% Ads thực thu", align: "right",
            title: "Tiền ads ÷ tiền thu về ước tính. Tiền thu về ước tính = tiền đơn đã giao + tiền đơn đang đi / chưa đi × tỷ lệ giao; đơn hoàn, đơn hỏng tính 0",
            render: (r) => (
                <>
                    <span className="text-base font-bold">{r.ads ? pct(r.ti_le_ads) : DASH}</span>
                    {r.ads && r.doanh_thu_uoc ? sub(`thu về ~${formatVNDCompact(r.doanh_thu_uoc)}`) : null}
                </>
            ),
        },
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
                title={`Giao hàng theo ${data.gom === "camp" ? "sản phẩm trên camp" : "hàng ship"} · ${data.market.display}`}
                note={<>
                    <span className="mb-1.5 flex flex-wrap gap-x-4 gap-y-1">
                        {GROUPS.map((g) => (
                            <span key={g.key} className="inline-flex items-center gap-1.5 whitespace-nowrap" title={g.hint}>
                                <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: g.bar }} />{g.label}
                            </span>
                        ))}
                    </span>
                    Tỷ lệ giao = giao được ÷ đơn hãng đã đi giao (giao được + hoàn + giao hỏng). Đỏ / xanh là thấp / cao hơn cả nước
                    từ {GAP * 100} điểm; dưới {MIN_DONE} đơn thì để mờ, chưa nên dựa vào.
                    {ads && <> % Ads thực thu đã trừ phần tiền dự kiến không về, nên quyết định ads thì nhìn cột này.</>}
                </>}
                columns={columns}
                rows={data.rows}
                rowKey={(r) => r.sp}
                empty="Khoảng ngày này chưa có đơn nào"
                minWidth={ads ? 1000 : 720}
                footer={data.rows.length > 0 && (
                    <tr className="border-t-2 border-amber-500/30 bg-amber-500/5 font-bold">
                        {columns.map((c) => (
                            <td key={c.key} className={cn("px-3 py-2.5 tabular-nums", c.align === "right" ? "text-right" : "text-left")}>
                                {c.render?.(total, -1)}
                            </td>
                        ))}
                    </tr>
                )}
            />
            <ul className="space-y-1 text-xs leading-relaxed text-muted-foreground">
                {data.gom === "camp" ? (
                    <li>Mỗi đơn tính cho sản phẩm ghi trong tên camp đã mang đơn về; dòng nhỏ dưới tên là hàng thật đã ship.</li>
                ) : (
                    <li className="font-medium text-amber-700 dark:text-amber-400">
                        {data.market.display}: đơn trên POS không ghi đến từ camp nào, nên bảng này gom theo hàng ship, chưa phải sản phẩm trên camp.
                    </li>
                )}
                {ads && total.don_tiktok > 0 && (
                    <li>
                        {formatNumber(total.don_tiktok)} đơn đến từ TikTok nhưng dashboard chưa có tiền ads TikTok, nên tiền ads và % ads của các dòng đó thấp hơn thật.
                    </li>
                )}
                {unlinked.length > 0 && (
                    <li>
                        {formatVNDCompact(unlinked.reduce((s, c) => s + c.spend, 0))} tiền ads chưa biết chạy món nào, chỉ cộng vào dòng tổng:{" "}
                        {unlinked.slice(0, 5).map((c) => `${c.ten} (${formatVNDCompact(c.spend)})`).join(" · ")}
                        {unlinked.length > 5 && ` · và ${unlinked.length - 5} camp nữa`}
                    </li>
                )}
                {data.gom === "hang" && <li>Đơn ghép nhiều sản phẩm được đếm ở từng sản phẩm, còn dòng tổng đếm một lần, nên cộng các dòng có thể lớn hơn tổng.</li>}
            </ul>
        </>
    );
}
