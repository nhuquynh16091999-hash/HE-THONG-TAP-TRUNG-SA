"""
DS GIAO TC lấy theo HÃNG VẬN CHUYỂN (Sỹ Anh chốt 29/11/2026) — ops/talpha_reports/carrier_delivery.py.

Chạy: python3 -m pytest tests/test_talpha_carrier_delivery.py -q

Canh ba việc: (1) hãng đã kết thúc thì tin hãng, kể cả khi POS ghi khác; (2) đơn không mang mã vận đơn
(Đài, Sing, Nhật) nối đúng kiện theo số điện thoại; (3) shop không có nguồn hãng giữ nguyên số theo POS.
"""
import collections
import json
import os
import sys
import uuid
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "ops" / "talpha_reports"))

import carrier_delivery as cd  # noqa: E402
from carrier_delivery import Order  # noqa: E402
from talpha_rules import RULES  # noqa: E402

RULES_MINI = {"tracking": {
    "order_match": {"phone_digits": 8, "max_gap_days": 7},
    "markets": {
        "_note": "ghi chú — không phải thị trường",
        "SG": {"store": "tracking_sg", "partner_market": "Singapore",
               "status_map": {"Đã giao thành công": "Delivered", "Đã hoàn": "Returned", "Xuất kho": "InTransit"}},
        "AE": {"store": "tracking_ae", "source": "pos", "pos_market": "AE", "provider": "weship"},
        "AEL": {"same_as": "AE", "store": "tracking_ael", "pos_market": "AEL"},
        "VN": {"store": "tracking_vn", "source": "pos", "pos_market": "VN", "provider": "pos"},
    },
}}
PartnerRow = collections.namedtuple("PartnerRow", "market tracking status phone cod order_date ship_date")
ReportRow = collections.namedtuple("ReportRow", "id shop_label cod cod_gtc")


def awb(code):
    return "{'updated_at': '2026-11-27T08:00:37', 'extend_code': '%s', 'partner_name': 'UAE EXP'}" % code


def weship(status):
    return {"status": status, "source": "weship"}


class TestMarketsConfig:
    def test_ldp_borrows_weship_from_uae_with_its_own_store(self):
        m = cd.tracking_markets(RULES_MINI)
        assert m["AEL"]["provider"] == "weship" and m["AEL"]["store"] == "tracking_ael"
        assert m["AE"]["store"] == "tracking_ae"
        assert "_note" not in m

    def test_taiwan_is_the_default_store(self):
        assert cd.tracking_markets(RULES_MINI)["TW"] == {
            "store": "tracking", "provider": "17track", "source": "tw_store", "partner_market": None, "status_map": {}}

    def test_real_rules_cover_every_shop(self):
        # Luật thật: mỗi shop đang bán có một nguồn giao hàng — thêm nước mới mà quên khai là DS giao TC nước đó
        # lặng lẽ quay về trạng thái ghi tay trên POS.
        m = cd.tracking_markets(RULES)
        assert m["AE"]["provider"] == "weship" and m["AEL"]["provider"] == "weship"
        assert m["AEL"]["store"] == "tracking_ael"
        assert m["VN"]["provider"] == "pos"
        assert m["SG"]["partner_market"] == "Singapore" and m["JP"]["partner_market"] == "Japan"
        assert m["SG"]["status_map"]["Đã giao thành công"] == "Delivered"
        assert m["TW"]["store"] == "tracking"
        assert cd.match_rules(RULES) == (8, 7)


