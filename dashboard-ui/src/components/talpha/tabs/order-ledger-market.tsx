"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { format, subDays } from "date-fns";
import { RefreshCw } from "lucide-react";
import TabSkeleton, { ErrorState } from "@/components/ui/tab-skeleton";
import WaLink from "@/components/talpha/wa-link";
import { formatNumber, cn } from "../utils";
import { VND, d6, STRIPE, PIN_TINT, rowCls, statusCls, mkCls, countDeliveryStages, deliveryStage, type DeliveryStage, type Light } from "./ledger-shared";
import { CardList, FixTasksPanel, OrderCard, LedgerToolbar, MarketerFilter, StageBar, matchMarketer, useNarrowScreen, type FixTask } from "./order-ledger-shared-ui";
import { HandlingNoteCell, HandlingStatusCell, handlingStamp, useOrderHandling } from "./order-ledger/handling-cells";

/**
 * Sổ đơn hàng Singapore / UAE (Sỹ Anh yêu cầu 29/09/2026). Đọc /api/talpha/order-ledger/market —
 * cùng nguồn đơn với Giao hàng theo SP và Đối soát COD. Chưa có sao kê của bên giao hàng nên
 * sổ chưa có cột tiền về; vạch màu đầu mỗi dòng nói đơn nào phải làm gì. Đơn "Mới" trên POS hiện thêm với nhãn
 * "Chưa xác nhận" + ô chặng riêng (02/12/2026 — Sỹ Anh: "Có, hiện đơn Mới").
 */
type Row = {
    key: string; order_no: string; order_date: string | null; ship_date: string | null;
    tracking: string; carrier: string; status: string | null; status_vi: string; raw_status: string | null;
    last_event: string | null; last_event_time: string | null; fail_count: number | null;
    sku: string; quantity: number | null; customer: string; phone: string; wa: string | null; wa_kind?: string | null;
    city: string; address: string; note: string; marketer: string; cod_local: number; cod_vnd: number | null;
    light: Light; light_note: string;
};
type Data = {
    market: { code: string; display: string; currency: string; symbol: string; rate_vnd: number };
    /** `hang` = trạng thái giao hàng lấy của ai (WeShip, NAZA + 17TRACK…); `tra_duoc` = có nút tra hãng ngay. */
    nguon: { nhan: string; cap_nhat: string | null; loai: "tra" | "nap"; hang?: string; tra_duoc?: boolean };
    canh_bao: string | null;
    /** Không đọc được đơn Mới (chưa xác nhận) trên POS — sổ vẫn đủ đơn đã chốt (02/12/2026). */
    canh_bao_don_moi?: string | null;
    rows: Row[];
};

/** Tiêu đề hai cột nhập tay — chỗ đứng tuỳ nước có nút WhatsApp hay không (xem pinTh / plainTh trong component). */
const HANDLING_HEADS = ["Xử lý", "Ghi chú xử lý"];

const C = {
    id: "font-mono text-[10.5px] text-indigo-700 dark:text-indigo-300",
    dt: "font-mono text-[10.5px] tabular-nums text-teal-700 dark:text-teal-300",
    dt2: "font-mono text-[10.5px] tabular-nums text-teal-700/60 dark:text-teal-300/55",
    tel: "font-mono text-[10.5px] text-violet-600/85 dark:text-violet-300/80",
    faint: "text-muted-foreground/50",
};

/** Giờ ngắn "HH:MM dd/mm". Mốc chỉ có NGÀY (bảng đối tác ghi ngày, không ghi giờ — lưu
 *  thành 00:00Z) thì chỉ hiện ngày, kẻo đọc thành "07:00" như thể có giờ thật. */
const shortTime = (iso?: string | null) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const p = (n: number) => String(n).padStart(2, "0");
    if (/T00:00(:00(\.0+)?)?Z$/.test(iso)) return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
    return `${p(d.getHours())}:${p(d.getMinutes())} ${p(d.getDate())}/${p(d.getMonth() + 1)}`;
};

