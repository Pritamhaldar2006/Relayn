
import { useEffect, useMemo, useRef, useState } from "react";
import "./App.css";

function Icon({ name, size = 18 }) {
  const paths = {
    search: <><circle cx="11" cy="11" r="7"/><path d="m16 16 4 4"/></>,
    plus: <><path d="M12 5v14M5 12h14"/></>,
    send: <><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></>,
    more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
    logout: <><path d="M10 17l5-5-5-5"/><path d="M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></>,
    message: <><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z"/></>,
    close: <><path d="m18 6-12 12M6 6l12 12"/></>,
    back: <><path d="m15 18-6-6 6-6"/></>,
    check: <><path d="m5 12 4 4L19 6"/></>,
    user: <><circle cx="12" cy="8" r="4"/><path d="M5 21a7 7 0 0 1 14 0"/></>,
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

function Avatar({ username, small = false }) {
  const initials = username
    .split(/[._-]/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  return (
    <div className={`avatar ${small ? "avatar-small" : ""}`}>
      {initials || "?"}
    </div>
  );
}

export default function App() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [authMode, setAuthMode] = useState("login");
  const [token, setToken] = useState("");
  const [joined, setJoined] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  const [activeUser, setActiveUser] = useState("");
  const [newRecipient, setNewRecipient] = useState("");
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState([]);
  const [status, setStatus] = useState("Disconnected");

  const socketRef = useRef(null);
  const bottomRef = useRef(null);

  const me = username.trim().toLowerCase();

  const conversations = useMemo(() => {
    const users = new Set();

    messages.forEach((item) => {
      if (item.sender === me) users.add(item.recipient);
      if (item.recipient === me) users.add(item.sender);
    });

    if (activeUser) users.add(activeUser);

    return [...users].filter((user) =>
      user.includes(search.trim().toLowerCase())
    );
  }, [messages, me, activeUser, search]);

  const conversation = messages.filter(
    (item) =>
      (item.sender === me && item.recipient === activeUser) ||
      (item.sender === activeUser && item.recipient === me)
  );

  useEffect(() => {
    if (!joined || !token) return;

    const socket = new WebSocket("ws://127.0.0.1:8000/ws");
    socketRef.current = socket;


    socket.onopen = () => {
      socket.send(JSON.stringify({
        type: "auth",
        token,
      }));
    };

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);

        if (data.type === "auth_success") {
          setStatus("Connected");
          return;
        }

        if (data.type === "error") {
          setStatus("Connection error");
          return;
        }

        if (
          typeof data.sender === "string" &&
          typeof data.recipient === "string" &&
          typeof data.text === "string"
        ) {
          setMessages((previous) => [...previous, data]);
        }
      } catch {
        console.error("Invalid WebSocket response");
      }
    };

    socket.onclose = () => setStatus("Disconnected");
    socket.onerror = () => setStatus("Connection error");

    return () => {
      socket.close();
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
    };
  }, [joined, token]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [conversation.length]);

  async function submitAuth(event) {
    event.preventDefault();
    setAuthError("");
    setAuthLoading(true);

    try {
      const endpoint = authMode === "register" ? "register" : "login";

      const response = await fetch(
        `http://127.0.0.1:8000/auth/${endpoint}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: username.trim().toLowerCase(),
            password,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Authentication failed");
      }

      setUsername(data.user.username);
setToken(data.access_token);
setPassword("");
setStatus("Connecting");
setJoined(true);
    } catch (error) {
      setAuthError(error.message);
    } finally {
      setAuthLoading(false);
    }
  }

  function startConversation(event) {
    event.preventDefault();

    const recipient = newRecipient.trim().toLowerCase();

    if (!recipient || recipient === me) return;

    setActiveUser(recipient);
    setNewRecipient("");
  }

  function sendMessage(event) {
    event.preventDefault();

    const text = message.trim();
    const socket = socketRef.current;

    if (
      !text ||
      !activeUser ||
      activeUser === me ||
      !socket ||
      socket.readyState !== WebSocket.OPEN ||
      status !== "Connected"
    ) return;

    socket.send(JSON.stringify({
      recipient: activeUser,
      text,
    }));

    setMessage("");
  }

  function logout() {
    socketRef.current?.close();
    socketRef.current = null;

    setJoined(false);
    setToken("");
    setUsername("");
    setPassword("");
    setMessages([]);
    setActiveUser("");
    setStatus("Disconnected");
    setAuthError("");
  }

  if (!joined) {
    return (
      <main className="auth-page">
        <form className="auth-card" onSubmit={submitAuth}>
          <div className="app-brand">
            <div className="brand-icon">L</div>
            <span>Relayn</span>
          </div>

          <div className="auth-heading">
            <h1>
              {authMode === "login" ? "Welcome back" : "Create your account"}
            </h1>
            <p>
              {authMode === "login"
                ? "Sign in to continue to your messages."
                : "Get started with your personal messaging space."}
            </p>
          </div>

          <label htmlFor="username">Username</label>
          <input
            id="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Enter your username"
            minLength={3}
            maxLength={30}
            autoComplete="username"
            required
          />

          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            minLength={8}
            maxLength={128}
            autoComplete={
              authMode === "login" ? "current-password" : "new-password"
            }
            required
          />

          {authError && <p className="auth-error">{authError}</p>}

          <button className="primary-button" disabled={authLoading}>
            {authLoading
              ? "Please wait..."
              : authMode === "login"
                ? "Sign in"
                : "Create account"}
          </button>

          <p className="auth-switch">
            {authMode === "login"
              ? "Don't have an account?"
              : "Already have an account?"}
            <button
              type="button"
              onClick={() => {
                setAuthMode(authMode === "login" ? "register" : "login");
                setAuthError("");
              }}
            >
              {authMode === "login" ? "Sign up" : "Sign in"}
            </button>
          </p>
        </form>
      </main>
    );
  }

  return (
    <main className="app">
      <aside className="sidebar">
        <header className="sidebar-header">
          <div className="app-brand">
            <div className="brand-icon">L</div>
            <span>Relayn</span>
          </div>
          <button className="icon-button" onClick={logout} title="Log out">
            <Icon name="logout" />
          </button>
        </header>

        <div className="sidebar-title">
          <h2>Messages</h2>
          <span>{conversations.length}</span>
        </div>

        <div className="search-field">
          <Icon name="search" size={17} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search conversations"
          />
        </div>

        <form className="new-chat" onSubmit={startConversation}>
          <input
            value={newRecipient}
            onChange={(e) => setNewRecipient(e.target.value)}
            placeholder="Username to message"
            maxLength={30}
          />
          <button type="submit" title="Start conversation">
            <Icon name="plus" />
          </button>
        </form>

        <div className="list-label">ALL MESSAGES</div>

        <div className="conversation-list">
          {conversations.map((contact) => {
            const latest = [...messages].reverse().find(
              (item) =>
                (item.sender === me && item.recipient === contact) ||
                (item.sender === contact && item.recipient === me)
            );

            return (
              <button
                key={contact}
                className={`conversation-item ${
                  activeUser === contact ? "active" : ""
                }`}
                onClick={() => setActiveUser(contact)}
              >
                <Avatar username={contact} />
                <div className="conversation-info">
                  <strong>{contact}</strong>
                  <p>{latest?.text || "Start a conversation"}</p>
                </div>
                {latest && (
                  <span className="conversation-time">
                    {new Date(latest.timestamp).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                )}
              </button>
            );
          })}

          {conversations.length === 0 && (
            <div className="sidebar-empty">
              <Icon name="message" size={22} />
              <p>No conversations yet</p>
              <span>Enter a username above to start chatting.</span>
            </div>
          )}
        </div>

        <footer className="sidebar-footer">
          <Avatar username={me} small />
          <div>
            <strong>{me}</strong>
            <span>My account</span>
          </div>
          <span className={`connection-dot ${
            status === "Connected" ? "online" : ""
          }`} title={status} />
        </footer>
      </aside>

      <section className="chat-area">
        {!activeUser ? (
          <div className="welcome-state">
            <div className="welcome-icon">
              <Icon name="message" size={27} />
            </div>
            <h2>Your messages</h2>
            <p>
              Select a conversation or enter a username to start a new one.
            </p>
            <button
              className="primary-button"
              onClick={() =>
                document.querySelector(".new-chat input")?.focus()
              }
            >
              Start a conversation
            </button>
          </div>
        ) : (
          <>
            <header className="chat-header">
              <div className="chat-contact">
                <Avatar username={activeUser} />
                <div>
                  <h2>{activeUser}</h2>
                  <span>
                    {status === "Connected"
                      ? "Connected to chat server"
                      : status}
                  </span>
                </div>
              </div>

              <button
                className="icon-button"
                title="Clear local conversation view"
                onClick={() => setMessages((prev) =>
                  prev.filter(
                    (m) =>
                      !(
                        (m.sender === me && m.recipient === activeUser) ||
                        (m.sender === activeUser && m.recipient === me)
                      )
                  )
                )}
              >
                <Icon name="more" />
              </button>
            </header>

            <div className="messages-area">
              <div className="conversation-start">
                <Avatar username={activeUser} />
                <h3>{activeUser}</h3>
                <p>
                  This is the beginning of your conversation with {activeUser}.
                </p>
              </div>

              {conversation.map((item, index) => {
                const mine = item.sender === me;

                return (
                  <div
                    className={`message-row ${mine ? "mine" : "theirs"}`}
                    key={`${item.timestamp}-${index}`}
                  >
                    <div className="message-content">
                      <div className="message-bubble">{item.text}</div>
                      <div className="message-time">
                        {new Date(item.timestamp).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                        {mine && <Icon name="check" size={13} />}
                      </div>
                    </div>
                  </div>
                );
              })}

              <div ref={bottomRef} />
            </div>

            <form className="message-composer" onSubmit={sendMessage}>
              <input
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={`Message ${activeUser}...`}
                maxLength={2000}
              />
              <button
                type="submit"
                disabled={!message.trim() || status !== "Connected"}
                aria-label="Send message"
              >
                <Icon name="send" size={18} />
              </button>
            </form>
            <div className="composer-caption">
              Messages are sent in real time.
            </div>
          </>
        )}
      </section>
    </main>
  );
}