class TestWeship:
    def _resolve(self, orders, statuses):
        return cd.resolve(orders, {"tracking_ae": {"statuses": statuses}}, {}, RULES_MINI)

    def test_carrier_delivered_counts_even_when_pos_still_says_shipped(self):
        # Đúng ca shop UAE LDP 29/11: WeShip báo 8 đơn đã giao, POS mới ghi 1.
        v = self._resolve([Order("AE", "38", "2026-11-27", 99.0, "DANG_GIAO", awb("VS1081318"))],
                          {"VS1081318": weship("Delivered")})[("AE", "38")]
        assert v.delivered and v.basis == "hang" and v.matched and not v.pos_delivered

    def test_carrier_returned_beats_pos_delivered(self):
        v = self._resolve([Order("AE", "39", "2026-11-27", 99.0, "GIAO_THANH_CONG", awb("VS1080001"))],
                          {"VS1080001": weship("Returned")})[("AE", "39")]
        assert not v.delivered and v.basis == "hang"

    def test_pos_decides_while_carrier_has_not_finished(self):
        orders = [Order("AE", "1", "2026-11-27", 99.0, "GIAO_THANH_CONG", awb("VS1080002")),    # hãng còn đang đi
                  Order("AE", "2", "2026-11-27", 99.0, "GIAO_THANH_CONG", ""),              # không có mã AWB
                  Order("AE", "3", "2026-11-27", 99.0, "DANG_GIAO", awb("VS1080003")),            # chưa ai kết thúc
                  Order("AE", "4", "2026-11-27", 99.0, "DA_XAC_NHAN", "")]
        r = self._resolve(orders, {"VS1080002": weship("OutForDelivery"), "VS1080003": weship("InTransit")})
        assert r[("AE", "1")].delivered and r[("AE", "1")].basis == "pos" and r[("AE", "1")].matched
        assert r[("AE", "2")].delivered and r[("AE", "2")].basis == "pos" and not r[("AE", "2")].matched
        assert not r[("AE", "3")].delivered and r[("AE", "3")].basis == "cho"
        assert not r[("AE", "4")].delivered

    def test_status_from_another_source_is_ignored(self):
        # Sổ có thể còn dòng không phải WeShip ghi — không được coi là lời của hãng.
        v = self._resolve([Order("AE", "5", "2026-11-27", 99.0, "DANG_GIAO", awb("VS1080005"))],
                          {"VS1080005": {"status": "Delivered", "source": "doi_tac"}})[("AE", "5")]
        assert not v.delivered and not v.matched

    def test_each_shop_reads_its_own_store(self):
        orders = [Order("AEL", "7", "2026-11-27", 99.0, "DANG_GIAO", awb("VS1080007"))]
        assert not cd.resolve(orders, {"tracking_ae": {"statuses": {"VS1080007": weship("Delivered")}}}, {}, RULES_MINI)[("AEL", "7")].delivered
        assert cd.resolve(orders, {"tracking_ael": {"statuses": {"VS1080007": weship("Delivered")}}}, {}, RULES_MINI)[("AEL", "7")].delivered


