
import { useEffect, useMemo, useRef, useState } from "react";
import "./App.css";

const API_URL = "http://127.0.0.1:8000";
const WS_URL = "ws://127.0.0.1:8000/ws";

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

function Avatar({ username = "", small = false }) {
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

function formatTime(timestamp) {
  if (!timestamp) return "";

  const date = new Date(timestamp);

  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function App() {
  // ---------------- AUTHENTICATION STATE ----------------

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [authMode, setAuthMode] = useState("login");

  const [token, setToken] = useState("");
  const [joined, setJoined] = useState(false);

  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  // ---------------- CHAT STATE ----------------

  const [activeUser, setActiveUser] = useState("");
  const [newRecipient, setNewRecipient] = useState("");
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");

  const [messages, setMessages] = useState([]);
  const [conversationUsers, setConversationUsers] = useState([]);
  const [unreadCounts, setUnreadCounts] = useState({});

  const [status, setStatus] = useState("Disconnected");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [chatError, setChatError] = useState("");

  // ---------------- REFS ----------------

  const socketRef = useRef(null);
  const bottomRef = useRef(null);
  const activeUserRef = useRef(activeUser);

useEffect(() => {
  activeUserRef.current = activeUser;
}, [activeUser]);

  const me = username.trim().toLowerCase();

  // ---------------- CONVERSATION LIST ----------------

  
const conversations = useMemo(() => {
  const conversationMap = new Map();

  // Add conversations received from the backend.
  conversationUsers.forEach((item) => {
    conversationMap.set(item.username, item);
  });

  // Add or update conversations using current messages.
  messages.forEach((item) => {
    const contact =
      item.sender === me ? item.recipient : item.sender;

    const existing = conversationMap.get(contact);

    if (
      !existing ||
      !existing.timestamp ||
      new Date(item.timestamp) > new Date(existing.timestamp)
    ) {
      conversationMap.set(contact, {
        username: contact,
        last_message: item.text,
        timestamp: item.timestamp,
      });
    }
  });

  // Include the selected conversation if it is new.
  if (activeUser && !conversationMap.has(activeUser)) {
    conversationMap.set(activeUser, {
      username: activeUser,
      last_message: "",
      timestamp: null,
    });
  }

  return [...conversationMap.values()]
    .filter((item) =>
  (item.username || "")
    .toLowerCase()
    .includes(search.trim().toLowerCase())
)
    .sort((a, b) => {
      const timeA = a.timestamp
        ? new Date(a.timestamp).getTime()
        : 0;

      const timeB = b.timestamp
        ? new Date(b.timestamp).getTime()
        : 0;

      return timeB - timeA;
    });

}, [conversationUsers, messages, me, activeUser, search]);


  // ---------------- ACTIVE CONVERSATION ----------------

  const conversation = useMemo(() => {
    return messages
      .filter(
        (item) =>
          (item.sender === me && item.recipient === activeUser) ||
          (item.sender === activeUser && item.recipient === me)
      )
      .sort(
        (a, b) =>
          new Date(a.timestamp).getTime() -
          new Date(b.timestamp).getTime()
      );

  }, [messages, me, activeUser]);

  // ---------------- MESSAGE MERGING ----------------

  function mergeMessages(previousMessages, incomingMessages) {
    const messageMap = new Map();

    [...previousMessages, ...incomingMessages].forEach((item) => {
      if (item.id !== undefined && item.id !== null) {
        messageMap.set(item.id, item);
      }
    });

    return [...messageMap.values()].sort(
      (a, b) =>
        new Date(a.timestamp).getTime() -
        new Date(b.timestamp).getTime()
    );
  }

  // ---------------- WEBSOCKET CONNECTION ----------------

  useEffect(() => {
    if (!joined || !token) return;

    const socket = new WebSocket(WS_URL);

    socketRef.current = socket;

    socket.onopen = () => {
      socket.send(
        JSON.stringify({
          type: "auth",
          token,
        })
      );
    };

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);

        // Authentication successful.
        if (data.type === "auth_success") {
          setStatus("Connected");
          return;
        }

        // Backend error.
        if (data.type === "error") {
          console.error("WebSocket error:", data.message);
          setChatError(data.message || "Message error");
          return;
        }

        // Incoming or outgoing message.
        if (
          typeof data.sender === "string" &&
          typeof data.recipient === "string" &&
          typeof data.text === "string"
        ) {
          setMessages((previous) =>
            mergeMessages(previous, [data])
          );

          // Add the contact to the sidebar.
          const contact =
            data.sender === me
              ? data.recipient
              : data.sender;

          setConversationUsers((previous) => {
            const updated = {
              username: contact,
              last_message: data.text,
              timestamp: data.timestamp,
            };

            return [
              updated,
              ...previous.filter(
                (item) => item.username !== contact
              ),
            ];
          });

          // Count only incoming messages from a conversation
          // that is not currently open.
          if (
            data.sender !== me &&
            activeUserRef.current !== contact
          ) {
            setUnreadCounts((previous) => ({
              ...previous,
              [contact]: (previous[contact] || 0) + 1,
            }));
          }
        }

      } catch (error) {
        console.error("Invalid WebSocket response:", error);
      }
    };

    socket.onclose = () => {
      if (socketRef.current === socket) {
        setStatus("Disconnected");
        socketRef.current = null;
      }
    };

    socket.onerror = (error) => {
      console.error("WebSocket connection error:", error);
      setStatus("Connection error");
    };

    return () => {
      socket.close();

      if (socketRef.current === socket) {
        socketRef.current = null;
      }
    };

  }, [joined, token, me]);

  // ---------------- FETCH PREVIOUS CONTACTS ----------------

  useEffect(() => {
    if (!joined || !token) return;

    let cancelled = false;

    async function loadConversations() {
      try {
        const response = await fetch(
          `${API_URL}/conversations`,
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        if (!response.ok) {
          const errorData = await response.json();

          throw new Error(
            errorData.detail || "Could not load conversations"
          );
        }

        const data = await response.json();

        if (!Array.isArray(data)) {
          throw new Error("Invalid conversation response");
        }

        if (!cancelled) {
          setConversationUsers(data);
        }

      } catch (error) {
        console.error("Conversation loading error:", error);
      }
    }

    loadConversations();

    return () => {
      cancelled = true;
    };

  }, [joined, token]);

  // ---------------- FETCH MESSAGE HISTORY ----------------

  useEffect(() => {
    if (!joined || !token || !activeUser) return;

    let cancelled = false;

    async function loadMessages() {
      setHistoryLoading(true);
      setChatError("");

      try {
        const response = await fetch(
          `${API_URL}/messages/${encodeURIComponent(activeUser)}`,
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        if (!response.ok) {
          const errorData = await response.json();

          throw new Error(
            errorData.detail ||
            `Failed to load messages: ${response.status}`
          );
        }

        const history = await response.json();

        if (!Array.isArray(history)) {
          throw new Error("Invalid message history response");
        }

        if (!cancelled) {
          setMessages((previous) =>
            mergeMessages(previous, history)
          );
        }

      } catch (error) {
        if (!cancelled) {
          console.error("Message history error:", error);
          setChatError(error.message);
        }

      } finally {
        if (!cancelled) {
          setHistoryLoading(false);
        }
      }
    }

    loadMessages();

    return () => {
      cancelled = true;
    };

  }, [joined, token, activeUser]);

  // ---------------- AUTO SCROLL ----------------

  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      behavior: "smooth",
    });
  }, [conversation.length, activeUser]);

  // ---------------- LOGIN / REGISTER ----------------

  async function submitAuth(event) {
    event.preventDefault();

    setAuthError("");
    setAuthLoading(true);

    try {
      const endpoint =
        authMode === "register" ? "register" : "login";

      const response = await fetch(
        `${API_URL}/auth/${endpoint}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            username: username.trim().toLowerCase(),
            password,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.detail || "Authentication failed"
        );
      }

      setUsername(data.user.username);
      setToken(data.access_token);

      setPassword("");
      setMessages([]);
      setConversationUsers([]);
      setUnreadCounts({});
      setActiveUser("");
      activeUserRef.current = "";

      setStatus("Connecting");
      setJoined(true);

    } catch (error) {
      setAuthError(error.message);

    } finally {
      setAuthLoading(false);
    }
  }

  // ---------------- START NEW CONVERSATION ----------------

  function startConversation(event) {
    event.preventDefault();

    const recipient = newRecipient.trim().toLowerCase();

    if (!recipient || recipient === me) return;

    activeUserRef.current = recipient;
    setActiveUser(recipient);

    setUnreadCounts((previous) => ({
      ...previous,
      [recipient]: 0,
    }));

    setNewRecipient("");
    setChatError("");
  }

  // ---------------- SEND MESSAGE ----------------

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
    ) {
      return;
    }

    socket.send(
      JSON.stringify({
        recipient: activeUser,
        text,
      })
    );

    setMessage("");
    setChatError("");
  }

  // ---------------- LOGOUT ----------------

  function logout() {
    socketRef.current?.close();
    socketRef.current = null;

    setJoined(false);
    setToken("");
    setUsername("");
    setPassword("");

    setMessages([]);
    setConversationUsers([]);
    setUnreadCounts({});

    activeUserRef.current = "";
    setActiveUser("");
    setMessage("");

    setStatus("Disconnected");
    setAuthError("");
    setChatError("");
  }

  // ---------------- AUTHENTICATION SCREEN ----------------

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
              {authMode === "login"
                ? "Welcome back"
                : "Create your account"}
            </h1>

            <p>
              {authMode === "login"
                ? "Sign in to continue to your messages."
                : "Get started with your personal messaging space."}
            </p>
          </div>

          <label htmlFor="username">
            Username
          </label>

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

          <label htmlFor="password">
            Password
          </label>

          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            minLength={8}
            maxLength={128}
            autoComplete={
              authMode === "login"
                ? "current-password"
                : "new-password"
            }
            required
          />

          {authError && (
            <p className="auth-error">
              {authError}
            </p>
          )}

          <button
            className="primary-button"
            disabled={authLoading}
          >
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
                setAuthMode(
                  authMode === "login"
                    ? "register"
                    : "login"
                );

                setAuthError("");
              }}
            >
              {authMode === "login"
                ? "Sign up"
                : "Sign in"}
            </button>
          </p>

        </form>
      </main>
    );
  }

  // ---------------- MAIN CHAT APPLICATION ----------------

  return (
    <main className="app">

      {/* SIDEBAR */}

      <aside className="sidebar">

        <header className="sidebar-header">

          <div className="app-brand">
            <div className="brand-icon">L</div>
            <span>Relayn</span>
          </div>

          <button
            className="icon-button"
            onClick={logout}
            title="Log out"
          >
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

        <form
          className="new-chat"
          onSubmit={startConversation}
        >
          <input
            value={newRecipient}
            onChange={(e) => setNewRecipient(e.target.value)}
            placeholder="Username to message"
            maxLength={30}
          />

          <button
            type="submit"
            title="Start conversation"
          >
            <Icon name="plus" />
          </button>
        </form>

        <div className="list-label">
          ALL MESSAGES
        </div>

        <div className="conversation-list">

          
{conversations.map((item) => {
  const contact = item.username;

  return (
    <button
      key={contact}
      className={`conversation-item ${
        activeUser === contact ? "active" : ""
      }`}
      onClick={() => {
        activeUserRef.current = contact;
        setActiveUser(contact);
        setChatError("");

        setUnreadCounts((previous) => ({
          ...previous,
          [contact]: 0,
        }));
      }}
    >
      <Avatar username={contact} />

      <div className="conversation-info">
        <strong>{contact}</strong>

        <p>
          {item.last_message || "Start a conversation"}
        </p>
      </div>

      <div className="conversation-meta">
        {item.timestamp && (
          <span className="conversation-time">
            {formatTime(item.timestamp)}
          </span>
        )}

        {unreadCounts[contact] > 0 && (
          <span
            className="unread-badge"
            aria-label={`${unreadCounts[contact]} unread messages`}
          >
            {unreadCounts[contact] > 99
              ? "99+"
              : unreadCounts[contact]}
          </span>
        )}
      </div>
    </button>
  );
})}


          {conversations.length === 0 && (
            <div className="sidebar-empty">
              <Icon name="message" size={22} />

              <p>No conversations yet</p>

              <span>
                Enter a username above to start chatting.
              </span>
            </div>
          )}

        </div>

        {/* ACCOUNT FOOTER */}

        <footer className="sidebar-footer">

          <Avatar username={me} small />

          <div>
            <strong>{me}</strong>
            <span>My account</span>
          </div>

          <span
            className={`connection-dot ${
              status === "Connected" ? "online" : ""
            }`}
            title={status}
          />

        </footer>

      </aside>

      {/* CHAT AREA */}

      <section className="chat-area">

        {!activeUser ? (

          <div className="welcome-state">

            <div className="welcome-icon">
              <Icon name="message" size={27} />
            </div>

            <h2>Your messages</h2>

            <p>
              Select a conversation or enter a username
              to start a new one.
            </p>

            <button
              className="primary-button"
              onClick={() =>
                document
                  .querySelector(".new-chat input")
                  ?.focus()
              }
            >
              Start a conversation
            </button>

          </div>

        ) : (

          <>

            {/* CHAT HEADER */}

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
                title="More options"
                onClick={() => {
                  console.log("More chat options coming soon");
                }}
              >
                <Icon name="more" />
              </button>

            </header>

            {/* MESSAGES */}

            <div className="messages-area">

              <div className="conversation-start">

                <Avatar username={activeUser} />

                <h3>{activeUser}</h3>

                <p>
                  This is the beginning of your conversation
                  with {activeUser}.
                </p>

              </div>

              {historyLoading && (
                <div className="history-loading">
                  Loading previous messages...
                </div>
              )}

              {chatError && (
                <div className="auth-error">
                  {chatError}
                </div>
              )}

              {!historyLoading &&
                conversation.length === 0 &&
                !chatError && (
                  <div className="empty-conversation">
                    No messages yet. Say hello!
                  </div>
                )}

              {conversation.map((item) => {

                const mine = item.sender === me;

                return (
                  <div
                    className={`message-row ${
                      mine ? "mine" : "theirs"
                    }`}
                    key={item.id}
                  >

                    <div className="message-content">

                      <div className="message-bubble">
                        {item.text}
                      </div>

                      <div className="message-time">
                        {formatTime(item.timestamp)}

                        {mine && (
                          <Icon name="check" size={13} />
                        )}
                      </div>

                    </div>

                  </div>
                );
              })}

              <div ref={bottomRef} />

            </div>

            {/* MESSAGE COMPOSER */}

            <form
              className="message-composer"
              onSubmit={sendMessage}
            >

              <input
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={`Message ${activeUser}...`}
                maxLength={2000}
              />

              <button
                type="submit"
                disabled={
                  !message.trim() ||
                  status !== "Connected"
                }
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
