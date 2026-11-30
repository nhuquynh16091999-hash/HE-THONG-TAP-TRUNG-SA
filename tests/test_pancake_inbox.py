"""Hộp thư Pancake — phần thuần (sync/core/pancake_inbox.py): đọc dữ liệu Pancake chịu nhiều dạng, lật trang, page → nước.

Chạy: TALPHA_RULES="$PWD/config/talpha_rules.json" python3 -m pytest tests/test_pancake_inbox.py
"""
import os
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pytest

from sync.core import pancake_inbox as P

UTC = timezone.utc
PANCAKE_TS = Path(__file__).resolve().parent.parent / "dashboard-ui" / "src" / "lib" / "talpha" / "pancake.ts"


def dashboard_token_slots() -> int:
    """Số ô token Pancake dashboard cho nhập (PANCAKE_TOKEN_SLOTS) — bản Python phải bằng số này."""
    return int(re.search(r"PANCAKE_TOKEN_SLOTS = (\d+);", PANCAKE_TS.read_text(encoding="utf-8")).group(1))


class TestAccountTokenVars:
    def test_first_three_names_unchanged(self):
        # Khoá đã lưu trong api_credentials và cột pancake_pages.token_var mang đúng ba tên này.
        assert P.ACCOUNT_TOKEN_VARS[:3] == (
            "TALPHA_PANCAKE_API_TOKEN", "TALPHA_PANCAKE_API_TOKEN_2", "TALPHA_PANCAKE_API_TOKEN_3")

    def test_same_slots_as_dashboard(self):
        # Lệch là token nhập ở ô cuối trên trang không được lượt kéo hộp thư đọc.
        n = dashboard_token_slots()
        assert len(P.ACCOUNT_TOKEN_VARS) == n == 10
        assert P.ACCOUNT_TOKEN_VARS[-1] == f"TALPHA_PANCAKE_API_TOKEN_{n}"
        assert len(set(P.ACCOUNT_TOKEN_VARS)) == n


class TestParse:
    def test_ts_utc_without_zone(self):
        assert P.parse_ts("2026-11-16T09:08:04.102000") == datetime(2026, 11, 16, 9, 8, 4, 102000, tzinfo=UTC)
        assert P.parse_ts("2026-11-16T16:08:04+07:00") == datetime(2026, 11, 16, 9, 8, 4, tzinfo=UTC)
        assert P.parse_ts(1794554848) == datetime.fromtimestamp(1794554848, tz=UTC)
        assert P.parse_ts("") is None and P.parse_ts("không phải ngày") is None

    def test_conversation_with_from_and_phones(self):
        c = P.normalize_conversation({
            "id": "1234_5678", "type": "INBOX", "from": {"id": "5678", "name": "Nguyễn Văn A"},
            "recent_phone_numbers": [{"phone_number": "0912 345 678"}, {"phone_number": "0912345678"}],
            "snippet": "Còn hàng không shop?", "tags": [{"id": 3, "text": "Chốt"}],
            "inserted_at": "2026-11-15T01:00:00", "updated_at": "2026-11-16T09:00:00",
        })
        assert c["conversation_id"] == "1234_5678" and c["customer_name"] == "Nguyễn Văn A" and c["customer_id"] == "5678"
        assert c["phone_numbers"] == ["0912345678"]
        assert c["tags"] == ["Chốt"] and c["snippet"] == "Còn hàng không shop?"
        assert c["updated_at"] == datetime(2026, 11, 16, 9, tzinfo=UTC)

    def test_conversation_customers_fallback_and_missing_fields(self):
        c = P.normalize_conversation({"id": 9, "customers": [{"name": "B", "fb_id": "77"}],
                                      "last_message": {"message": "hi"}, "inserted_at": "2026-11-10T00:00:00"})
        assert (c["customer_name"], c["customer_id"], c["snippet"]) == ("B", "77", "hi")
        assert c["updated_at"] == datetime(2026, 11, 10, tzinfo=UTC), "thiếu updated_at → dùng inserted_at"
        assert c["phone_numbers"] == [] and c["tags"] == []

    def test_message_from_page_attachments_html(self):
        m = P.normalize_message({"id": "m1", "from": {"id": "1234", "name": "Shop"}, "message": "<div>Dạ <b>còn</b> ạ</div>",
                                 "attachments": [{"type": "image", "payload": {"url": "https://x/a.jpg"}}, {"type": "sticker"}],
                                 "inserted_at": "2026-11-16T09:01:00"}, page_id="1234")
        assert m["from_page"] is True and m["body"] == "Dạ còn ạ"
        assert m["attachments"] == [{"type": "image", "url": "https://x/a.jpg", "name": None}]
        k = P.normalize_message({"id": "m2", "from": {"id": "5678", "name": "A"}, "original_message": "ok"}, page_id="1234")
        assert k["from_page"] is False and k["body"] == "ok" and k["sent_at"] is None


    def test_real_shape_17_11(self):
        """Dạng đo trên tài khoản có gói cước (17/11/2026): from = mã Facebook, customers[].id = mã khách PANCAKE (API tin
        bắt buộc); message là HTML, original_message chữ trơn giữ xuống dòng; system_message chỉ có chữ."""
        c = P.normalize_conversation({"id": "p_1", "type": "INBOX", "from": {"id": "fb9", "name": "Lan"},
                                      "customers": [{"id": "uuid-9", "fb_id": "fb9", "name": "Lan"}],
                                      "updated_at": "2026-11-16T03:12:00.000000"})
        assert (c["customer_id"], c["pancake_customer_id"]) == ("fb9", "uuid-9")
        assert P.normalize_conversation({"id": "x", "from": {"id": "1", "name": "A"}})["pancake_customer_id"] is None
        m = P.normalize_message({"id": "m", "message": "<div>Dòng 1</div><div>Dòng 2</div>",
                                 "original_message": "Dòng 1\nDòng 2",
                                 "attachments": [{"type": "photo", "url": "https://x/p.jpg", "image_data": {"width": 1}},
                                                 {"type": "system_message", "message": "đã gán"}]}, page_id="1")
        assert m["body"] == "Dòng 1\nDòng 2"
        assert m["attachments"] == [{"type": "photo", "url": "https://x/p.jpg", "name": None}], "system_message không phải tệp"
        sysm = P.normalize_message({"id": "s", "message": "", "original_message": "",
                                    "attachments": [{"type": "system_message", "message": "Khách bấm Bắt đầu"}]}, page_id="1")
        assert sysm["body"] == "Khách bấm Bắt đầu"

    def test_html_to_text(self):
        assert P.html_to_text("<div>A &amp; B</div><div>C<br>D</div>") == "A & B\nC\nD"
        assert P.html_to_text("<div></div><div></div><div></div><div>x</div>") == "x"
        assert P.html_to_text("") == ""


class TestPaging:
    def test_stop_when_batch_reaches_floor(self):
        floor = datetime(2026, 11, 16, 8, tzinfo=UTC)
        newer = [{"updated_at": datetime(2026, 11, 16, 9, tzinfo=UTC)}]
        mixed = newer + [{"updated_at": datetime(2026, 11, 16, 7, tzinfo=UTC)}]
        assert P.batch_reaches(newer, floor) is False
        assert P.batch_reaches(mixed, floor) is True
        assert P.batch_reaches([], floor) is True, "hết hội thoại"


class TestPageMarket:
    def test_camp_page_name_wins_then_suffix_code(self):
        pages = [{"id": 1, "name": "𝑳𝒖𝒙𝒆𝒐𝒓𝒂 Gold Jewelry JP"}, {"id": 2, "name": "Lucky Charm Store SG"},
                 {"id": 3, "name": "Prime Leather Japan"}, {"id": 4, "name": "Shop chưa chạy"}]
        camp_pages = [("Luxeora Gold Jewelry JP", "JP"), ("luxeora gold jewelry jp", "JP"), ("Luxeora Gold Jewelry JP", "TW")]
        m = P.page_market_map(pages, camp_pages, ["TW", "SG", "AE", "JP", "VN"])
        assert m == {"1": "JP", "2": "SG"}, "Japan ở đuôi là tên hàng, không phải mã nước; page không camp, không mã → không gán"


# ─── Phần cần Postgres thật (tự bỏ qua khi chưa đặt DATABASE_URL) — schema tạm riêng, không đụng bảng thật ───

@pytest.fixture
def pg():
    url = os.environ.get("TALPHA_TEST_DATABASE_URL") or os.environ.get("DATABASE_URL")
    if not url:
        pytest.skip("chưa đặt DATABASE_URL — bỏ qua phần chạy trên Postgres thật")
    psycopg = pytest.importorskip("psycopg")
    from sync.core.pg import get_connection, run_migrations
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


class TestPageMarketOverride:
    """Nước chọn tay ở AI Chatbot (pancake_pages.market_override, migration 0015) — vòng kéo hộp thư không được ghi đè."""

    def market(self, conn, pid="p1"):
        return conn.execute("SELECT market, market_override FROM pancake_pages WHERE page_id = %s", (pid,)).fetchone()

    def test_manual_market_survives_inbox_sync(self, pg):
        from sync.talpha.pancake_inbox_sync import save_page
        save_page(pg, "p1", "Almira Royal Jewels", "facebook", None, "TALPHA_PANCAKE_API_TOKEN")
        assert self.market(pg) == (None, None), "camp lệch quy ước → chưa gán nước"
        pg.execute("UPDATE pancake_pages SET market_override = 'AE', market = 'AE' WHERE page_id = 'p1'")
        save_page(pg, "p1", "Almira Royal Jewels", "facebook", None, "TALPHA_PANCAKE_API_TOKEN", synced=True)
        assert self.market(pg) == ("AE", "AE"), "lượt kéo sau (luật tự gán ra None) giữ nước chọn tay"
        save_page(pg, "p1", "Almira Royal Jewels", "facebook", "TW", "TALPHA_PANCAKE_API_TOKEN")
        assert self.market(pg) == ("AE", "AE"), "luật tự gán ra nước khác cũng không thắng nước chọn tay"

    def test_auto_market_when_no_override(self, pg):
        from sync.talpha.pancake_inbox_sync import save_page
        save_page(pg, "p1", "Luxeora JP", "facebook", "JP", "TALPHA_PANCAKE_API_TOKEN")
        pg.execute("UPDATE pancake_pages SET market_override = NULL WHERE page_id = 'p1'")   # bỏ chọn tay
        save_page(pg, "p1", "Luxeora JP", "facebook", "TW", "TALPHA_PANCAKE_API_TOKEN")
        assert self.market(pg) == ("TW", None), "không chọn tay → theo luật tự gán như cũ"
