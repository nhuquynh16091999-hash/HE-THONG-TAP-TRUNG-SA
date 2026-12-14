"""
ĐƠN NÀO ĐÃ GIAO THÀNH CÔNG — hỏi HÃNG VẬN CHUYỂN, không đọc trạng thái ghi trên POS.

Sỹ Anh chốt 29/11/2026: "số giao thành công lấy từ API của bên vận chuyển để được số mới nhất và chính xác
nhất". Trước đó cột "DS giao TC" đếm đơn POS mang trạng thái delivered — mà trạng thái POS của Đài / Sing /
Nhật là người gõ tay, của UAE do kho cập nhật sau. Đo 29/11/2026 trên đơn lên từ 20/10:

    shop      POS ghi đã giao   hãng báo đã giao
    Đài              30                80
    Singapore        12                38
    Nhật              3                 8
    UAE             180               196
    UAE LDP           1                 8

Nguồn trạng thái = ĐÚNG các sổ mà Theo dõi vận đơn, Sổ đơn hàng, Tiền COD về, Lãi lỗ đang đọc (bảng
app_documents — dashboard ghi sau mỗi lượt đồng bộ, lib/talpha/tracking-market.ts) — một kiện chỉ có một
trạng thái ở mọi màn. File này KHÔNG gọi hãng lần nữa và CHỈ ĐỌC kho số:

  • UAE, UAE LDP, Saudi (tracking.markets.<mã>.provider "weship"; Saudi từ 14/12/2026) — trang tra đơn của hãng WeShip. Nối bằng mã
    AWB nằm sẵn trên đơn POS (sale_order.partner → extend_code): khớp chắc chắn từng đơn.
  • Việt Nam (provider "pos") — shop POS nối thẳng J&T, trạng thái POS chính là của hãng → giữ nguyên.
  • Singapore, Nhật (bảng đối tác `partner_orders` + 17TRACK), Đài (sổ `tracking`: bảng NAZA + 17TRACK) —
    đơn POS của ba shop này KHÔNG mang mã vận đơn (tracking_link chỉ là trang pke.gg của POS) và mã đơn
    của đối tác (S1172, J1103, T1934) không phải mã đơn POS. Thứ duy nhất hai bên cùng ghi là SỐ ĐIỆN
    THOẠI khách → nối kiện với đơn cùng số điện thoại, ngày lên đơn gần nhất, ưu tiên cùng tiền COD.
    Đo 29/11/2026: Đài nối được 114/115 đơn, Sing 56/57, Nhật 28/29 — lệch ngày 0–2 ngày.

Luật chọn (cùng luật Lãi lỗ — income-statement-sources.ts → weshipParcels):
    hãng đã KẾT THÚC (đã giao / hoàn / huỷ / tiêu huỷ)  → tin hãng;
    hãng chưa kết thúc hoặc không tìm thấy kiện, POS ghi kết thúc → tin POS;
    còn lại → chưa giao.
Luật số (mấy số cuối điện thoại, lệch tối đa mấy ngày) khai ở talpha_rules.json → tracking.order_match.
"""
import collections
import datetime
import json
import re
import unicodedata
from dataclasses import dataclass

# = TERMINAL của dashboard-ui/src/lib/talpha/tracking-config.ts — trạng thái kết thúc không lùi lại được.
TERMINAL = frozenset({"Delivered", "Expired", "Returned", "Cancelled", "Destroyed"})
DELIVERED = "Delivered"
# = POS_TO_STANDARD_STATUS của income-statement-sources.ts.
POS_STANDARD_STATUS = {"GIAO_THANH_CONG": "Delivered", "DON_HOAN": "Returned", "HUY": "Cancelled", "DANG_GIAO": "InTransit"}
# Thị trường gốc: sổ `tracking`, bảng đối tác nằm NGAY TRONG sổ (TW_MARKET của tracking-market-config.ts).
TW_SHOP, TW_STORE = "TW", "tracking"
_AWB = re.compile(r"""['"]extend_code['"]\s*:\s*['"]([A-Za-z0-9-]{4,40})['"]""")   # = awbFromPartner (weship.ts)


