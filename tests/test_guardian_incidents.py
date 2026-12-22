"""Sổ sự cố của bộ canh gác (ops/guardian/incidents.py): khi nào tự sửa, khi nào báo, khi nào chuyển agent AI."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "ops", "guardian"))
import incidents as m  # noqa: E402

T0 = 1_800_000_000
STEP = 300


def f(key="dashboard:http", level="critical", owner="agent", fix="restart_dashboard"):
    return {"key": key, "title": "T " + key, "detail": "d", "level": level, "owner": owner, "fix": fix}


def run(state, findings, i, checked=("dashboard", "unit", "log", "report", "api")):
    return m.reconcile(state, findings, set(checked), T0 + i * STEP)


def test_critical_fixes_and_notifies_on_first_sight():
    s = {}
    todo = run(s, [f()], 0)
    assert todo["fixes"] == [("dashboard:http", "restart_dashboard")]
    assert todo["opened"] == ["dashboard:http"]
    assert todo["escalated"] == []


def test_warn_waits_for_second_cycle_before_notifying():
    s = {}
    assert run(s, [f("unit:sync", level="warn", fix="rerun:sync")], 0)["opened"] == []
    assert run(s, [f("unit:sync", level="warn", fix="rerun:sync")], 1)["opened"] == ["unit:sync"]


def test_two_fixes_spaced_then_escalates_to_agent():
    s = {}
    fixed = []
    for i in range(8):
        todo = run(s, [f()], i)
        for key, name in todo["fixes"]:
            m.record_fix(s, key, name, False, "vẫn chết", T0 + i * STEP)
            fixed.append(i)
        if todo["escalated"]:
            break
    assert fixed == [0, 2]                      # hai lần, cách nhau ≥ 9 phút (2 lượt)
    assert i == 4                               # chờ thêm một khoảng sau lần sửa cuối rồi mới chuyển
    assert [r["key"] for r in m.agent_queue(s)] == ["dashboard:http"]
    assert run(s, [f()], 5)["escalated"] == []  # không chuyển lần hai


def test_human_owner_never_goes_to_agent():
    s = {}
    for i in range(6):
        todo = run(s, [f("report:failed", level="warn", owner="human", fix=None)], i)
        assert todo["escalated"] == [] and todo["fixes"] == []
    assert m.agent_queue(s) == []


def test_no_fix_agent_issue_escalates_on_second_cycle():
    s = {}
    assert run(s, [f("log:TypeError x", level="warn", fix=None)], 0)["escalated"] == []
    assert run(s, [f("log:TypeError x", level="warn", fix=None)], 1)["escalated"] == ["log:TypeError x"]


def test_resolve_only_when_its_check_ran_and_only_notified_ones_are_announced():
    s = {}
    run(s, [f("api:/x", level="warn", fix=None), f()], 0)
    # lượt không soát API: sự cố api giữ nguyên; dashboard hết → báo
    todo = run(s, [], 1, checked=("dashboard",))
    assert [r["key"] for r in todo["resolved"]] == ["dashboard:http"]
    assert "api:/x" in s["incidents"]
    # api mới thấy 1 lượt (chưa báo) → hết thì im lặng
    todo = run(s, [], 2)
    assert todo["resolved"] == [] and s["incidents"] == {}
    assert len(s["history"]) == 2


def test_reminder_after_six_hours_and_agent_mark_sticks():
    s = {}
    run(s, [f(fix=None)], 0)
    assert m.agent_queue(s)                      # critical không có cách sửa → agent ngay
    m.agent_mark(s, "dashboard:http", "proposed", "sửa route X", "guardian/fix-1", T0)
    assert m.agent_queue(s) == []
    todo = m.reconcile(s, [f(fix=None)], {"dashboard"}, T0 + 6 * 3600 + 1)
    assert todo["reminders"] == ["dashboard:http"] and todo["escalated"] == []
    text = m.format_opened(s["incidents"]["dashboard:http"], reminder=True, now=T0 + 6 * 3600 + 1)
    assert "guardian/fix-1" in text and "CÒN LỖI" in text


def test_messages_render():
    s = {}
    run(s, [f()], 0)
    m.record_fix(s, "dashboard:http", "restart_dashboard", True, "dashboard trả lời lại", T0)
    assert "✓ restart_dashboard" in m.format_opened(s["incidents"]["dashboard:http"])
    todo = run(s, [], 1)
    assert "ĐÃ HẾT" in m.format_resolved(todo["resolved"][0]) and "restart_dashboard" in m.format_resolved(todo["resolved"][0])
    s["counters"] = {"runs": 288, "opened": 1, "fixes": 1}
    assert "soát 288 lượt" in m.format_heartbeat(s, T0)


def test_board_row_for_dashboard_notifications():
    import board
    s = {}
    run(s, [f()], 0)
    m.record_fix(s, "dashboard:http", "restart_dashboard", False, "chưa lên", T0)
    row = board.row_of("dashboard:http", s["incidents"]["dashboard:http"])
    assert row["key"] == "guardian:dashboard:http" and row["agent"] == "guardian" and row["severity"] == "critical"
    assert row["title"].startswith("Cập nhật hệ thống: ")
    assert "✗ restart_dashboard" in row["detail"] and "5 phút" in row["action"]
    m.agent_mark(s, "dashboard:http", "proposed", "sửa pool", "guardian/fix-pool", T0)
    row = board.row_of("dashboard:http", s["incidents"]["dashboard:http"])
    assert "guardian/fix-pool" in row["action"] and "Agent AI: sửa pool" in row["detail"]
