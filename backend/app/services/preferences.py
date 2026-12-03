"""用户偏好与显示名的读写。"""

from sqlalchemy.orm import Session

from app.models.user import User
from app.schemas.settings import UserPreferencesOut, UserPreferencesUpdate


def get_user_preferences(user: User) -> UserPreferencesOut:
    return UserPreferencesOut(display_name=user.display_name)


def update_user_preferences(
    db: Session, user: User, payload: UserPreferencesUpdate
) -> UserPreferencesOut:
    user.display_name = payload.display_name
    db.commit()
    db.refresh(user)
    return get_user_preferences(user)
