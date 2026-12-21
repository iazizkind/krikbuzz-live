import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

// Live fan chat. New messages arrive through the WebSocket.
export default function Chat({ matchId, user, messages, onLoginClick }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const listBox = useRef(null);

  // Scroll the chat box down to the newest message.
  useEffect(() => {
    if (listBox.current) listBox.current.scrollTop = listBox.current.scrollHeight;
  }, [messages.length]);

  async function send(event) {
    event.preventDefault();
    if (!text.trim()) return;
    setError('');
    setSending(true);
    try {
      await api(`/api/matches/${matchId}/chat`, { method: 'POST', body: { text } });
      setText(''); // the message itself comes back through the WebSocket
    } catch (err) {
      if (err.status === 422) setError('🚫 Your message was blocked: please keep the chat friendly.');
      else setError(err.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="chat">
      <h2 className="panel-title">Fan chat</h2>

      <ul className="chat-list" aria-label="Chat messages" ref={listBox}>
        {messages.length === 0 && <li className="empty">No messages yet. Say hello! 👋</li>}
        {messages.map((m) => (
          <li key={m.id} className={user && m.userName === user.name ? 'chat-msg mine' : 'chat-msg'}>
            <span className="chat-name">{m.userName}</span>
            <span className="chat-text">{m.text}</span>
          </li>
        ))}
      </ul>

      {user ? (
        <form onSubmit={send} className="chat-form">
          <label htmlFor="chat-input" className="sr-only">
            Your message
          </label>
          <input
            id="chat-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={280}
            placeholder="Say something about the match…"
            autoComplete="off"
          />
          <button className="btn" type="submit" disabled={sending || !text.trim()}>
            Send
          </button>
        </form>
      ) : (
        <button className="btn btn-full" onClick={onLoginClick}>
          Log in to chat
        </button>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
