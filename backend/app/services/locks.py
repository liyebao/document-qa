"""基于数据库的轻量互斥锁，避免并发摄取重复处理。"""

import uuid
from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session


def _lock_key(collection_id: uuid.UUID):
    return func.hashtext(str(collection_id))


def lock_collection_index(db: Session, collection_id: uuid.UUID) -> None:
    # 等锁可能超过数据库的 statement_timeout（并发上传时尤甚）；等锁本就是预期行为。
    db.execute(text("SET LOCAL statement_timeout = 0"))
    db.execute(select(func.pg_advisory_xact_lock(_lock_key(collection_id))))


def try_collection_index_lock(db: Session, collection_id: uuid.UUID) -> bool:
    return bool(
        db.scalar(select(func.pg_try_advisory_xact_lock(_lock_key(collection_id))))
    )


@contextmanager
def collection_index_lock(db: Session, collection_id: uuid.UUID) -> Iterator[None]:
    # 会话锁必须留在同一物理连接上；业务 Session 分批 commit 会归还连接。
    lock_connection = db.get_bind().engine.connect()
    try:
        # 同上：排队等锁不应被 statement_timeout 打断。
        lock_connection.execute(text("SET LOCAL statement_timeout = 0"))
        lock_connection.execute(select(func.pg_advisory_lock(_lock_key(collection_id))))
        lock_connection.commit()
        try:
            yield
        except BaseException:
            db.rollback()
            raise
        finally:
            try:
                lock_connection.execute(
                    select(func.pg_advisory_unlock(_lock_key(collection_id)))
                )
                lock_connection.commit()
            except SQLAlchemyError:
                lock_connection.rollback()
                lock_connection.invalidate()
    finally:
        lock_connection.close()
