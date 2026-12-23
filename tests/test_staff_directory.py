"""
Danh bạ Nhân sự nhập ở /admin → Nhân sự (23/12/2026) — phủ lên config/talpha_rules.json.

Chạy: TALPHA_RULES="$PWD/config/talpha_rules.json" python3 -m pytest tests/test_staff_directory.py -q

Canh những chỗ làm sai số nếu trượt:
  • bản Python phủ khác bản dashboard / bot → báo cáo, view và dashboard gán một camp / một đơn cho ba
    người khác nhau (bộ dữ liệu chung tests/fixtures/staff_directory.json);
  • người thêm trên trang không vào vòng báo cáo → camp của họ bị bỏ, đơn rơi "(không gán)" (đúng lỗi
    13/12/2026 khi ba người mới chưa khai trong file luật);
  • tên tài khoản POS khớp theo MẨU chữ → 'Huong Huong' dính 'THUONG', 'Tô Lâm' dính 'LÂM' của Lộc.
"""
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from sync.core.staff_directory import (  # noqa: E402
    apply_staff_directory, load_staff_directory, norm_camp_token, norm_pos_name, pos_tag_marketer)

FIXTURE = json.loads((ROOT / "tests" / "fixtures" / "staff_directory.json").read_text(encoding="utf-8"))
RULES_FILE = ROOT / "config" / "talpha_rules.json"

NEW_PEOPLE = {"people": {
    "Minh": {"display": "Minh", "roles": ["mkt"], "camp_tokens": ["MINH"], "pos_names": ["Tuân Lưu Minh"]},
    "Xuyen": {"display": "Xuyến", "roles": ["sale"], "pos_names": ["Tô Lâm", "Lê Xuyến Nguyên"]},
    "Huong": {"pos_names": ["Huong Huong"]},
}}


def _strip_comments(d):
    return {k: v for k, v in d.items() if not k.startswith("_")}


class TestSharedFixture:
    def test_matches_shared_result_of_all_three_ports(self):
        result = apply_staff_directory(FIXTURE["luat"], FIXTURE["danh_ba"])
        md = FIXTURE["mong_doi"]
        assert _strip_comments(result["marketers"]) == md["marketers"]
        assert [k for k in result["marketers"] if not k.startswith("_")] == md["marketers_order"]
        assert result["sales"] == md["sales"]
        assert _strip_comments(result["camp_marketer_tokens"]) == md["camp_marketer_tokens"]
        assert result["camp_scan_rules"] == md["camp_scan_rules"]
        assert result["pos_account_names"] == md["pos_account_names"]
        assert result["pos_marketer_rules"] == FIXTURE["luat"]["pos_marketer_rules"]     # luật chữ không đổi

    def test_pos_tag_resolution(self):
        rules = apply_staff_directory(FIXTURE["luat"], FIXTURE["danh_ba"])
        for tag, expected in FIXTURE["mong_doi"]["tag_pos"].items():
            assert pos_tag_marketer(tag, rules) == expected, tag

    def test_does_not_mutate_input_rules(self):
        before = json.dumps(FIXTURE["luat"], sort_keys=True)
        apply_staff_directory(FIXTURE["luat"], FIXTURE["danh_ba"])
        assert json.dumps(FIXTURE["luat"], sort_keys=True) == before

    def test_no_directory_returns_unchanged(self):
        assert apply_staff_directory(FIXTURE["luat"], None) == FIXTURE["luat"]
        assert apply_staff_directory(FIXTURE["luat"], {"people": {}}) == FIXTURE["luat"]
        assert apply_staff_directory(FIXTURE["luat"], {"people": "hỏng"}) == FIXTURE["luat"]

    def test_normalizers(self):
        assert norm_camp_token(" s.Anh ") == "SANH" and norm_camp_token("Hường") == "HƯỜNG"
        assert norm_pos_name("  tô \u00a0 lâm ") == "TÔ LÂM"
        # Cùng một tên gõ kiểu tổ hợp (NFD) và kiểu dựng sẵn (NFC) phải ra một.
        assert norm_pos_name("Thu\u0301y") == norm_pos_name("Thúy") and norm_camp_token("THA\u0301I") == "THÁI"


class TestReadDirectoryFile:
    def test_test_mode_without_file_means_no_directory(self, monkeypatch):
        # conftest đặt TALPHA_MARKET_OVERRIDES_FILE cho cả kỳ test → không được đọc kho của máy đang chạy test.
        monkeypatch.delenv("TALPHA_STAFF_DIRECTORY_FILE", raising=False)
        monkeypatch.setenv("DATABASE_URL", "postgresql://khong-ai:x@127.0.0.1:1/khong_co")
        assert load_staff_directory() is None

    def test_missing_or_corrupt_file(self, tmp_path, monkeypatch, capsys):
        monkeypatch.setenv("TALPHA_STAFF_DIRECTORY_FILE", str(tmp_path / "khong_co.json"))
        assert load_staff_directory() is None
        p = tmp_path / "nhan_su.json"
        p.write_text("{hỏng", encoding="utf-8")
        monkeypatch.setenv("TALPHA_STAFF_DIRECTORY_FILE", str(p))
        assert load_staff_directory() is None
        assert "hỏng định dạng" in capsys.readouterr().err


