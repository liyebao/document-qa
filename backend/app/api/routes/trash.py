"""回收站接口：列表、恢复与彻底删除。"""

import uuid

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.trash import TrashKind, TrashOut
from app.services import trash

router = APIRouter(prefix="/api/trash", tags=["trash"])


@router.get("", response_model=TrashOut)
def list_trash(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> TrashOut:
    """回收站：已删除但还能恢复的资料集、文件与会话。"""
    return TrashOut(items=trash.list_trash(db, user))


@router.post("/{kind}/{item_id}/restore", status_code=204)
def restore_trash_item(
    kind: TrashKind,
    item_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    trash.restore(db, user, kind, item_id)
    return Response(status_code=204)


@router.delete("/{kind}/{item_id}", status_code=204)
def purge_trash_item(
    kind: TrashKind,
    item_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """彻底删除：磁盘文件一并清理，无法恢复。"""
    trash.purge(db, user, kind, item_id)
    return Response(status_code=204)
