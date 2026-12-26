"use client";

import { ReactNode, useEffect, useState } from "react";
import { format } from "date-fns";
import TabSkeleton, { ErrorState } from "@/components/ui/tab-skeleton";
import { TRUNG_NGAY, type Bucket, type MetaDemographics, type Portrait } from "@/lib/talpha/customer-portrait";
import { useUrlParam } from "../url-state";
import { useMarkets } from "../markets-context";
import { cn, formatMoney, formatNumber, formatVNDCompact } from "../utils";
import { KpiRow, KpiTile } from "../report";

/*
 * Chân dung khách (Sỹ Anh yêu cầu 21/12/2026: "đưa cái này vào dashboard, phần khách hàng, áp dụng cho tất cả các thị
 * trường" — sau bản phân tích tay khách Singapore). Mỗi nước: ai mua (giới tính, nhóm khách đoán theo tên), bao nhiêu
 * tuổi (Meta), ở đâu, mua gì, giờ nào, ai dễ hoàn, khách quay lại. Số từ /api/talpha/customer-portrait; cách đoán ở
 * lib/talpha/customer-portrait.ts.
 */

type Market = { code: string; key: string; display: string; symbol: string; currency: string };
type Data = Portrait & { from: string; to: string; market: Market; tu_ngay_tinh: string | null; noi_so_van_don: boolean };
type Meta = MetaDemographics & { market: Market; tien_ads: boolean; tk_doc: number; loi: string[] };

/** Dưới ngần này đơn đã đi giao thì tỷ lệ giao còn nhảy mạnh — hiện mờ. */
const MIN_DONE = 10;
const C1 = "#16a34a", C2 = "#f97316";   // hex: bảng màu giao diện đổi xanh dương thành xanh lá

const pct = (n: number | null | undefined, d = 0) => (n === null || n === undefined || !Number.isFinite(n) ? "—" : `${(n * 100).toLocaleString("vi-VN", { maximumFractionDigits: d })}%`);
const share = (a: number, b: number) => (b ? a / b : null);

function useJson<T>(url: string | null) {
    const [res, setRes] = useState<{ url: string; data?: T; error?: string } | null>(null);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (!url) return;
        let cancelled = false;
        fetch(url)
            .then(async (r) => {
                const d = await r.json();
                if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
                if (!cancelled) setRes({ url, data: d });
            })
            .catch((e) => { if (!cancelled) setRes({ url, error: e instanceof Error ? e.message : "Lỗi không rõ" }); });
        return () => { cancelled = true; };
    }, [url, attempt]);
    const cur = res?.url === url ? res : null;
    return { data: cur?.data, error: cur?.error, retry: () => { setRes(null); setAttempt((n) => n + 1); } };
}

export default function CustomerPortraitTab({ dateRange }: { dateRange: { from: Date; to: Date } }) {
    const { loaded, markets } = useMarkets();
    const [marketParam, setMarketParam] = useUrlParam("market");
    const list = markets.filter((m) => m.status === "active");
    const requested = (marketParam || "").toUpperCase();
    const market = list.some((m) => m.code === requested) ? requested : list[0]?.code;
    const qs = market ? `market=${market}&from=${format(dateRange.from, "yyyy-MM-dd")}&to=${format(dateRange.to, "yyyy-MM-dd")}` : null;
    const main = useJson<Data>(qs && `/api/talpha/customer-portrait?${qs}`);
    const meta = useJson<Meta>(qs && `/api/talpha/customer-portrait?${qs}&part=meta`);

    if (!loaded) return <TabSkeleton cards={6} rows={8} showChart={false} />;
    if (!market) return <p className="text-sm text-muted-foreground">Chưa có nước nào đang bán.</p>;

    return (
        <div className="space-y-5">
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
            {main.error ? <ErrorState message={main.error} onRetry={main.retry} />
                : !main.data ? <TabSkeleton cards={6} rows={8} showChart={false} />
                    : <PortraitView d={main.data} meta={meta.data} metaError={meta.error} />}
        </div>
    );
}

// ── Khối trình bày ──────────────────────────────────────────────────

