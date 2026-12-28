// Dãy điểm cho cụm biểu đồ xu hướng ở tab Tổng quan (28/12/2026). Hàm thuần, chạy ở trình duyệt.
//
//   Khoảng dài hơn MAX_DAILY_POINTS ngày thì gộp theo tuần (thứ Hai → Chủ nhật) để cột còn đọc được.
//   Tỉ lệ của một điểm gộp = tổng ÷ tổng, KHÔNG phải trung bình các tỉ lệ ngày.
//   Mẫu số bằng 0 → null: đường bị ngắt ở ngày đó, không vẽ thành 0% (đọc nhầm là "ads rẻ").

export const MAX_DAILY_POINTS = 62;
const AVERAGE_WINDOW = 7;

export type TrendDay = {
    date: string; ads: number; ads_tiktok: number; don: number; doanh_so: number;
};

export type TrendPoint = {
    from: string; to: string; label: string;
    sales: number; ads: number; adsFacebook: number; adsTiktok: number; orders: number;
    adsPct: number | null;
    costPerOrder: number | null;
    /** Doanh số trung bình 7 ngày gần nhất — null khi chưa đủ 7 ngày hoặc ngày chưa hết. */
    salesAverage: number | null;
    /** Điểm có chứa hôm nay: số còn tăng. */
    inProgress: boolean;
};

const shortDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function mondayOf(iso: string): string {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
}

export function buildTrend(days: TrendDay[], today: string): { weekly: boolean; points: TrendPoint[] } {
    const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
    const weekly = sorted.length > MAX_DAILY_POINTS;
    const groups = new Map<string, TrendDay[]>();
    for (const d of sorted) {
        const key = weekly ? mondayOf(d.date) : d.date;
        const group = groups.get(key);
        if (group) group.push(d); else groups.set(key, [d]);
    }
    const points = [...groups.values()].map((group): TrendPoint => {
        const sum = (pick: (d: TrendDay) => number) => group.reduce((s, d) => s + pick(d), 0);
        const from = group[0].date, to = group[group.length - 1].date;
        const sales = sum((d) => d.doanh_so), ads = sum((d) => d.ads), adsTiktok = sum((d) => d.ads_tiktok), orders = sum((d) => d.don);
        return {
            from, to, label: shortDate(from),
            sales, ads, adsTiktok, adsFacebook: ads - adsTiktok, orders,
            adsPct: sales > 0 ? (ads / sales) * 100 : null,
            costPerOrder: orders > 0 ? ads / orders : null,
            salesAverage: null,
            inProgress: group.some((d) => d.date === today),
        };
    });
    if (!weekly) {
        points.forEach((p, i) => {
            if (p.inProgress || i < AVERAGE_WINDOW - 1) return;
            p.salesAverage = points.slice(i - AVERAGE_WINDOW + 1, i + 1).reduce((s, x) => s + x.sales, 0) / AVERAGE_WINDOW;
        });
    }
    return { weekly, points };
}
