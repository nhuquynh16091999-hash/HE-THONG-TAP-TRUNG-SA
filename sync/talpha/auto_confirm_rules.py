"""
Luật quyết một đơn landing Việt Nam có được TỰ XÁC NHẬN không (17/12/2026) — hàm thuần, không gọi mạng.

Nguyên tắc Sỹ Anh chốt: chắc thì làm, không chắc thì ĐỂ NGUYÊN cho Sale. Tồn kho POS âm là bình thường, không xét.
Sản phẩm + số gói + giá KHÔNG suy từ chữ: học từ chính đơn Sale đã làm với đúng câu combo đó (`learn_combos`), nên landing
mới / giá mới tự nằm lại cho Sale tới khi có đủ đơn mẫu.
"""
from __future__ import annotations

import re
from collections import Counter, defaultdict
from datetime import datetime, timedelta

from sync.core.vn_address import Match, VnGeo, plain, vn_phone

NEW, CONFIRMED, WAITING, CANCELED, REMOVED = 0, 1, 11, 6, 7
NOTE_FIELD = re.compile(r"^\s*(address|[a-z_]+_\d+|link|Order ID)\s*:\s*(.*?)[,\s]*$", re.M)
EXTRA_REQUEST = re.compile(r"\b(mua|dat|lay|them)\s+(\w+\s+){0,3}goi\b|\b\d+\s*goi\b")


def note_fields(note: str) -> dict:
    return {k: v.strip() for k, v in NOTE_FIELD.findall((note or "").replace("\r", ""))}


def combo_key(fields: dict) -> str:
    text = " | ".join(v for k, v in sorted(fields.items()) if re.match(r"(radio|checkbox|select)", k) and v)
    return re.sub(r"\s+", " ", plain(text)).strip()


def _item(i: dict) -> tuple:
    return (i.get("variation_id"), i.get("product_id"), (i.get("variation_info") or {}).get("name"),
            i.get("quantity"), (i.get("variation_info") or {}).get("retail_price"))


def combo_total(key: str) -> tuple[int, int] | None:
    """(số gói, tiền thu) đọc từ câu combo: "4 goi … 48k + 30k ship" → (4, 78000). Không rõ → None."""
    packs = re.findall(r"(\d+)\s*goi", key)
    prices = [int(a) * 1000 for a in re.findall(r"(\d{2,3})(?:\.000d|k\b)", key)]
    if len(packs) != 1 or not 1 <= len(prices) <= 2:
        return None
    return int(packs[0]), sum(prices)


def learn_combos(orders: list[dict], min_samples: int, min_share: float, sellable: set | None = None) -> dict:
    """{câu combo: cách Sale lên đơn} — chỉ nhận khi đủ mẫu, đa số áp đảo, và khớp số gói + tiền ghi trong câu."""
    seen = defaultdict(list)
    for o in orders:
        key = combo_key(note_fields(o.get("note")))
        # Sale gõ tay sản phẩm (không chọn từ danh mục) thì dòng hàng không có mã — POS từ chối đơn lên bằng dòng đó
        # ("Chưa có thông tin kho hàng", đơn 1134 ngày 17/12/2026). Chỉ học đơn dùng sản phẩm CÒN trong danh mục POS.
        items = o.get("items") or []
        usable = len(items) == 1 and items[0].get("variation_id") and (sellable is None or items[0]["variation_id"] in sellable)
        if key and usable and o["status"] not in (NEW, CANCELED, REMOVED):
            seen[key].append((_item(o["items"][0]), int(o.get("shipping_fee") or 0), bool(o.get("is_free_shipping")),
                              int(o.get("cod") or 0)))
    learned = {}
    for key, rows in seen.items():
        # Bầu theo thứ khách nhận và trả: sản phẩm + số gói + COD. Tách tiền hàng / ship thì mỗi Sale một kiểu
        # (48k + 30k hay 50k + 28k, cùng thu 78k) — không tính là bất đồng, lấy kiểu phổ biến nhất.
        # COD làm tròn nghìn khi bầu: combo 16 gói 159k POS chia giá lẻ từng gói nên Sale ra 159.008 / 159.024 / 159.040đ.
        total = combo_total(key)
        vote = lambda r: (r[0][:2], r[0][3], round(r[3], -3))
        winner, n = Counter(vote(r) for r in rows).most_common(1)[0]
        kinds = Counter(r for r in rows if vote(r) == winner)
        item, ship, free, cod = max(kinds, key=lambda r: (kinds[r], -abs(r[3] - total[1]) if total else 0))
        quantity = winner[1]
        if len(rows) >= min_samples and n / len(rows) >= min_share and total \
                and total[0] == quantity and abs(total[1] - cod) <= 1000 and quantity * (item[4] or 0) + ship == cod:
            learned[key] = {"item": item, "shipping_fee": ship, "is_free_shipping": free, "cod": cod}
    return learned


def held_variations(orders: list[dict], min_held: int) -> set:
    """Sản phẩm Sale đang giữ: từ `min_held` đơn ở "Chờ hàng" trở lên. Sale nhả ra là tự hết giữ."""
    n = Counter(i.get("variation_id") for o in orders if o["status"] == WAITING for i in o.get("items") or [])
    return {v for v, k in n.items() if k >= min_held}


def _time(s: str) -> datetime:
    return datetime.fromisoformat(s[:19])


