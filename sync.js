(function() {
  const badge = document.createElement('div');
  badge.style.cssText = 'position:fixed;bottom:8px;right:8px;z-index:999999;background:#111;border:1px solid #333;color:#aaa;font:11px monospace;padding:3px 7px;border-radius:4px;pointer-events:none;';
  badge.textContent = '🟡 CONNECTING';
  document.body.appendChild(badge);

  const BROKER_URL = atob('d3NzOi8vYnJva2VyLmVtcXguaW86ODA4NC9tcXR0');
  const SYNC_TOPIC = 'zerohour/v12/global/sync/99182';
  const isSessionKey = (k) => /^(zh_)?(current_?user|session|logged_?in|active_?user|auth|me)$/i.test(k);
  let applying = false;
  let receivedInitial = false;
  let lastRaw = '';

  function deepMerge(a, b) {
    if (Array.isArray(a) && Array.isArray(b)) {
      const out = [...a];
      const getKey = (x) => (typeof x === 'object' && x !== null)
        ? (x.id || x.msgId || x.timestamp || x.ts || x.username || x.name || JSON.stringify(x))
        : String(x);
      const seen = new Set(out.map(getKey));
      for (const item of b) {
        const key = getKey(item);
        if (!seen.has(key)) {
          seen.add(key);
          out.push(item);
        } else if (typeof item === 'object' && item !== null) {
          const idx = out.findIndex(x => getKey(x) === key);
          if (idx !== -1) out[idx] = deepMerge(out[idx], item);
        }
      }
      return out;
    }
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      const out = { ...a };
      for (const k of Object.keys(b)) {
        out[k] = k in out ? deepMerge(out[k], b[k]) : b[k];
      }
      return out;
    }
    return b;
  }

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

  const client = mqtt.connect(BROKER_URL, { clientId: 'zh_' + Math.random().toString(16).slice(2, 10) });
  const origSet = localStorage.setItem.bind(localStorage);

  function pushAll() {
    const dump = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && !isSessionKey(k)) dump[k] = localStorage.getItem(k);
    }
    const raw = JSON.stringify(dump);
    if (raw !== lastRaw && Object.keys(dump).length > 0) {
      lastRaw = raw;
      client.publish(SYNC_TOPIC, raw, { retain: true, qos: 0 });
    }
  }

  localStorage.setItem = function(k, v) {
    origSet(k, v);
    if (!applying && !isSessionKey(k)) pushAll();
  };

  client.on('connect', () => {
    badge.textContent = '🟢 LIVE';
    badge.style.color = '#4ade80';
    client.subscribe(SYNC_TOPIC);
    setTimeout(() => { if (!receivedInitial) pushAll(); }, 300);
  });

  client.on('error', () => {
    badge.textContent = '🔴 ERROR';
    badge.style.color = '#f87171';
  });

  client.on('message', (topic, message) => {
    receivedInitial = true;
    try {
      const incoming = JSON.parse(message.toString());
      let changed = false;
      applying = true;
      for (const k of Object.keys(incoming)) {
        if (isSessionKey(k)) continue;
        const cur = localStorage.getItem(k);
        let merged = incoming[k];
        if (cur) {
          try { merged = JSON.stringify(deepMerge(JSON.parse(cur), JSON.parse(incoming[k]))); } catch (e) {}
        }
        if (cur !== merged) {
          origSet(k, merged);
          changed = true;
        }
      }
      applying = false;
      if (changed) {
        const combined = {};
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && !isSessionKey(k)) combined[k] = localStorage.getItem(k);
        }
        lastRaw = JSON.stringify(combined);
        client.publish(SYNC_TOPIC, lastRaw, { retain: true, qos: 0 });

        // Try instant in-place UI update first, fallback to immediate reload if not typing
        let updatedInPlace = false;
        try {
          if (typeof load === 'function') { load(); updatedInPlace = true; }
          if (typeof render === 'function') { render(); updatedInPlace = true; }
        } catch (e) {}

        if (!updatedInPlace) {
          const active = document.activeElement;
          const isTyping = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') && active.value.trim().length > 0;
          if (!isTyping) location.reload();
        }
      }
    } catch (e) { applying = false; }
  });
})();
