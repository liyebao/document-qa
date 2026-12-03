"""单元测试：用户偏好读写与默认值。"""

import uuid

from app.models.user import User
from app.schemas.settings import UserPreferencesUpdate
from app.services import preferences


class _DB:
    def __init__(self) -> None:
        self.commits = 0

    def commit(self) -> None:
        self.commits += 1

    def refresh(self, _user: User) -> None:
        pass


def test_display_name_is_user_level_and_can_be_updated_or_cleared() -> None:
    user = User(id=uuid.uuid4(), email="local@localhost", display_name="测试用户甲")
    db = _DB()

    assert preferences.get_user_preferences(user).display_name == "测试用户甲"
    updated = preferences.update_user_preferences(
        db, user, UserPreferencesUpdate(display_name="  测试用户乙  ")
    )

    assert updated.display_name == "测试用户乙"
    assert user.display_name == "测试用户乙"
    assert db.commits == 1

    cleared = preferences.update_user_preferences(
        db, user, UserPreferencesUpdate(display_name="")
    )
    assert cleared.display_name is None
    assert user.display_name is None
    assert db.commits == 2
