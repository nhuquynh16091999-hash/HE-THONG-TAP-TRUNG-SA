"""
Nút "Cập nhật ngay" trên MÁY CHỦ VPS (28/11/2026).

Dashboard ghi yêu cầu vào bảng refresh_requests khi người dùng bấm nút. Bản Docker có lịch việc nền
(ops/docker/scheduler.py) nhặt yêu cầu mỗi 15 giây; máy chủ VPS chạy systemd timer nên KHÔNG có ai nhặt:
từ lúc chuyển Postgres (16/11) mọi lần bấm trên máy chủ đều nằm "pending" mãi, nút quay "Đang cập nhật…"
tới 6 tiếng (yêu cầu 22/11 và 28/11 của Sỹ Anh). Dashboard không biết điều đó vì bảng job_runs chép từ bản
Docker sang còn dòng cũ nên nó tưởng máy có lịch.

File này là người nhặt của máy chủ: talpha-refresh.timer gọi mỗi 20 giây (ops/deploy/vps-setup.sh dựng).
  • Không ai bấm → thoát ngay (một câu SELECT).
  • Có yêu cầu → nhận (pending → running, các lần bấm dồn lại gộp một lượt) rồi chạy ĐÚNG hai dịch vụ của
    lịch mỗi giờ, theo thứ tự:  talpha-sync.service  (kéo đơn POS + chi tiêu Meta, dựng lại view)
                                 talpha-report.service (dựng báo cáo — xoá mốc "<50 phút" trước)
    Gọi qua systemctl nên dùng nguyên môi trường + khoá của hai dịch vụ đó, và không bao giờ chạy chồng
    lượt mỗi giờ: dịch vụ đang chạy thì systemctl chờ lượt đó xong.
  • Mỗi bước ghi job_runs → dashboard hiện "Kéo đơn POS + chi tiêu Meta — từ 20:58" và giờ xong.

Lượt trước chết giữa chừng (máy tắt, bị kill) để lại yêu cầu "running": lượt gọi sau dọn thành hỏng —
systemd không chạy hai bản của dịch vụ này cùng lúc, nên "running" lúc bắt đầu luôn là của lượt đã chết.
"""
import os
import subprocess
import sys
import time

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if REPO not in sys.path:
    sys.path.insert(0, REPO)

from sync.core import job_log  # noqa: E402
from sync.core.pg import get_connection  # noqa: E402

SYNC_UNIT = "talpha-sync.service"
REPORT_UNIT = "talpha-report.service"


def request_waiting() -> bool:
    """Có yêu cầu đang chờ / đang chạy dở không. Một kết nối, một câu SELECT — đường đi của 99% lượt gọi.
    Kho số không nối được thì coi như không có: 20 giây sau hỏi lại, không rải lỗi vào nhật ký mỗi lượt."""
    try:
        with get_connection() as c:
            return bool(c.execute(
                "SELECT EXISTS (SELECT 1 FROM refresh_requests WHERE status IN ('pending', 'running'))").fetchone()[0])
    except Exception as e:   # noqa: BLE001
        print(f"không hỏi được kho số: {str(e).splitlines()[0] if str(e) else type(e).__name__}", flush=True)
        return False


def reports_dir() -> str:
    """Thư mục daily_guarded.sh ghi mốc last_run_epoch — đọc từ chính dịch vụ báo cáo, không đoán."""
    try:
        env = subprocess.run(["systemctl", "show", REPORT_UNIT, "-p", "Environment", "--value"],
                             capture_output=True, text=True, timeout=20).stdout
    except Exception:   # noqa: BLE001
        env = ""
    for part in env.split():
        if part.startswith("TALPHA_REPORTS_DIR="):
            return part.split("=", 1)[1]
    return os.path.join(REPO, "ops", "talpha_reports")


def clear_report_marker() -> None:
    """daily_guarded.sh bỏ lượt nếu lượt trước chưa quá 50 phút — lượt bấm tay thì xoá mốc trước."""
    try:
        os.remove(os.path.join(reports_dir(), "last_run_epoch"))
    except FileNotFoundError:
        pass


def run_unit(job: str, unit: str, triggered_by: str) -> int:
    """Chạy một dịch vụ systemd tới khi xong, ghi lượt vào job_runs kèm mấy dòng nhật ký cuối. Trả mã thoát."""
    run_id = job_log.start_run(job, triggered_by)
    since = time.strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{job}] bắt đầu ({triggered_by})", flush=True)
    try:
        rc = subprocess.run(["systemctl", "start", unit]).returncode
    except Exception as e:   # noqa: BLE001
        print(f"[{job}] không gọi được systemctl: {e}", flush=True)
        rc = 1
    try:
        tail = subprocess.run(["journalctl", "-u", unit, "--since", since, "--no-pager", "-o", "cat", "-n", "40"],
                              capture_output=True, text=True, timeout=30).stdout
    except Exception:   # noqa: BLE001
        tail = ""
    print(f"[{job}] xong rc={rc}", flush=True)
    job_log.finish_run(run_id, rc, tail)
    return rc


def main() -> int:
    if not request_waiting():
        return 0
    job_log.fail_stale_runs()   # "running" còn sót là của lượt đã chết — xem đầu file
    request = job_log.claim_refresh_request()
    if not request:
        return 0
    triggered_by = f"bấm tay: {request[1] or '?'}"
    ok = False
    try:
        rc_sync = run_unit("sync", SYNC_UNIT, triggered_by)
        clear_report_marker()
        rc_report = run_unit("bao_cao", REPORT_UNIT, triggered_by)
        ok = rc_sync == 0 and rc_report == 0
    finally:
        job_log.finish_refresh_request(ok)
    # Luôn 0: lượt hỏng đã ghi ở refresh_requests + job_runs (dashboard hiện lý do); trả mã lỗi chỉ làm
    # dịch vụ nhận lệnh nằm trong danh sách "failed" của systemd vì một lần Meta / POS chập chờn.
    return 0


if __name__ == "__main__":
    sys.exit(main())