class TestPartnerSheetByPhone:
    def _resolve(self, orders, rows, statuses=None):
        return cd.resolve(orders, {"tracking_sg": {"statuses": statuses or {}}}, {"Singapore": rows}, RULES_MINI)

    def test_phone_written_differently_still_matches(self):
        assert cd.phone_key("+65 9123 4567", 8) == cd.phone_key("6591234567", 8) == "91234567"
        assert cd.phone_key("0912 345 678", 8) == cd.phone_key("886912345678", 8)
        assert cd.phone_key("12345", 8) == ""   # quá ngắn — không đủ chắc để nối
        orders = [Order("SG", "332", "2026-11-14", 59.9, "DA_XAC_NHAN", "", "+65 9123 4567")]
        rows = [PartnerRow("Singapore", "JT20263191967428", "Đã giao thành công", "6591234567", 59.9, "2026-11-14", "2026-11-15")]
        v = self._resolve(orders, rows)[("SG", "332")]
        assert v.delivered and v.basis == "hang" and v.matched

    def test_repeat_customer_each_parcel_goes_to_its_own_order(self):
        orders = [Order("SG", "100", "2026-11-03", 59.9, "DA_XAC_NHAN", "", "91234567"),
                  Order("SG", "120", "2026-11-12", 59.9, "DA_XAC_NHAN", "", "91234567")]
        rows = [PartnerRow("Singapore", "JT1", "Đã hoàn", "91234567", 59.9, "2026-11-03", None),
                PartnerRow("Singapore", "JT2", "Đã giao thành công", "91234567", 59.9, "2026-11-13", None)]
        r = self._resolve(orders, rows)
        assert not r[("SG", "100")].delivered and r[("SG", "100")].carrier_status == "Returned"
        assert r[("SG", "120")].delivered

    def test_redelivered_order_counts_once_as_delivered(self):
        # Giao lần đầu hỏng, 3PL gửi lại bằng kiện mới: hai kiện cùng về một đơn, một kiện giao được là đơn đã giao.
        orders = [Order("SG", "200", "2026-11-05", 59.9, "DA_XAC_NHAN", "", "98765432")]
        rows = [PartnerRow("Singapore", "JT5", "Đã hoàn", "98765432", 59.9, "2026-11-05", None),
                PartnerRow("Singapore", "JT6", "Đã giao thành công", "98765432", 59.9, "2026-11-09", None)]
        assert self._resolve(orders, rows)[("SG", "200")].delivered

    def test_same_day_duplicates_each_get_one_parcel(self):
        orders = [Order("SG", "301", "2026-11-06", 59.9, "DA_XAC_NHAN", "", "90001111"),
                  Order("SG", "302", "2026-11-06", 59.9, "DA_XAC_NHAN", "", "90001111")]
        rows = [PartnerRow("Singapore", "JT7", "Đã giao thành công", "90001111", 59.9, "2026-11-06", None),
                PartnerRow("Singapore", "JT8", "Đã giao thành công", "90001111", 59.9, "2026-11-06", None)]
        r = self._resolve(orders, rows)
        assert r[("SG", "301")].delivered and r[("SG", "302")].delivered

    def test_parcel_too_far_from_the_order_is_not_matched(self):
        orders = [Order("SG", "400", "2026-11-20", 59.9, "DA_XAC_NHAN", "", "95556666")]
        rows = [PartnerRow("Singapore", "JT9", "Đã giao thành công", "95556666", 59.9, "2026-11-01", None)]
        v = self._resolve(orders, rows)[("SG", "400")]
        assert not v.delivered and not v.matched

    def test_17track_wins_unless_partner_already_closed(self):
        orders = [Order("SG", "501", "2026-11-10", 59.9, "DA_XAC_NHAN", "", "91110001"),
                  Order("SG", "502", "2026-11-10", 59.9, "DA_XAC_NHAN", "", "91110002")]
        rows = [PartnerRow("Singapore", "JT-501", "Xuất kho", "91110001", 59.9, "2026-11-10", None),          # 17TRACK đã giao
                PartnerRow("Singapore", "JT 502", "Đã giao thành công", "91110002", 59.9, "2026-11-10", None)]  # 17TRACK còn trễ
        statuses = {"JT501": {"status": "Delivered", "source": "17track"},
                    "JT502": {"status": "InTransit", "source": "17track"}}
        r = self._resolve(orders, rows, statuses)
        assert r[("SG", "501")].delivered and r[("SG", "502")].delivered

    def test_unmatched_order_falls_back_to_pos(self):
        orders = [Order("SG", "600", "2026-11-10", 59.9, "GIAO_THANH_CONG", "", "97770000"),
                  Order("SG", "601", "2026-11-10", 59.9, "DA_XAC_NHAN", "", "97770001")]
        r = self._resolve(orders, [])
        assert r[("SG", "600")].delivered and r[("SG", "600")].basis == "pos"
        assert not r[("SG", "601")].delivered

    def test_order_of_a_neighbouring_month_keeps_its_parcel(self):
        # Kiện của đơn 31/10 không được rơi vào đơn 03/11 của cùng khách — vì thế đơn đọc rộng thêm hai đầu tháng.
        orders = [Order("SG", "90", "2026-10-31", 59.9, "DA_XAC_NHAN", "", "93334444"),
                  Order("SG", "95", "2026-11-03", 59.9, "DA_XAC_NHAN", "", "93334444")]
        rows = [PartnerRow("Singapore", "JT90", "Đã giao thành công", "93334444", 59.9, "2026-11-01", None)]
        r = self._resolve(orders, rows)
        assert r[("SG", "90")].delivered and not r[("SG", "95")].delivered