@dataclass(frozen=True)
class Order:
    """Một đơn POS đã chốt — đủ để nối với kiện của hãng."""
    shop: str
    id: str
    day: str                 # ngày lên đơn giờ VN, YYYY-MM-DD
    cod_local: float         # tiền địa phương (đã chia số chia POS)
    status_category: str
    partner: str = ""        # ô partner của POS (chuỗi kiểu dict Python) — chứa mã AWB
    phone: str = ""


@dataclass(frozen=True)
class Verdict:
    """Kết luận cho một đơn. `basis`: "hang" = hãng đã kết thúc, tin hãng · "pos" = hãng chưa kết thúc /
    không có kiện, POS ghi kết thúc · "cho" = chưa bên nào kết thúc."""
    delivered: bool
    basis: str
    matched: bool            # tìm thấy kiện / mã của đơn ở sổ hãng
    carrier_status: str = ""
    pos_delivered: bool = False   # POS có ghi đã giao không — chỉ để đếm chỗ hai bên lệch nhau


@dataclass(frozen=True)
class Parcel:
    """Một kiện trong bảng đối tác, trạng thái đã ghép 17TRACK."""
    phone: str
    day: str
    cod_local: float
    status: str


def tracking_markets(rules: dict) -> dict:
    """{mã shop POS: cấu hình vận đơn} — đã nối `same_as` (UAE LDP mượn UAE, như resolveSameAs của dashboard)."""
    raw = {k: v for k, v in ((rules.get("tracking") or {}).get("markets") or {}).items()
           if not k.startswith("_") and isinstance(v, dict)}
    out = {}
    for code, block in raw.items():
        base = raw.get(block.get("same_as")) if block.get("same_as") != code else None
        merged = {**(base or {}), **block}
        out[str(merged.get("pos_market") or code).upper()] = {
            "store": merged.get("store") or f"tracking_{code.lower()}",
            "provider": merged.get("provider") or "17track",
            "source": merged.get("source") or "partner",
            "partner_market": merged.get("partner_market"),
            "status_map": merged.get("status_map") or {},
        }
    out.setdefault(TW_SHOP, {"store": TW_STORE, "provider": "17track", "source": "tw_store",
                             "partner_market": None, "status_map": {}})
    return out


def match_rules(rules: dict) -> tuple:
    """(mấy số cuối điện thoại, lệch ngày tối đa) — tracking.order_match."""
    m = (rules.get("tracking") or {}).get("order_match") or {}
    return int(m.get("phone_digits") or 8), int(m.get("max_gap_days") or 7)


def clean_code(x) -> str:
    """Mã vận đơn có khi dính ký tự lạ từ Sheet — cùng cách làm sạch với khoá sổ của dashboard."""
    return re.sub(r"[^A-Za-z0-9]", "", str(x or "")).upper()


def awb_from_partner(partner) -> str:
    m = _AWB.search(str(partner or ""))
    return m.group(1).upper() if m else ""


def phone_key(phone, digits: int) -> str:
    """Mấy số cuối của số điện thoại — "0912 345 678", "+886 912345678", "886912345678" ra cùng một khoá.
    Dưới 7 số thì không đủ chắc để nối."""
    d = re.sub(r"\D", "", str(phone or ""))
    return d[-digits:] if len(d) >= 7 else ""


def final_status(carrier: str, pos: str) -> str:
    """Hãng kết thúc thì tin hãng; chưa thì POS kết thúc; rồi mới tới trạng thái dở dang của hãng."""
    if carrier in TERMINAL:
        return carrier
    if pos in TERMINAL:
        return pos
    return carrier or pos or ""


