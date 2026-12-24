"""Tự xác nhận đơn landing Việt Nam: đọc địa chỉ khách gõ + luật để lại cho Sale. Không gọi POS."""
import json
from datetime import datetime

import pytest

from sync.core.vn_address import VnGeo, vn_phone
from sync.talpha import auto_confirm
from sync.talpha.auto_confirm_rules import decide, held_variations, learn_combos, mismatches, needs_review, tagged_wrong, untouched

GEO = VnGeo({
    "P": [{"id": "811", "name": "Bến Tre", "new_id": "84_VN130"}, {"id": "84_VN130", "name": "Vĩnh Long"},
          {"id": "101", "name": "Hà Nội", "new_id": "84_VN101"}, {"id": "84_VN101", "name": "Hà Nội"},
          {"id": "701", "name": "Hồ Chí Minh", "new_id": "84_VN129"}, {"id": "84_VN129", "name": "Hồ Chí Minh"},
          {"id": "215", "name": "Thái Nguyên", "new_id": "84_VN110"}, {"id": "84_VN110", "name": "Thái Nguyên"}],
    "D": [{"id": "81103", "name": "Huyện Châu Thành", "province_id": "811"}, {"id": "81109", "name": "Huyện Giồng Trôm", "province_id": "811"},
          {"id": "10121", "name": "Quận Nam Từ Liêm", "province_id": "101"}, {"id": "70107", "name": "Quận 6", "province_id": "701"},
          {"id": "70108", "name": "Quận 8", "province_id": "701"}, {"id": "21501", "name": "Thành phố Thái Nguyên", "province_id": "215"},
          {"id": "21502", "name": "Huyện Phú Bình", "province_id": "215"}],
    "C": [{"id": "8110305", "name": "Xã An Khánh", "district_id": "81103", "province_id": "811", "new_id": None},
          {"id": "8110307", "name": "Xã Phú Túc", "district_id": "81103", "province_id": "811", "new_id": "84_P"},
          {"id": "84_P", "name": "Xã Phú Túc", "district_id": None, "province_id": "84_VN130"},
          {"id": "1012101", "name": "Phường Mỹ Đình 1", "district_id": "10121", "province_id": "101", "new_id": "84_M"},
          {"id": "84_M", "name": "Phường Từ Liêm", "district_id": None, "province_id": "84_VN101"},
          {"id": "7010709", "name": "Phường 9", "district_id": "70107", "province_id": "701", "new_id": "84_B"},
          {"id": "7010809", "name": "Phường 9", "district_id": "70108", "province_id": "701", "new_id": "84_C"},
          {"id": "84_B", "name": "Phường Bình Tây", "district_id": None, "province_id": "84_VN129"},
          {"id": "84_C", "name": "Phường Chánh Hưng", "district_id": None, "province_id": "84_VN129"},
          {"id": "2150101", "name": "Phường Tân Long", "district_id": "21501", "province_id": "215", "new_id": "84_T"},
          {"id": "84_T", "name": "Phường Quan Triều", "district_id": None, "province_id": "84_VN110"},
          {"id": "84_V", "name": "Phường Vạn Xuân", "district_id": None, "province_id": "84_VN110"},
          # Tên trùng: hai xã cũ Tân Cương ở hai huyện, nhập vào hai xã mới khác nhau, một trong đó cũng tên Tân Cương.
          {"id": "2150102", "name": "Xã Tân Cương", "district_id": "21501", "province_id": "215", "new_id": "84_N"},
          {"id": "2150201", "name": "Xã Tân Cương", "district_id": "21502", "province_id": "215", "new_id": "84_T"},
          {"id": "84_N", "name": "Xã Tân Cương", "district_id": None, "province_id": "84_VN110"}],
})


