
import asyncio
from datetime import datetime, timezone

import jwt
from fastapi import (
    FastAPI, WebSocket, WebSocketDisconnect,
    Depends, HTTPException
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from database import Base, engine, SessionLocal, get_db
from models import User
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
    return {"message": "Luma Chat server is running"}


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

    try:
        # First message must contain the JWT token.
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

            payload = {
                "sender": username,
                "recipient": recipient,
                "text": message_text,
                "timestamp": datetime.now(timezone.utc).isoformat()
            }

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