function Card({ title, note, children, className }: { title: string; note?: ReactNode; children: ReactNode; className?: string }) {
    return (
        <section className={cn("rounded-xl border border-border bg-card p-4", className)}>
            <h3 className="text-sm font-semibold text-foreground">{title}</h3>
            {note && <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{note}</p>}
            <div className="mt-3">{children}</div>
        </section>
    );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div className="space-y-3">
            <h2 className="text-base font-bold text-foreground">{title}</h2>
            <div className="grid gap-3 lg:grid-cols-2">{children}</div>
        </div>
    );
}

/** Một dòng thanh ngang: nhãn · thanh · chữ bên phải. `b` = thanh thứ hai (so sánh hai cột); `stack` = nối `b` vào sau `a` thành một thanh. */
function Bars({ rows, empty = "Chưa có số", stack = false }: {
    rows: { key: string; label: string; a: number; b?: number; right: ReactNode; dim?: boolean }[];
    empty?: string;
    stack?: boolean;
}) {
    if (!rows.length) return <p className="text-xs text-muted-foreground">{empty}</p>;
    const max = Math.max(1e-9, ...rows.flatMap((r) => (stack ? [r.a + (r.b ?? 0)] : [r.a, r.b ?? 0])));
    const two = rows.some((r) => r.b !== undefined);
    return (
        // Mọi dòng chung một lưới (subgrid): cột chữ bên phải rộng bằng nhau thì độ dài thanh mới so được giữa các dòng.
        <div className="grid grid-cols-[minmax(90px,38%)_1fr_auto] gap-x-2 gap-y-1.5">
            {rows.map((r) => (
                <div key={r.key} className={cn("col-span-3 grid grid-cols-subgrid items-center text-xs", r.dim && "opacity-60")}>
                    <span className="truncate text-foreground" title={r.label}>{r.label}</span>
                    {stack ? <span className="flex h-2 overflow-hidden rounded-sm">
                        <span style={{ width: `${(r.a / max) * 100}%`, backgroundColor: C1 }} />
                        <span style={{ width: `${((r.b ?? 0) / max) * 100}%`, backgroundColor: C2 }} />
                    </span> : <span className="flex flex-col gap-0.5">
                        <span className="h-2 rounded-sm" style={{ width: `${Math.max(1.5, (r.a / max) * 100)}%`, backgroundColor: C1, opacity: r.a ? 1 : 0.25 }} />
                        {two && <span className="h-2 rounded-sm" style={{ width: `${Math.max(1.5, ((r.b ?? 0) / max) * 100)}%`, backgroundColor: C2, opacity: r.b ? 1 : 0.25 }} />}
                    </span>}
                    <span className="whitespace-nowrap text-right tabular-nums text-muted-foreground">{r.right}</span>
                </div>
            ))}
        </div>
    );
}

function Legend({ a, b }: { a: string; b: string }) {
    return (
        <div className="mb-2 flex flex-wrap gap-4 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm" style={{ backgroundColor: C1 }} />{a}</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm" style={{ backgroundColor: C2 }} />{b}</span>
        </div>
    );
}

const rateText = (r: Bucket) => (r.co_ket_qua ? `${pct(r.ti_le_giao)} giao` : "chưa có kết quả");
/** Thanh = số đơn; chữ = đơn · % · tỷ lệ giao. */
function bucketRows(rows: Bucket[], total: number) {
    return rows.map((r) => ({
        key: r.key, label: r.label, a: r.don, dim: r.key === "?",
        right: <><b className="text-foreground">{formatNumber(r.don)}</b> · {pct(share(r.don, total))} · <span className={cn(r.co_ket_qua < MIN_DONE && "opacity-60")}>{rateText(r)}</span></>,
    }));
}
/** Thanh = tỷ lệ giao (chỉ nhóm đủ đơn đã có kết quả). */
function rateRows(rows: Bucket[]) {
    return rows.filter((r) => r.co_ket_qua > 0).map((r) => ({
        key: r.key, label: r.label, a: r.ti_le_giao || 0, dim: r.co_ket_qua < MIN_DONE || r.key === "?",
        right: <><b className="text-foreground">{pct(r.ti_le_giao)}</b> · {r.giao}/{r.co_ket_qua} kiện</>,
    }));
}

