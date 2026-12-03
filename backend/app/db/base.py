"""SQLAlchemy 声明式 Base 与约束命名约定。"""

from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    """所有 ORM 实体的基类。"""