def _verdict(carrier: str, pos_category: str, matched: bool) -> Verdict:
    pos = POS_STANDARD_STATUS.get(str(pos_category or "").upper(), "")
    final = final_status(carrier, pos)
    basis = "hang" if carrier in TERMINAL else "pos" if pos in TERMINAL else "cho"
    return Verdict(final == DELIVERED, basis, matched, carrier or "", pos == DELIVERED)


# ─────────────────────────────────────────────────────────────────────────
# Trạng thái từng kiện
# ─────────────────────────────────────────────────────────────────────────
def _map_partner_status(raw, status_map: dict) -> str:
    """Chữ trạng thái của đối tác → trạng thái chuẩn (= mapMarketStatus): khớp nguyên văn, rồi không phân biệt hoa thường."""
    t = unicodedata.normalize("NFC", str(raw or "").strip())
    if not t:
        return ""
    if status_map.get(t):
        return status_map[t]
    low = t.lower()
    for k, v in status_map.items():
        if not k.startswith("_") and unicodedata.normalize("NFC", k).lower() == low:
            return v
    return ""


def merged_partner_status(raw, saved, status_map: dict) -> str:
    """Dòng bảng đối tác + trạng thái 17TRACK đã lưu (= partnerOrderShipment): 17TRACK có tin thì dùng 17TRACK,
    TRỪ khi đối tác đã ghi kết thúc mà 17TRACK chưa — kết thúc không lùi được."""
    partner = _map_partner_status(raw, status_map)
    saved = saved if isinstance(saved, dict) else {}
    has17 = bool(saved.get("status")) and saved.get("source") == "17track"
    use17 = has17 and not (partner in TERMINAL and saved["status"] not in TERMINAL)
    return str(saved["status"]) if use17 else partner


def partner_parcels(rows, store: dict, status_map: dict, digits: int) -> list:
    """Dòng `partner_orders` của một nước (Sing, Nhật) → kiện. Dòng không có số điện thoại / ngày thì bỏ:
    không nối được với đơn nào một cách chắc chắn."""
    statuses = (store or {}).get("statuses") or {}
    out = []
    for r in rows:
        key, day = phone_key(getattr(r, "phone", ""), digits), str(getattr(r, "order_date", "") or getattr(r, "ship_date", "") or "")[:10]
        if not key or not day:
            continue
        code = clean_code(getattr(r, "tracking", ""))
        out.append(Parcel(key, day, float(getattr(r, "cod", 0) or 0),
                          merged_partner_status(getattr(r, "status", ""), statuses.get(code) if code else None, status_map)))
    return out


def tw_parcels(store: dict, digits: int) -> list:
    """Sổ `tracking` của Đài: bảng NAZA nằm ở `partner`, trạng thái ĐÃ GHÉP 17TRACK nằm ở `statuses` cùng khoá."""
    statuses = (store or {}).get("statuses") or {}
    out = []
    for k, p in ((store or {}).get("partner") or {}).items():
        if not isinstance(p, dict):
            continue
        key, day = phone_key(p.get("phone"), digits), str(p.get("order_date") or p.get("ship_date") or "")[:10]
        if not key or not day:
            continue
        out.append(Parcel(key, day, float(p.get("cod_local") or 0), str((statuses.get(k) or {}).get("status") or "")))
    return out


# ─────────────────────────────────────────────────────────────────────────
# Nối kiện ↔ đơn theo số điện thoại
# ─────────────────────────────────────────────────────────────────────────
def _days_apart(a: str, b: str):
    try:
        return abs((datetime.date.fromisoformat(a[:10]) - datetime.date.fromisoformat(b[:10])).days)
    except ValueError:
        return None


