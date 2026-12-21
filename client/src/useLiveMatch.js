// A React "hook" that keeps the live match data up to date.
//
// 1. Loads the match once with a normal HTTP request.
// 2. Opens a WebSocket: /ws?matchId=demo&since=<last seq we have>
// 3. If the connection drops, it reconnects (after 1s, 2s, 4s ... max 10s)
//    and sends the last seq again, so the server replays the missed balls.
import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

export function useLiveMatch(matchId) {
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]); // balls of the current game
  const [chat, setChat] = useState([]);
  const [leaderboard, setLeaderboard] = useState(null);
  const [summaries, setSummaries] = useState([]);
  const [overResult, setOverResult] = useState(null);
  const [status, setStatus] = useState('connecting'); // connecting | live | reconnecting
  const [loadError, setLoadError] = useState('');
  const [announcement, setAnnouncement] = useState(''); // read out by screen readers

  const lastSeq = useRef(0); // newest ball seq we have seen

  useEffect(() => {
    let socket = null;
    let retryTimer = null;
    let retries = 0;
    let stopped = false; // true when the page/component closes
    let loaded = false; // true once the first HTTP load worked

    async function loadInitialData() {
      try {
        const data = await api(`/api/matches/${matchId}`);
        setMatch(data.match);
        setBalls(data.recentBalls);
        lastSeq.current = Math.max(lastSeq.current, data.match.lastSeq);
        setLoadError('');
        loaded = true;
      } catch (err) {
        setLoadError(err.message);
      }
      // These are less important; ignore errors.
      api(`/api/matches/${matchId}/chat`).then((d) => setChat(d.messages)).catch(() => {});
      api(`/api/matches/${matchId}/leaderboard`).then((d) => setLeaderboard(d.leaderboard)).catch(() => {});
      api(`/api/matches/${matchId}/summaries`).then((d) => setSummaries(d.summaries)).catch(() => {});
    }

    function handleBall(ball) {
      if (ball.seq <= lastSeq.current) return; // already have it
      lastSeq.current = ball.seq;

      setBalls((previous) => {
        const last = previous[previous.length - 1];
        // A new game started: begin a fresh list.
        if (last && last.game !== ball.game) return [ball];
        return [...previous, ball].slice(-120);
      });

      // Short message for screen readers on big moments only.
      if (ball.isWicket) setAnnouncement(`Wicket! ${ball.batter} is out. ${ball.score.runs} for ${ball.score.wickets}.`);
      else if (ball.runs === 6) setAnnouncement(`Six by ${ball.batter}!`);
      else if (ball.runs === 4) setAnnouncement(`Four by ${ball.batter}!`);
      if (ball.matchEnd) setAnnouncement(ball.result);

      // Bonus: wicket alert when the app is in the background.
      if (ball.isWicket && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        new Notification('WICKET! 🏏', { body: ball.commentary, icon: '/icon-192.png' });
      }
    }

    function handleMessage(event) {
      const message = JSON.parse(event.data);

      if (message.type === 'ball') handleBall(message);

      if (message.type === 'commentary') {
        // The AI line arrived later: swap it into the ball.
        setBalls((previous) =>
          previous.map((b) => (b.seq === message.seq ? { ...b, commentary: message.text, commentarySource: 'ai' } : b))
        );
      }
      if (message.type === 'chat') setChat((previous) => [...previous, message.message].slice(-100));
      if (message.type === 'leaderboard') setLeaderboard(message.leaderboard);
      if (message.type === 'over_result') setOverResult(message);
      if (message.type === 'summary') setSummaries((previous) => [message.summary, ...previous]);

      if (message.type === 'hello' && message.lastSeq < lastSeq.current) {
        // The server has fewer balls than us (its data was reset). Start again.
        lastSeq.current = message.lastSeq;
        loadInitialData();
      }
    }

    function connect() {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      let url = `${protocol}//${window.location.host}/ws?matchId=${matchId}`;
      // Ask for missed balls only if we already have some.
      if (lastSeq.current > 0) url += `&since=${lastSeq.current}`;
      socket = new WebSocket(url);

      socket.onopen = () => {
        retries = 0;
        setStatus('live');
        if (!loaded) loadInitialData(); // first load failed earlier (offline)
      };
      socket.onmessage = handleMessage;
      socket.onclose = () => {
        if (stopped) return;
        setStatus('reconnecting');
        const delay = Math.min(1000 * 2 ** retries, 10000);
        retries += 1;
        retryTimer = setTimeout(connect, delay);
      };
    }

    // When the phone gets its network back, reconnect immediately.
    function handleOnline() {
      if (socket && socket.readyState === WebSocket.CLOSED) {
        clearTimeout(retryTimer);
        connect();
      }
    }

    async function start() {
      await loadInitialData();
      if (!stopped) connect();
    }

    start();
    window.addEventListener('online', handleOnline);

    // Clean up when the component is removed.
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      window.removeEventListener('online', handleOnline);
      if (socket) socket.close();
    };
  }, [matchId]);

  return { match, balls, chat, leaderboard, summaries, overResult, status, loadError, announcement };
}
