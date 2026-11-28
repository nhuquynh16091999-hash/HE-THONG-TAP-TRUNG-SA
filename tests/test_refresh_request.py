"""
Người nhận lệnh "Cập nhật ngay" của máy chủ VPS — ops/deploy/refresh_request.py (28/11/2026).

Chạy: TALPHA_RULES="$PWD/config/talpha_rules.json" python3 -m pytest tests/test_refresh_request.py -q

Từ 16/11 tới 28/11/2026 nút "Cập nhật ngay" trên máy chủ không ai nhận: yêu cầu nằm "pending", nút quay mãi.
Canh: không ai bấm thì KHÔNG đụng dịch vụ nào; có yêu cầu thì kéo số TRƯỚC, báo cáo SAU, xoá mốc "<50 phút",
và luôn đóng yêu cầu — kể cả khi giữa chừng có lỗi.
"""
import importlib.util
import sys
import types
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


@pytest.fixture
def runner(monkeypatch, tmp_path):
    """Nạp refresh_request.py với sổ lượt chạy + kết nối kho GIẢ — không cần Postgres, không gọi systemctl thật."""
    import sync.core
    log = {"calls": [], "runs": [], "finished": [], "stale_cleared": 0, "marker": tmp_path / "last_run_epoch"}
    log["marker"].write_text("1764300000")
    fake_log = types.ModuleType("sync.core.job_log")
    fake_log.start_run = lambda job, by="lịch": log["runs"].append((job, by)) or len(log["runs"])
    fake_log.finish_run = lambda run_id, rc, tail="": log["runs"].append(("xong", run_id, rc))
    fake_log.fail_stale_runs = lambda: log.__setitem__("stale_cleared", log["stale_cleared"] + 1)
    fake_log.finish_refresh_request = lambda ok: log["finished"].append(ok)
    fake_log.claim_refresh_request = lambda: None
    fake_pg = types.ModuleType("sync.core.pg")
    fake_pg.get_connection = lambda *a, **k: pytest.fail("phép thử không được nối kho thật")
    for name, mod in (("job_log", fake_log), ("pg", fake_pg)):
        monkeypatch.setitem(sys.modules, f"sync.core.{name}", mod)
        monkeypatch.setattr(sync.core, name, mod, raising=False)
    spec = importlib.util.spec_from_file_location("refresh_request_under_test", ROOT / "ops" / "deploy" / "refresh_request.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)

    class Done:
        def __init__(self, rc=0, out=""):
            self.returncode, self.stdout = rc, out

    def fake_run(cmd, **kw):
        log["calls"].append(cmd)
        if cmd[:2] == ["systemctl", "show"]:
            return Done(out=f"TALPHA_RULES=/x/rules.json TALPHA_REPORTS_DIR={tmp_path} TALPHA_REPO=/opt/talpha\n")
        if cmd[:2] == ["systemctl", "start"]:
            return Done(rc=log.get("rc", {}).get(cmd[2], 0))
        return Done(out="dòng nhật ký cuối\n")
    monkeypatch.setattr(m.subprocess, "run", fake_run)
    return m, log


def started(log):
    return [c[2] for c in log["calls"] if c[:2] == ["systemctl", "start"]]


def test_nobody_pressed_touches_nothing(runner, monkeypatch):
    m, log = runner
    monkeypatch.setattr(m, "request_waiting", lambda: False)
    monkeypatch.setattr(m.job_log, "claim_refresh_request", lambda: pytest.fail("không được nhận khi không ai bấm"))
    assert m.main() == 0
    assert log["calls"] == [] and log["runs"] == [] and log["finished"] == [] and log["stale_cleared"] == 0
    assert log["marker"].exists()


def test_request_runs_sync_then_report_and_closes(runner, monkeypatch):
    m, log = runner
    monkeypatch.setattr(m, "request_waiting", lambda: True)
    monkeypatch.setattr(m.job_log, "claim_refresh_request", lambda: (3, "sanh"))
    assert m.main() == 0
    assert started(log) == ["talpha-sync.service", "talpha-report.service"]          # kéo số trước, báo cáo sau
    assert not log["marker"].exists()                                               # mốc "<50 phút" đã xoá
    assert [r for r in log["runs"] if r[0] != "xong"] == [("sync", "bấm tay: sanh"), ("bao_cao", "bấm tay: sanh")]
    assert log["finished"] == [True] and log["stale_cleared"] == 1


def test_failed_sync_still_builds_report_and_marks_failed(runner, monkeypatch):
    m, log = runner
    log["rc"] = {"talpha-sync.service": 1}
    monkeypatch.setattr(m, "request_waiting", lambda: True)
    monkeypatch.setattr(m.job_log, "claim_refresh_request", lambda: (4, None))
    assert m.main() == 0                                                            # dịch vụ nhận lệnh không "failed" vì Meta chập chờn
    assert started(log) == ["talpha-sync.service", "talpha-report.service"]
    assert ("xong", 1, 1) in log["runs"] and log["finished"] == [False]
    assert ("sync", "bấm tay: ?") in log["runs"]


def test_request_always_closed_even_if_step_crashes(runner, monkeypatch):
    m, log = runner
    monkeypatch.setattr(m, "request_waiting", lambda: True)
    monkeypatch.setattr(m.job_log, "claim_refresh_request", lambda: (5, "thai"))
    monkeypatch.setattr(m, "clear_report_marker", lambda: (_ for _ in ()).throw(OSError("đĩa hỏng")))
    with pytest.raises(OSError):
        m.main()
    assert log["finished"] == [False]                                               # không để yêu cầu "running" mãi


def test_someone_else_claimed_first(runner, monkeypatch):
    m, log = runner
    monkeypatch.setattr(m, "request_waiting", lambda: True)
    monkeypatch.setattr(m.job_log, "claim_refresh_request", lambda: None)
    assert m.main() == 0 and started(log) == [] and log["finished"] == []


def test_database_down_is_quiet(runner, monkeypatch, capsys):
    m, _ = runner

    def down():
        raise RuntimeError("connection refused\nchi tiết dài")
    monkeypatch.setattr(m, "get_connection", down)
    assert m.request_waiting() is False
    assert "connection refused" in capsys.readouterr().out