def too_young(o: dict, cfg: dict, now: datetime) -> bool:
    return now - _time(o["inserted_at"]) < timedelta(minutes=cfg["min_age_minutes"])


def needs_review(new: list[dict], seen: dict, cfg: dict, now: datetime, clock: float) -> bool:
    """Có đáng quét đủ không: có đơn Mới đủ tuổi mà chưa xét (hoặc vừa bị sửa), hay đã lâu chưa xét lại đơn để Sale
    (combo mới học được, Sale nhả hàng giữ… làm quyết định đổi dù đơn không đổi)."""
    ready = [o for o in new if not too_young(o, cfg, now)]
    if not ready:
        return False
    known = seen.get("orders") or {}
    return clock - seen.get("at", 0) >= cfg["recheck_minutes"] * 60 \
        or any(known.get(str(o["id"])) != o["updated_at"] for o in ready)


def decide(o: dict, orders: list[dict], geo: VnGeo, combos: dict, held: set, cfg: dict, now: datetime) -> tuple[dict | None, str, Match | None]:
    """(thân PUT gửi POS, lý do, địa chỉ khớp). Thân None = để nguyên cho Sale."""
    fields = note_fields(o.get("note"))
    phone = vn_phone(o.get("bill_phone_number"))
    address = o.get("shipping_address") or {}
    age = now - _time(o["inserted_at"])

    def leave(why, m=None):
        return None, why, m

    if o["status"] != NEW:
        return leave("không còn ở trạng thái Mới")
    if not fields.get("link") or o.get("order_sources_name") != "Webcake":
        return leave("không phải đơn landing")
    if o.get("is_abandoned_order"):
        return leave("khách bỏ dở, chưa bấm gửi đơn")
    if o.get("items") or o.get("assigning_seller_id") or address.get("commune_id") or len(o.get("status_history") or []) > 1:
        return leave("Sale đang làm đơn này")
    if too_young(o, cfg, now):
        return leave("đơn vừa vào, chờ khách gửi lại / sửa")
    if age > timedelta(hours=cfg["max_age_hours"]):
        return leave("đơn cũ, Sale đã bỏ lại")
    if not phone:
        return leave("SĐT không hợp lệ")
    if o.get("duplicated_phone") or (o.get("customer") or {}).get("is_block"):
        return leave("POS báo trùng SĐT / khách bị chặn")
    since = _time(o["inserted_at"]) - timedelta(days=cfg["duplicate_days"])
    for x in orders:
        if x["id"] != o["id"] and x["status"] not in (CANCELED, REMOVED) and _time(x["inserted_at"]) >= since \
                and vn_phone(x.get("bill_phone_number")) == phone:
            return leave(f"khách đã có đơn {x['id']} gần đây")
    if any(v for k, v in fields.items() if k.startswith(("textarea", "text_")) and len(v) > 1):
        return leave("khách có lời nhắn riêng")
    raw = (address.get("address") or fields.get("address") or "").strip()
    if EXTRA_REQUEST.search(plain(raw)) or re.search(r"\d{9,}", re.sub(r"[ .]", "", raw)):
        return leave("ô địa chỉ có kèm yêu cầu khác / SĐT khác")
    combo = combos.get(combo_key(fields))
    if not combo:
        return leave("combo chưa có đủ đơn mẫu của Sale")
    variation, product, name, quantity, price = combo["item"]
    if variation in held:
        return leave(f"Sale đang giữ hàng: {name}")
    m = geo.resolve(raw)
    if not m.ok:
        return leave("địa chỉ: " + m.reason, m)
    body = {
        "status": CONFIRMED, "cod": combo["cod"], "shipping_fee": combo["shipping_fee"],
        "is_free_shipping": combo["is_free_shipping"],
        "shipping_address": {**address, **geo.shipping_fields(m)},
        "items": [{"variation_id": variation, "product_id": product, "quantity": quantity, "discount_each_product": 0,
                   "is_bonus_product": False, "is_discount_percent": False, "is_wholesale": False,
                   "one_time_product": False, "variation_info": {"name": name, "retail_price": price}}],
    }
    if cfg.get("assigning_seller_id"):
        body["assigning_seller_id"] = cfg["assigning_seller_id"]
    return body, "", m


def untouched(before: dict, after: dict) -> bool:
    """POS từ chối và đơn còn y nguyên (vẫn Mới, chưa có hàng, chưa chọn xã) — không hỏng gì, để Sale làm."""
    return after["status"] == NEW and not after.get("items") and not (after.get("shipping_address") or {}).get("commune_id") \
        and int(after.get("cod") or 0) == int(before.get("cod") or 0)


def mismatches(body: dict, saved: dict) -> list[str]:
    """Đọc lại đơn sau khi ghi: trường nào POS lưu khác điều đã gửi."""
    bad = [k for k in ("status", "cod", "shipping_fee") if int(saved.get(k) or 0) != int(body[k])]
    if [_item(i)[0] for i in saved.get("items") or []] != [i["variation_id"] for i in body["items"]] \
            or sum(i["quantity"] for i in saved["items"]) != body["items"][0]["quantity"]:
        bad.append("items")
    a, b = saved.get("shipping_address") or {}, body["shipping_address"]
    return bad + [f"shipping_address.{k}" for k in ("address", "province_id", "commune_id") if a.get(k) != b.get(k)]
