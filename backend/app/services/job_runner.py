"""processing_jobs 的执行器：外部 worker 与进程内重建 runner 共用。"""

import logging
import os
import socket
import threading
import uuid

from sqlalchemy import func, update

from app.core.config import get_settings
from app.db.session import SessionLocal
from app.models.processing_job import JOB_KIND_REINDEX, JOB_STATUS_RUNNING, ProcessingJob
from app.services import collections, ingestion, jobs

logger = logging.getLogger(__name__)

_HEARTBEAT_SECONDS = 30
_inline_thread: threading.Thread | None = None


def _start_heartbeat(job_id: uuid.UUID) -> threading.Event:
    """长任务执行期间定期续期，避免被 reap_stale 误判为死任务。"""
    stop = threading.Event()

    def beat() -> None:
        while not stop.wait(_HEARTBEAT_SECONDS):
            db = SessionLocal()
            try:
                db.execute(
                    update(ProcessingJob)
                    .where(
                        ProcessingJob.id == job_id,
                        ProcessingJob.status == JOB_STATUS_RUNNING,
                    )
                    .values(locked_at=func.now())
                )
                db.commit()
            except Exception:  # noqa: BLE001  心跳失败不能让任务直接中断
                db.rollback()
                logger.warning("任务心跳更新失败 job_id=%s", job_id)
            finally:
                db.close()

    thread = threading.Thread(
        target=beat, name=f"job-heartbeat-{job_id}", daemon=True
    )
    thread.start()
    return stop


def _mark_finished(job_id: uuid.UUID, error: str | None) -> None:
    db = SessionLocal()
    try:
        current = db.get(ProcessingJob, job_id)
        if current is None:
            return
        if error is None:
            jobs.mark_succeeded(db, current)
        else:
            jobs.mark_failed(db, current, error)
    finally:
        db.close()


def run_claimed_job(job: ProcessingJob) -> None:
    """执行一个已 claim 的任务；失败按任务表策略退避重试。"""
    heartbeat = _start_heartbeat(job.id)
    try:
        if job.kind == JOB_KIND_REINDEX:
            if job.collection_id is None:
                raise RuntimeError("重建索引任务缺少 collection_id")
            document_ids = (
                [uuid.UUID(str(item)) for item in job.document_ids]
                if job.document_ids
                else None
            )
            collections.run_reindex(
                job.collection_id, job.provider_key, document_ids=document_ids
            )
        else:
            if job.document_id is None:
                raise RuntimeError("文件入库任务缺少 document_id")
            ingestion.run_ingestion(job.document_id)
    except Exception as exc:  # noqa: BLE001  失败要写回任务表
        logger.exception(
            "任务失败 job_id=%s kind=%s document_id=%s collection_id=%s",
            job.id,
            job.kind,
            job.document_id,
            job.collection_id,
        )
        _mark_finished(job.id, str(exc))
    else:
        _mark_finished(job.id, None)
    finally:
        heartbeat.set()


def run_once(worker_id: str, kinds: tuple[str, ...]) -> bool:
    db = SessionLocal()
    try:
        jobs.reap_stale(db, get_settings().worker_lock_timeout_seconds)
        job: ProcessingJob | None = None
        for kind in kinds:
            job = jobs.claim_next(db, worker_id, kind=kind)
            if job is not None:
                break
    finally:
        db.close()

    if job is None:
        return False
    run_claimed_job(job)
    return True


def start_inline_reindex_worker() -> threading.Event:
    """inline 部署没有独立 worker，用守护线程消费 reindex 队列。

    启动时先把上次进程遗留的 running 立即放回 pending，做到后端重启后续跑。
    """
    stop = threading.Event()
    db = SessionLocal()
    try:
        jobs.requeue_running(db, kind=JOB_KIND_REINDEX)
    finally:
        db.close()

    worker_id = f"{socket.gethostname()}-{os.getpid()}-inline-reindex-{uuid.uuid4().hex[:6]}"

    def loop() -> None:
        poll_seconds = get_settings().worker_poll_seconds
        while not stop.is_set():
            try:
                worked = run_once(worker_id, (JOB_KIND_REINDEX,))
            except Exception:  # noqa: BLE001  单次异常不能让 runner 退出
                logger.exception("inline 索引任务异常")
                worked = False
            if not worked:
                stop.wait(poll_seconds)

    global _inline_thread
    _inline_thread = threading.Thread(
        target=loop, name="inline-reindex-worker", daemon=True
    )
    _inline_thread.start()
    return stop


def stop_inline_reindex_worker(stop: threading.Event) -> None:
    global _inline_thread
    stop.set()
    thread = _inline_thread
    if thread is not None:
        thread.join(timeout=5)
        _inline_thread = None


__all__ = [
    "run_once",
    "run_claimed_job",
    "start_inline_reindex_worker",
    "stop_inline_reindex_worker",
]
