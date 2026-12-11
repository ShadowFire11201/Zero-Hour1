(function() {
  const badge = document.createElement('div');
  badge.style.cssText = 'position:fixed;bottom:8px;right:8px;z-index:999999;background:#111;border:1px solid #333;color:#aaa;font:11px monospace;padding:3px 7px;border-radius:4px;pointer-events:none;';
  badge.textContent = '🟡 CONNECTING';
  document.body.appendChild(badge);

  const BROKER_URL = atob('d3NzOi8vYnJva2VyLmVtcXguaW86ODA4NC9tcXR0');
  const SYNC_TOPIC = 'zerohour/v12/global/state/99182';
  const isSessionKey = (k) => /^(zh_)?(current_?user|session|logged_?in|active_?user|auth|me)$/i.test(k);
  const myClientId = 'zh_' + Math.random().toString(16).slice(2, 10);
  let applying = false;
  let lastSnapshot = '';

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

  function getDump() {
    const dump = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && !isSessionKey(k)) dump[k] = localStorage.getItem(k);
    }
    return dump;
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

  // Instant zero-reload UI refresh: tries global load/render first, otherwise swaps chat DOM cleanly in the background
  function updateUIWithoutReload() {
    try {
      if (typeof load === 'function' && typeof render === 'function') {
        load();
        render();
        return;
      }
    } catch (e) {}

    // Background DOM sync: renders fresh chat.html in a hidden frame and swaps updated message/user containers without flashing or losing input focus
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
        const selectors = ['#messages', '.messages', '#chat-messages', '#users', '.users', '#user-list', '#channels', '.channels', '#dm-list', '#app', 'main'];
        let swapped = false;
        for (const sel of selectors) {
          const curEl = document.querySelector(sel);
          const newEl = bgDoc.querySelector(sel);
          if (curEl && newEl && !curEl.contains(document.activeElement) && curEl.innerHTML !== newEl.innerHTML) {
            const wasAtBottom = (curEl.scrollHeight - curEl.scrollTop - curEl.clientHeight) < 60;
            curEl.innerHTML = newEl.innerHTML;
            if (wasAtBottom) curEl.scrollTop = curEl.scrollHeight;
            swapped = true;
          }
        }
        if (!swapped) {
          // If chat.html uses a single root container that includes the input, preserve active input text across swap
          const active = document.activeElement;
          const draft = (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) ? active.value : null;
          const activeId = active ? active.id : null;
          document.body.innerHTML = bgDoc.body.innerHTML;
          document.body.appendChild(badge);
          document.body.appendChild(bg);
          if (activeId && draft !== null) {
            const restored = document.getElementById(activeId);
            if (restored) { restored.value = draft; restored.focus(); }
          }
        }
      } catch (e) {}
    };
    bg.src = 'chat.html?t=1.2&r=' + Date.now();
  }

  client.on('connect', () => {
    badge.textContent = '🟢 LIVE';
    badge.style.color = '#4ade80';
    client.subscribe(SYNC_TOPIC);
  });

  client.on('error', () => {
    badge.textContent = '🔴 ERROR';
    badge.style.color = '#f87171';
  });

  client.on('message', (topic, message) => {
    try {
      const pkt = JSON.parse(message.toString());
      if (!pkt || pkt.sender === myClientId || !pkt.data) return;

      const incoming = pkt.data;
      const incomingRaw = JSON.stringify(incoming);
      if (incomingRaw === lastSnapshot) return;

      applying = true;
      for (const k of Object.keys(incoming)) {
        if (!isSessionKey(k)) origSet(k, incoming[k]);
      }
      lastSnapshot = incomingRaw;
      applying = false;

      updateUIWithoutReload();
    } catch (e) { applying = false; }
  });
})();