class TestNewPersonPropagates:
    def _report_rules(self, tmp_path, monkeypatch, directory):
        p = tmp_path / "nhan_su.json"
        p.write_text(json.dumps(directory, ensure_ascii=False), encoding="utf-8")
        monkeypatch.setenv("TALPHA_STAFF_DIRECTORY_FILE", str(p))
        monkeypatch.setenv("TALPHA_RULES", str(RULES_FILE))
        spec = importlib.util.spec_from_file_location("talpha_rules_nhan_su", ROOT / "ops" / "talpha_reports" / "talpha_rules.py")
        R = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(R)
        return R

    def test_report_loop_recognises_person_added_on_page(self, tmp_path, monkeypatch):
        R = self._report_rules(tmp_path, monkeypatch, NEW_PEOPLE)
        assert R.DISPLAY["Minh"] == "Minh" and list(R.DISPLAY)[-1] == "Minh"      # tab của người mới nối đuôi
        assert R.norm_nv("minh") == "Minh" and R.norm_nv("M.INH") == "Minh"
        assert R.norm_pos_nv("Tuân Lưu Minh") == "Minh"
        assert "Xuyen" not in R.DISPLAY                                            # sale không có tab marketer
        # Người có sẵn không đổi.
        assert R.norm_nv("S.ANH") == "SAnh" and R.norm_pos_nv("Thái Ngô Xuân") == "Thai"

    def test_exact_account_name_beats_substring_rules(self, tmp_path, monkeypatch):
        base = self._report_rules(tmp_path, monkeypatch, {"people": {}})
        assert base.norm_pos_nv("Tô Lâm") == "Loc"            # luật chữ 'LÂM' — như trước khi có danh bạ
        assert base.norm_pos_nv("Huong Huong") is None        # chưa khai: không ai (không dính 'THUONG')
        R = self._report_rules(tmp_path, monkeypatch, NEW_PEOPLE)
        assert R.norm_pos_nv("Tô Lâm") is None                # tài khoản của bạn sale → không tính cho Lộc nữa
        assert R.norm_pos_nv("  tô   lâm ") is None
        assert R.norm_pos_nv("Lâm") == "Loc"                  # tag chỉ ghi 'Lâm' vẫn là Lộc
        assert R.norm_pos_nv("Huong Huong") == "Huong"
        assert R.norm_pos_nv("Thuong Thuong") == "Thuong"

    def test_stop_date_from_page_moves_numbers_to_market_owner(self, tmp_path, monkeypatch):
        R = self._report_rules(tmp_path, monkeypatch, {"people": {"Tuan": {"inactive_from": "2026-12-20"}}})
        assert R.credited_marketer("Tuan", "Taiwan", "2026-12-19") == "Tuan"
        assert R.credited_marketer("Tuan", "Taiwan", "2026-12-20") == R.MARKET_OWNER["Taiwan"]
        # Xoá ngày ngừng của config (Thương chạy lại): số giữ tên Thương.
        R = self._report_rules(tmp_path, monkeypatch, {"people": {"Thuong": {"inactive_from": None}}})
        assert R.credited_marketer("Thuong", "Japan", "2026-12-22") == "Thuong"

    def test_real_rules_stay_valid_under_fixture_directory(self):
        rules = apply_staff_directory(json.loads(RULES_FILE.read_text(encoding="utf-8")), FIXTURE["danh_ba"])
        assert all(isinstance(v, dict) and v.get("display") for k, v in rules["marketers"].items() if not k.startswith("_"))
        assert set(_strip_comments(rules["camp_marketer_tokens"]).values()) <= set(_strip_comments(rules["marketers"]))


class TestViewFollowsDirectory:
    def test_account_names_enter_marketer_group_case_and_change_fingerprint(self, tmp_path, monkeypatch):
        from sync.core import pg_view as D
        monkeypatch.delenv("TALPHA_STAFF_DIRECTORY_FILE", raising=False)
        baseline_sql, baseline = D.marketer_group_sql(), D.render_all()[1]
        assert "NORMALIZE" not in baseline_sql
        p = tmp_path / "nhan_su.json"
        p.write_text(json.dumps({"people": {"Minh": {"display": "Minh", "roles": ["mkt"], "pos_names": ["Toasty's Weird"]}}},
                                ensure_ascii=False), encoding="utf-8")
        monkeypatch.setenv("TALPHA_STAFF_DIRECTORY_FILE", str(p))
        sql = D.marketer_group_sql()
        assert "IN ('TOASTY''S WEIRD') THEN 'team'" in sql
        assert sql.index("TOASTY''S WEIRD") < sql.index("LIKE")          # tên nguyên đứng trước luật chữ
        assert D.render_all()[1] != baseline
