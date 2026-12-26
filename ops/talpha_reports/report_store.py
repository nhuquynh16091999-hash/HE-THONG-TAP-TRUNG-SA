"""
Ghi số báo cáo tháng vào Postgres: bảng monthly_report_tabs (tab TỔNG TEAM — dashboard Tổng quan / P&L /
Marketer và bot Zalo đọc) và bảng market_monthly_reports (số nước × người cho bot Zalo).

Tách khỏi format_all.py (16/11/2026) — code chuyển nguyên văn, gom vào hàm; format_all gọi đúng chỗ
và đúng thứ tự như trước (monthly_report_tabs → file TỔNG TEAM trên Sheet → market_monthly_reports).
"""
import datetime

from psycopg.types.json import Jsonb

from report_data import EXT_PREFIX, UNASSIGNED
from talpha_rules import RATE, MONEY_DIV


def write_summary_tabs(pg, year: int, month: int, summary_tabs: list) -> None:
    """Thay trọn tab TỔNG TEAM của tháng trong monthly_report_tabs (MỘT transaction)."""
    # ── GHI POSTGRES (monthly_report_tabs) — nguồn của tab Tổng quan / P&L / Marketer và bot Zalo ── Thay trọn
    # tháng trong MỘT transaction: người đang xem thấy bản cũ tới lúc COMMIT, lỗi giữa chừng thì giữ bản
    # cũ. Hàng ghi ĐÚNG như lên Sheet (hàng đầu tiêu đề, hàng cuối TỔNG) — route đọc theo cùng bố cục.
    _month=f"{year}-{month:02d}"
    with pg.transaction():
        pg.execute("DELETE FROM monthly_report_tabs WHERE month = %s AND report_key = 'tong_team'", (_month,))
        for _i,(_tab_name,_rows) in enumerate(summary_tabs):
            pg.execute("INSERT INTO monthly_report_tabs (month, report_key, tab_order, tab_name, rows) VALUES (%s, 'tong_team', %s, %s, %s)",
                       (_month, _i, _tab_name, Jsonb(_rows)))
    print(f"POSTGRES monthly_report_tabs {_month}: {len(summary_tabs)} tab — " + " · ".join(t for t,_ in summary_tabs))


def write_market_report(pg, year: int, month: int, cell: dict, transfers=None) -> None:
    """Số theo nước × người cho bot Zalo → market_monthly_reports. Lỗi thì chỉ in CANH BAO."""
    # ── SỐ THEO NƯỚC × NGƯỜI cho bot Zalo (Sỹ Anh chốt 08/10/2026: mỗi nước một nhóm "ADS + VẬN
    # ĐƠN") ── File TỔNG TEAM chỉ có tab nước (gộp người) và tab người (gộp nước); bảng xếp hạng
    # người TRONG một nước không có ở đâu. Ghi vào bảng market_monthly_reports (15/11/2026 — trước đó
    # file data/bao_cao_nuoc/<tháng>.json) NGAY SAU bảng TỔNG TEAM, cùng một bộ ô `cell` → tổng người
    # trong nước + ô "(không gán)" = đúng tab nước (29/11/2026: tab nước lấy hết đơn POS của shop —
    # report_tables.team_summary_tabs). Bot đọc qua /api/talpha/market-report.
    # Từng người trong team một ô, "(không gán)" một ô riêng; người ngoài team bỏ. Hỏng thì
    # chỉ log — không bao giờ làm chết vòng ghi Sheet.
    # 23/12/2026 — bản này còn là nguồn số TỪNG NGƯỜI của tab Chi phí quảng cáo và bảng từng người khi xem theo
    # team ở Marketing & Ads (lib/talpha/market-monthly-report.ts → sumByPerson): hai màn đó trước tự tính riêng
    # nên lệch Tổng quan. Thêm `ads_tiktok` (phần TikTok nằm TRONG `ads`) và `chuyen_so` — phần số đã đổi tên ở
    # bước credited_marketer: {nước: {ngày: [{tu, sang, ads, mess, don, doanh_so, ds_giao_tc}]}}; số này ĐÃ nằm
    # trong ô của người `sang`, ghi ra chỉ để màn hình chú thích, không cộng thêm.
    try:
        _by_market={}
        for (_nv,_m,_tab,_d),_c in cell.items():
            if str(_nv).startswith(EXT_PREFIX) or _m not in RATE: continue
            _o=_by_market.setdefault(_m,{}).setdefault(_d,{}).setdefault(_nv,{"ads":0.0,"ads_tiktok":0.0,"mess":0,"don":0,"doanh_so":0.0,"ds_giao_tc":0.0})
            _o["ads"]+=_c["spend"]; _o["ads_tiktok"]+=_c.get("tiktok",0); _o["mess"]+=_c["msg"]; _o["don"]+=_c["orders"]
            _o["doanh_so"]+=_c["cod"]/MONEY_DIV[_m]*RATE[_m]; _o["ds_giao_tc"]+=_c["cod_gtc"]/MONEY_DIV[_m]*RATE[_m]
        for _m in _by_market.values():
            for _people in _m.values():
                for _o in _people.values():
                    for _k in ("ads","ads_tiktok","doanh_so","ds_giao_tc"): _o[_k]=round(_o[_k])
        _transfers={}
        for (_m,_d,_from,_to),_c in sorted((transfers or {}).items()):
            if str(_from).startswith(EXT_PREFIX) or str(_to).startswith(EXT_PREFIX) or _m not in RATE: continue
            if not (_c["spend"] or _c["msg"] or _c["orders"]): continue
            _transfers.setdefault(_m,{}).setdefault(_d,[]).append({
                "tu":_from,"sang":_to,"ads":round(_c["spend"]),"mess":_c["msg"],"don":_c["orders"],
                "doanh_so":round(_c["cod"]/MONEY_DIV[_m]*RATE[_m]),"ds_giao_tc":round(_c["cod_gtc"]/MONEY_DIV[_m]*RATE[_m])})
        _report_month=f"{year}-{month:02d}"
        pg.execute("INSERT INTO market_monthly_reports (month, content, written_at) VALUES (%s, %s, now()) "
                   "ON CONFLICT (month) DO UPDATE SET content = EXCLUDED.content, written_at = now()",
                   (_report_month, Jsonb({"thang":_report_month,"ghi_luc":datetime.datetime.utcnow().isoformat()+"Z",
                                       "khong_gan":UNASSIGNED,"nuoc":_by_market,"chuyen_so":_transfers})))
        print(f"BAN NUOC: market_monthly_reports {_report_month} ({', '.join(sorted(_by_market))})")
    except Exception as _e:
        print(f"CANH BAO: khong ghi duoc so theo nuoc cho bot Zalo: {_e}")