class TestTaiwanStore:
    def test_status_and_phone_come_from_the_tracking_store(self):
        store = {
            "partner": {"18183493": {"order_no": "T1934", "phone": "0912345678", "cod_local": 799, "order_date": "2026-11-12"},
                        "18183492": {"order_no": "T1935", "phone": "0987000111", "cod_local": 1399, "order_date": None, "ship_date": "2026-11-13"},
                        "X1": {"order_no": "T1", "phone": "", "cod_local": 1, "order_date": "2026-11-12"}},
            "statuses": {"18183493": {"status": "Delivered", "source": "17track"},
                         "18183492": {"status": "AvailableForPickup", "source": "doi_tac"}},
        }
        orders = [Order("TW", "690", "2026-11-12", 799.0, "DA_XAC_NHAN", "", "886912345678"),
                  Order("TW", "691", "2026-11-12", 1399.0, "DA_XAC_NHAN", "", "0987-000-111")]
        r = cd.resolve(orders, {"tracking": store}, {}, RULES_MINI)
        assert r[("TW", "690")].delivered and r[("TW", "690")].basis == "hang"
        assert not r[("TW", "691")].delivered and r[("TW", "691")].matched   # đang chờ khách lấy ở cửa hàng


class TestApplyToReportRows:
    def test_delivered_revenue_follows_the_carrier_and_other_shops_keep_pos(self):
        orders = [Order("AE", "1", "2026-11-27", 99.0, "DANG_GIAO", awb("VS1080001")),
                  Order("AE", "2", "2026-11-27", 99.0, "GIAO_THANH_CONG", awb("VS1080002")),
                  Order("VN", "9", "2026-11-27", 199000.0, "GIAO_THANH_CONG", "")]
        verdicts = cd.resolve(orders, {"tracking_ae": {"statuses": {"VS1080001": weship("Delivered"), "VS1080002": weship("Returned")}}}, {}, RULES_MINI)
        assert ("VN", "9") not in verdicts   # Việt Nam: POS nối thẳng J&T — trạng thái POS là của hãng
        rows = [ReportRow("1", "AE", 9900.0, 0), ReportRow("2", "AE", 9900.0, 9900.0), ReportRow("9", "VN", 199000.0, 199000.0)]
        new_rows, stats = cd.apply_to_orders(rows, verdicts)
        assert [r.cod_gtc for r in new_rows] == [9900.0, 0, 199000.0]
        assert stats["AE"]["don"] == 2 and stats["AE"]["giao_theo_hang"] == 1
        assert stats["AE"]["hang_giao_pos_chua_ghi"] == 1 and stats["AE"]["pos_ghi_giao_hang_bao_khac"] == 1
        assert stats["VN"]["theo_pos"] == 1 and not stats["VN"]["don"]


