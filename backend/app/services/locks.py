"""基于数据库的轻量互斥锁，避免并发摄取重复处理。"""

import uuid
from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session


def _lock_key(collection_id: uuid.UUID):
    return func.hashtext(str(collection_id))


def lock_collection_index(db: Session, collection_id: uuid.UUID) -> None:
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
