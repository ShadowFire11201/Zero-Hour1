(function() {
  const badge = document.createElement('div');
  badge.style.cssText = 'position:fixed;top:4px;right:4px;z-index:999999;background:rgba(0,0,0,0.75);border:1px solid #333;color:#aaa;font:10px monospace;padding:2px 5px;border-radius:4px;pointer-events:none;';
  badge.textContent = '🟡';
  document.body.appendChild(badge);

  const BROKER_URL = atob('d3NzOi8vYnJva2VyLmVtcXguaW86ODA4NC9tcXR0');
  const SYNC_TOPIC = 'zerohour/v12/global/state/99182';
  const PRESENCE_TOPIC = 'zerohour/v12/global/presence/99182';
  const isSessionKey = (k) => /^(zh_)?(current_?user|session|logged_?in|active_?user|auth|me)$/i.test(k);
  const myClientId = 'zh_' + Math.random().toString(16).slice(2, 10);
  let applying = false;
  let lastSnapshot = '';
  const activePeers = {};

  // Unlock No Rank users & bypass rank popups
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

  const client = mqtt.connect(BROKER_URL, { clientId: myClientId });
  const origSet = localStorage.setItem.bind(localStorage);
  const origRemove = localStorage.removeItem.bind(localStorage);

  function getMyUsername() {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (isSessionKey(k)) {
        const val = localStorage.getItem(k);
        if (!val) continue;
        try {
          const parsed = JSON.parse(val);
          return parsed.username || parsed.name || (typeof parsed === 'string' ? parsed : null);
        } catch (e) {
          return val;
        }
      }
    }
    return null;
  }

  function mergeActiveUsers(dump) {
    const now = Date.now();
    const me = getMyUsername();
    if (me) activePeers[me] = now;
    const liveNames = Object.keys(activePeers).filter(u => now - activePeers[u] < 15000);

    for (const k of Object.keys(dump)) {
      try {
        const obj = JSON.parse(dump[k]);
        if (obj && typeof obj === 'object') {
          if (Array.isArray(obj.online)) {
            obj.online = Array.from(new Set([...obj.online, ...liveNames]));
            dump[k] = JSON.stringify(obj);
          } else if (Array.isArray(obj.onlineUsers)) {
            obj.onlineUsers = Array.from(new Set([...obj.onlineUsers, ...liveNames]));
            dump[k] = JSON.stringify(obj);
          }
        }
      } catch (e) {}
    }
    return dump;
  }

  function getDump() {
    const dump = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && !isSessionKey(k)) dump[k] = localStorage.getItem(k);
    }
    return mergeActiveUsers(dump);
  }

  function pushNow() {
    if (applying) return;
    const dump = getDump();
    const raw = JSON.stringify(dump);
    if (raw !== lastSnapshot && Object.keys(dump).length > 0) {
      lastSnapshot = raw;
      client.publish(SYNC_TOPIC, JSON.stringify({ sender: myClientId, ts: Date.now(), data: dump }), { retain: true, qos: 0 });
    }
  }

  // Heartbeat every 4s so all logged-in accounts stay visible as Online simultaneously
  setInterval(() => {
    const me = getMyUsername();
    if (me && client.connected) {
      activePeers[me] = Date.now();
      client.publish(PRESENCE_TOPIC, JSON.stringify({ user: me, ts: Date.now() }), { qos: 0 });
    }
  }, 4000);

  localStorage.setItem = function(k, v) {
    origSet(k, v);
    if (!applying && !isSessionKey(k)) setTimeout(pushNow, 15);
  };
  localStorage.removeItem = function(k) {
    origRemove(k);
    if (!applying && !isSessionKey(k)) setTimeout(pushNow, 15);
  };
  document.addEventListener('click', (e) => {
    if (e.target && e.target.closest('button')) setTimeout(pushNow, 40);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') setTimeout(pushNow, 40);
  }, true);
  setInterval(() => { if (!applying) pushNow(); }, 250);

  function syncDOM() {
    let bg = document.getElementById('zh-bg-sync');
    if (!bg) {
      bg = document.createElement('iframe');
      bg.id = 'zh-bg-sync';
      bg.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden;pointer-events:none;';
      document.body.appendChild(bg);
    }
    bg.onload = () => {
      try {
        const bgDoc = bg.contentDocument;
        if (!bgDoc) return;
        const curMsgs = document.querySelector('#messages, .messages, [id*="msg"], [class*="msg"]');
        const newMsgs = bgDoc.querySelector('#messages, .messages, [id*="msg"], [class*="msg"]');
        if (curMsgs && newMsgs && curMsgs.innerHTML !== newMsgs.innerHTML) {
          const atBottom = (curMsgs.scrollHeight - curMsgs.scrollTop - curMsgs.clientHeight) < 80;
          curMsgs.innerHTML = newMsgs.innerHTML;
          if (atBottom) curMsgs.scrollTop = curMsgs.scrollHeight;
        } else {
          const active = document.activeElement;
          const typing = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') && active.value.trim().length > 0;
          if (!typing) location.reload();
        }
      } catch (e) {}
    };
    bg.src = 'chat.html?t=1.2&r=' + Date.now();
  }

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
      if (!pkt || pkt.sender === myClientId || !pkt.data) return;

      const incoming = mergeActiveUsers(pkt.data);
      const incomingRaw = JSON.stringify(incoming);
      if (incomingRaw === lastSnapshot) return;

      applying = true;
      for (const k of Object.keys(incoming)) {
        if (!isSessionKey(k)) origSet(k, incoming[k]);
      }
      lastSnapshot = incomingRaw;
      applying = false;

      syncDOM();
    } catch (e) { applying = false; }
  });
})();
