import { useState } from 'react';
import { api } from '../api.js';

const SUGGESTIONS = ['Who is the top scorer?', "What's the score?", 'Who is the best bowler?', 'How many sixes so far?'];

// "Ask the match": questions answered only from our stored match data.
export default function AskMatch({ matchId }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]); // [{ question, answer }]
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [listening, setListening] = useState(false);

  async function ask(q, speakAnswer = false) {
    const clean = q.trim();
    if (!clean) return;
    setError('');
    setLoading(true);
    try {
      const data = await api(`/api/matches/${matchId}/ask`, { method: 'POST', body: { question: clean } });
      setHistory((previous) => [
        { question: clean, answer: data.answer, source: data.source, basedOn: data.basedOn },
        ...previous,
      ]);
      setQuestion('');
      // Bonus: read the answer out loud if the question was spoken.
      if (speakAnswer && 'speechSynthesis' in window) {
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(data.answer));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // Bonus: voice question using the browser's speech recognition (Chrome/Edge).
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  function startVoice() {
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.onresult = (event) => {
      const spoken = event.results[0][0].transcript;
      setQuestion(spoken);
      ask(spoken, true);
    };
    recognition.onerror = () => setError('Could not hear you. Please try again or type your question.');
    recognition.onend = () => setListening(false);
    setListening(true);
    recognition.start();
  }

  return (
    <div>
      <h2 className="panel-title">Ask the match</h2>
      <p className="muted small">Answers come only from this match's live data. No made-up stats.</p>

      <form
        className="ask-form"
        onSubmit={(event) => {
          event.preventDefault();
          ask(question);
        }}
      >
        <label htmlFor="ask-input" className="sr-only">
          Your question
        </label>
        <input
          id="ask-input"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="e.g. Who is the top scorer?"
          maxLength={300}
        />
        {SpeechRecognition && (
          <button
            type="button"
            className={listening ? 'btn btn-ghost listening' : 'btn btn-ghost'}
            onClick={startVoice}
            aria-label="Ask with your voice"
            disabled={listening}
          >
            🎤
          </button>
        )}
        <button className="btn" type="submit" disabled={loading || !question.trim()}>
          {loading ? 'Thinking…' : 'Ask'}
        </button>
      </form>

      <div className="suggestions">
        {SUGGESTIONS.map((s) => (
          <button key={s} className="chip-button" onClick={() => ask(s)} disabled={loading}>
            {s}
          </button>
        ))}
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      <div aria-live="polite">
        {history.length === 0 && !loading && <p className="empty">Ask anything about this match.</p>}
        {history.map((item, index) => (
          <div key={index} className="qa">
            <p className="qa-q">Q: {item.question}</p>
            <p className="qa-a">{item.answer}</p>
            <AnswerSource item={item} />
          </div>
        ))}
      </div>
    </div>
  );
}

// Shows where the answer came from, so fans can trust it.
function AnswerSource({ item }) {
  if (!item.basedOn) return null;
  const b = item.basedOn;
  return (
    <p className="qa-source">
      📊 From match data up to ball #{b.seq} (game {b.game}, innings {b.innings}, {b.score} in {b.overs} ov)
      {' · '}
      {item.source === 'ai' ? 'AI answer, every number checked ✓' : 'Calculated directly from the data'}
    </p>
  );
}
