"""独立任务 worker：消费 processing_jobs 中的文件入库与资料集重建任务。

用法（在 backend 目录执行）：
    python -m app.worker
"""
import logging
import os
import signal
import socket
import time
import uuid

from app.core.config import get_settings
from app.core.logging import configure_logging
from app.models.processing_job import JOB_KIND_INGEST, JOB_KIND_REINDEX
from app.services.job_runner import run_once

logger = logging.getLogger(__name__)

_stop = False


def _handle_signal(signum: int, frame: object) -> None:
    global _stop
    _stop = True
    logger.info("收到停止信号，等待当前任务结束后退出")


def main() -> None:
    configure_logging()
    settings = get_settings()
    worker_id = f"{socket.gethostname()}-{os.getpid()}-{uuid.uuid4().hex[:6]}"
    signal.signal(signal.SIGTERM, _handle_signal)
    signal.signal(signal.SIGINT, _handle_signal)
    logger.info("入库 worker 启动 id=%s", worker_id)

    while not _stop:
        try:
            worked = run_once(worker_id, (JOB_KIND_INGEST, JOB_KIND_REINDEX))
        except Exception:  # noqa: BLE001  单次异常不能让 worker 退出
            logger.exception("worker 循环异常")
            worked = False
        if not worked:
            time.sleep(settings.worker_poll_seconds)

    logger.info("入库 worker 退出 id=%s", worker_id)


if __name__ == "__main__":
    main()
