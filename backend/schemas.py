
import re
from pydantic import BaseModel, Field, field_validator


class AuthRequest(BaseModel):
    username: str = Field(min_length=3, max_length=30)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("username")
    @classmethod
    def validate_username(cls, value):
        value = value.strip().lower()

        if not re.fullmatch(r"[a-z0-9_]+", value):
            raise ValueError(
                "Username can contain only letters, numbers and underscores"
            )

        return value


class UserResponse(BaseModel):
    username: str


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse
