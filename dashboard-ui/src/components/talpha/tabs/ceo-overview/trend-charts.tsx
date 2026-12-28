"use client";

import { useMemo, type ReactNode } from "react";
import {
    Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { useTheme } from "@/components/ui/theme-provider";
import { buildTrend, type TrendDay, type TrendPoint } from "@/lib/talpha/trend-series";
import { cn, formatMoney, formatNumber, formatVNDCompact } from "../../utils";

/*
 * Cụm biểu đồ của tab Tổng quan (28/12/2026 — thay dải cột hai tầng cũ, Sỹ Anh báo khó nhìn).
 * Mỗi biểu đồ trả lời MỘT câu hỏi và chỉ có một trục đứng; số to ở đầu khối bằng đúng ô KPI phía trên.
 * Màu theo nghĩa dùng chung cả tab: xanh = doanh số / đơn, đỏ = tiền ads, cam = giá phải trả (%, đồng mỗi đơn).
 */

interface CompareRow { label: string; sales: number; ads: number }

interface Props {
    days: TrendDay[];
    today: string;
    totals: { sales: number; ads: number; adsTiktok: number; orders: number };
    /** Rỗng khi xem theo team — bảng nhân viên gộp mọi nước nên không hiện. */
    marketers: CompareRow[];
    markets: CompareRow[];
}

const COLORS = {
    light: { sales: "#00A354", ads: "#FF6161", tiktok: "#59544A", rate: "#DF620C" },
    dark: { sales: "#00A354", ads: "#FF6161", tiktok: "#BDBAB2", rate: "#FF7312" },
};
const INK = "hsl(var(--foreground))";
const MUTED = "hsl(var(--muted-foreground))";
const GRID = "hsl(var(--border))";
const CARD = "hsl(var(--card))";

const pctText = (v: number) => `${v.toFixed(1).replace(".", ",")}%`;
/** Mốc trục đứng: "50tr", "1,5tỷ" — bỏ ",0" cho gọn. */
const axisMoney = (v: number) => (v === 0 ? "0" : formatVNDCompact(v).replace(",0", ""));
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const WEEKDAYS = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

type NumberKey = "sales" | "ads" | "adsFacebook" | "adsTiktok" | "orders" | "adsPct" | "costPerOrder" | "salesAverage";
interface Series {
    key: NumberKey; name: string; color: string; kind: "bar" | "line";
}

function PointTooltip({ active, payload, rows }: {
    active?: boolean; payload?: { payload: TrendPoint }[]; rows: (p: TrendPoint) => { name: string; value: string; color?: string }[];
}) {
    const p = active ? payload?.[0]?.payload : undefined;
    if (!p) return null;
    const title = p.from === p.to ? `${WEEKDAYS[new Date(`${p.from}T00:00:00Z`).getUTCDay()]}, ${dmy(p.from)}` : `${dmy(p.from)} → ${dmy(p.to)}`;
    return (
        <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-lg">
            <p className="mb-1.5 text-muted-foreground">{title}{p.inProgress && " · chưa hết ngày"}</p>
            <ul className="space-y-1">
                {rows(p).map(r => (
                    <li key={r.name} className="flex items-center gap-2">
                        <span className="h-0.5 w-3 shrink-0 rounded" style={{ background: r.color ?? "transparent" }} />
                        <span className="text-muted-foreground">{r.name}</span>
                        <strong className="ml-auto pl-4 tabular-nums text-popover-foreground">{r.value}</strong>
                    </li>
                ))}
            </ul>
        </div>
    );
}

function ChartCard({ title, value, note, legend, average, children }: {
    title: string; value: string; note: ReactNode; legend?: Series[];
    /** Chữ chú giải của vạch đứt "cả kỳ". */
    average?: string;
    children: ReactNode;
}) {
    return (
        <section className="min-w-0 rounded-xl border border-border bg-card p-5 shadow-sm">
            <h3 className="section-header !mb-0">{title}</h3>
            <p className="mt-1 text-2xl font-bold text-foreground">{value}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{note}</p>
            {(legend || average) && (
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                    {legend?.map(s => (
                        <span key={s.key} className="flex items-center gap-1.5">
                            <span className={cn("inline-block w-3 rounded-sm", s.kind === "bar" ? "h-2" : "h-0.5")} style={{ background: s.color }} />
                            {s.name}
                        </span>
                    ))}
                    {average && (
                        <span className="flex items-center gap-1.5">
                            <span className="inline-block w-4 border-t-2 border-dashed border-muted-foreground" />
                            {average}
                        </span>
                    )}
                </div>
            )}
            <div className="mt-3">{children}</div>
        </section>
    );
}

function TimeChart({ points, series, height, axisFormat, labelFormat, rows, average, integer }: {
    points: TrendPoint[]; series: Series[]; height: number;
    axisFormat: (v: number) => string;
    /** Có thì ghi số ngay trên điểm cao nhất. */
    labelFormat?: (v: number) => string;
    rows: (p: TrendPoint) => { name: string; value: string; color?: string }[];
    /** Mức cả kỳ — vạch đứt; con số nằm ở chú giải, để ngoài hình cho khỏi đè lên đường. */
    average?: number;
    integer?: boolean;
}) {
    const main = series[0];
    const stacked = series.filter(s => s.kind === "bar").length > 1;
    // Ghi số cho đúng một điểm: cao nhất trong các ngày đã trọn.
    const total = (p: TrendPoint) => (stacked ? series.reduce((s, x) => s + (p[x.key] ?? 0), 0) : p[main.key] ?? -Infinity);
    const peak = points.reduce((best, p, i) => (!p.inProgress && total(p) > (best < 0 ? -Infinity : total(points[best])) ? i : best), -1);
    const labelOn = stacked ? series[series.length - 1].key : main.key;
    const peakLabel = labelFormat && (
        <LabelList
            dataKey={(p: Partial<TrendPoint>) => (peak >= 0 && p.from === points[peak].from ? labelFormat(total(points[peak])) : "")}
            position="top" offset={8} fontSize={11} fontWeight={600} fill={INK}
        />
    );
    return (
        <div style={{ height }}>
            <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={points} margin={{ top: 22, right: 12, left: 0, bottom: 0 }} barCategoryGap="22%">
                    <CartesianGrid vertical={false} stroke={GRID} />
                    <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: GRID }} tick={{ fontSize: 11, fill: MUTED }} minTickGap={14} interval="equidistantPreserveStart"
                        padding={main.kind === "line" ? { left: 20, right: 12 } : undefined} />
                    <YAxis width={48} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: MUTED }} tickFormatter={axisFormat} allowDecimals={!integer} />
                    <Tooltip
                        cursor={main.kind === "bar" ? { fill: "hsl(var(--muted))" } : { stroke: MUTED, strokeWidth: 1 }}
                        content={<PointTooltip rows={rows} />} isAnimationActive={false}
                    />
                    {series.map((s, i) => (s.kind === "bar" ? (
                        <Bar
                            key={s.key} dataKey={s.key} stackId={stacked ? "all" : undefined} fill={s.color} maxBarSize={24}
                            radius={i === series.length - 1 || !stacked ? [4, 4, 0, 0] : 0} isAnimationActive={false}
                        >
                            {points.map(p => (
                                <Cell key={p.from} fillOpacity={p.inProgress ? 0.4 : 1} fill={s.color} />
                            ))}
                            {s.key === labelOn && peakLabel}
                        </Bar>
                    ) : (
                        <Line
                            key={s.key} dataKey={s.key} type="linear" stroke={s.color} strokeWidth={2} isAnimationActive={false}
                            dot={s === main && points.length <= 31 ? { r: 3, fill: s.color, stroke: CARD, strokeWidth: 1 } : false}
                            activeDot={{ r: 5, stroke: CARD, strokeWidth: 2 }}
                        >
                            {s.key === labelOn && peakLabel}
                        </Line>
                    )))}
                    {average !== undefined && (
                        <ReferenceLine
                            y={average} stroke={MUTED} strokeWidth={1.5} strokeDasharray="6 4"
                        />
                    )}
                </ComposedChart>
            </ResponsiveContainer>
        </div>
    );
}

/** Mỗi dòng một người / một nước: cột doanh số, cột ads cùng thước, và % ads bên phải. */
function CompareBars({ title, rows: all, countLabel, sales, ads }: {
    title: string; rows: CompareRow[]; countLabel: string; sales: string; ads: string;
}) {
    const rows = all.filter(r => r.sales > 0 || r.ads > 0).sort((a, b) => b.sales - a.sales);
    if (rows.length < 2) return null;
    const max = Math.max(1, ...rows.flatMap(r => [r.sales, r.ads]));
    return (
        <ChartCard
            title={title}
            value={`${rows.filter(r => !r.label.startsWith("(")).length} ${countLabel}`}
            note="Xếp theo doanh số. Con số % bên phải là tiền ads trên doanh số, càng thấp càng tốt."
            legend={[
                { key: "sales", name: "Doanh số", color: sales, kind: "bar" },
                { key: "ads", name: "Tiền ads", color: ads, kind: "bar" },
            ]}
        >
            <ul className="space-y-2.5">
                {rows.map(r => (
                    <li key={r.label} className="grid grid-cols-[80px_1fr_52px] items-center gap-2 text-xs">
                        <span className="font-medium text-foreground">{r.label}</span>
                        <span className="min-w-0 space-y-0.5">
                            {([["Doanh số", r.sales, sales], ["Tiền ads", r.ads, ads]] as const).map(([name, value, color]) => (
                                <span key={name} className="flex items-center gap-1.5" title={`${r.label} · ${name} ${formatMoney(value)}`}>
                                    {/* Chừa 58px bên phải cho con số, để cột dài nhất không đẩy chữ ra ngoài. */}
                                    <span className="h-2.5 shrink-0 rounded-r" style={{ width: `calc((100% - 58px) * ${value / max})`, minWidth: value > 0 ? 2 : 0, background: color }} />
                                    <span className="text-[11px] leading-none tabular-nums text-muted-foreground">{formatVNDCompact(value)}</span>
                                </span>
                            ))}
                        </span>
                        <strong className="text-right tabular-nums text-foreground">{r.sales > 0 ? pctText((r.ads / r.sales) * 100) : "—"}</strong>
                    </li>
                ))}
            </ul>
        </ChartCard>
    );
}