const POS_TIME_NOTE = "Đơn inbox tính lúc sale tạo đơn trên POS, không phải lúc khách nhắn.";
const sumChannels = (r: { inbox: number; ldp: number }) => r.inbox + r.ldp;
/** Mọi đơn POS: thanh chồng inbox + landing page, chữ = tổng · %. */
function ChannelBars({ rows }: { rows: { key: string; label: string; inbox: number; ldp: number }[] }) {
    const total = rows.reduce((s, r) => s + sumChannels(r), 0);
    return (
        <>
            <Legend a="Inbox" b="Landing page" />
            <Bars stack rows={rows.map((r) => ({
                key: r.key, label: r.label, a: r.inbox, b: r.ldp,
                right: <span title={`${r.inbox} inbox, ${r.ldp} landing page`}><b className="text-foreground">{formatNumber(sumChannels(r))}</b> · {pct(share(sumChannels(r), total))}</span>,
            }))} />
        </>
    );
}

// ── Trang ───────────────────────────────────────────────────────────

function PortraitView({ d, meta, metaError }: { d: Data; meta?: Meta; metaError?: string }) {
    const t = d.tong, sym = d.market.symbol;
    if (!t.don) return <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">{d.market.display}: khoảng ngày này chưa có đơn nào.</p>;
    const known = t.nu + t.nam;
    const topGroup = d.nhom.find((r) => r.key !== "?");
    const avg = t.cod_local / t.don;
    const ldpShare = share(t.don_ldp, t.don);

    return (
        <div className="space-y-6">
            <KpiRow>
                <KpiTile emoji="🧾" label="Đơn thật" value={formatNumber(t.don)} sub={`${formatNumber(t.khach)} khách · bỏ đơn huỷ, nháp`} />
                <KpiTile emoji="👩" label="Khách nữ" value={pct(share(t.nu, known))} sub={`trên ${formatNumber(known)} đơn đoán được giới tính`}
                    tooltip="Đoán theo họ tên trên đơn. Tên không đoán chắc được thì để Chưa rõ, không tính vào tỷ lệ này." />
                <KpiTile emoji="🌏" label={topGroup ? topGroup.label : "Nhóm khách"} value={topGroup ? pct(share(topGroup.don, t.don)) : "—"} sub="nhóm khách đông nhất, đoán theo tên" />
                <KpiTile emoji="📦" label="Tỷ lệ giao" value={pct(t.ti_le_giao)} sub={`${formatNumber(t.giao)}/${formatNumber(t.co_ket_qua)} kiện đã có kết quả`}
                    tooltip="Giao được ÷ (giao được + hoàn + giao hỏng). Đơn đang đi, chưa đi không tính." />
                <KpiTile emoji="💵" label="Giá trị đơn TB" value={`${sym}${formatMoney(avg)}`} sub={`≈ ${formatVNDCompact(t.vnd / t.don)} · COD`} />
                <KpiTile emoji="🔁" label="Khách mua lại" value={formatNumber(d.mua_lai.khach_lap)} sub={`${pct(share(d.mua_lai.khach_lap, d.mua_lai.khach))} số khách từ trước tới nay`} />
            </KpiRow>

            <Summary d={d} meta={meta} />

            <Section title="1. Ai mua">
                <Card title="Đơn theo nhóm khách" note="Đoán theo họ tên: tên Philippines, Indonesia, Việt, Ấn, Ả Rập… có dấu hiệu riêng; tên không rõ thì để Chưa rõ.">
                    <Bars rows={bucketRows(d.nhom, t.don)} />
                </Card>
                <Card title="Inbox và landing page kéo về ai" note={`${formatNumber(t.don_inbox)} đơn inbox · ${formatNumber(t.don_ldp)} đơn landing page (${pct(ldpShare)}). Tỉ lệ trong từng kênh.`}>
                    <Legend a="Inbox" b="Landing page" />
                    <Bars rows={d.nhom_kenh.map((r) => ({
                        key: r.key, label: r.label, a: share(r.inbox, t.don_inbox) || 0, b: share(r.ldp, t.don_ldp) || 0, dim: r.key === "?",
                        right: <>{pct(share(r.inbox, t.don_inbox))} / {pct(share(r.ldp, t.don_ldp))}</>,
                    }))} />
                    <div className="mt-3 border-t border-border pt-3">
                        <Bars rows={d.gioi_kenh.map((r) => ({
                            key: r.key, label: r.label, a: share(r.inbox, t.don_inbox) || 0, b: share(r.ldp, t.don_ldp) || 0, dim: r.key === "?",
                            right: <>{pct(share(r.inbox, t.don_inbox))} / {pct(share(r.ldp, t.don_ldp))}</>,
                        }))} />
                    </div>
                </Card>
            </Section>

            <AgeSection meta={meta} error={metaError} />

            <Section title="3. Ở đâu, nhận hàng ở đâu">
                <Card title="Khu vực" note={placeNote(d.market.code)}>
                    <Bars rows={bucketRows(d.khu_vuc, t.don)} />
                </Card>
                <Card title={d.noi_nhan.length ? "Nơi nhận hàng" : "Tỉnh / quận nhiều đơn nhất"}
                    note={d.noi_nhan.length ? noiNhanNote(d.market.code) : undefined}>
                    <Bars rows={bucketRows(d.noi_nhan.length ? d.noi_nhan : d.chi_tiet, t.don)} />
                </Card>
                {d.noi_nhan.length > 0 && d.chi_tiet.some((r) => r.key !== "?") && (
                    <Card title="Tỉnh / quận nhiều đơn nhất" className="lg:col-span-2">
                        <Bars rows={bucketRows(d.chi_tiet, t.don)} />
                    </Card>
                )}
            </Section>

            <Section title="4. Mua gì, bao nhiêu tiền">
                <Card title="Sản phẩm nhiều đơn nhất" note="Theo hàng trên đơn POS. Đơn nhiều món đếm vào từng món.">
                    <Bars rows={bucketRows(d.san_pham, t.don)} />
                </Card>
                <Card title="Mức giá khách chốt nhiều nhất" note={`Tiền COD trên đơn (${d.market.currency}).`}>
                    <Bars rows={d.muc_gia.map((r) => ({ ...bucketRows([r], t.don)[0], label: r.key === "khac" ? r.label : `${sym}${formatMoney(Number(r.key))}` }))} />
                </Card>
            </Section>

            <Section title="5. Khi nào ra đơn">
                <Card title="Giờ lên đơn (tất cả đơn POS)" note={`Giờ ${d.market.display}, gộp inbox và landing page. ${POS_TIME_NOTE}`}>
                    <ChannelBars rows={d.gio} />
                </Card>
                <Card title="Thứ trong tuần (tất cả đơn POS)" note="Gộp inbox và landing page. Khoảng ngày ngắn thì có thứ được tính nhiều lần hơn thứ khác.">
                    <ChannelBars rows={d.thu} />
                </Card>
                {t.don_ldp > 0 && <>
                    <Card title="Riêng landing page: giờ khách đặt" note={`Giờ ${d.market.display}, lúc khách bấm gửi đơn. ${formatNumber(t.don_ldp)} đơn. ${t.don_ldp < 20 ? "Còn ít đơn, xem như dấu hiệu." : ""}`}>
                        <Legend a={d.nhom_chinh ? d.nhom_chinh.label : "Nhóm chính"} b="Khách còn lại" />
                        <Bars rows={d.gio_ldp.map((r) => ({ key: r.key, label: r.label, a: r.nhom_chinh, b: r.con_lai, right: <>{r.nhom_chinh} / {r.con_lai}</> }))} />
                    </Card>
                    <Card title="Riêng landing page: thứ trong tuần" note="Đếm theo ngày khách đặt.">
                        <Bars rows={d.thu.map((r) => ({ key: r.key, label: r.label, a: r.ldp, right: <b className="text-foreground">{r.ldp}</b> }))} />
                    </Card>
                </>}
            </Section>

            <Section title="6. Giao hàng: ai dễ hoàn">
                <Card title="Theo nhóm khách"><Bars rows={rateRows(d.nhom)} empty="Chưa kiện nào có kết quả" /></Card>
                <Card title="Theo giới tính"><Bars rows={rateRows(d.gioi)} empty="Chưa kiện nào có kết quả" /></Card>
                <Card title="Theo khu vực"><Bars rows={rateRows(d.khu_vuc)} empty="Chưa kiện nào có kết quả" /></Card>
                <Card title={d.noi_nhan.length ? "Theo nơi nhận hàng" : "Theo sản phẩm"}>
                    <Bars rows={rateRows(d.noi_nhan.length ? d.noi_nhan : d.san_pham)} empty="Chưa kiện nào có kết quả" />
                </Card>
            </Section>

            <div className="space-y-3">
                <h2 className="text-base font-bold text-foreground">7. Khách quay lại</h2>
                <div className="rounded-xl border border-border bg-card p-4 text-sm leading-relaxed text-foreground">
                    {d.mua_lai.khach_lap ? <>
                        <b>{formatNumber(d.mua_lai.khach_lap)}</b> khách đặt từ 2 lần ({pct(share(d.mua_lai.khach_lap, d.mua_lai.khach))} số khách), tổng{" "}
                        <b>{formatNumber(d.mua_lai.don_cua_khach_lap)}</b> đơn. Lần thứ hai thường cách lần đầu <b>{d.mua_lai.cach_ngay_trung_vi ?? "—"}</b> ngày (trung vị)
                        {d.mua_lai.co_hang_hai_lan > 0 && <>; <b>{pct(share(d.mua_lai.mon_khac, d.mua_lai.co_hang_hai_lan))}</b> lần sau mua món khác lần đầu</>}.
                    </> : "Chưa có khách nào đặt từ 2 lần."}
                    <p className="mt-1 text-xs text-muted-foreground">
                        Tính trên mọi đơn của {d.market.display}{d.tu_ngay_tinh ? ` từ ${d.tu_ngay_tinh.split("-").reverse().join("/")}` : ""}, nhận khách theo số điện thoại.
                        {d.mua_lai.don_trung > 0 && ` Không tính ${formatNumber(d.mua_lai.don_trung)} đơn đặt lại trong vòng ${TRUNG_NGAY - 1} ngày (bấm gửi hai lần, sale tạo lại đơn).`}
                    </p>
                </div>
            </div>

            <ul className="space-y-1 text-xs leading-relaxed text-muted-foreground">
                <li>Giới tính và nhóm khách đoán theo họ tên trên đơn: soát với bản chia tay 241 đơn Singapore (21/12/2026) thì khớp 9/10 về nhóm khách, 8/10 về giới tính; tên lạ để Chưa rõ.{d.market.code === "JP" && " Ở Nhật, tên viết katakana coi là chị em Philippines (người Nhật không viết tên mình bằng katakana, camp nhắm tệp PHI)."}</li>
                <li>Tuổi lấy ở Meta (POS không lưu tuổi): người bấm quảng cáo rồi nhắn tin / đặt hàng, theo camp có mã {d.market.display} trong tên. Tài khoản quảng cáo đã chết thì Meta không trả số.</li>
                <li>{d.noi_so_van_don ? "Tỷ lệ giao lấy trạng thái ở Sổ đơn hàng (cùng nguồn tab Giao hàng theo SP)." : "Nước này chưa nối sổ vận đơn: tỷ lệ giao theo trạng thái trên POS."} Dưới {MIN_DONE} kiện có kết quả thì để mờ.</li>
            </ul>
        </div>
    );
}

