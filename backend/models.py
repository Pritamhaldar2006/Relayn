
from sqlalchemy import Column, Integer, String, ForeignKey, DateTime, Index
from database import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(30), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)


class Message(Base):
    __tablename__ = "messages"

    id = Column(Integer, primary_key=True, index=True)

    sender_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    recipient_id = Column(Integer, ForeignKey("users.id"), nullable=False)

    content = Column(String(2000), nullable=False)

    timestamp = Column(DateTime(timezone=True), nullable=False)

    # NULL means unread; a timestamp means read
    read_at = Column(DateTime(timezone=True), nullable=True, default=None)

    __table_args__ = (
        Index("ix_messages_conversation", "sender_id", "recipient_id", "timestamp"),
    )