export default function MarketOrderLedger({ code, nutNuoc: marketSwitcher, dateRange }: { code: string; nutNuoc?: ReactNode; dateRange?: { from: Date; to: Date } }) {
    const [d, setD] = useState<Data | null>(null);
    const [err, setErr] = useState("");
    const [loading, setLoading] = useState(true);
    // Lọc theo chặng của hãng (30/11/2026) — kiểu lọc DUY NHẤT của sổ. Hàng ô đếm theo đèn (Tất cả · Phải xử ·
    // Đang chờ · Không đòi) + hai ô tỉ lệ giao / hoàn đã bỏ 01/12/2026: Sỹ Anh đọc không hiểu, bảo xoá.
    const [stage, setStage] = useState<DeliveryStage | null>(null);
    const [checking, setChecking] = useState(false);
    const [checkMsg, setCheckMsg] = useState("");
    const [q, setQ] = useState("");
    // Lọc theo marketer (26/12/2026, Tuân) — "" = tất cả. Ô đếm theo chặng cũng chỉ đếm đơn của người đang chọn.
    const [mkt, setMkt] = useState("");
    const narrow = useNarrowScreen();
    // Hai cột nhập tay "Xử lý" + "Ghi chú xử lý" (01/12/2026) — lưu riêng theo mã đơn, không nằm trong dữ liệu sổ.
    const handling = useOrderHandling(code);
    // Chỉ đơn LÊN ĐƠN trong khoảng đang chọn ở thanh trên (27/10/2026) — máy chủ lọc, nên ô đếm,
    // và CSV cùng một tập đơn.
    const from = dateRange?.from ? format(dateRange.from, "yyyy-MM-dd") : "";
    const to = dateRange?.to ? format(dateRange.to, "yyyy-MM-dd") : "";

    const load = useCallback(async () => {
        setLoading(true); setErr("");
        try {
            const res = await fetch(`/api/talpha/order-ledger/market?market=${code}${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}`);
            const j = await res.json();
            if (!res.ok) throw new Error(j.error || "Không dựng được sổ");
            setD(j);
        } catch (e) {
            setErr(e instanceof Error ? e.message : "Lỗi không rõ");
        } finally { setLoading(false); }
    }, [code, from, to]);
    useEffect(() => { load(); }, [load]);

    // Tra hãng NGAY (WeShip: miễn phí, không quota) rồi tải lại sổ — cùng route với việc nền
    // mỗi giờ, không viết lượt tra thứ hai.
    const recheck = async () => {
        setChecking(true); setCheckMsg("");
        try {
            const tu = from || format(subDays(new Date(), 60), "yyyy-MM-dd");
            const den = to || format(new Date(), "yyyy-MM-dd");
            const res = await fetch(`/api/talpha/tracking?from=${tu}&to=${den}&market=${code}`, { method: "POST" });
            const j = await res.json();
            if (!res.ok) throw new Error(j.error || "Tra hãng thất bại");
            setCheckMsg(`Vừa tra ${j.checked}/${j.targets} vận đơn chưa kết thúc · ${j.status_changed} đơn đổi trạng thái`
                + (j.failed ? ` · ${j.failed} mã tra lỗi` : ""));
            await load();
        } catch (e) {
            setCheckMsg(e instanceof Error ? e.message : "Tra hãng thất bại");
        } finally { setChecking(false); }
    };

    const rows = useMemo(() => d?.rows ?? [], [d]);
    const marketers = useMemo(() => rows.map((r) => r.marketer), [rows]);
    const mktRows = useMemo(() => (mkt ? rows.filter((r) => matchMarketer(r.marketer, mkt)) : rows), [rows, mkt]);
    const shown = useMemo(() => {
        const nd = q.trim().toLowerCase();
        return mktRows.filter((r) =>
            (stage === null || deliveryStage(r.status, r.status_vi, !!r.tracking) === stage) &&
            (!nd || [r.order_no, r.tracking, r.customer, r.phone, r.sku, r.marketer, r.city, handling.items[r.order_no]?.note]
                .some((v) => String(v || "").toLowerCase().includes(nd))));
    }, [mktRows, stage, q, handling.items]);

    // "Tải lại" / "Thử lại" đọc lại cả sổ lẫn hai cột nhập tay — người khác vừa ghi gì cũng thấy.
    const reloadAll = () => { load(); handling.reload(); };
    if (loading && !d) return <div className="space-y-4">{marketSwitcher}<TabSkeleton cards={0} rows={12} showChart={false} /></div>;
    if (err || !d) return <div className="space-y-4">{marketSwitcher}<ErrorState message={err || "Không dựng được sổ"} onRetry={reloadAll} /></div>;

    const m = d.market;
    const formatAmount = (n: number) => `${(Math.round(n * 100) / 100).toLocaleString("vi-VN")} ${m.symbol}`;
    const updatedAt = shortTime(d.nguon.cap_nhat);
    // Nút WhatsApp chỉ có ở nước bật whatsapp (UAE 29/09, Saudi 01/12, Nhật 19/12/2026). Có thì thêm một cột
    // GHIM ngay sau số thứ tự: xác nhận đơn là việc làm hằng ngày, không bắt cuộn ngang mới thấy nút.
    const hasWa = rows.some((r) => r.wa);
    const WA_W = 116;
    const orderColLeft = 34 + (hasWa ? WA_W : 0);
    // Hai cột "Xử lý" + "Ghi chú xử lý" đứng NGAY SAU nút WhatsApp (Sỹ Anh dời 01/12/2026: gọi khách xong đánh dấu + ghi
    // chú liền tay). Hai cột này KHÔNG ghim — ghim thêm ~320px thì màn 1180px còn chừng 400px cho phần cuộn; cuộn ngang thì
    // chúng trượt dưới cột WhatsApp, cột Mã đơn (ghim, left = orderColLeft) dừng sát cột WhatsApp như cũ. Nước không có nút
    // WhatsApp (Sing, Việt Nam) giữ hai cột ngay sau Mã đơn.
    const pinTh = (h: string, left: number, w?: number, right?: boolean) => (
        <th key={h} style={{ left, ...(w ? { width: w, minWidth: w } : {}) }}
            className={cn("sticky top-0 z-40 bg-muted px-1.5 py-[6px]", right ? "text-right" : "text-left")}>{h}</th>
    );
    const plainTh = (h: string) => (
        <th key={h} className={cn("sticky top-0 z-30 bg-muted/95 px-1.5 py-[6px] backdrop-blur",
            ["SL", "COD", "Quy VND"].includes(h) ? "text-right" : "text-left")}>{h}</th>
    );

    const exportCsv = () => {
        const head = ["Đèn", "Mã đơn", "Trạng thái", "Xử lý", "Ghi chú xử lý", "Ngày lên đơn", "Ngày gửi", "Hãng", "Vận đơn",
            "Sự kiện cuối", "Hàng", "SL", "Tên khách", "Điện thoại", "Khu vực", "Địa chỉ", "Marketer",
            `COD (${m.currency})`, "Quy VND", "Ghi chú đơn", "Việc cần làm", "Xử lý — sửa gần nhất"];
        const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        const body = shown.map((r) => {
            const h = handling.items[r.order_no];
            return [r.light, r.order_no, r.status_vi, h?.done ? "Đã xử lý" : "Chưa xử lý", h?.note ?? "", r.order_date, r.ship_date, r.carrier,
                r.tracking, r.last_event, r.sku, r.quantity, r.customer, r.phone, r.city, r.address, r.marketer,
                r.cod_local, r.cod_vnd ?? "", r.note, r.light_note, handlingStamp(h)].map(esc).join(",");
        });
        const blob = new Blob(["﻿" + [head.map(esc).join(","), ...body].join("\n")], { type: "text/csv;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = `so-don-hang_${m.code}${from ? `_${from}` : ""}${to ? `_${to}` : ""}.csv`; a.click();
        URL.revokeObjectURL(a.href);
    };

    // Lỗi đọc hàng (route trả canh_bao) vào cùng khung "việc cần sửa" như sổ Đài.
    const tasks: FixTask[] = d.canh_bao ? [{
        id: "loi-hang", level: "canh_bao", title: d.canh_bao,
        detail: "Bấm Tải lại; vẫn lỗi thì báo kỹ thuật — số đơn và tiền vẫn đúng, chỉ thiếu tên hàng.",
    }] : [];
    if (d.canh_bao_don_moi) tasks.push({
        id: "loi-don-moi", level: "canh_bao", title: d.canh_bao_don_moi,
        detail: "Bấm Tải lại; vẫn lỗi thì báo kỹ thuật — các đơn đã xác nhận trong sổ vẫn đủ và đúng.",
    });
    if (handling.loadError) tasks.push({
        id: "loi-xu-ly", level: "canh_bao", title: "Chưa đọc được hai cột Xử lý / Ghi chú xử lý",
        detail: `${handling.loadError}. Hai cột đang khoá để không ghi đè thứ người khác đã ghi — bấm Tải lại; vẫn lỗi thì báo kỹ thuật. Đơn và trạng thái giao hàng không ảnh hưởng.`,
    });
    const handlingLock = handling.loadError ? "Chưa đọc được cột xử lý — bấm Tải lại" : handling.ready ? "" : "Đang đọc…";

    return (
        <div className="space-y-3 md:space-y-4">
            <LedgerToolbar
                nutNuoc={marketSwitcher}
                nguon={`Đơn ${m.display}: ${d.nguon.nhan}${updatedAt ? ` · ${d.nguon.loai === "tra" ? "tra" : "nạp"} lúc ${updatedAt}` : ""}`}
                nguonGiaiThich={"Chưa có sao kê của bên giao hàng nên sổ chưa có cột tiền về; "
                    + "xem tiền còn ở đâu ở Kế toán → Tiền COD về."}
                q={q} setQ={setQ} placeholder="Tìm mã đơn, vận đơn, tên, SĐT, hàng…"
                onTaiLai={reloadAll} dangTai={loading} onCsv={exportCsv}
                boLoc={<MarketerFilter ten={marketers} chon={mkt} onChon={setMkt} />}
            />

            <StageBar
                hang={d.nguon.hang || d.nguon.nhan}
                capNhat={updatedAt ? `${d.nguon.loai === "tra" ? "tra" : "nạp"} lúc ${updatedAt}` : undefined}
                muc={countDeliveryStages(mktRows, (r) => ({ status: r.status, text: r.status_vi, hasTracking: !!r.tracking, money: r.cod_vnd }))}
                chon={stage} onChon={setStage}
                tien={m.rate_vnd > 0 ? VND : undefined}
                nut={d.nguon.tra_duoc ? (
                    <button onClick={recheck} disabled={checking} title={`Hỏi lại ${d.nguon.hang} trạng thái mọi vận đơn chưa kết thúc — mất chừng một phút`}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-0.5 text-[11.5px] font-medium text-foreground hover:bg-muted disabled:opacity-60">
                        <RefreshCw className={cn("h-3 w-3", checking && "animate-spin")} />
                        {checking ? "Đang tra…" : `Tra ${d.nguon.hang} ngay`}
                    </button>
                ) : undefined}
                thongBao={checkMsg || undefined}
            />

            <FixTasksPanel viec={tasks} hep={narrow} />

            {narrow ? (
                <CardList key={`${stage}|${q}|${mkt}`} ds={shown} tong={rows.length} khoa={(r) => r.key}
                    ve={(r) => <MarketOrderCard r={r} tien={formatAmount} xuLy={<>
                        <HandlingStatusCell orderNo={r.order_no} h={handling.items[r.order_no]} error={handling.errors[r.order_no]} lock={handlingLock} onSave={handling.save} />
                        <HandlingNoteCell orderNo={r.order_no} h={handling.items[r.order_no]} error={handling.errors[r.order_no]} lock={handlingLock} onSave={handling.save}
                            className="w-full basis-full border-border py-1 text-[12.5px]" />
                    </>} />} />
            ) : (<>
            <div className="overflow-auto rounded-xl border border-border bg-card shadow-sm" style={{ maxHeight: "min(70vh, 760px)" }}>
                <table className="border-separate border-spacing-0 whitespace-nowrap text-[11.5px]">
                    <thead>
                        <tr className="text-[9.5px] font-bold uppercase tracking-wide text-muted-foreground">
                            {pinTh("#", 0, 34, true)}
                            {hasWa && pinTh("Nhắn khách", 34, WA_W)}
                            {hasWa && HANDLING_HEADS.map(plainTh)}
                            {pinTh("Mã đơn · trạng thái", orderColLeft)}
                            {!hasWa && HANDLING_HEADS.map(plainTh)}
                            {["Lên đơn", "Gửi hàng", "Hãng", "Vận đơn", "Sự kiện cuối", "Hàng", "SL",
                                "Tên khách", "Điện thoại", "Khu vực · địa chỉ", "MKT", "COD", "Quy VND", "Ghi chú đơn"].map(plainTh)}
                        </tr>
                    </thead>
                    <tbody>
                        {shown.map((r, i) => {
                            const handlingCells = (<>
                                <td className={cn("border-b border-border px-1.5 py-[3px]", hasWa && "border-l")}>
                                    <HandlingStatusCell orderNo={r.order_no} h={handling.items[r.order_no]} error={handling.errors[r.order_no]} lock={handlingLock} onSave={handling.save} />
                                </td>
                                <td className="border-b border-border px-1 py-[2px]">
                                    <HandlingNoteCell orderNo={r.order_no} h={handling.items[r.order_no]} error={handling.errors[r.order_no]} lock={handlingLock} onSave={handling.save} className="w-[210px]" />
                                </td>
                            </>);
                            return (
                            <tr key={r.key} className={rowCls(r.light)}>
                                <td className={cn("sticky left-0 z-20 w-[34px] min-w-[34px] border-b border-border bg-card px-1.5 py-[3px] text-right tabular-nums text-muted-foreground/60", PIN_TINT[r.light])}>{i + 1}</td>
                                {hasWa && (
                                    <td style={{ left: 34, width: WA_W, minWidth: WA_W }} className={cn("sticky z-20 border-b border-border bg-card px-1.5 py-1", PIN_TINT[r.light])}>
                                        {r.wa ? <WaLink href={r.wa} kind={r.wa_kind} /> : <span className={cn("text-[10.5px]", C.faint)} title="Số điện thoại không đúng dạng — sửa trên POS">số sai</span>}
                                    </td>
                                )}
                                {hasWa && handlingCells}
                                <td style={{ left: orderColLeft }} className={cn("sticky z-20 border-b border-r border-border bg-card px-1.5 py-[3px]", PIN_TINT[r.light])}>
                                    <span className="flex items-center">
                                        <i title={r.light_note} className={cn("mr-1.5 inline-block h-[14px] w-[3px] flex-none rounded-sm", STRIPE[r.light])} />
                                        <b>{r.order_no || "·"}</b>
                                        <span title={r.raw_status || undefined} className={cn("ml-1.5 rounded-[3px] px-1.5 text-[9.5px] font-semibold", statusCls(r.status_vi))}>
                                            {r.status_vi}{r.fail_count && r.fail_count > 1 ? ` · lần ${r.fail_count}` : ""}
                                        </span>
                                    </span>
                                </td>
                                {!hasWa && handlingCells}
                                <td className={cn("border-b border-l border-border px-1.5 py-[3px]", C.dt)}>{d6(r.order_date)}</td>
                                <td className={cn("border-b border-border px-1.5 py-[3px]", C.dt2)}>{d6(r.ship_date)}</td>
                                <td className="border-b border-l border-border px-1.5 py-[3px] text-[10.5px]">{r.carrier || "·"}</td>
                                <td className={cn("border-b border-border px-1.5 py-[3px]", C.id)}>{r.tracking || <span className={C.faint}>chưa có</span>}</td>
                                <td className="border-b border-border px-1.5 py-[3px] text-[10.5px] text-muted-foreground">
                                    <span className="inline-block max-w-[240px] truncate align-middle" title={r.last_event || undefined}>{r.last_event || "·"}</span>
                                    {r.last_event && r.last_event_time && <span className={cn("ml-1.5", C.dt2)}>{shortTime(r.last_event_time)}</span>}
                                </td>
                                <td className="border-b border-l border-border px-1.5 py-[3px]">
                                    <span className="inline-block max-w-[220px] truncate align-middle" title={r.sku}>{r.sku || "·"}</span>
                                </td>
                                <td className="border-b border-border px-1.5 py-[3px] text-right tabular-nums">{r.quantity ?? "·"}</td>
                                <td className="border-b border-l border-border px-1.5 py-[3px]">
                                    <span className="inline-block max-w-[160px] truncate align-middle" title={r.customer}>{r.customer || "·"}</span>
                                </td>
                                <td className={cn("border-b border-border px-1.5 py-[3px]", C.tel)}>
                                    {r.phone || "·"}
                                </td>
                                <td className="border-b border-border px-1.5 py-[3px] text-[10.5px]">
                                    <span className="inline-block max-w-[280px] truncate align-middle" title={[r.city, r.address].filter(Boolean).join(" — ")}>
                                        {r.city || "·"}{r.address ? <span className="text-muted-foreground"> · {r.address}</span> : null}
                                    </span>
                                </td>
                                <td className="border-b border-border px-1.5 py-[3px]">{r.marketer
                                    ? <span className={cn("rounded-full px-1.5 py-px text-[10px] font-semibold", mkCls(r.marketer))}>{r.marketer}</span>
                                    : <span className={C.faint}>·</span>}</td>
                                <td className="border-b border-l border-border px-1.5 py-[3px] text-right font-bold tabular-nums">{formatAmount(r.cod_local)}</td>
                                <td className="border-b border-border px-1.5 py-[3px] text-right tabular-nums text-muted-foreground">{r.cod_vnd === null ? "·" : VND(r.cod_vnd)}</td>
                                <td className="border-b border-l border-border px-1.5 py-[3px] text-[10.5px] text-muted-foreground">
                                    <span className="inline-block max-w-[260px] truncate align-middle" title={r.note}>{r.note || "·"}</span>
                                </td>
                            </tr>
                            );
                        })}
                        {!shown.length && (
                            <tr><td colSpan={hasWa ? 19 : 18} className="px-3 py-12 text-center text-muted-foreground">Không có đơn nào trong nhóm này.</td></tr>
                        )}
                    </tbody>
                </table>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl border border-border bg-muted/30 px-4 py-2.5 text-[11.5px] text-muted-foreground">
                <span className="font-semibold text-foreground">Vạch màu:</span>
                <span><i className="mr-1.5 inline-block h-3 w-[3px] rounded-sm bg-rose-500 align-[-2px]" />phải xử — giao hỏng, đứng im, chưa gửi hàng</span>
                <span><i className="mr-1.5 inline-block h-3 w-[3px] rounded-sm bg-amber-400 align-[-2px]" />đang chờ — đang đi, hoặc đã giao chờ tiền về</span>
                <span><i className="mr-1.5 inline-block h-3 w-[3px] rounded-sm bg-slate-300 align-[-2px] dark:bg-slate-600" />không đòi — hoàn, huỷ</span>
                {rows.some((r) => r.status === "Draft") && (
                    <span><b className="text-orange-700 dark:text-orange-300">Chưa xác nhận</b> = đơn còn trạng thái &quot;Mới&quot; trên POS — xác nhận (hoặc huỷ) trên POS, lần nạp sau sổ tự đổi</span>
                )}
                <span><b className="text-foreground">Xử lý</b> = bấm để đánh dấu sale · vận đơn đã xử lý đơn (bấm lần nữa là bỏ); <b className="text-foreground">Ghi chú xử lý</b> gõ xong bấm Enter là lưu</span>
                {hasWa && <span><b className="text-emerald-700 dark:text-emerald-300">WhatsApp</b> = mở chat với khách kèm tin xác nhận đơn soạn sẵn (hàng, tiền, địa chỉ) — sửa được trước khi gửi</span>}
                <span className="ml-auto font-mono">{formatNumber(shown.length)} / {formatNumber(rows.length)} đơn — không phân trang</span>
            </div>
            </>)}
        </div>
    );
}

/** Thẻ một đơn Singapore / UAE cho điện thoại. Nút WhatsApp (UAE) luôn hiện — xác nhận đơn là
 *  việc hằng ngày, không bắt mở thẻ mới thấy. Hai ô "Xử lý" + ghi chú (`xuLy`) cũng luôn hiện, cùng hàng với nút. */
function MarketOrderCard({ r, tien: formatAmount, xuLy: handlingControls }: { r: Row; tien: (n: number) => string; xuLy: ReactNode }) {
    return (
        <OrderCard
            light={r.light} ma={r.order_no}
            trangThai={`${r.status_vi}${r.fail_count && r.fail_count > 1 ? ` · lần ${r.fail_count}` : ""}`}
            trangThaiCls={statusCls(r.status_vi)}
            tien={formatAmount(r.cod_local)}
            dong={<>{r.customer || "(chưa có tên)"}{r.city ? ` · ${r.city}` : ""} · lên đơn {d6(r.order_date)}</>}
            ghiChu={r.light_note}
            nhan={r.marketer ? <span className={cn("rounded-full px-1.5 py-px text-[10.5px] font-semibold", mkCls(r.marketer))}>{r.marketer}</span> : undefined}
            nut={<div className="flex flex-wrap items-center gap-2">{r.wa && <WaLink href={r.wa} kind={r.wa_kind} />}{handlingControls}</div>}
            chiTiet={[
                ["Sự kiện cuối", r.last_event ? `${r.last_event}${r.last_event_time ? ` · ${shortTime(r.last_event_time)}` : ""}` : null],
                ["Điện thoại", r.phone ? <a href={`tel:${r.phone}`} className="font-mono text-violet-600 dark:text-violet-300">{r.phone}</a> : null],
                ["Vận đơn", r.tracking ? <span className="font-mono">{r.tracking}</span> : "chưa có"],
                ["Hãng", r.carrier], ["Gửi hàng", d6(r.ship_date)],
                ["Hàng", r.sku ? `${r.sku}${r.quantity ? ` × ${r.quantity}` : ""}` : null],
                ["Địa chỉ", [r.city, r.address].filter(Boolean).join(" — ") || null],
                ["Quy VND", r.cod_vnd === null ? null : VND(r.cod_vnd)],
                ["Ghi chú đơn", r.note],
            ]}
        />
    );
}