export function TrendCharts({ days, today, totals, marketers, markets }: Props) {
    const { theme } = useTheme();
    const c = COLORS[theme];
    const { weekly, points } = useMemo(() => buildTrend(days, today), [days, today]);
    const unit = weekly ? "tuần" : "ngày";
    const enough = points.length >= 2;
    const perUnit = (n: number) => n / Math.max(1, points.length);

    const salesSeries: Series[] = [
        { key: "sales", name: `Doanh số mỗi ${unit}`, color: c.sales, kind: "bar" },
        ...(points.some(p => p.salesAverage !== null)
            ? [{ key: "salesAverage", name: "Trung bình 7 ngày gần nhất", color: INK, kind: "line" } as Series] : []),
    ];
    const adsSeries: Series[] = [
        { key: "adsFacebook", name: "Facebook", color: c.ads, kind: "bar" },
        ...(totals.adsTiktok > 0 ? [{ key: "adsTiktok", name: "TikTok", color: c.tiktok, kind: "bar" } as Series] : []),
    ];
    const adsPct = totals.sales > 0 ? (totals.ads / totals.sales) * 100 : null;
    const costPerOrder = totals.orders > 0 ? totals.ads / totals.orders : null;

    return (
        <div className="space-y-4">
            {!enough && (
                <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground shadow-sm">
                    Biểu đồ theo ngày cần từ 2 ngày trở lên — chọn khoảng ngày dài hơn để xem xu hướng.
                </p>
            )}

            {enough && (
                <ChartCard
                    title={`📈 Doanh số theo ${unit}`}
                    value={formatVNDCompact(totals.sales)}
                    note={<>Trung bình {formatVNDCompact(perUnit(totals.sales))}/{unit}. Cột nhạt = {unit} đang chạy, số còn tăng.</>}
                    legend={salesSeries.length > 1 ? salesSeries : undefined}
                >
                    <TimeChart
                        points={points} series={salesSeries} height={280} axisFormat={axisMoney} labelFormat={formatVNDCompact}
                        rows={p => [
                            { name: "Doanh số", value: formatMoney(p.sales), color: c.sales },
                            ...(p.salesAverage !== null ? [{ name: "TB 7 ngày", value: formatMoney(p.salesAverage), color: INK }] : []),
                            { name: "Số đơn", value: formatNumber(p.orders) },
                            { name: "Tiền ads", value: formatMoney(p.ads) },
                        ]}
                    />
                </ChartCard>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
                {enough && (
                    <>
                        <ChartCard
                            title={`💸 Tiền ads theo ${unit}`}
                            value={formatVNDCompact(totals.ads)}
                            note={<>Trung bình {formatVNDCompact(perUnit(totals.ads))}/{unit}.</>}
                            legend={adsSeries}
                        >
                            <TimeChart
                                points={points} series={adsSeries} height={220} axisFormat={axisMoney} labelFormat={formatVNDCompact}
                                rows={p => [
                                    { name: "Tổng ads", value: formatMoney(p.ads) },
                                    { name: "Facebook", value: formatMoney(p.adsFacebook), color: c.ads },
                                    { name: "TikTok", value: formatMoney(p.adsTiktok), color: c.tiktok },
                                ]}
                            />
                        </ChartCard>

                        <ChartCard
                            title={`📉 % Ads/DT theo ${unit}`}
                            value={adsPct === null ? "—" : pctText(adsPct)}
                            average={adsPct === null ? undefined : `Cả kỳ ${pctText(adsPct)}`}
                            note="Cứ 100đ doanh số thì mất bao nhiêu đồng ads. Đường đi lên là ads đang đắt dần."
                        >
                            <TimeChart
                                points={points} height={220} axisFormat={v => `${v}%`} labelFormat={pctText}
                                series={[{ key: "adsPct", name: "% Ads/DT", color: c.rate, kind: "line" }]}
                                average={adsPct ?? undefined}
                                rows={p => [
                                    { name: "% Ads/DT", value: p.adsPct === null ? "—" : pctText(p.adsPct), color: c.rate },
                                    { name: "Tiền ads", value: formatMoney(p.ads) },
                                    { name: "Doanh số", value: formatMoney(p.sales) },
                                ]}
                            />
                        </ChartCard>

                        <ChartCard
                            title={`🛒 Số đơn theo ${unit}`}
                            value={`${formatNumber(totals.orders)} đơn`}
                            note={<>Trung bình {formatNumber(Math.round(perUnit(totals.orders)))} đơn/{unit}.</>}
                        >
                            <TimeChart
                                points={points} height={220} axisFormat={formatNumber} labelFormat={formatNumber} integer
                                series={[{ key: "orders", name: "Số đơn", color: c.sales, kind: "bar" }]}
                                rows={p => [
                                    { name: "Số đơn", value: formatNumber(p.orders), color: c.sales },
                                    { name: "Doanh số mỗi đơn", value: p.orders > 0 ? formatMoney(p.sales / p.orders) : "—" },
                                ]}
                            />
                        </ChartCard>

                        <ChartCard
                            title={`🎯 CPO theo ${unit}`}
                            value={costPerOrder === null ? "—" : formatVNDCompact(costPerOrder)}
                            average={costPerOrder === null ? undefined : `Cả kỳ ${formatVNDCompact(costPerOrder)}`}
                            note="Tiền ads phải trả để có 1 đơn. Càng thấp càng tốt."
                        >
                            <TimeChart
                                points={points} height={220} axisFormat={axisMoney} labelFormat={formatVNDCompact}
                                series={[{ key: "costPerOrder", name: "CPO", color: c.rate, kind: "line" }]}
                                average={costPerOrder ?? undefined}
                                rows={p => [
                                    { name: "CPO", value: p.costPerOrder === null ? "—" : formatMoney(p.costPerOrder), color: c.rate },
                                    { name: "Tiền ads", value: formatMoney(p.ads) },
                                    { name: "Số đơn", value: formatNumber(p.orders) },
                                ]}
                            />
                        </ChartCard>
                    </>
                )}

                <CompareBars title="👥 Doanh số và tiền ads theo nhân viên" rows={marketers} countLabel="nhân viên" sales={c.sales} ads={c.ads} />
                <CompareBars title="🌍 Doanh số và tiền ads theo thị trường" rows={markets} countLabel="thị trường" sales={c.sales} ads={c.ads} />
            </div>
        </div>
    );
}
