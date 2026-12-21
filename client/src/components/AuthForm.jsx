import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

// Login / sign-up form shown as a pop-up dialog.
export default function AuthForm({ onDone, onClose }) {
  const [mode, setMode] = useState('login'); // "login" or "signup"
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const firstInput = useRef(null);

  // Put the keyboard focus in the first box when the form opens.
  useEffect(() => {
    if (firstInput.current) firstInput.current.focus();
  }, [mode]);

  // Close the form with the Escape key.
  useEffect(() => {
    function onKey(event) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const body = mode === 'signup' ? { name, email, password } : { email, password };
      const data = await api(`/api/auth/${mode}`, { method: 'POST', body });
      onDone(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="auth-title">{mode === 'login' ? 'Log in' : 'Create an account'}</h2>

        <form onSubmit={handleSubmit} className="form">
          {mode === 'signup' && (
            <label>
              Name
              <input ref={firstInput} value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} />
            </label>
          )}
          <label>
            Email
            <input
              ref={mode === 'login' ? firstInput : null}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          </label>

          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}

          <button className="btn btn-full" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Sign up'}
          </button>
        </form>

        <p className="muted center">
          {mode === 'login' ? 'New here? ' : 'Already have an account? '}
          <button
            className="link-button"
            onClick={() => {
              setMode(mode === 'login' ? 'signup' : 'login');
              setError('');
            }}
          >
            {mode === 'login' ? 'Create an account' : 'Log in'}
          </button>
        </p>
        <button className="modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
    </div>
  );
}