def match_parcels(orders: list, parcels: list, digits: int, max_gap_days: int) -> dict:
    """{(shop, id): [trạng thái các kiện của đơn]}. Đi từ KIỆN tới đơn: mỗi kiện về đơn cùng số điện thoại có
    ngày lên đơn gần nhất (trong max_gap_days), ưu tiên cùng tiền COD, rồi đơn đang có ít kiện hơn.
    Đi chiều này để: khách mua hai lần thì mỗi kiện về đúng lần mua của nó; đơn giao hỏng được gửi lại
    bằng kiện mới thì CẢ HAI kiện về cùng một đơn (một kiện giao được là đơn đã giao)."""
    by_phone = collections.defaultdict(list)
    for o in orders:
        k = phone_key(o.phone, digits)
        if k:
            by_phone[k].append(o)
    assigned = collections.defaultdict(list)
    for p in sorted(parcels, key=lambda x: x.day):
        best = None
        for o in by_phone.get(p.phone, ()):
            gap = _days_apart(o.day, p.day)
            if gap is None or gap > max_gap_days:
                continue
            rank = (abs(o.cod_local - p.cod_local) > 0.51, gap, len(assigned[(o.shop, o.id)]), o.day, o.id)
            if best is None or rank < best[0]:
                best = (rank, o)
        if best:
            assigned[(best[1].shop, best[1].id)].append(p.status)
    return {k: v for k, v in assigned.items() if v}


def parcels_status(statuses: list) -> str:
    """Trạng thái của ĐƠN từ các kiện của nó: có kiện giao được → đã giao; mọi kiện đều kết thúc mà không
    kiện nào giao được → kết thúc (hoàn / huỷ…); còn kiện đang đi → chưa kết thúc."""
    if DELIVERED in statuses:
        return DELIVERED
    if statuses and all(s in TERMINAL for s in statuses):
        return statuses[-1]
    return next((s for s in reversed(statuses) if s and s not in TERMINAL), "")


# ─────────────────────────────────────────────────────────────────────────
# Cả tháng
# ─────────────────────────────────────────────────────────────────────────
def resolve(orders: list, stores: dict, partner_rows: dict, rules: dict) -> dict:
    """{(shop, id): Verdict} cho mọi đơn của shop CÓ nguồn hãng. Shop provider "pos" (Việt Nam) và shop
    không khai vận đơn KHÔNG có mặt trong kết quả — nơi gọi giữ trạng thái POS cho chúng.

    stores = {tên sổ: nội dung app_documents}; partner_rows = {tên nước bảng đối tác: [dòng partner_orders]}."""
    markets, (digits, max_gap) = tracking_markets(rules), match_rules(rules)
    by_shop = collections.defaultdict(list)
    for o in orders:
        by_shop[o.shop].append(o)
    out = {}
    for shop, shop_orders in by_shop.items():
        cfg = markets.get(shop)
        if not cfg or cfg["provider"] == "pos":
            continue
        store = stores.get(cfg["store"]) or {}
        if cfg["provider"] == "weship":
            statuses = store.get("statuses") or {}
            for o in shop_orders:
                w = statuses.get(awb_from_partner(o.partner)) if awb_from_partner(o.partner) else None
                has = isinstance(w, dict) and w.get("source") == "weship" and bool(w.get("status"))
                out[(shop, o.id)] = _verdict(str(w["status"]) if has else "", o.status_category, has)
            continue
        parcels = (tw_parcels(store, digits) if cfg["source"] == "tw_store"
                   else partner_parcels(partner_rows.get(cfg["partner_market"]) or [], store, cfg["status_map"], digits))
        assigned = match_parcels(shop_orders, parcels, digits, max_gap)
        for o in shop_orders:
            st = assigned.get((shop, o.id))
            out[(shop, o.id)] = _verdict(parcels_status(st) if st else "", o.status_category, bool(st))
    return out


