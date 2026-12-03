import sqlite3
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

import backend.config
from backend.main import app


def test_signup_valid_gmail_sets_cookie_and_hashes_password():
    with TestClient(app) as c:
        resp = c.post(
            "/api/auth/signup",
            json={"email": "  Alice.Student@GMAIL.com ", "password": "strongpass123"},
        )
        assert resp.status_code == 201
        data = resp.json()
        assert data["user"]["email"] == "alice.student@gmail.com"
        assert "password" not in str(data).lower()
        assert "token" not in str(data).lower()
        assert backend.config.SESSION_COOKIE_NAME in c.cookies

        # Verify password is stored hashed in SQLite, never plaintext
        conn = sqlite3.connect(str(backend.config.AUTH_DB_PATH))
        try:
            row = conn.execute(
                "SELECT email, password_hash FROM users WHERE email = ?;",
                ("alice.student@gmail.com",),
            ).fetchone()
            assert row is not None
            assert row[1].startswith("pbkdf2_sha256$")
            assert "strongpass123" not in row[1]
        finally:
            conn.close()

        # /api/auth/me returns the logged-in user
        me = c.get("/api/auth/me")
        assert me.status_code == 200
        assert me.json()["user"]["email"] == "alice.student@gmail.com"


@pytest.mark.parametrize(
    "bad_email",
    [
        "user@yahoo.com",
        "user@googlemail.com",
        "user@gmail.co",
        "user@fakegmail.com",
        "notanemail",
        "@gmail.com",
        ".user@gmail.com",
        "user..name@gmail.com",
        "user name@gmail.com",
    ],
)
def test_signup_rejects_non_gmail_or_invalid_email(bad_email):
    with TestClient(app) as c:
        resp = c.post(
            "/api/auth/signup",
            json={"email": bad_email, "password": "strongpass123"},
        )
        assert resp.status_code == 400
        assert resp.json()["detail"]["error"] == "INVALID_EMAIL"


def test_signup_rejects_short_password():
    with TestClient(app) as c:
        resp = c.post(
            "/api/auth/signup",
            json={"email": "bob@gmail.com", "password": "short"},
        )
        assert resp.status_code == 400
        assert resp.json()["detail"]["error"] == "INVALID_PASSWORD"


def test_signup_rejects_duplicate_case_insensitive():
    with TestClient(app) as c:
        first = c.post(
            "/api/auth/signup",
            json={"email": "DuplicateUser@gmail.com", "password": "password123"},
        )
        assert first.status_code == 201

        second = c.post(
            "/api/auth/signup",
            json={"email": "  duplicateuser@GMAIL.COM ", "password": "password456"},
        )
        assert second.status_code == 409
        assert second.json()["detail"]["error"] == "EMAIL_EXISTS"


def test_login_generic_errors_and_rate_limit():
    with TestClient(app) as c:
        c.post(
            "/api/auth/signup",
            json={"email": "student@gmail.com", "password": "correctpassword"},
        )
        c.post("/api/auth/logout")

        # Unknown email and wrong password return identical generic message
        unknown_resp = c.post(
            "/api/auth/login",
            json={"email": "nobody@gmail.com", "password": "wrongpassword"},
        )
        wrong_pw_resp = c.post(
            "/api/auth/login",
            json={"email": "student@gmail.com", "password": "wrongpassword"},
        )
        assert unknown_resp.status_code == 401
        assert wrong_pw_resp.status_code == 401
        assert unknown_resp.json()["detail"]["message"] == "Invalid email or password"
        assert wrong_pw_resp.json()["detail"]["message"] == "Invalid email or password"

        # Repeated wrong attempts trigger short lockout (5th failure locks)
        for _ in range(3):
            c.post(
                "/api/auth/login",
                json={"email": "student@gmail.com", "password": "wrongpassword"},
            )
        locked_resp = c.post(
            "/api/auth/login",
            json={"email": "student@gmail.com", "password": "wrongpassword"},
        )
        assert locked_resp.status_code == 429
        assert locked_resp.json()["detail"]["error"] == "TOO_MANY_ATTEMPTS"


def test_login_success_and_logout_invalidates_session():
    with TestClient(app) as c:
        c.post(
            "/api/auth/signup",
            json={"email": "loginuser@gmail.com", "password": "mypassword1"},
        )
        c.post("/api/auth/logout")
        assert c.get("/api/auth/me").status_code == 401

        login_resp = c.post(
            "/api/auth/login",
            json={"email": "  LOGINUSER@gmail.com ", "password": "mypassword1"},
        )
        assert login_resp.status_code == 200
        assert login_resp.json()["user"]["email"] == "loginuser@gmail.com"
        assert c.get("/api/auth/me").status_code == 200

        logout_resp = c.post("/api/auth/logout")
        assert logout_resp.status_code == 200
        assert c.get("/api/auth/me").status_code == 401


def test_protected_routes_and_websocket_require_login():
    with TestClient(app) as c:
        assert c.get("/api/health").status_code == 200
        assert c.get("/api/auth/me").status_code == 401
        assert c.get("/api/download/status").status_code == 401
        assert c.post("/api/analyze", json={"url": "https://youtube.com/watch?v=jNQXAC9IVRw"}).status_code == 401
        assert c.post("/api/download/start", json={"videos": []}).status_code == 401
        assert c.get("/api/download/file/any_id").status_code == 401
        assert c.post("/api/folder-validate", json={"folder": "."}).status_code == 401

        with pytest.raises(WebSocketDisconnect):
            with c.websocket_connect("/ws"):
                pass

        # Once signed in, WebSocket connects and handles ping/pong
        signup = c.post(
            "/api/auth/signup",
            json={"email": "wsuser@gmail.com", "password": "password123"},
        )
        assert signup.status_code == 201
        with c.websocket_connect("/ws") as ws:
            ws.send_text("ping")
            assert ws.receive_text() == "pong"
