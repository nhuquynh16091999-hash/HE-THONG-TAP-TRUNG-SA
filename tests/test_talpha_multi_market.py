"""
Ba thị trường — Đài Loan · Singapore · UAE (Sỹ Anh chốt 15/09/2026).

Chạy: python3 -m pytest tests/test_talpha_multi_market.py -q

Canh luật gán nước cho chi tiêu quảng cáo: ô đầu tên campaign là nước; tên cũ không ghi
nước vẫn tính Đài nhưng phải nhận ra được để cảnh báo.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "ops" / "talpha_reports"))

from talpha_rules import (  # noqa: E402
    norm_nv, norm_pos_nv, credited_marketer, MARKET_OWNER,
    campaign_market, RATE, MONEY_DIV, ACTIVE_MARKETS, CURRENCY_SYMBOL, NO_TEST_MARKETS, is_test,
    cost_price_vnd, COST_RATE_RMB_VND, RULES,
)


class TestMarketFromCampaignName:
    def test_first_cell_is_market(self):
        assert campaign_market("TW/LOC/PHI/042-BLACK/TaiwanPrimeLeather/2808") == ("Taiwan", "o_dau")
        assert campaign_market("SG/LOC/PHI/042-BLACK/LuxeGold/1509") == ("Singapore", "o_dau")
        assert campaign_market("AE/THAI/PHI/040-VONGVANG1/LumoraJewelry/1509") == ("UAE", "o_dau")

    def test_japan(self):
        # 08/10/2026: camp Nhật đầu tiên — trước khi khai JP, cả hai bị tính về Đài.
        assert campaign_market("JP/THANG/PHI/002-ATTL/Lucky Charm JP/08-10") == ("Japan", "o_dau")
        assert campaign_market("JP/THƯƠNG/PHI/011/Lucky Silver JP/08-10") == ("Japan", "o_dau")
        # Tên trang có chữ Japan/JP KHÔNG phải ô nước.
        assert campaign_market("TW/THƯƠNG/PHI/042/Japan Prime Leather/6-10")[0] == "Taiwan"
        # 09/10/2026 nối shop POS "JAPAN" 1022115860 — đang bán, POS lưu nguyên yên.
        assert "Japan" in ACTIVE_MARKETS and MONEY_DIV["Japan"] == 1 and RATE["Japan"] == 160

    def test_sy_anh_camps_and_orders_in_japan(self):
        # 10/10/2026: camp JAPAN/ANH/… (3,8tr/ngày) bị Sheet bỏ hẳn, 17 đơn tag "Hồ Sỹ Aanh" vào (không gán).
        assert campaign_market("JAPAN/ANH/PHI/Birstone/Veloura Collection Gold/10-10")[0] == "Japan"
        assert norm_nv("ANH") == "SAnh"
        assert norm_pos_nv("Hồ Sỹ Aanh") == "SAnh"
        assert norm_pos_nv("Anh Tuấn") is None and norm_pos_nv("Ánh") is None   # không vơ tên khác có chữ Anh

    def test_cross_market_credited_to_market_owner(self):
        # Sỹ Anh chốt 10/10/2026: camp cũ chưa đổi tên chạy lấn nước của team khác → người cầm nước đó.
        # 03/11/2026: Sỹ Anh cầm Đài từ tháng 10 (trước là Thương).
        # 27/11/2026: UAE LDP (landing page) do Thái cầm.
        # 01/12/2026: Saudi do Sỹ Anh cầm (tự chạy camp đầu tiên).
        assert MARKET_OWNER == {"Taiwan": "SAnh", "Singapore": "Thai", "UAE": "Loc", "Japan": "SAnh", "UAELDP": "Thai", "Saudi": "SAnh"}
        assert credited_marketer("Loc", "Taiwan", "2026-11-30") == "SAnh" and credited_marketer("Loc", "Singapore", "2026-11-30") == "Thai"
        assert credited_marketer("Thai", "Taiwan", "2026-11-30") == "SAnh" and credited_marketer("Thuong", "Singapore", "2026-11-30") == "Thai"
        # Đúng nước của team mình thì giữ nguyên — Đông Á gồm Đài + Nhật.
        assert credited_marketer("Loc", "UAE") == "Loc" and credited_marketer("Thang", "Japan") == "Thang"
        assert credited_marketer("Quynh", "Taiwan") == "Quynh" and credited_marketer("SAnh", "Japan") == "SAnh"
        assert credited_marketer("(không gán)", "Taiwan") == "(không gán)"

    def test_cross_market_keeps_runner_from_december(self):
        # Sỹ Anh chốt 19/12/2026: mkt không cầm nước cố định nữa, chạy chung lẫn lộn → số giữ tên người chạy.
        # Mốc 01/12/2026 (cross_market_credit.until = 30/11): tháng đã chốt dựng lại không đổi.
        for nv, mkt in (("Tuan", "UAE"), ("Huong", "Singapore"), ("Huong", "UAELDP"), ("Loc", "Saudi"), ("Loc", "UAELDP")):
            assert credited_marketer(nv, mkt, "2026-12-01") == nv and credited_marketer(nv, mkt) == nv
            assert credited_marketer(nv, mkt, "2026-11-30") == MARKET_OWNER[mkt]

    def test_inactive_marketer_credited_to_owner_from_stop_date(self):
        # Sỹ Anh chốt 03/11/2026: Thương không chạy từ tháng 10 — tag POS "Thương Thương" (Thương tạo
        # đơn với vai sale) và camp cũ TW/THƯƠNG… từ 01/10 về người cầm nước; tháng 9 giữ tên Thương.
        assert credited_marketer("Thuong", "Taiwan", "2026-09-30") == "Thuong"
        assert credited_marketer("Thuong", "Japan", "2026-09-30") == "Thuong"
        assert credited_marketer("Thuong", "Singapore", "2026-09-30") == "Thai"   # lấn nước vẫn như cũ
        assert credited_marketer("Thuong", "Taiwan", "2026-10-01") == "SAnh"
        assert credited_marketer("Thuong", "Japan", "2026-10-08") == "SAnh"
        assert credited_marketer("Thuong", "UAE", "2026-11-03") == "Loc"
        assert credited_marketer("Thuong", "Taiwan") == "SAnh"                   # không ngày = số hiện tại
        assert credited_marketer("Quynh", "Taiwan", "2026-11-03") == "Quynh"

    def test_market_spellings(self):
        for name, market in (("SINGAPORE/LOC/x", "Singapore"), ("sing/LOC/x", "Singapore"),
                          ("SGP/LOC/PHI/075 - SETTS01/Lucky Silver Philippines/13-9", "Singapore"),
                          ("UAE/LOC/x", "UAE"), ("Dubai/LOC/x", "UAE"), ("TAIWAN/LOC/x", "Taiwan")):
            assert campaign_market(name)[0] == market, name

    def test_old_name_without_market_defaults_to_taiwan_and_flagged(self):
        assert campaign_market("Lộc/Philippine/050 - SET8/Catholic Essentials HK/3-9") == ("Taiwan", "mac_dinh")

    def test_market_in_middle_old_style(self):
        assert campaign_market("Tặng/TW/LOC/042/Page/2808") == ("Taiwan", "o_khac")

    def test_market_code_must_fill_whole_cell(self):
        # "Master Jewelry Gold - TW - 02" là tên trang có chữ TW, không phải ô nước.
        assert campaign_market("Thainx/INDO/SET KC/Master Jewelry Gold - TW - 02/09")[1] == "mac_dinh"


class TestMarketStatus:
    def test_singapore_connected(self):
        assert RATE["Singapore"] == 20000 and MONEY_DIV["Singapore"] == 100

    def test_uae_has_exchange_rate(self):
        # Chốt 15/09/2026: 1 AED = 7.000đ. Số chia 100 chưa đo — phải khai cùng lúc với tỷ
        # giá: để trống thì ở đây ra 1 trong khi view chia 100.
        assert RATE["UAE"] == 7000 and MONEY_DIV["UAE"] == 100

    def test_all_markets_active(self):
        # Nhật nối shop 09/10/2026.
        # Việt Nam nối shop 11/11/2026 (hạt giống, VND).
        # UAE LDP nối shop 27/11/2026 (landing page, AED).
        # Saudi nối shop 01/12/2026 (landing page qua D&T, SAR).
        assert ACTIVE_MARKETS == ["Taiwan", "Singapore", "UAE", "Japan", "Vietnam", "UAELDP", "Saudi"]

    def test_currency_symbols(self):
        assert CURRENCY_SYMBOL == {"Taiwan": "NT$", "Singapore": "S$", "UAE": "AED", "Japan": "¥", "Vietnam": "đ", "UAELDP": "AED", "Saudi": "SAR"}

    def test_all_markets_exempt_from_test_rule(self):
        assert NO_TEST_MARKETS == {"Taiwan", "Singapore", "UAE", "Japan", "Vietnam", "UAELDP", "Saudi"}
        assert is_test("SG/LOC/PHI/TEST/Page/1509", "Singapore") is False


class TestCogs:
    def test_convert_rmb_by_configured_rate(self):
        assert COST_RATE_RMB_VND == 3860
        assert cost_price_vnd("002") == round(RULES["products"]["002"]["cost_price_rmb"] * 3860)

    def test_unknown_sku_returns_none_not_zero(self):
        assert cost_price_vnd("khong-co-ma-nay") is None


class TestVietnam:
    """Mở Việt Nam 11/11/2026: "VN" vừa là mã nước vừa là TỆP KHÁCH người Việt ở Đài —
    chỉ ô ĐẦU mới là nước."""

    def test_vn_first_segment_is_vietnam(self):
        assert campaign_market("VN/THÁI/VN/VẠN THỌ / Hạt Giống Nông Nghiệp F1/10-11") == ("Vietnam", "o_dau")
        assert campaign_market("VN/THÁI/HOA VẠN THỌ/Kho Hạt Giống Việt/04-11") == ("Vietnam", "o_dau")

    def test_vn_in_other_segment_stays_audience(self):
        # Camp Đài nhắm người Việt ở Đài: vẫn là Đài.
        assert campaign_market("TW/THUONG/VN/TEST/Trang Sức Vàng Thái/14-09")[0] == "Taiwan"
        # Tên kiểu cũ không ghi nước: VN ở ô 2 KHÔNG được biến thành Việt Nam.
        assert campaign_market("THUONG/VN/042/Trang/1-9") == ("Taiwan", "mac_dinh")


class TestUaeLdp:
    """Mở UAE LDP 27/11/2026: UAE bán qua LANDING PAGE là thị trường RIÊNG (shop POS 101122738, mã AEL),
    tách khỏi UAE chat-sale của Lộc. Mã ô đầu tên camp: UAELDP."""

    def test_uaeldp_first_segment_is_its_own_market(self):
        assert campaign_market("UAELDP/THÁI/PHI/VÒNG THÁNH GIÁ/Elzaria Jewelry/26-11") == ("UAELDP", "o_dau")
        assert campaign_market("ldpuae/THAI/x")[0] == "UAELDP" and campaign_market("AELDP/THAI/x")[0] == "UAELDP"
        # Cách viết tự nhiên có dấu cách / gạch nối cũng nhận — so nguyên ô, không lẫn "UAE" trần.
        assert campaign_market("UAE LDP/THÁI/PHI/SET 9/Elzaria Jewelry/27-11") == ("UAELDP", "o_dau")
        assert campaign_market("uae-ldp/THAI/x") == ("UAELDP", "o_dau")

    def test_plain_uae_stays_chat_market(self):
        # Camp còn ghi "UAE/…" KHÔNG tự nhảy sang LDP — tên camp không nói được là landing hay chat.
        assert campaign_market("UAE/THÁI/PHI/VÒNG THÁNH GIÁ/Elzaria Jewelry/26-11") == ("UAE", "o_dau")
        assert campaign_market("AE/LOC/x")[0] == "UAE" and campaign_market("Dubai/LOC/x")[0] == "UAE"

    def test_money_and_owner(self):
        assert RATE["UAELDP"] == 7000 and MONEY_DIV["UAELDP"] == 100
        assert RULES["markets"]["UAELDP"]["shop_label"] == "AEL" and RULES["markets"]["UAELDP"]["shop_id"] == "101122738"
        # Thái chạy (team Đông Nam Á có UAELDP) → giữ số; người team khác chạy camp UAELDP → về Thái.
        assert credited_marketer("Thai", "UAELDP") == "Thai"
        assert credited_marketer("Loc", "UAELDP", "2026-11-30") == "Thai" and credited_marketer("SAnh", "UAELDP", "2026-11-30") == "Thai"
        # Thái chạy camp còn tên UAE/… (chưa đổi sang UAELDP) vẫn là lấn nước UAE → Lộc.
        assert credited_marketer("Thai", "UAE", "2026-11-30") == "Loc"


class TestSaudi:
    """Mở Ả Rập Saudi 01/12/2026: shop POS 1022150309 (landing page qua D&T), SAR, Sỹ Anh cầm.
    Team RIÊNG (Sỹ Anh: "Saudi tách thành 1 team riêng") — không nằm trong Đông Á."""

    CAMP = "SAUDI/S.ANH/PHI/VÒNG THÁNH GIÁ 1/Zahra Gold Jewelry/1-12"

    def test_first_segment_tokens(self):
        # Camp thật đang chạy — trước khi khai mã Saudi tiền ads của nó rơi về Đài Loan (mặc định).
        assert campaign_market(self.CAMP) == ("Saudi", "o_dau")
        assert campaign_market("KSA/THAI/x") == ("Saudi", "o_dau") and campaign_market("sa/thai/x") == ("Saudi", "o_dau")

    def test_page_name_with_saudi_does_not_pull_other_markets(self):
        # So NGUYÊN Ô: tên page có chữ Saudi không kéo camp nước khác về đây; "S.ANH" không phải mã SA.
        assert campaign_market("TW/THAI/PHI/Jewelry Saudi Store UAE/1-12")[0] == "Taiwan"
        assert campaign_market("UAE/THÁI/PHI/SAUDI/Trang/1-12")[0] == "UAE"
        assert campaign_market("S.ANH/PHI/x") == ("Taiwan", "mac_dinh")

    def test_money_and_owner(self):
        # Đo 01/12/2026 trên đơn thật đầu tiên: cod 14900 = 149 SAR → chia 100; 7.025đ/SAR.
        assert RATE["Saudi"] == 7025 and MONEY_DIV["Saudi"] == 100
        assert RULES["markets"]["Saudi"]["shop_label"] == "SA" and RULES["markets"]["Saudi"]["shop_id"] == "1022150309"
        # Sỹ Anh là thành viên team Saudi → giữ số; người team khác chạy camp Saudi cũng giữ số
        # của họ (19/12/2026 — thị trường mở 01/12 nên luật lấn nước cũ không chạm tới).
        assert credited_marketer("SAnh", "Saudi") == "SAnh"
        assert credited_marketer("Thai", "Saudi") == "Thai" and credited_marketer("Loc", "Saudi") == "Loc"
        assert credited_marketer("Thang", "Saudi") == "Thang" and credited_marketer("Quynh", "Saudi") == "Quynh"

    def test_own_team_separate_from_dong_a(self):
        teams = RULES["access"]["teams"]
        assert teams["saudi"]["markets"] == ["Saudi"] and teams["saudi"]["members"] == ["SAnh"]
        assert teams["dong_a"]["markets"] == ["Taiwan", "Japan"]
        # Sỹ Anh có tên ở hai team (Đông Á + Saudi) — nước của cả hai đều là "nước mình": không bị coi là chạy lấn.
        assert credited_marketer("SAnh", "Taiwan") == "SAnh" and credited_marketer("SAnh", "Japan") == "SAnh"
        assert credited_marketer("Thang", "Japan") == "Thang" and credited_marketer("Quynh", "Taiwan") == "Quynh"


class TestNewMarketers13Dec:
    """Hường, Chinh, Tuân — người chạy mới (Sỹ Anh chốt 13/12/2026). Trước đó ô người chạy của camp không có trong
    camp_marketer_tokens → vòng báo cáo bỏ camp (4.271.175đ tiền ads tháng 12), đơn landing rơi "(không gán)"."""

    def test_real_camps_parse_to_market_and_person(self):
        import pytest
        pytest.importorskip("psycopg")
        from report_data import parse_camp
        assert parse_camp("TAIWAN LDP/HƯỜNG/PHI/VÒNG CỎ 4 LÁ/Velmora Jewels/11-12")[:2] == ("Taiwan", "Huong")
        assert parse_camp("VN LDP/CHINH/PHI/HẠT GIỐNG/Kho Hạt Giống Việt/08-12")[:2] == ("Vietnam", "Chinh")
        assert parse_camp("TW/TUÂN/PHI/VÒNG TAY/Trang/04-12")[:2] == ("Taiwan", "Tuan")

    def test_vn_ldp_first_cell_is_vietnam(self):
        assert campaign_market("VN LDP/CHINH/PHI/x/08-12") == ("Vietnam", "o_dau")
        assert campaign_market("VN-LDP/CHINH/x")[0] == "Vietnam" and campaign_market("VIỆT NAM LDP/CHINH/x")[0] == "Vietnam"

    def test_whole_cell_match_keeps_old_people(self):
        assert norm_nv("THUONG") == "Thuong" and norm_nv("THƯƠNG") == "Thuong"      # 'THUONG' chứa 'HUONG'
        assert norm_nv("HUONG") == "Huong" and norm_nv("Hường") == "Huong" and norm_nv("Chinh") == "Chinh" and norm_nv("tuân") == "Tuan"
        # Hường, Chinh chưa có luật tag POS; Tuân khai NGUYÊN tên tài khoản (22/12/2026): tên gần giống không bị vơ nhầm.
        assert norm_pos_nv("Tran Thuong") == "Thuong" and norm_pos_nv("Nguyen Thi Huong") is None and norm_pos_nv("Le Anh Tuan") is None
        assert norm_pos_nv("Tuân Lưu Minh") == "Tuan" and norm_pos_nv("Tuan Luu Minh") == "Tuan" and norm_pos_nv("Tuấn") is None

    def test_lam_is_not_loc(self):
        """Sỹ Anh chốt 28/12/2026 'Tách LAM riêng': 'LAM' / 'Lam Nguyen' là Lam, 'LÂM' / 'Tô Lâm' vẫn là Lộc."""
        assert norm_nv("LAM") == "Lam" and norm_nv("LÂM") == "Loc" and norm_nv("LOC") == "Loc"
        assert norm_pos_nv("Lam Nguyen") == "Lam" and norm_pos_nv("Tô Lâm") == "Loc" and norm_pos_nv("To Lam") == "Loc"
        # Không xếp team (Sỹ Anh chốt 28/12/2026) — số vẫn giữ tên Lam ở mọi nước.
        assert all("Lam" not in (t.get("members") or []) for t in RULES["access"]["teams"].values() if isinstance(t, dict))
        assert credited_marketer("Lam", "UAELDP") == "Lam" and credited_marketer("Lam", "Saudi") == "Lam"

    def test_team_membership_keeps_their_numbers(self):
        teams = RULES["access"]["teams"]
        assert "Huong" in teams["dong_a"]["members"] and "Tuan" in teams["dong_a"]["members"] and teams["viet_nam"]["members"] == ["Chinh"]
        assert credited_marketer("Huong", "Taiwan") == "Huong" and credited_marketer("Tuan", "Taiwan") == "Tuan"
        assert credited_marketer("Chinh", "Vietnam") == "Chinh"
        assert credited_marketer("Huong", "Saudi") == "Huong"     # chạy nước nào cũng giữ số (19/12/2026)


class TestOrderCampaignFromUtm:
    """Đơn landing (Webcake) không có page / ad_id — nối camp bằng UTM. ID trước, tên sau (27/11/2026)."""

    def _fn(self):
        import pytest
        pytest.importorskip("psycopg")
        from report_data import campaign_from_utm
        return campaign_from_utm

    def test_id_wins_over_name_at_click_time(self):
        # Khách bấm lúc camp còn tên "UAE/…"; camp đổi ô đầu sang UAELDP → tra ID ra tên HIỆN TẠI.
        f = self._fn()
        old, new = "UAE/THÁI/PHI/NHẪN UAE/Elzaria Jewelry/24-11 01", "UAELDP/THÁI/PHI/NHẪN UAE/Elzaria Jewelry/24-11 01"
        assert f(old, "52513015195001", "52513015195201", {}, {"52513015195201": new}) == new
        assert f(old, None, None, {"52513015194801": new}, {}) == old   # không ID nào tra được → tin tên ở UTM
        assert f("52513015194801", None, None, {"52513015194801": new}, {}) == new   # utm_campaign là ID camp
        # utm_id = ID camp (mẫu UTM landing UAE): tra được dù utm_term / utm_content không có trong kho quảng cáo.
        assert f(old, "ten-quang-cao", "khong-co", {"52513015194801": new}, {}, "52513015194801") == new
        assert f(old, None, None, {}, {}, "khong-co") == old

    def test_name_only_when_first_segment_is_market(self):
        f = self._fn()
        assert f("VN/THÁI/VN/VẠN THỌ/Hạt Giống F1/10-11", "", "", {}, {}) == "VN/THÁI/VN/VẠN THỌ/Hạt Giống F1/10-11"
        assert f("khuyen-mai-thang-11", "", "", {}, {}) is None and f("THUONG/VN/042", "", "", {}, {}) is None
        assert f(None, None, None, {}, {}) is None



class TestLandingCampOfMarketWithShop:
    """07/12/2026 — camp landing page của nước ĐÃ có shop ghi ô đầu "<NƯỚC> LDP" (JAPAN LDP từ 03/12, SING LDP từ
    04/12, SAUDI LDP từ 01/12). Máy so NGUYÊN Ô nên các camp này rơi về Đài Loan (mặc định): ngày 06/12 có 6,49tr
    tiền ads Nhật + Sing nằm ở dòng Đài, Nhật 47 đơn mà ads 0đ, 45 đơn landing Nhật + 1 đơn Sing rơi "(không gán)".
    Đơn của các camp này đổ vào đúng shop POS của nước → "<NƯỚC> LDP" là CHÍNH nước đó (khác UAE LDP — shop riêng).
    Tên camp dưới đây là tên thật chạy ngày 06/12/2026."""

    JP = "JAPAN LDP/THƯƠNG/PHI/THÁNH GIÁ 2/Luxeora Gold Jewelry/5-12"
    SG = "SING LDP/THƯƠNG/PHI/THÁNH GIÁ 2/Luxeora Gold Jewelry/6-12"
    SA = "SAUDI LDP/S.ANH/PHI/VÒNG THÁNH GIÁ 1/Zahra Gold Jewelry/1-12"

    def _report_data(self):
        import pytest
        pytest.importorskip("psycopg")
        import report_data
        return report_data

    def test_first_segment_is_the_market_itself(self):
        assert campaign_market(self.JP) == ("Japan", "o_dau")
        assert campaign_market(self.SG) == ("Singapore", "o_dau")
        assert campaign_market(self.SA) == ("Saudi", "o_dau")
        assert campaign_market("jp ldp/thuong/x") == ("Japan", "o_dau") and campaign_market("JAPAN-LDP/THUONG/x")[0] == "Japan"
        assert campaign_market("SG LDP/THAI/x")[0] == "Singapore" and campaign_market("SGP LDP/THAI/x")[0] == "Singapore"
        assert campaign_market("KSA LDP/S.ANH/x")[0] == "Saudi" and campaign_market("TW LDP/S.ANH/x") == ("Taiwan", "o_dau")

    def test_mess_token_is_the_country_itself(self):
        # 19/12/2026: camp tin nhắn ghi ô đầu "<NƯỚC> MESS" chưa khai → 18–19/12 có 944k tiền ads + 93 tin nhắn
        # UAE / Sing / Nhật nằm ở dòng Đài (mặc định), tin Telegram từng nước và bảng Theo thị trường sai theo.
        assert campaign_market("UAE MESS/TUÂN/PHI/BIRTHSTONE 3/Birthstone Story UAE/18-12") == ("UAE", "o_dau")
        assert campaign_market("SINGAPORE MESS/HƯỜNG/PHI/VÒNG CỎ 4 LÁ/Velmora Jewels SGP/18-12") == ("Singapore", "o_dau")
        assert campaign_market("JAPAN MESS/HƯỜNG/PHI/VÒNG CỎ 4 LÁ/Lumi Jewels/16-12") == ("Japan", "o_dau")
        assert campaign_market("TAIWAN MESS/HƯỜNG/PHI/VÒNG CỎ 4 LÁ/Velmora Jewels/15-12") == ("Taiwan", "o_dau")
        assert campaign_market("UAE MESS/TUÂN/x") == ("UAE", "o_dau")   # UAE chat-sale, không phải UAE LDP
        assert campaign_market("SG MESS/THAI/x")[0] == "Singapore" and campaign_market("KSA MESS/S.ANH/x")[0] == "Saudi"

    def test_uae_ldp_stays_its_own_market(self):
        # UAE là nước DUY NHẤT landing có shop POS riêng → vẫn là thị trường riêng, không gộp về UAE.
        assert campaign_market("UAE LDP/THÁI/PHI/SET 9/Noura Gold UAE/02-12") == ("UAELDP", "o_dau")

    def test_ads_go_to_the_market_and_its_owner(self):
        rd = self._report_data()
        assert rd.parse_camp(self.JP)[:2] == ("Japan", "Thuong") and rd.parse_camp(self.SG)[:2] == ("Singapore", "Thuong")
        assert rd.parse_camp(self.SA)[:2] == ("Saudi", "SAnh")
        # Thương ngừng chạy từ 01/10/2026 (marketers.Thuong.inactive_from) → số về người cầm nước.
        assert credited_marketer("Thuong", "Japan", "2026-12-06") == "SAnh"
        assert credited_marketer("Thuong", "Singapore", "2026-12-06") == "Thai"

    def test_landing_order_follows_its_camp(self):
        # Đơn shop Nhật từ landing: không tag POS, không page / ad_id, UTM mang TÊN camp. Trước khi khai mã,
        # camp "khác nước" với shop (Đài ≠ Nhật) nên đơn rơi "(không gán)".
        import collections
        rd = self._report_data()
        Order = collections.namedtuple(
            "Order", "shop_label d nm page_id page_name ad_id adset_id p_utm_campaign p_utm_content p_utm_term p_utm_id cod cod_gtc")
        orders = [
            Order("JP", "2026-12-06", None, None, None, None, None, self.JP, "120253219781490701", "120253219781490702", None, 9999, 0),
            Order("SG", "2026-12-06", None, None, None, None, None, self.SG, None, None, None, 6900, 0),
        ]
        cell = collections.defaultdict(lambda: {"spend": 0.0, "msg": 0, "pur": 0, "orders": 0, "cod": 0.0, "cod_gtc": 0.0})
        rd._add_orders(orders, {"trang": {}, "o_khac": {}}, {}, {}, {}, set(), {}, set(), cell, {}, {})
        assert {(nv, mkt) for nv, mkt, _, _ in cell} == {("Thuong", "Japan"), ("Thuong", "Singapore")}
        merged, _ = rd._reassign_cross_market(cell)
        assert {(nv, mkt): c["orders"] for (nv, mkt, _, _), c in merged.items()} == {("SAnh", "Japan"): 1, ("Thai", "Singapore"): 1}


class TestRenamedCampaignUsesCurrentName:
    """Camp đổi tên thì kho giữ cả hai tên (ngày trước hôm đổi mang tên cũ). Bảng tra mã → tên phải ra tên MỚI
    NHẤT. Trước 07/12/2026 là SELECT DISTINCT không xếp thứ tự: hai camp landing UAE đổi "UAE/THÁI/…" →
    "UAE LDP/THÁI/…" hôm 30/11 ra tên cũ → 12/40 đơn UAE LDP ngày 06/12 rơi "(không gán)" (Thái 26 đơn, sổ 38)."""

    OLD = "UAE/THÁI/PHI/VÒNG THÁNH GIÁ/Elzaria Jewelry/26-11"
    NEW = "UAE LDP/THÁI/PHI/VÒNG THÁNH GIÁ/Elzaria Jewelry/26-11"

    def _query(self, id_column):
        """Kho giả: không ORDER BY thì trả đúng thứ tự Postgres trả ngày 07/12/2026 (tên mới trước, tên cũ sau)."""
        import collections
        import datetime
        Row = collections.namedtuple("Row", f"{id_column} campaign_name last_day")
        rows = [Row("52513604828201", self.NEW, datetime.date(2026, 12, 7)),
                Row("52513604828201", self.OLD, datetime.date(2026, 11, 29))]

        def query(sql):
            ordered = "MAX(date) last_day" in sql and "ORDER BY 3, 2" in sql
            return sorted(rows, key=lambda r: (r.last_day, r.campaign_name)) if ordered else rows
        return query

    def test_campaign_id_resolves_to_latest_name(self):
        import pytest
        pytest.importorskip("psycopg")
        import report_data as rd
        ids = rd._campaign_ids(self._query("cid"), "2026-12-01", "2026-12-31")
        assert ids == {"52513604828201": self.NEW}
        # Đơn thật 06/12: UTM còn tên cũ lúc khách bấm, utm_id là mã camp → ra tên mới → cùng nước với shop AEL.
        camp = rd.campaign_from_utm(self.OLD, "ad", "adset", ids, {}, "52513604828201")
        assert camp == self.NEW and campaign_market(camp)[0] == "UAELDP"

    def test_ad_lookup_resolves_to_latest_name(self):
        import pytest
        pytest.importorskip("psycopg")
        import report_data as rd
        _, _, ad2camp = rd._ad_owner_lookup(self._query("ad_id"), "2026-12-01", "2026-12-31")
        assert ad2camp == {"52513604828201": self.NEW}


class TestMarketTabTakesAllPosOrders:
    """Tab NƯỚC của file TỔNG TEAM = mọi đơn đã chốt của shop POS nước đó, kể cả đơn "(không gán)"
    (Sỹ Anh chốt 29/11/2026: "theo thị trường không cần có tag mkt mới đẩy doanh số lên, lấy hết doanh số
    trong POS"). Trước đó shop UAE LDP có 101 đơn / 84 triệu mà dòng nước chỉ hiện 12 đơn có tag."""

    def _tabs(self):
        import datetime
        from report_data import EXT_PREFIX, UNASSIGNED
        from report_tables import team_summary_tabs

        def c(orders=0, cod=0.0, spend=0.0, cod_gtc=0.0):
            return {"spend": spend, "msg": 0, "pur": 0, "orders": orders, "cod": cod, "cod_gtc": cod_gtc}
        day = "2026-11-28"
        cell = {
            ("Thai", "UAELDP", "(khác)", day): c(orders=12, cod=120800),                    # có tag POS
            (UNASSIGNED, "UAELDP", "(khác)", day): c(orders=89, cod=1080200, cod_gtc=9900),  # đơn landing chưa gán
            (EXT_PREFIX + "X", "UAELDP", "(khác)", day): c(orders=5, cod=50000),             # người ngoài team
            ("Loc", "UAE", "(khác)", day): c(orders=3, cod=30000, spend=1000000),
        }
        days = [datetime.date(2026, 11, d) for d in range(1, 31)]
        return dict(team_summary_tabs(cell, days, set())), UNASSIGNED

    def test_market_tab_includes_unassigned_orders(self):
        tabs, _ = self._tabs()
        total = tabs["UAE LDP"][-1]
        assert total[0] == "TỔNG" and total[6] == 12 + 89
        assert total[9] == round((120800 + 1080200) / MONEY_DIV["UAELDP"] * RATE["UAELDP"])
        assert total[10] == round(9900 / MONEY_DIV["UAELDP"] * RATE["UAELDP"])

    def test_team_total_includes_unassigned(self):
        # 19/12/2026 (Sỹ Anh: "Tele và dashboard lệch nhau, đồng bộ đi"): tab Tổng gồm cả ô "(không gán)"
        # như tin Telegram "ADS TỔNG" và bảng Theo thị trường → cộng tab nước = Tổng. Người ngoài team vẫn loại.
        tabs, unassigned = self._tabs()
        assert tabs["Tổng"][-1][6] == 12 + 3 + 89
        assert tabs[unassigned][-1][6] == 89
        assert tabs["UAE LDP"][-1][6] + tabs["UAE"][-1][6] == tabs["Tổng"][-1][6]
        assert tabs["Tổng"][-1][10] == tabs["UAE LDP"][-1][10] + tabs["UAE"][-1][10]

    def test_external_people_still_excluded(self):
        tabs, _ = self._tabs()
        assert tabs["UAE LDP"][-1][6] == 101   # 5 đơn người ngoài team không vào tab nước

    def test_market_with_only_unassigned_orders_gets_a_tab(self):
        import datetime
        from report_data import UNASSIGNED
        from report_tables import team_summary_tabs
        cell = {
            (UNASSIGNED, "UAELDP", "(khác)", "2026-11-28"): {"spend": 0.0, "msg": 0, "pur": 0, "orders": 4, "cod": 39600.0, "cod_gtc": 0.0},
            ("Loc", "UAE", "(khác)", "2026-11-28"): {"spend": 5.0, "msg": 0, "pur": 0, "orders": 1, "cod": 9900.0, "cod_gtc": 0.0},
        }
        tabs = dict(team_summary_tabs(cell, [datetime.date(2026, 11, 28)], set()))
        assert tabs["UAE LDP"][-1][6] == 4

    def test_tiktok_column_is_part_of_total_ads(self):
        # 20/12/2026 (Sỹ Anh: "tiền ads tách ra thành ads fb và tiktok"): cột thứ 15 chỉ vào Postgres,
        # 14 cột đầu (file Google Sheet) giữ nguyên.
        import datetime
        from report_tables import SHEET_COLUMNS, TIKTOK_COLUMN, team_summary_tabs
        base = {"msg": 0, "pur": 0, "orders": 1, "cod": 9900.0, "cod_gtc": 0.0}
        cell = {
            ("Thai", "UAELDP", "(khác)", "2026-12-19"): {**base, "spend": 300.0, "tiktok": 200.0},
            ("Loc", "UAE", "(khác)", "2026-12-19"): {**base, "spend": 50.0, "tiktok": 0.0},
        }
        tabs = dict(team_summary_tabs(cell, [datetime.date(2026, 12, 19)], set()))
        for rows in tabs.values():
            assert rows[0].index(TIKTOK_COLUMN) == SHEET_COLUMNS and rows[0][SHEET_COLUMNS - 1] == "TB đơn"
        assert (tabs["Tổng"][-1][1], tabs["Tổng"][-1][14]) == (350, 200)
        assert (tabs["Thai"][-1][14], tabs["UAE LDP"][-1][14], tabs["Loc"][-1][14]) == (200, 200, 0)


class TestAdCodeOwnerBeatsPosTag:
    """Sỹ Anh duyệt đề xuất 23/12/2026: đơn có mã quảng cáo thì tính cho chủ camp thay vì theo tag POS. Tag POS là tên
    người THAO TÁC đơn (thường là sale chốt đơn); mã quảng cáo / UTM là dấu vết của chính lượt bấm quảng cáo.
    Đo 01–22/12/2026: shop Saudi có 39 đơn / 44,3tr đến từ camp 'SAUDI LDP/S.ANH/…' mà mang tag 'Tô Lâm'
    (tài khoản của Lộc) → tiền ads đứng tên Sỹ Anh, doanh số đứng tên Lộc."""

    SA = "SAUDI LDP/S.ANH/PHI/VÒNG THÁNH GIÁ 1/Zahra Gold Jewelry/1-12"
    AE = "UAE/LỘC/PHI/NHẪN/Elzaria Jewelry/1-12"
    NEW_PERSON = "SAUDI LDP/NGUOIMOI/PHI/SET 30/Wellora Health Store/15-12"

    def _run(self, orders, ad2camp=None, campaign_ids=None, page_index=None):
        import collections
        import pytest
        pytest.importorskip("psycopg")
        import report_data as rd
        Order = collections.namedtuple(
            "Order", "shop_label d nm page_id page_name ad_id adset_id p_utm_campaign p_utm_content p_utm_term p_utm_id cod cod_gtc")
        cell = collections.defaultdict(lambda: {"spend": 0.0, "tiktok": 0.0, "msg": 0, "pur": 0, "orders": 0, "cod": 0.0, "cod_gtc": 0.0})
        ad2camp = ad2camp or {}
        ad2nv = {k: rd.parse_camp(v)[1] for k, v in ad2camp.items() if rd.parse_camp(v)[1]}
        counts = rd._add_orders([Order(*o) for o in orders], page_index or {"trang": {}, "o_khac": {}}, {}, {}, ad2nv, set(),
                                ad2camp, set(), cell, {}, campaign_ids or {})
        return {(nv, mkt): c["orders"] for (nv, mkt, _, _), c in cell.items()}, counts, rd

    def test_ad_code_owner_wins_over_pos_tag(self):
        # Đơn landing Saudi: UTM mang mã camp của Sỹ Anh, tag POS là tài khoản người chốt đơn (Lộc).
        got, counts, _ = self._run(
            [("SA", "2026-12-10", "Tô Lâm", None, None, None, None, "ten-cu", None, None, "52600000000001", 39900, 0),
             ("SA", "2026-12-10", "Tô Lâm", None, None, "120200000000001", None, None, None, None, None, 39900, 0)],
            ad2camp={"120200000000001": self.SA}, campaign_ids={"52600000000001": self.SA})
        assert got == {("SAnh", "Saudi"): 2}
        assert counts["ma_qc"] == 2 and counts["ma_qc_khac_tag"] == 2 and counts["utm"] == 1

    def test_no_ad_code_keeps_pos_tag(self):
        # Sale tự lên đơn (không mã quảng cáo, không UTM): tag POS vẫn là căn cứ.
        got, counts, _ = self._run([("SA", "2026-12-10", "Tô Lâm", None, None, None, None, None, None, None, None, 39900, 0)])
        assert got == {("Loc", "Saudi"): 1} and counts["ma_qc"] == 0

    def test_ad_code_of_another_market_does_not_count(self):
        # Mã quảng cáo trỏ về camp nước KHÁC với shop (camp UAE, đơn shop Saudi) → coi như không có mã: theo tag POS.
        got, counts, _ = self._run(
            [("SA", "2026-12-10", "Sỹ Anh Hồ", None, None, "120200000000002", None, None, None, None, None, 39900, 0)],
            ad2camp={"120200000000002": self.AE})
        assert got == {("SAnh", "Saudi"): 1} and counts["ma_qc"] == 0

    def test_camp_without_known_runner_falls_back_to_tag_then_unassigned(self):
        # Ô người chạy của camp chưa khai (người mới) → mã không ra người: có tag thì theo tag, không thì "(không gán)".
        got, counts, _ = self._run(
            [("SA", "2026-12-16", "Tô Lâm", None, None, "120200000000003", None, None, None, None, None, 100, 0),
             ("SA", "2026-12-16", None, None, None, "120200000000003", None, None, None, None, None, 100, 0)],
            ad2camp={"120200000000003": self.NEW_PERSON})
        assert got == {("Loc", "Saudi"): 1, ("(không gán)", "Saudi"): 1} and counts["ma_qc"] == 0

    def test_untagged_order_with_ad_code_unchanged(self):
        got, counts, _ = self._run(
            [("SA", "2026-12-10", None, None, None, None, "120200000000004", None, None, None, None, 100, 0)],
            ad2camp={"120200000000004": self.SA})
        assert got == {("SAnh", "Saudi"): 1} and counts["ma_qc"] == 1 and counts["ma_qc_khac_tag"] == 0

    def test_ad_code_beats_page_match_of_another_person(self):
        # Page chỉ khớp camp của Lộc, nhưng mã quảng cáo của đơn thuộc camp Sỹ Anh → theo mã.
        loc_camp = "SAUDI LDP/LỘC/PHI/SET 30/Zahra Gold Jewelry/2-12"
        page_index = {"trang": {"zahra gold jewelry": {loc_camp: {"2026-12-10": 1000.0}}}, "o_khac": {}}
        got, _, rd = self._run(
            [("SA", "2026-12-10", None, None, "Zahra Gold Jewelry", "120200000000001", None, None, None, None, None, 100, 0),
             ("SA", "2026-12-10", None, None, "Zahra Gold Jewelry", None, None, None, None, None, None, 100, 0)],
            ad2camp={"120200000000001": self.SA}, page_index=page_index)
        # Chỉ kiểm khi bộ chuẩn hoá tên page cho ra đúng khoá chỉ mục giả ở trên.
        if rd.find_campaign_by_page("Zahra Gold Jewelry", "2026-12-10", page_index, None, market="Saudi")[0] == loc_camp:
            assert got == {("SAnh", "Saudi"): 1, ("Loc", "Saudi"): 1}

    def test_inactive_runner_still_goes_to_market_owner_and_is_recorded(self):
        # Camp mang tên Thương (ngừng chạy từ 01/10/2026): đơn theo mã về Thương rồi chuyển cho người cầm nước;
        # phần chuyển được ghi lại để màn hình chú thích "camp Thương chạy — tính cho Sỹ Anh".
        jp = "JAPAN LDP/THƯƠNG/PHI/THÁNH GIÁ 2/Luxeora Gold Jewelry/5-12"
        got, _, rd = self._run(
            [("JP", "2026-12-06", "Tô Lâm", None, None, None, None, jp, None, None, None, 9999, 0)])
        assert got == {("Thuong", "Japan"): 1}
        cell = {("Thuong", "Japan", "(khác)", "2026-12-06"): {"spend": 500000.0, "tiktok": 0.0, "msg": 0, "pur": 0, "orders": 1, "cod": 9999.0, "cod_gtc": 0.0},
                ("SAnh", "Japan", "(khác)", "2026-12-06"): {"spend": 100000.0, "tiktok": 0.0, "msg": 0, "pur": 0, "orders": 2, "cod": 5000.0, "cod_gtc": 0.0}}
        transfers = {}
        merged, _ = rd._reassign_cross_market(cell, transfers)
        assert merged[("SAnh", "Japan", "(khác)", "2026-12-06")]["orders"] == 3
        assert list(transfers) == [("Japan", "2026-12-06", "Thuong", "SAnh")]
        assert transfers[("Japan", "2026-12-06", "Thuong", "SAnh")]["spend"] == 500000.0 and transfers[("Japan", "2026-12-06", "Thuong", "SAnh")]["orders"] == 1


class TestMarketReportForEveryTab:
    """23/12/2026 — bản số theo nước × người (market_monthly_reports) là nguồn số TỪNG NGƯỜI của tab Chi phí quảng
    cáo và Marketing & Ads (xem theo team), không chỉ của bot. Ghi thêm phần TikTok của từng người và phần số đã
    đổi tên ở bước credited_marketer ("camp Thương chạy — tính cho Sỹ Anh")."""

    def _written(self, cell, transfers):
        import pytest
        pytest.importorskip("psycopg")
        import report_store

        class FakePg:
            def __init__(self): self.calls = []
            def execute(self, sql, params=None): self.calls.append((sql, params))
        pg = FakePg()
        report_store.write_market_report(pg, 2026, 12, cell, transfers)
        assert len(pg.calls) == 1 and "market_monthly_reports" in pg.calls[0][0]
        month, doc = pg.calls[0][1]
        assert month == "2026-12"
        return doc.obj

    def test_person_cell_has_tiktok_and_transfers_are_listed(self):
        def c(spend=0.0, tiktok=0.0, msg=0, orders=0, cod=0.0, cod_gtc=0.0):
            return {"spend": spend, "tiktok": tiktok, "msg": msg, "pur": 0, "orders": orders, "cod": cod, "cod_gtc": cod_gtc}
        day = "2026-12-06"
        import pytest
        pytest.importorskip("psycopg")
        from report_data import EXT_PREFIX
        outsider = EXT_PREFIX + "Nguoi Ngoai"
        cell = {
            ("SAnh", "Japan", "Luxeora", day): c(spend=600000.4, tiktok=100000.0, msg=7, orders=3, cod=27000.0, cod_gtc=9000.0),
            ("SAnh", "Japan", "(khác)", day): c(spend=400000.0, orders=1, cod=9000.0),
            ("(không gán)", "Japan", "(khác)", day): c(orders=2, cod=18000.0),
            (outsider, "Japan", "(khác)", day): c(orders=5, cod=50000.0),                    # người ngoài team → bỏ
        }
        transfers = {
            ("Japan", day, "Thuong", "SAnh"): c(spend=500000.0, msg=7, orders=3, cod=27000.0, cod_gtc=9000.0),
            ("Japan", "2026-12-07", "Thuong", "SAnh"): c(),                                  # không có số → không ghi
            ("Japan", day, outsider, "SAnh"): c(spend=1.0, orders=1),                        # người ngoài team → bỏ
        }
        doc = self._written(cell, transfers)
        from talpha_rules import RATE, MONEY_DIV
        jp = lambda cod: round(cod / MONEY_DIV["Japan"] * RATE["Japan"])
        assert doc["thang"] == "2026-12" and doc["khong_gan"] == "(không gán)"
        assert doc["nuoc"]["Japan"][day]["SAnh"] == {
            "ads": 1000000, "ads_tiktok": 100000, "mess": 7, "don": 4, "doanh_so": jp(36000.0), "ds_giao_tc": jp(9000.0)}
        assert doc["nuoc"]["Japan"][day]["(không gán)"]["don"] == 2
        assert set(doc["nuoc"]["Japan"][day]) == {"SAnh", "(không gán)"}
        assert doc["chuyen_so"] == {"Japan": {day: [
            {"tu": "Thuong", "sang": "SAnh", "ads": 500000, "mess": 7, "don": 3, "doanh_so": jp(27000.0), "ds_giao_tc": jp(9000.0)}]}}

    def test_no_transfers_writes_empty_block(self):
        doc = self._written({("Loc", "UAE", "(khác)", "2026-12-01"): {"spend": 10.0, "tiktok": 0.0, "msg": 1, "pur": 0, "orders": 0, "cod": 0.0, "cod_gtc": 0.0}}, None)
        assert doc["chuyen_so"] == {} and doc["nuoc"]["UAE"]["2026-12-01"]["Loc"]["ads_tiktok"] == 0
