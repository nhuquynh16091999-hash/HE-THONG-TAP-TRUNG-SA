"""Sổ bản cập nhật (ops/releases/record.py): đọc git log / reflog, đánh số bản, ghi bản cài hỏng."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "ops", "releases"))
import record as m  # noqa: E402

S, E = m.SEP, m.END
T = 1798434000   # 28/12/2026 12:00 giờ VN


def log(*rows):
    return "".join(S.join(r) + E + "\n" for r in rows)


def test_parse_log_reads_trailers_reverts_and_skips_merges():
    raw = log(("aaa1111", "100", "Tổng quan: thêm biểu đồ", "giao-dien", "", ""),
              ("bbb2222", "90", "Sổ đơn: lọc lại", "", "ccc3333 thừa", ""),
              ("ddd4444", "80", 'Revert "X"', "", "", "This reverts commit 0123456789abcdef."),
              ("eee5555", "70", "Gộp main (06c363a) vào nhánh AI", "", "", ""))
    got = m.parse_log(raw)
    assert [c["h"] for c in got] == ["aaa1111", "bbb2222", "ddd4444"]
    assert got[0]["loai"] == "giao-dien" and got[0]["fixes"] is None
    assert got[1]["fixes"] == "ccc3333"
    assert got[2]["fixes"] == "0123456789ab"


def test_version_counts_releases_of_the_same_vn_day():
    assert m.version_for([], T) == "26.12.28"
    one = [{"version": "26.12.28"}]
    assert m.version_for(one, T) == "26.12.28.2"
    assert m.version_for(one + [{"version": "26.12.28.2"}, {"version": None}], T) == "26.12.28.3"
    assert m.version_for(one, T + 86400) == "26.12.29"
    # 23:30 giờ VN vẫn là ngày 28, dù UTC mới 16:30
    assert m.version_for([], T + 11 * 3600 + 1800) == "26.12.28"


def test_reflog_moves_oldest_first_and_merges_redeploys_of_same_commit():
    raw = "\n".join([S.join(["ccc", "HEAD@{300}", "reset: moving to origin/main"]),
                     S.join(["ccc", "HEAD@{250}", "reset: moving to origin/main"]),
                     S.join(["xxx", "HEAD@{240}", "commit: sửa tay"]),
                     S.join(["bbb", "HEAD@{200}", "reset: moving to origin/main"]),
                     S.join(["aaa", "HEAD@{100}", "clone: from github"])])
    assert m.moves_from_reflog(raw) == [("bbb", 200), ("ccc", 250)]


def test_stale_pending_becomes_failed_release(monkeypatch):
    monkeypatch.setattr(m, "commits_between", lambda a, b: [{"h": b, "t": 1, "s": "x", "loai": None, "fixes": None}])
    rel = [{"version": "26.12.27", "status": "ok", "to": "aaa"}]
    rec = m.close_stale(rel, {"started_at": 5, "head_before": "aaa"}, "bbb")
    assert rec["status"] == "failed" and rec["version"] is None and rec["from"] == "aaa" and rec["to"] == "bbb"
    assert rel[-1] is rec and m.last_ok(rel)["to"] == "aaa"
    # lượt trước chết trước cả khi kéo code: không có gì để ghi
    assert m.close_stale(rel, {"started_at": 5}, "aaa") is None


def test_start_finish_cycle_on_disk(tmp_path, monkeypatch):
    monkeypatch.setattr(m, "DIR", str(tmp_path))
    heads = iter(["aaa", "bbb", "bbb", "ccc"])
    monkeypatch.setattr(m, "head", lambda: next(heads))
    monkeypatch.setattr(m, "backfill", lambda: [{"version": "26.12.27", "status": "ok", "to": "aaa", "commits": []}])
    monkeypatch.setattr(m, "commits_between", lambda a, b: [{"h": b, "t": 1, "s": "x", "loai": None, "fixes": None}])
    m.cmd_start()                      # HEAD aaa: dựng sổ từ reflog, đặt dấu
    assert m.read_pending()["head_before"] == "aaa"
    m.cmd_start()                      # lượt trước chết dở sau khi kéo bbb → bản cài hỏng, dấu mới
    rel, existed = m.load()
    assert existed and [r["status"] for r in rel] == ["ok", "failed"] and rel[1]["to"] == "bbb"
    m.cmd_finish()                     # lượt này xong ở ccc: gom từ bản chạy được gần nhất (aaa), không phải từ bbb
    rel, _ = m.load()
    assert rel[-1]["status"] == "ok" and rel[-1]["from"] == "aaa" and rel[-1]["to"] == "ccc" and rel[-1]["version"]
    assert m.read_pending() is None
