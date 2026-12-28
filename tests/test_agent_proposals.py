"""Sổ đề xuất chờ duyệt của agent (ops/agent/proposals.py): thêm, sửa, đóng, trần số đề xuất đang chờ."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "ops", "agent"))
import proposals as m  # noqa: E402


def row(pid="agent/va-so-don", **over):
    base = {"id": pid, "kind": "ban-va", "title": "Sổ đơn: lọc ngày lệch một ngày", "why": "log báo lỗi 12 lần",
            "what": "sửa order-ledger.ts", "tests": "order-ledger 40 qua", "risk": "thấp", "commit": "abc1234"}
    base.update(over)
    return base


def test_add_then_edit_keeps_first_time_and_stays_open():
    items, err = m.upsert([], row(), 100)
    assert err is None and items[0]["status"] == "cho-duyet" and items[0]["at"] == 100
    items, err = m.upsert(items, row(commit="def5678"), 200)
    assert err is None and len(items) == 1 and items[0]["commit"] == "def5678" and items[0]["at"] == 100


def test_add_rejects_bad_id_kind_and_missing_fields():
    assert m.upsert([], row(pid="main"), 1)[1]
    assert m.upsert([], row(pid="agent/../x"), 1)[1]
    assert m.upsert([], row(kind="so-lieu"), 1)[1]
    assert m.upsert([], row(tests=""), 1)[1] == "thiếu --tests"


def test_open_cap_blocks_new_but_not_edits():
    items = []
    for i in range(m.MAX_OPEN):
        items, err = m.upsert(items, row(pid="agent/va-viec-%d" % i), i)
        assert err is None
    assert "không nhận thêm" in m.upsert(items, row(pid="agent/tn-moi"), 9)[1]
    assert m.upsert(items, row(pid="agent/va-viec-0", title="Sửa lại"), 9)[1] is None


def test_mark_closes_and_closed_cannot_be_reopened_by_add():
    items, _ = m.upsert([], row(), 100)
    assert m.mark(items, "agent/khong-co", "da-len", "", 1)[1]
    assert m.mark(items, "agent/va-so-don", "duyet", "", 1)[1]
    items, err = m.mark(items, "agent/va-so-don", "da-len", "đã deploy abc1234", 300)
    assert err is None and items[0]["status"] == "da-len" and items[0]["closed_at"] == 300
    assert "đã đóng" in m.upsert(items, row(), 400)[1]


def test_cli_roundtrip_writes_file(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(m, "DIR", str(tmp_path))
    args = ["add"] + [x for k, v in row().items() for x in ("--" + k, v)]
    assert m.main(args) == 0
    assert m.main(["mark", "agent/va-so-don", "tu-choi", "--note", "không cần"]) == 0
    capsys.readouterr()
    assert m.main(["list"]) == 0
    out = capsys.readouterr().out
    assert '"open": 0' in out and "tu-choi" in out
