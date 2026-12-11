(function() {
  const badge = document.createElement('div');
  badge.style.cssText = 'position:fixed;top:4px;right:4px;z-index:999999;background:rgba(0,0,0,0.75);border:1px solid #333;color:#aaa;font:10px monospace;padding:2px 5px;border-radius:4px;pointer-events:none;';
  badge.textContent = '🟡';
  document.body.appendChild(badge);

  const BROKER_URL = atob('d3NzOi8vYnJva2VyLmVtcXguaW86ODA4NC9tcXR0');
  const TOPIC_STATE = 'zerohour/v12/prod/state/99182';
  const TOPIC_PRES = 'zerohour/v12/prod/pres/99182';
  const myId = 'zh_' + Math.random().toString(16).slice(2, 10);

  let applying = false;
  let lastSentJson = '';
  const onlineMap = {};

  const client = mqtt.connect(BROKER_URL, { clientId: myId });

  // Broadcast full state whenever chat.html's save() runs
  function publishState() {
    if (applying || typeof state === 'undefined' || !state) return;
    const raw = JSON.stringify(state);
    if (raw === lastSentJson) return;
    lastSentJson = raw;
    client.publish(TOPIC_STATE, JSON.stringify({ sender: myId, ts: Date.now(), state: state }), { retain: true, qos: 0 });
  }

  // Wrap chat.html's native save() directly so EVERY message, PM, rank change, clear room, cash share, and lockdown syncs instantly
  if (typeof save === 'function') {
    const origSave = save;
    window.save = function() {
      origSave.apply(this, arguments);
      publishState();
    };
  }

  // Also catch localStorage.setItem("zh_v12_db", ...) in case save() wasn't hooked on window
  const origSetItem = localStorage.setItem.bind(localStorage);
  localStorage.setItem = function(k, v) {
    origSetItem(k, v);
    if (!applying && k === 'zh_v12_db') {
      publishState();
    }
  };

  // Multi-account live presence heartbeat every 4s
  setInterval(() => {
    if (typeof me !== 'undefined' && me && client.connected) {
      onlineMap[me] = Date.now();
      client.publish(TOPIC_PRES, JSON.stringify({ user: me, ts: Date.now() }), { qos: 0 });
    }
  }, 4000);

  // Keep Online count & user drawer synced with all active accounts
  setInterval(() => {
    if (typeof state === 'undefined' || !state || !me) return;
    const now = Date.now();
    onlineMap[me] = now;
    const activeUsers = Object.keys(onlineMap).filter(u => now - onlineMap[u] < 15000 && state.users[u]);
    const cntEl = document.getElementById('u-cnt');
    if (cntEl) cntEl.textContent = Math.max(activeUsers.length, Object.keys(state.users).length);
  }, 2000);

  client.on('connect', () => {
    badge.textContent = '🟢';
    client.subscribe(TOPIC_STATE);
    client.subscribe(TOPIC_PRES);
    if (typeof me !== 'undefined' && me) {
      onlineMap[me] = Date.now();
      client.publish(TOPIC_PRES, JSON.stringify({ user: me, ts: Date.now() }), { qos: 0 });
    }
  });

  client.on('error', () => {
    badge.textContent = '🔴';
  });

  client.on('message', (topic, message) => {
    try {
      const pkt = JSON.parse(message.toString());
      if (topic === TOPIC_PRES) {
        if (pkt && pkt.user) onlineMap[pkt.user] = Date.now();
        return;
      }
      if (!pkt || pkt.sender === myId || !pkt.state || typeof state === 'undefined') return;

      const inc = pkt.state;
      const incRaw = JSON.stringify(inc);
      if (incRaw === lastSentJson) return;

      applying = true;

      // Merge registered users (preserve newest rank, cash, gender, bio, avatar, mute, ban)
      if (inc.users) {
        for (const uname of Object.keys(inc.users)) {
          state.users[uname] = Object.assign({}, state.users[uname] || {}, inc.users[uname]);
        }
        if (state.users['Vampyrical']) state.users['Vampyrical'].rank = 12;
      }

      // Sync channel messages (respects Clear Room when an array is emptied!)
      if (inc.msgs) {
        for (const ch of Object.keys(inc.msgs)) {
          state.msgs[ch] = inc.msgs[ch];
        }
      }

      // Sync private messages (DMs)
      if (inc.pms) {
        for (const k of Object.keys(inc.pms)) {
          const localArr = state.pms[k] || [];
          const remoteArr = inc.pms[k] || [];
          state.pms[k] = remoteArr.length >= localArr.length ? remoteArr : localArr;
        }
      }

      // Sync announcement banner, site lock, reports, and bots
      if (typeof inc.ann === 'string') state.ann = inc.ann;
      if (typeof inc.locked === 'boolean') state.locked = inc.locked;
      if (Array.isArray(inc.reports)) state.reports = inc.reports;
      if (Array.isArray(inc.bots)) state.bots = inc.bots;

      lastSentJson = JSON.stringify(state);
      origSetItem('zh_v12_db', lastSentJson);
      applying = false;

      // Redraw UI immediately with ZERO page reloads
      if (typeof me !== 'undefined' && me) {
        if (state.locked && typeof enter === 'function') {
          enter();
        } else if (typeof render === 'function') {
          render();
          // If a private message chat modal is currently open, redraw it live too!
          if (typeof pmTarget !== 'undefined' && pmTarget && typeof openPM === 'function') {
            const pmInput = document.getElementById('pm-in');
            const pmDraft = pmInput ? pmInput.value : '';
            openPM(pmTarget);
            const newPmInput = document.getElementById('pm-in');
            if (newPmInput && pmDraft) { newPmInput.value = pmDraft; newPmInput.focus(); }
          }
        }
      }
    } catch (e) {
      applying = false;
    }
  });
})();