function placeNote(code: string): string {
    switch (code) {
        case "SG": return "Theo 2 số đầu mã bưu chính trong địa chỉ.";
        case "TW": return "Theo tên thành phố / huyện trong địa chỉ. Đơn lấy ở cửa hàng tiện lợi thường không ghi, nên nhiều Chưa rõ.";
        case "JP": return "Theo tỉnh (都道府県) trong địa chỉ.";
        case "AE": case "AEL": return "Theo tiểu vương quốc trong địa chỉ. Al Ain tách khỏi Abu Dhabi.";
        case "SA": return "Theo thành phố trong địa chỉ.";
        case "VN": return "Theo tỉnh trên đơn POS.";
        default: return "Theo địa chỉ trên đơn.";
    }
}
function noiNhanNote(code: string): string {
    switch (code) {
        case "SG": return "Nhà HDB: số block khớp mã bưu chính. Condo: có số căn hoặc tên chung cư. Còn lại là nhà đất. Nhiều đơn ở condo, nhà đất là người giúp việc nhận ở nhà chủ.";
        case "TW": return "Theo cách gửi trong sổ đơn: lấy ở cửa hàng tiện lợi hay giao tận nhà.";
        case "JP": return "Có tên chung cư / số phòng là căn hộ, còn lại là nhà riêng.";
        default: return "Đọc từ chữ trong địa chỉ: villa / house, flat / building, tên công ty / bệnh viện / cửa hàng, camp.";
    }
}