@pytest.mark.parametrize("raw, commune, street, style", [
    ("93 ấp An Thạnh xã An Khánh huyện Châu Thành tỉnh Bến Tre", "8110305", "93 ấp An Thạnh", "cũ"),
    ("Ap 2.xa phu tuc.chau thanh.ben tre", "8110307", "Ap 2", "cũ"),
    ("Ấp 2 xã Phú Túc tỉnh Vĩnh Long", "84_P", "Ấp 2", "mới"),                      # kiểu mới: không huyện, tỉnh mới
    ("Ấp 2 xã Phú Túc, Bến Tre cũ", "84_P", "Ấp 2", "lẫn"),                         # xã mới + tỉnh cũ
    ("Ấp 2 xã Phú Túc, Châu Thành, Vĩnh Long", "8110307", "Ấp 2", "cũ"),            # huyện cũ + tỉnh mới
    ("431 lê quang sung F9 Q6 tp hcm", "7010709", "431 lê quang sung", "cũ"),
    ("431 lê quang sung. P 9. Q 6. TP HCM", "7010709", "431 lê quang sung", "cũ"),
    ("119 phường Mỹ Đình 1 Nam Từ Liêm HN", "1012101", "119", "cũ"),
    # ── nới 19/12/2026 (chấm trên 778 đơn Sale đã xác nhận: nhận 477 → 543 đơn, không thêm đơn nào sai xã) ──
    ("xóm 3 xã Tân Cương tỉnh Thái Nguyên", "84_N", "xóm 3", "mới"),               # kiểu mới → xã mới, dù xã cũ trùng tên
    ("xóm 3 xã Tân Cương huyện Phú Bình Thái Nguyên", "2150201", "xóm 3", "cũ"),    # có huyện thì vẫn theo huyện
    ("Ấp 2 Phú Túc Châu Thành", "8110307", "Ấp 2", "cũ"),                           # không chữ xã, huyện đứng liền sau
    ("khu 6 Phú Túc Bến Tre", "84_P", "khu 6", "lẫn"),                              # số thuộc về "khu", không phải số nhà
    ("Ấp 7phu tuc chau thanh ben tre", "8110307", "Ấp 7", "cũ"),                    # chữ dính số
    ("12 Lê Lợi T T Phú Túc Châu Thành Bến Tre", "8110307", "12 Lê Lợi", "cũ"),     # "T T" = thị trấn
    ("Chợ Phú Túc, xã Phú Túc, Châu Thành, Bến Tre", "8110307", "Chợ Phú Túc", "cũ"),   # tên nhắc hai lần (đơn 1191)
    ("xã An Khánh huyện Châu Thành Bến Tre", "8110305", "xã An Khánh huyện Châu Thành Bến Tre", "cũ"),   # chỉ có tên xã
])
def test_read_address(raw, commune, street, style):
    m = GEO.resolve(raw)
    assert (m.ok, m.commune["id"], m.street, m.style) == (True, commune, street, style)


@pytest.mark.parametrize("raw", [
    "", "gọi cho tôi", "xã An Khánh", "Bến Tre",
    "12 F9 tp hcm",                                                    # phường 9 của quận nào?
    "Ấp 2 xã An Khánh huyện Giồng Trôm Bến Tre",                       # xã không thuộc huyện khách ghi
    "Ấp 2 xã An Khánh, Hà Nội",                                        # xã không thuộc tỉnh khách ghi
    "457 Phú Túc Bến Tre",                                             # số nhà + tên trơ: là tên đường
    "xóm 3 xã Tân Cương Thái Nguyên cũ",                               # ghi rõ "cũ" mà không có huyện: xã Tân Cương nào?
    "xóm 3 Châu tp Bến Tre",                                           # chữ bung từ viết tắt không ghép thành tên xã
    "153 kênh An Khánh phường Lạ huyện Châu Thành Bến Tre",            # chữ phường đi với tên khác
    "tổ 5 Tân Long phường Vạn Xuân Thái Nguyên",                       # hai xã cùng tỉnh, không có huyện phân xử
])
def test_unsure_address_is_left(raw):
    assert not GEO.resolve(raw).ok


def test_text_after_commune_is_kept():
    raw = "Ấp 2 xã An Khánh huyện Châu Thành Bến Tre gần chợ đầu mối"
    assert GEO.resolve(raw).street == raw


def test_phone():
    assert [vn_phone(x) for x in ("+84912345678", "0912345678", "091234567", "", None)] == ["0912345678"] * 2 + [None] * 3


CFG = {"min_age_minutes": 5, "max_age_hours": 24, "duplicate_days": 14}
NOW = datetime(2026, 12, 17, 4, 0)
COMBO = "[4 gói Bí Siêu Nụ giá: 48k + 30k phí ship]"


def order(i, **kw):
    return {"id": i, "status": 0, "inserted_at": "2026-12-17T03:30:00.0", "order_sources_name": "Webcake", "bill_phone_number": "+84912345678",
            "note": f"address: x,\r\ncheckbox_group_1: {COMBO},\r\nlink: https://a.vn/b\r\nOrder ID: 1", "items": [], "customer": {},
            "shipping_address": {"address": "93 ấp An Thạnh xã An Khánh huyện Châu Thành tỉnh Bến Tre", "full_name": "A", "phone_number": "+84912345678"},
            "status_history": [{}], **kw}


