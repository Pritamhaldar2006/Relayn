
import asyncio
from datetime import datetime, timezone

import jwt
from fastapi import (
    FastAPI, WebSocket, WebSocketDisconnect,
    Depends, HTTPException,Query
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from sqlalchemy import and_, or_
from database import Base, engine, SessionLocal, get_db
from models import User,Message
from schemas import AuthRequest, AuthResponse, UserResponse
from security import (
    hash_password,
    verify_password,
    create_access_token,
    decode_access_token
)

app = FastAPI(title="Luma Chat API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

Base.metadata.create_all(bind=engine)

# username -> connected WebSocket clients
connections: dict[str, set[WebSocket]] = {}

bearer_scheme = HTTPBearer(auto_error=False)


@app.get("/")
async def home():
    return {"message": "Relayn Chat server is running"}


# ---------------- AUTHENTICATION ----------------

@app.post("/auth/register", response_model=AuthResponse)
def register(data: AuthRequest, db: Session = Depends(get_db)):

    existing_user = db.query(User).filter(
        User.username == data.username
    ).first()

    if existing_user:
        raise HTTPException(
            status_code=409,
            detail="Username already exists"
        )

    user = User(
        username=data.username,
        hashed_password=hash_password(data.password)
    )

    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(str(user.id))

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"username": user.username}
    }


@app.post("/auth/login", response_model=AuthResponse)
def login(data: AuthRequest, db: Session = Depends(get_db)):

    user = db.query(User).filter(
        User.username == data.username
    ).first()

    if not user or not verify_password(
        data.password, user.hashed_password
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid username or password"
        )

    token = create_access_token(str(user.id))

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"username": user.username}
    }


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
    db: Session = Depends(get_db)
):
    if credentials is None:
        raise HTTPException(
            status_code=401,
            detail="Authentication token missing"
        )

    user_id = decode_access_token(credentials.credentials)

    if user_id is None:
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired token"
        )

    try:
        user_id = int(user_id)
    except (TypeError, ValueError):
        raise HTTPException(status_code=401, detail="Invalid token")

    user = db.query(User).filter(User.id == user_id).first()

    if not user:
        raise HTTPException(status_code=401, detail="User not found")

    return user


@app.get("/auth/me", response_model=UserResponse)
def me(user: User = Depends(get_current_user)):
    return {"username": user.username}