class TestLoadFromWarehouse:
    """Phần đọc kho số: ba câu SELECT (đơn POS, sổ vận đơn, bảng đối tác) → kết luận từng đơn."""

    def _fake_q(self, seen):
        SaleRow = collections.namedtuple("SaleRow", "id shop_label d cod status_category partner bill_phone_number")
        DocRow = collections.namedtuple("DocRow", "name content")

        def Q(sql):
            seen.append(sql)
            if "FROM sale_order" in sql:
                return [SaleRow("38", "AEL", "2026-11-27", 9900.0, "DANG_GIAO", awb("VS1081318"), "0501234567"),
                        SaleRow("332", "SG", "2026-11-14", 5990.0, "DA_XAC_NHAN", "", "+65 9123 4567")]
            if "FROM app_documents" in sql:
                return [DocRow("tracking_ael", {"statuses": {"VS1081318": weship("Delivered")}}),
                        DocRow("tracking_sg", json.dumps({"statuses": {}}))]     # nơi trả jsonb dạng chuỗi vẫn đọc được
            if "FROM partner_orders" in sql:
                return [PartnerRow("Singapore", "JT20263191967428", "Đã giao thành công", "6591234567", 59.9, "2026-11-14", None)]
            raise AssertionError(sql)
        return Q

    def test_reads_orders_stores_and_partner_rows(self):
        seen = []
        r = cd.load_carrier_delivery(self._fake_q(seen), "2026-11-01", "2026-11-29", RULES_MINI, "Asia/Ho_Chi_Minh",
                                     {"AEL": 100, "SG": 100})
        assert r[("AEL", "38")].delivered and r[("SG", "332")].delivered   # tiền SG 5990 / 100 = 59,9 khớp bảng đối tác
        orders_sql, stores_sql, partner_sql = seen
        # Đơn đọc rộng thêm 7 ngày hai đầu tháng; không hỏi shop Việt Nam (POS nối thẳng J&T).
        assert "DATE '2026-11-01' - 7" in orders_sql and "DATE '2026-11-29' + 7" in orders_sql
        assert "'AE'" in orders_sql and "'VN'" not in orders_sql
        assert "'tracking'" in stores_sql and "'tracking_ael'" in stores_sql and "'tracking_vn'" not in stores_sql
        assert "'Singapore'" in partner_sql

    @pytest.fixture
    def pg(self):
        url = os.environ.get("TALPHA_TEST_DATABASE_URL") or os.environ.get("DATABASE_URL")
        if not url:
            pytest.skip("chưa đặt DATABASE_URL — bỏ qua phần chạy trên Postgres thật")
        psycopg = pytest.importorskip("psycopg")
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        from sync.core.pg import run_migrations, get_connection
        try:
            conn = get_connection(url)
        except psycopg.OperationalError as e:
            pytest.skip(f"không nối được Postgres: {e}")
        schema = f"test_{uuid.uuid4().hex[:10]}"
        conn.execute(f"CREATE SCHEMA {schema}")
        conn.execute(f"SET search_path TO {schema}")
        run_migrations(conn)
        try:
            yield conn
        finally:
            conn.execute(f"DROP SCHEMA {schema} CASCADE")   # schema tạm của lần chạy này
            conn.close()

    def test_runs_on_real_postgres(self, pg):
        from functools import partial
        from report_data import run_select
        pg.execute("INSERT INTO sale_order (id, shop_label, status_category, cod, partner, bill_phone_number, inserted_at) VALUES "
                   "('38', 'AEL', 'DANG_GIAO', 9900, %s, '0501234567', '2026-11-27T08:00:00'), "
                   "('332', 'SG', 'DA_XAC_NHAN', 5990, '', '+65 9123 4567', '2026-11-14T03:00:00'), "
                   "('333', 'SG', 'HUY', 5990, '', '+65 9123 4567', '2026-11-14T04:00:00')", (awb("VS1081318"),))
        pg.execute("INSERT INTO app_documents (name, content) VALUES ('tracking_ael', %s::jsonb)",
                   (json.dumps({"statuses": {"VS1081318": weship("Delivered")}}),))
        pg.execute("INSERT INTO partner_orders (market, row_no, tracking, status, phone, cod, order_date) VALUES "
                   "('Singapore', 2, 'JT20263191967428', 'Đã giao thành công', '6591234567', 59.9, DATE '2026-11-14')")
        r = cd.load_carrier_delivery(partial(run_select, pg), "2026-11-01", "2026-11-29", RULES_MINI, "Asia/Ho_Chi_Minh",
                                     {"AEL": 100, "SG": 100})
        assert set(r) == {("AEL", "38"), ("SG", "332")}     # đơn huỷ không vào
        assert r[("AEL", "38")].delivered and r[("SG", "332")].delivered