def load_carrier_delivery(Q, date_from: str, date_to: str, rules: dict, pos_tz: str, money_div_shop: dict) -> dict:
    """Đọc kho số rồi kết luận từng đơn của tháng [date_from, date_to] (giờ VN). Đơn lấy rộng thêm max_gap_days
    hai đầu: kiện của đơn cuối tháng trước / đầu tháng sau phải về đúng đơn của nó, không rơi nhầm vào một
    đơn khác cùng số điện thoại trong tháng."""
    markets, (_, max_gap) = tracking_markets(rules), match_rules(rules)
    shops = sorted(s for s, c in markets.items() if c["provider"] != "pos")
    if not shops:
        return {}
    in_shops = ", ".join("'" + s.replace("'", "''") + "'" for s in shops)
    rows = Q(f"""SELECT id, shop_label, date_in_tz(inserted_at,'{pos_tz}') d, COALESCE(cod,0) cod,
    status_category, partner, bill_phone_number
  FROM sale_order
  WHERE date_in_tz(inserted_at,'{pos_tz}') BETWEEN DATE '{date_from}' - {max_gap} AND DATE '{date_to}' + {max_gap}
    AND status_category NOT IN ('HUY','DON_THO') AND UPPER(shop_label) IN ({in_shops})""")
    orders = [Order(str(r.shop_label or "").upper(), str(r.id), str(r.d),
                    float(r.cod or 0) / (money_div_shop.get(str(r.shop_label or "").upper()) or money_div_shop.get(r.shop_label) or 1),
                    str(r.status_category or ""), str(r.partner or ""), str(r.bill_phone_number or "")) for r in rows]
    store_names = sorted({markets[s]["store"] for s in shops})
    in_stores = ", ".join("'" + n.replace("'", "''") + "'" for n in store_names)
    # content là jsonb — psycopg trả sẵn dict; nơi nào trả chuỗi thì đọc lại, hỏng thì coi như sổ trống.
    stores = {}
    for r in Q(f"SELECT name, content FROM app_documents WHERE name IN ({in_stores})"):
        content = r.content
        if isinstance(content, (str, bytes)):
            try:
                content = json.loads(content)
            except ValueError:
                content = {}
        stores[r.name] = content if isinstance(content, dict) else {}
    partner_markets = sorted({markets[s]["partner_market"] for s in shops if markets[s]["partner_market"]})
    partner_rows = collections.defaultdict(list)
    if partner_markets:
        in_pm = ", ".join("'" + n.replace("'", "''") + "'" for n in partner_markets)
        for r in Q(f"""SELECT market, tracking, status, phone, cod,
    to_char(order_date,'YYYY-MM-DD') AS order_date, to_char(ship_date,'YYYY-MM-DD') AS ship_date
  FROM partner_orders WHERE market IN ({in_pm}) ORDER BY row_no NULLS FIRST"""):
            partner_rows[r.market].append(r)
    return resolve(orders, stores, partner_rows, rules)


def apply_to_orders(order_rows: list, verdicts: dict) -> tuple:
    """Gắn kết luận của hãng vào các dòng đơn của báo cáo: cod_gtc = tiền đơn nếu ĐÃ GIAO theo hãng. Đơn không
    có kết luận (Việt Nam, shop chưa khai vận đơn) giữ cod_gtc theo POS. Trả (dòng mới, bộ đếm từng shop)."""
    stats = collections.defaultdict(collections.Counter)
    out = []
    for r in order_rows:
        shop = str(r.shop_label or "").upper()
        v = verdicts.get((shop, str(r.id)))
        if v is None:
            stats[shop]["theo_pos"] += 1
            out.append(r)
            continue
        c = stats[shop]
        c["don"] += 1
        c["co_kien"] += v.matched
        c["giao_theo_hang"] += v.delivered and v.basis == "hang"
        c["giao_theo_pos"] += v.delivered and v.basis == "pos"
        # POS ghi đã giao mà hãng báo kết thúc kiểu khác (hoàn, huỷ) — đơn KHÔNG còn được tính đã giao.
        c["pos_ghi_giao_hang_bao_khac"] += v.pos_delivered and not v.delivered
        c["hang_giao_pos_chua_ghi"] += v.delivered and not v.pos_delivered
        out.append(r._replace(cod_gtc=(r.cod or 0) if v.delivered else 0))
    return out, stats