@app.get("/messages/{username}")
def get_messages(
    username: str,
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    username = username.strip().lower()

    other_user = db.query(User).filter(
        User.username == username
    ).first()

    if not other_user:
        raise HTTPException(
            status_code=404,
            detail="Recipient user not found"
        )

    history = (
    db.query(Message)
    .filter(
        or_(
            and_(
                Message.sender_id == current_user.id,
                Message.recipient_id == other_user.id
            ),
            and_(
                Message.sender_id == other_user.id,
                Message.recipient_id == current_user.id
            )
        )
    )
    .order_by(Message.timestamp.desc(), Message.id.desc())
    .limit(50)
    .all()
)

    history.reverse()

    return [
        {
            "id": message.id,
            "sender": (
                current_user.username
                if message.sender_id == current_user.id
                else other_user.username
            ),
            "recipient": (
                other_user.username
                if message.recipient_id == other_user.id
                else current_user.username
            ),
            "text": message.content,
            "timestamp": message.timestamp.isoformat()
        }
        for message in history
    ]



# ---------------- CONVERSATION LIST ----------------


@app.get("/conversations")
def get_conversations(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    # Fetch all messages involving the logged-in user.
    all_messages = (
        db.query(Message)
        .filter(
            or_(
                Message.sender_id == current_user.id,
                Message.recipient_id == current_user.id
            )
        )
        .order_by(
            Message.timestamp.desc(),
            Message.id.desc()
        )
        .all()
    )

    latest_messages = {}
    unread_counts = {}

    for message in all_messages:

        # Identify the other participant.
        if message.sender_id == current_user.id:
            contact_id = message.recipient_id
        else:
            contact_id = message.sender_id

        # Store the latest message for each contact.
        if contact_id not in latest_messages:
            latest_messages[contact_id] = message

        # Count incoming unread messages.
        if (
            message.recipient_id == current_user.id
            and message.read_at is None
        ):
            unread_counts[contact_id] = (
                unread_counts.get(contact_id, 0) + 1
            )

    # Fetch contact usernames.
    contact_ids = list(latest_messages.keys())

    if not contact_ids:
        return []

    users = (
        db.query(User)
        .filter(User.id.in_(contact_ids))
        .all()
    )

    user_map = {
        user.id: user.username
        for user in users
    }

    # Build conversation response.
    conversations = []

    for contact_id, message in latest_messages.items():

        if contact_id not in user_map:
            continue

        conversations.append({
            "username": user_map[contact_id],
            "last_message": message.content,
            "timestamp": message.timestamp.isoformat(),
            "unread_count": unread_counts.get(contact_id, 0)
        })

    return conversations


@app.patch("/conversations/{username}/read")
def mark_conversation_read(
    username: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    username = username.strip().lower()

    # Find the other user.
    other_user = (
        db.query(User)
        .filter(User.username == username)
        .first()
    )

    if not other_user:
        raise HTTPException(
            status_code=404,
            detail="User not found"
        )

    # Mark all unread incoming messages as read.
    updated_count = (
        db.query(Message)
        .filter(
            Message.sender_id == other_user.id,
            Message.recipient_id == current_user.id,
            Message.read_at.is_(None)
        )
        .update(
            {
                Message.read_at: datetime.now(timezone.utc)
            },
            synchronize_session=False
        )
    )

    db.commit()

    return {
        "message": "Conversation marked as read",
        "username": other_user.username,
        "marked_read": updated_count
    }

# ---------------- PRIVATE MESSAGING ----------------

async def deliver(username: str, payload: dict):
    clients = list(connections.get(username, set()))

    for client in clients:
        try:
            await client.send_json(payload)
        except Exception:
            connections.get(username, set()).discard(client)



@app.websocket("/ws")
async def private_chat(websocket: WebSocket):

    await websocket.accept()
    username = None
    user_id = None

    try:
        # 1. Authenticate the WebSocket connection
        auth_message = await asyncio.wait_for(
            websocket.receive_json(),
            timeout=10
        )

        if not isinstance(auth_message, dict):
            await websocket.close(code=1008)
            return

        if auth_message.get("type") != "auth":
            await websocket.close(code=1008)
            return

        token = auth_message.get("token")

        if not isinstance(token, str):
            await websocket.close(code=1008)
            return

        user_id = decode_access_token(token)

        if user_id is None:
            await websocket.close(code=1008)
            return

        try:
            user_id = int(user_id)
        except (TypeError, ValueError):
            await websocket.close(code=1008)
            return

        # 2. Identify authenticated user
        db = SessionLocal()

        try:
            user = db.query(User).filter(
                User.id == user_id
            ).first()

            if not user:
                await websocket.close(code=1008)
                return

            username = user.username

        finally:
            db.close()

        connections.setdefault(username, set()).add(websocket)

        await websocket.send_json({
            "type": "auth_success",
            "user": {"username": username}
        })

        # 3. Receive messages
        while True:

            data = await websocket.receive_json()

            if not isinstance(data, dict):
                continue

            recipient = data.get("recipient")
            message_text = data.get("text")

            if not isinstance(recipient, str):
                continue

            if not isinstance(message_text, str):
                continue

            recipient = recipient.strip().lower()
            message_text = message_text.strip()

            if (
                not recipient
                or len(recipient) > 30
                or not message_text
                or len(message_text) > 2000
                or recipient == username
            ):
                continue

            # 4. Save message in PostgreSQL
            db = SessionLocal()

            try:
                recipient_user = db.query(User).filter(
                    User.username == recipient
                ).first()

                if not recipient_user:
                    await websocket.send_json({
                        "type": "error",
                        "message": "Recipient does not exist"
                    })
                    continue

                new_message = Message(
                    sender_id=user_id,
                    recipient_id=recipient_user.id,
                    content=message_text,
                    timestamp=datetime.now(timezone.utc)
                )

                db.add(new_message)
                db.commit()
                db.refresh(new_message)

                print(
                    f"Message saved: {username} -> {recipient}, "
                    f"ID: {new_message.id}"
                )

                # 5. Create message payload
                payload = {
                    "id": new_message.id,
                    "sender": username,
                    "recipient": recipient,
                    "text": new_message.content,
                    "timestamp": new_message.timestamp.isoformat()
                }

            except Exception as error:
                db.rollback()
                print("Message database error:", error)

                await websocket.send_json({
                    "type": "error",
                    "message": "Could not save message"
                })
                continue

            finally:
                db.close()

            # 6. Deliver saved message to both users
            await deliver(recipient, payload)
            await deliver(username, payload)

    except asyncio.TimeoutError:
        await websocket.close(
            code=1008,
            reason="Authentication timeout"
        )

    except WebSocketDisconnect:
        pass

    finally:
        if username:
            user_connections = connections.get(username)

            if user_connections:
                user_connections.discard(websocket)

                if not user_connections:
                    connections.pop(username, None)