// ── Tuổi (Meta) ─────────────────────────────────────────────────────

function AgeSection({ meta, error }: { meta?: Meta; error?: string }) {
    if (error) return <Section title="2. Bao nhiêu tuổi (Meta)"><Card title="Không đọc được Meta"><p className="text-xs text-rose-600">{error}</p></Card></Section>;
    if (!meta) return <Section title="2. Bao nhiêu tuổi (Meta)"><Card title="Đang hỏi Meta…"><p className="text-xs text-muted-foreground">Đọc tuổi × giới tính của các camp nước này.</p></Card></Section>;
    const k = meta.ket_qua, label = k === "purchases" ? "lượt đặt hàng" : "tin nhắn";
    const total = meta.tuoi.reduce((s, r) => s + r[k], 0);
    const known = meta.tong.nu + meta.tong.nam;
    const note = meta.loi.length ? ` Có ${meta.loi.length} tài khoản Meta báo lỗi, số có thể thiếu.` : "";
    if (!total) return (
        <Section title="2. Bao nhiêu tuổi (Meta)">
            <Card title="Meta chưa có số" note={`Không camp nào của ${meta.market.display} ra tin nhắn hay lượt đặt hàng trong khoảng này ở ${meta.tk_doc} tài khoản đang đọc.${note}`}><span /></Card>
        </Section>
    );
    return (
        <Section title="2. Bao nhiêu tuổi (Meta)">
            <Card title={`Tỉ lệ ${label} theo tuổi`} note={`${formatNumber(total)} ${label} từ camp ${meta.market.display}${meta.tien_ads ? `, chi ${formatVNDCompact(meta.tong.spend)}` : ""}. Nữ ${pct(share(meta.tong.nu, known))}, nam ${pct(share(meta.tong.nam, known))}.${note}`}>
                <Legend a="Nữ" b="Nam" />
                <Bars rows={meta.tuoi.map((r) => ({
                    key: r.age, label: r.age, a: r.nu, b: r.nam,
                    right: <><b className="text-foreground">{pct(share(r[k], total))}</b> · {r.nu} nữ / {r.nam} nam</>,
                }))} />
            </Card>
            {meta.tien_ads ? (
                <Card title={`Tiền quảng cáo mỗi ${label} theo tuổi`} note="Tuổi nào rẻ hơn thì dồn tiền vào tuổi đó; tuổi đắt gấp đôi thì cân nhắc bỏ.">
                    <Bars rows={meta.tuoi.filter((r) => r.spend > 0).map((r) => ({
                        key: r.age, label: r.age, a: r[k] ? r.spend / r[k] : 0, dim: r[k] < 3,
                        right: r[k] ? <><b className="text-foreground">{formatVNDCompact(r.spend / r[k])}</b> · {r[k]} {label}</> : <>chi {formatVNDCompact(r.spend)}, chưa ra kết quả</>,
                    }))} />
                </Card>
            ) : <Card title="Tiền quảng cáo theo tuổi" note="Tài khoản này không xem tiền quảng cáo."><span /></Card>}
        </Section>
    );
}