def sale(i, price=12000, ship=30000, qty=4, cod=78000, status=3, phone="0900000000"):
    item = {"variation_id": "V", "product_id": "P", "quantity": qty, "variation_info": {"name": "Bí", "retail_price": price}}
    return order(i, items=[item], shipping_fee=ship, cod=cod, status=status, bill_phone_number=phone, is_free_shipping=False)


SAMPLES = [sale(1), sale(2), sale(3, 12500, 28000)]


def run(o, others=(), held=frozenset()):
    return decide(o, SAMPLES + list(others), GEO, learn_combos(SAMPLES, 3, .7), held, CFG, NOW)


def test_sure_order_is_confirmed():
    body, why, _ = run(order(9))
    assert why == "" and body["status"] == 1 and body["cod"] == 78000 and body["shipping_fee"] == 30000
    assert body["items"][0]["quantity"] == 4 and body["shipping_address"]["commune_id"] == "8110305"
    assert body["shipping_address"]["phone_number"] == "+84912345678"                  # giữ nguyên tên, SĐT khách


@pytest.mark.parametrize("change", [
    {"status": 11}, {"is_abandoned_order": True}, {"items": [{}]}, {"assigning_seller_id": "s"}, {"status_history": [{}, {}]},
    {"inserted_at": "2026-12-17T03:58:00.0"}, {"inserted_at": "2026-12-15T03:00:00.0"}, {"bill_phone_number": "123"},
    {"duplicated_phone": True}, {"order_sources_name": "Facebook"}, {"note": "link: a\ncheckbox_group_1: [4 gói Lạ giá: 48k + 30k ship]"},
    {"note": f"textarea_input_1: màu đỏ,\ncheckbox_group_1: {COMBO}\nlink: a"},
    {"shipping_address": {"address": "mua 3 gói, ấp 2 xã An Khánh huyện Châu Thành Bến Tre"}},
])
def test_everything_else_is_left_for_sale(change):
    body, why, _ = run(order(9, **change))
    assert body is None and why


def test_repeat_customer_and_held_product():
    assert run(order(9), [sale(8, phone="0912345678")])[0] is None
    assert run(order(9), [sale(8, phone="0912345678", status=6)])[0] is not None          # đơn trước đã huỷ thì không tính
    held = held_variations([sale(i, status=11) for i in range(3)], 3)
    assert held == {"V"} and run(order(9), held=held)[0] is None


def test_customer_who_refused_before_is_left_for_a_call():
    cfg = {**CFG, "hold_returned_phone": True}
    old = {"inserted_at": "2026-11-12T03:00:00.0"}                                       # ngoài hạn trùng đơn 14 ngày

    def why(prev, cfg=cfg):
        return decide(order(9), SAMPLES + [prev], GEO, learn_combos(SAMPLES, 3, .7), set(), cfg, NOW)[1]
    returning = {"extend_update": [{"status": "Giao hàng không thành công"}, {"status": "Chuyển hoàn"}]}
    mine = {"phone": "0912345678"}
    assert "gọi khách" in why({**sale(8, status=5, **mine), **old}) and "gọi khách" in why({**sale(8, status=4, **mine), **old})
    assert "gọi khách" in why({**sale(8, status=2, **mine), **old, "partner": returning})  # POS chưa kịp đổi trạng thái
    assert why({**sale(8, status=3, **mine), **old, "partner": None}) == ""                # lần trước nhận hàng
    assert why({**sale(8, status=6, **mine), **old, "partner": returning}) == ""           # đơn huỷ không tính
    assert why({**sale(8, status=5, phone="0987654321"), **old}) == ""                     # khách khác
    assert why({**sale(8, status=5, **mine), **old}, CFG) == ""                            # nước không bật luật


def test_province_with_many_returns_is_left_for_a_call():
    def why(provinces, address="93 ấp An Thạnh xã An Khánh huyện Châu Thành tỉnh Bến Tre"):
        o = order(9, shipping_address={"address": address})
        return decide(o, SAMPLES, GEO, learn_combos(SAMPLES, 3, .7), set(), {**CFG, "hold_provinces": provinces}, NOW)[1]
    assert "gọi khách" in why(["Bến Tre"]) and why(["Hà Nội"]) == "" and why([]) == ""
    assert "gọi khách" in why(["Vĩnh Long"], "Ấp 2 xã Phú Túc tỉnh Vĩnh Long")              # tên tỉnh sau sáp nhập


