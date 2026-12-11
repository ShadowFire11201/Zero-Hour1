(function() {
  const badge = document.createElement('div');
  badge.style.cssText = 'position:fixed;top:4px;right:4px;z-index:999999;background:rgba(0,0,0,0.75);border:1px solid #333;color:#aaa;font:10px monospace;padding:2px 5px;border-radius:4px;pointer-events:none;';
  badge.textContent = '🟡';
  document.body.appendChild(badge);

  const BROKER_URL = atob('d3NzOi8vYnJva2VyLmVtcXguaW86ODA4NC9tcXR0');
  const SYNC_TOPIC = 'zerohour/v12/global/live/99182';
  const PRESENCE_TOPIC = 'zerohour/v12/global/presence/99182';
  const isSessionKey = (k) => /^(zh_)?(current_?user|session|logged_?in|active_?user|auth|me)$/i.test(k);
  const myId = 'zh_' + Math.random().toString(16).slice(2, 10);

  let applying = false;
  let lastRaw = '';
  const activePeers = {};

  const client = mqtt.connect(BROKER_URL, { clientId: myId });
  const origSet = localStorage.setItem.bind(localStorage);

  // Unlock No Rank users in #general & silence rank warning popups
  const origAlert = window.alert.bind(window);
  window.alert = function(m) { if (typeof m === 'string' && /rank/i.test(m)) return; return origAlert(m); };
  setInterval(() => {
    document.querySelectorAll('input, textarea, button').forEach(el => {
      if (el.disabled && !/lock|admin|dev|mod/i.test(el.id + el.className)) el.disabled = false;
    });
    if (typeof state !== 'undefined' && state && Array.isArray(state.channels)) {
      state.channels.forEach(c => {
        if (/general/i.test(c.id || c.name || '')) { c.minRank = 0; c.rank = 0; c.reqRank = 0; c.locked = false; }
      });
    }
  }, 400);

  function getMyUsername() {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (isSessionKey(k)) {
        const val = localStorage.getItem(k);
        if (!val) continue;
        try {
          const parsed = JSON.parse(val);
          return parsed.username || parsed.name || (typeof parsed === 'string' ? parsed : null);
        } catch (e) { return val; }
      }
    }
    return null;
  }

  function injectLiveRoster(dump) {
    const now = Date.now();
    const me = getMyUsername();
    if (me) activePeers[me] = now;
    const liveUsers = Object.keys(activePeers).filter(u => now - activePeers[u] < 15000);

    for (const k of Object.keys(dump)) {
      try {
        const obj = JSON.parse(dump[k]);
        if (obj && typeof obj === 'object') {
          if (Array.isArray(obj.online)) {
            obj.online = Array.from(new Set([...obj.online, ...liveUsers]));
            dump[k] = JSON.stringify(obj);
          } else if (Array.isArray(obj.onlineUsers)) {
            obj.onlineUsers = Array.from(new Set([...obj.onlineUsers, ...liveUsers]));
            dump[k] = JSON.stringify(obj);
          }
        }
      } catch (e) {}
    }
    return dump;
  }

  function getSharedDump() {
    const dump = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && !isSessionKey(k)) dump[k] = localStorage.getItem(k);
    }
    return injectLiveRoster(dump);
  }

  function broadcast() {
    if (applying) return;
    const dump = getSharedDump();
    const raw = JSON.stringify(dump);
    if (raw !== lastRaw && Object.keys(dump).length > 0) {
      lastRaw = raw;
      client.publish(SYNC_TOPIC, JSON.stringify({ sender: myId, data: dump }), { retain: true, qos: 0 });
    }
  }

  // Heartbeat every 4s so all active accounts stay visible online simultaneously
  setInterval(() => {
    const me = getMyUsername();
    if (me && client.connected) {
      activePeers[me] = Date.now();
      client.publish(PRESENCE_TOPIC, JSON.stringify({ user: me, ts: Date.now() }), { qos: 0 });
    }
  }, 4000);

  localStorage.setItem = function(k, v) {
    origSet(k, v);
    if (!applying && !isSessionKey(k)) broadcast();
  };

  client.on('connect', () => {
    badge.textContent = '🟢';
    client.subscribe(SYNC_TOPIC);
    client.subscribe(PRESENCE_TOPIC);
    const me = getMyUsername();
    if (me) client.publish(PRESENCE_TOPIC, JSON.stringify({ user: me, ts: Date.now() }), { qos: 0 });
  });

  client.on('error', () => {
    badge.textContent = '🔴';
  });

  client.on('message', (topic, message) => {
    try {
      const pkt = JSON.parse(message.toString());
      if (topic === PRESENCE_TOPIC) {
        if (pkt && pkt.user) activePeers[pkt.user] = Date.now();
        return;
      }
      if (!pkt || pkt.sender === myId || !pkt.data) return;

      const incoming = injectLiveRoster(pkt.data);
      const incomingRaw = JSON.stringify(incoming);
      if (incomingRaw === lastRaw) return;

      applying = true;
      for (const k of Object.keys(incoming)) {
        if (!isSessionKey(k)) {
          origSet(k, incoming[k]);
          try {
            const parsed = JSON.parse(incoming[k]);
            if (parsed && typeof parsed === 'object' && typeof state !== 'undefined' && state) {
              Object.assign(state, parsed);
            }
          } catch (e) {}
        }
      }
      lastRaw = incomingRaw;
      applying = false;

      if (typeof render === 'function') render();
    } catch (e) { applying = false; }
  });
})();