// ── Điểm chung tự rút ───────────────────────────────────────────────

function Summary({ d, meta }: { d: Data; meta?: Meta }) {
    const t = d.tong, lines: ReactNode[] = [];
    const known = t.nu + t.nam;
    const g = d.nhom.find((r) => r.key !== "?");
    if (g) lines.push(<>Khách chủ yếu là <b>{share(t.nu, known)! >= 0.6 ? "nữ" : share(t.nam, known)! >= 0.6 ? "nam" : "cả nam lẫn nữ"}</b> ({pct(share(t.nu, known))} nữ), nhóm đông nhất <b>{g.label}</b> ({pct(share(g.don, t.don))} đơn).</>);
    if (meta) {
        const k = meta.ket_qua, total = meta.tuoi.reduce((s, r) => s + r[k], 0);
        const top2 = [...meta.tuoi].sort((a, b) => b[k] - a[k]).slice(0, 2).filter((r) => r[k] > 0);
        if (total && top2.length) lines.push(<>Tuổi ra kết quả nhiều nhất trên Meta: <b>{top2.map((r) => `${r.age} (${pct(share(r[k], total))})`).join(", ")}</b>.</>);
        if (meta.tien_ads) {
            const cost = meta.tuoi.filter((r) => r[k] >= 3).map((r) => ({ age: r.age, c: r.spend / r[k] })).sort((a, b) => a.c - b.c);
            if (cost.length >= 2) lines.push(<>Tuổi rẻ nhất: <b>{cost[0].age}</b> ({formatVNDCompact(cost[0].c)}/kết quả); đắt nhất: <b>{cost[cost.length - 1].age}</b> ({formatVNDCompact(cost[cost.length - 1].c)}).</>);
        }
    }
    const kv = d.khu_vuc.find((r) => r.key !== "?");
    if (kv) lines.push(<>Khu vực nhiều đơn nhất: <b>{kv.label}</b> ({pct(share(kv.don, t.don))}).</>);
    const nn = d.noi_nhan.find((r) => r.key !== "?");
    if (nn) lines.push(<>Nơi nhận hàng hay gặp: <b>{nn.label}</b> ({pct(share(nn.don, t.don))}).</>);
    if (t.don >= 10) {
        const peak = [...d.gio].sort((a, b) => sumChannels(b) - sumChannels(a))[0];
        const day = [...d.thu].sort((a, b) => sumChannels(b) - sumChannels(a))[0];
        lines.push(<>Đơn POS lên nhiều nhất lúc <b>{peak.label}</b> và ngày <b>{day.label}</b> (gộp inbox và landing page; đơn inbox tính lúc sale tạo đơn).</>);
    }
    if (t.don_ldp >= 10) {
        const peak = [...d.gio].sort((a, b) => b.ldp - a.ldp)[0];
        const day = [...d.thu].sort((a, b) => b.ldp - a.ldp)[0];
        lines.push(<>Riêng landing page, khách tự đặt nhiều nhất lúc <b>{peak.label}</b> và ngày <b>{day.label}</b>: trực sale, bắn tin nhắc vào khung này.</>);
    }
    const rated = [...d.nhom, ...d.khu_vuc, ...d.noi_nhan].filter((r) => r.key !== "?" && r.co_ket_qua >= MIN_DONE && r.ti_le_giao !== null);
    if (rated.length >= 2 && t.ti_le_giao !== null) {
        const worst = rated.reduce((a, b) => (b.ti_le_giao! < a.ti_le_giao! ? b : a));
        const best = rated.reduce((a, b) => (b.ti_le_giao! > a.ti_le_giao! ? b : a));
        if (worst.ti_le_giao! <= t.ti_le_giao - 0.08) lines.push(<>Giao kém nhất: <b>{worst.label}</b> ({pct(worst.ti_le_giao)} so với {pct(t.ti_le_giao)} cả nước) — xác nhận kỹ trước khi gửi.</>);
        if (best.ti_le_giao! >= t.ti_le_giao + 0.08) lines.push(<>Giao tốt nhất: <b>{best.label}</b> ({pct(best.ti_le_giao)}).</>);
    }
    const sp = d.san_pham.find((r) => r.key !== "?");
    if (sp) lines.push(<>Món bán nhiều nhất: <b>{sp.label}</b> ({formatNumber(sp.don)} đơn, {rateText(sp)}).</>);
    if (d.mua_lai.khach_lap && d.mua_lai.cach_ngay_trung_vi !== null) lines.push(<>Khách quay lại sau khoảng <b>{d.mua_lai.cach_ngay_trung_vi} ngày</b>{d.mua_lai.co_hang_hai_lan ? `, ${pct(share(d.mua_lai.mon_khac, d.mua_lai.co_hang_hai_lan))} mua món khác` : ""}: bắn tin mẫu mới cho khách đã nhận hàng quanh mốc này.</>);
    if (!lines.length) return null;
    return (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
            <h3 className="text-sm font-semibold text-foreground">Điểm chung của khách {d.market.display}</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-foreground">
                {lines.map((l, i) => <li key={i}>{l}</li>)}
            </ul>
        </div>
    );
}