def test_call_first_reason_wins_over_other_reasons():
    cfg = {**CFG, "hold_returned_phone": True, "hold_provinces": ["Bến Tre"]}

    def why(o, *prev):
        return decide(o, SAMPLES + list(prev), GEO, learn_combos(SAMPLES, 3, .7), set(), cfg, NOW)[1]
    far = {"address": "ấp 2 xã Phú Túc Hà Nội"}
    assert "từng không nhận" in why(order(9, duplicated_phone=True, shipping_address=far), sale(8, status=5, phone="0912345678"))
    assert "tỉnh hay hoàn" in why(order(9, shipping_address={"address": "chợ gì đó, bến tre"}))      # không đọc ra xã
    assert "gọi khách" not in why(order(9, shipping_address=far))


def pos_run(monkeypatch, tmp_path, waiting, on_put=lambda o, body: o.update(body), tags=()):
    """Chạy cả lượt run_market trên một POS giả giữ trạng thái."""
    store, all_tags, writes = {o["id"]: o for o in waiting}, list(tags), []

    def call(method, path, key="", **kw):
        if path.endswith("/orders/tags"):
            if method == "POST":
                writes.append("POST thẻ")
                all_tags.append({"id": 90, "name": kw["json"]["name"]})
                return {"data": all_tags[-1]}
            return {"data": all_tags}
        if path.endswith("/orders"):
            return {"data": list(store.values())}
        o = store[int(path.rsplit("/", 1)[1])]
        if method == "PUT":
            writes.append((o["id"], kw["json"]))
            on_put(o, kw["json"])
            o["updated_at"] = "sau"
        return {"data": json.loads(json.dumps(o))}
    for name, value in {"call": call, "load_geo": lambda d: GEO, "sellable_variations": lambda s, k: {"V"},
                        "fetch_orders": lambda *a: SAMPLES + json.loads(json.dumps(list(store.values()))),
                        "OFF_FILE": str(tmp_path / "off"), "LOG_FILE": str(tmp_path / "log"), "SEEN_FILE": str(tmp_path / "seen")}.items():
        monkeypatch.setattr(auto_confirm, name, value)
    monkeypatch.setattr(auto_confirm.time, "sleep", lambda s: None)
    monkeypatch.setattr(auto_confirm, "too_young", lambda *a: False)
    cfg = {**CFG, "recheck_minutes": 0, "learn_days": 60, "geo_max_age_days": 30, "combo_min_samples": 3, "combo_min_share": .7,
           "held_min_orders": 3, "max_per_run": 20, "max_age_hours": 10 ** 6, "min_age_minutes": 0,
           "hold_provinces": ["Bến Tre"], "call_first_tag": "Gọi trước khi gửi"}
    rc = auto_confirm.run_market("VN", {"key": "k", "shop_id": "1"}, cfg, False)
    return rc, store, writes, (tmp_path / "off").exists()


def test_held_order_gets_the_tag_once_and_stays_new(monkeypatch, tmp_path):
    held = order(9, updated_at="a", tags=[{"id": 8, "name": "Hẹn gọi"}])
    rc, store, writes, stopped = pos_run(monkeypatch, tmp_path, [held])
    assert (rc, stopped, store[9]["status"]) == (0, False, 0)
    assert [t["id"] for t in store[9]["tags"]] == [8, 90]                                 # giữ thẻ cũ
    assert writes == ["POST thẻ", (9, {"tags": [{"id": 8, "name": "Hẹn gọi"}, {"id": 90, "name": "Gọi trước khi gửi"}]})]
    assert json.loads((tmp_path / "seen").read_text())["VN"]["orders"] == {"9": "sau"}    # khỏi quét lại vì chính mình sửa
    assert pos_run(monkeypatch, tmp_path, [store[9]])[2] == []                            # đã có thẻ thì thôi


def test_tag_not_saved_is_only_reported_but_damage_stops_the_job(monkeypatch, tmp_path):
    rc, _, _, stopped = pos_run(monkeypatch, tmp_path, [order(9, updated_at="a")], on_put=lambda o, b: None)
    assert (rc, stopped) == (0, False) and "không gắn được thẻ" in (tmp_path / "log").read_text()
    rc, _, _, stopped = pos_run(monkeypatch, tmp_path, [order(9, updated_at="a")], on_put=lambda o, b: o.update(b, cod=5))
    assert (rc, stopped) == (1, True)
    assert tagged_wrong(order(9), order(9, tags=[{"id": 90}]), 90) == []


def test_seller_is_assigned_when_configured():
    assert "assigning_seller_id" not in run(order(9))[0]
    body = decide(order(9), SAMPLES, GEO, learn_combos(SAMPLES, 3, .7), set(), {**CFG, "assigning_seller_id": "T"}, NOW)[0]
    assert body["assigning_seller_id"] == "T"


