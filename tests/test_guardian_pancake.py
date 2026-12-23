"""Bộ canh gác: token Pancake chết mà lượt kéo tin vẫn ghi "ok" (ops/guardian/checks.py → check_pancake)."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "ops", "guardian"))
import checks as c  # noqa: E402

DEAD = "chưa có token Pancake đọc được page nào (Quản trị → Khoá kết nối) · 1s"
GOOD = "80/105 page · 12 hội thoại có tin mới · 40 tin mới · 90s"
LINE = "2026-12-23 13:57:04 [pancake] TALPHA_PANCAKE_API_TOKEN%s: không đọc được danh sách page — Invalid access_token\n"


class Db:
    def __init__(self, runs):
        self.runs = runs

    def execute(self, sql, params=None):
        self.last = "max(finished_at)" in sql
        return self

    def fetchall(self):
        return [(s, 1_800_000_000) for s in self.runs]

    def fetchone(self):
        return ("00:29 02/12",)


def soat(monkeypatch, runs, log=""):
    monkeypatch.setattr(c, "sh", lambda *a, **k: (0, log))
    return c.check_pancake({"db": lambda: Db(runs)})


def test_all_tokens_dead_two_runs_is_critical_for_human(monkeypatch):
    out = soat(monkeypatch, [DEAD, DEAD])
    assert [(f["key"], f["level"], f["owner"], f["fix"]) for f in out] == [("pancake:token", "critical", "human", None)]
    assert "00:29 02/12" in out[0]["detail"]


def test_one_bad_run_is_not_reported(monkeypatch):
    assert soat(monkeypatch, [DEAD, GOOD], LINE % "") == []
    assert soat(monkeypatch, [GOOD, DEAD], LINE % "") == []          # vừa thay token xong
    assert soat(monkeypatch, [DEAD]) == []


def test_some_tokens_dead_names_them(monkeypatch):
    out = soat(monkeypatch, [GOOD, GOOD], (LINE % "" + LINE % "_3") * 2 + LINE % "_4")
    assert out[0]["level"] == "warn" and "số 1, 3 đã chết" in out[0]["title"]


def test_all_good_or_db_down(monkeypatch):
    assert soat(monkeypatch, [GOOD, GOOD]) == []
    assert c.check_pancake({"db_down": True}) == []


def test_registered_with_matching_prefix():
    assert ("pancake", c.check_pancake) in c.CHECKS