def test_combo_must_match_its_own_text():
    assert learn_combos([sale(i, qty=8, price=12375, ship=0, cod=99000) for i in range(5)], 3, .7) == {}


def test_combo_with_odd_cod_is_learned_from_two_orders():
    """16 gói 159k: POS chia giá lẻ nên mỗi đơn Sale lệch nhau vài chục đồng — vẫn là một cách lên đơn."""
    def big(i, price, cod):
        o = sale(i, qty=16, price=price, ship=0, cod=cod)
        return {**o, "note": o["note"].replace(COMBO, "[16 gói Bí Siêu Nụ giá: 159k + free ship]")}
    learned = learn_combos([big(1, 9940, 159040), big(2, 9940, 159040), big(3, 9938, 159008)], 2, .7)
    assert [c["cod"] for c in learned.values()] == [159040]
    assert learn_combos([big(1, 9940, 159040)], 2, .7) == {}                               # một đơn mẫu thì chưa đủ


def test_hand_typed_or_removed_products_are_not_learned():
    typed = [{**s, "items": [{**s["items"][0], "variation_id": None}]} for s in SAMPLES]
    assert learn_combos(typed, 3, .7) == {}
    assert learn_combos(SAMPLES, 3, .7, sellable={"khác"}) == {} and learn_combos(SAMPLES, 3, .7, sellable={"V"})


def test_rejected_order_left_as_is_does_not_stop_the_job():
    o = order(9)
    assert untouched(o, {**o}) and not untouched(o, {**o, "items": [{}]}) and not untouched(o, {**o, "status": 1})


def test_full_scan_only_when_something_changed():
    cfg = {**CFG, "recheck_minutes": 10}
    old, young = {**order(9), "updated_at": "a"}, {**order(10, inserted_at="2026-12-17T03:58:00.0"), "updated_at": "b"}
    seen = {"at": 1000, "orders": {"9": "a"}}
    assert not needs_review([], {}, cfg, NOW, 1000)
    assert needs_review([old], {}, cfg, NOW, 1000)                                      # chưa xét bao giờ
    assert not needs_review([old, young], seen, cfg, NOW, 1020)                        # đã xét + đơn quá mới
    assert needs_review([{**old, "updated_at": "c"}], seen, cfg, NOW, 1020)             # đơn vừa bị sửa
    assert needs_review([old], seen, cfg, NOW, 1000 + 600)                              # tới hạn xét lại


def test_read_back():
    body = run(order(9))[0]
    assert mismatches(body, {**body}) == []
    assert "status" in mismatches(body, {**body, "status": 0})


class FakeReply:
    def __init__(self, status, body):
        self.status_code, self.ok, self._body = status, status < 400, body

    def json(self):
        return self._body


def fake_pos(monkeypatch, *replies):
    """POS trả lần lượt từng câu; trả về danh sách lời gọi đã nhận."""
    left, calls = list(replies), []

    def request(method, url, **kw):
        calls.append(method)
        return left.pop(0)
    monkeypatch.setattr(auto_confirm.requests, "request", request)
    monkeypatch.setattr(auto_confirm.time, "sleep", lambda s: None)
    return calls


@pytest.mark.parametrize("status, body", [(500, "Internal error api_key=K1"), (502, ["x"]), (500, None), (200, "ok")])
def test_pos_reply_that_is_not_an_object_is_a_pos_error(monkeypatch, status, body):
    """24/12/2026: POS báo lỗi bằng một chuỗi → 'str' object has no attribute 'get', cả lượt sập."""
    calls = fake_pos(monkeypatch, *[FakeReply(status, body)] * 4)
    with pytest.raises(auto_confirm.PosError) as e:
        auto_confirm.call("GET", "/x", "K1")
    assert len(calls) == 4 and f"HTTP {status}" in str(e.value) and "K1" not in str(e.value)


def test_read_recovers_after_a_text_error(monkeypatch):
    fake_pos(monkeypatch, FakeReply(500, "Internal error"), FakeReply(200, {"data": [1]}))
    assert auto_confirm.call("GET", "/x", "K1") == {"data": [1]}


def test_text_error_on_write_still_reads_the_order_back(monkeypatch):
    live = order(9, updated_at="a")
    calls = fake_pos(monkeypatch, FakeReply(200, {"data": live}), FakeReply(500, "Internal error"), FakeReply(200, {"data": dict(live)}))
    assert auto_confirm.confirm("1", "K1", live, {"status": 1}).startswith("từ chối")
    assert calls == ["GET", "PUT", "GET"]
