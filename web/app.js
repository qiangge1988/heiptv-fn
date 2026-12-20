(() => {
  'use strict';

  // 界面登录令牌：接口通过 X-UI-Token 发送（不依赖 Cookie，兼容 fnOS 桌面的 iframe）
  const UI_TOKEN_KEY = 'heiptv.uiToken';
  let uiToken = '';
  try { uiToken = localStorage.getItem(UI_TOKEN_KEY) || ''; } catch (e) { /* ignore */ }
  (function takeUiTokenFromUrl() {
    try {
      const url = new URL(location.href);
      const token = url.searchParams.get('ui_token') || '';
      if (!token) return;
      uiToken = token;
      let saved = false;
      try { localStorage.setItem(UI_TOKEN_KEY, token); saved = true; } catch (e) { /* ignore */ }
      if (saved) {
        url.searchParams.delete('ui_token');
        history.replaceState(null, '', url.pathname + url.search + url.hash);
      }
    } catch (e) { /* ignore */ }
  })();

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  const timeFmt = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const tHM = (ts) => timeFmt.format(new Date(ts * 1000));
  const todayStr = () => dateFmt.format(new Date());
  function shiftDate(str, delta) {
    const [y, m, d] = str.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d) + delta * 86400000);
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  }
  const pad3 = (value) => (/^\d+$/.test(String(value)) ? String(value).padStart(3, '0') : String(value ?? ''));

  function readLS(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function writeLS(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ }
  }
  function readSS(key) {
    try { return sessionStorage.getItem(key) || ''; } catch (e) { return ''; }
  }
  function writeSS(key, value) {
    try {
      if (value) sessionStorage.setItem(key, value);
      else sessionStorage.removeItem(key);
    } catch (e) { /* ignore */ }
  }

  let toastTimer = null;
  function toast(text) {
    const el = $('#toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2400);
  }

  async function copyText(text) {
    if (!text) return false;
    if (navigator.clipboard && window.isSecureContext) {
      try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* fall through */ }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  async function api(path, opts = {}) {
    const method = opts.method || 'GET';
    const headers = {};
    if (uiToken) headers['X-UI-Token'] = uiToken;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) {
      if (!state.token) {
        const err = new Error('请先在“状态与日志”里填写管理令牌');
        err.status = 403;
        throw err;
      }
      headers['X-Admin-Token'] = state.token;
    }
    const res = await fetch(path, {
      method,
      headers,
      cache: 'no-store',
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (res.status === 401 && data && data.login_required) {
      try { localStorage.removeItem(UI_TOKEN_KEY); } catch (e) { /* ignore */ }
      uiToken = '';
      const here = `${location.pathname}${location.search}${location.hash}`;
      location.href = `/login?next=${encodeURIComponent(here)}`;
      const err = new Error('需要登录');
      err.status = 401;
      throw err;
    }
    if (!res.ok || (data && data.ok === false)) {
      const err = new Error((data && (data.error || data.msg)) || `请求失败（${res.status}）`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data || {};
  }

  const state = {
    page: 'watch',
    token: readSS('heiptv.token'),
    scheme: readLS('heiptv.scheme', 'smart'),
    filter: 'all',
    query: '',
    favorites: new Set(readLS('heiptv.favorites', [])),
    recent: readLS('heiptv.recent', []),
    folded: new Set(),
    watch: { scheme: null, data: null },
    channelMap: new Map(),
    selected: null,
    guideDate: todayStr(),
    guideData: null,
    guideSeq: 0,
    subData: null,
    subView: readLS('heiptv.subView', 'by_scheme'),
    settingsTab: readLS('heiptv.settingsTab', 'status'),
    configEditing: false,
    status: null,
    refreshPoll: null,
    layout: null,
    layoutSeed: null,
    layoutPreview: { groups: [], stats: {} },
    layoutStatusText: '',
    channelsDefault: [],
    channelsMap: new Map(),
    selectedGroup: null,
    layoutSearch: '',
    assignChannel: null,
    previewCopyText: '',
    logoData: null,
    logoGroup: '',
    logoQuery: '',
  };
  if (!['default', 'smart', 'mine'].includes(state.scheme)) state.scheme = 'smart';
  if (!['by_scheme', 'by_player'].includes(state.subView)) state.subView = 'by_scheme';
  const SETTINGS_TABS = ['status', 'config', 'layout'];
  if (!SETTINGS_TABS.includes(state.settingsTab)) state.settingsTab = 'status';

  // 网页内回看播放器（mpegts.js + MSE，播放 rtp2httpd 的 HTTP-TS 回看流）
  let tsPlayer = null;
  let tsPlaySeq = 0;
  // 抓包 txt 解析结果（等待用户决定写入 .env 或放弃）
  let authExtractParams = null;

  const SCHEME_INFO = {
    default: { label: '默认', hint: '沿用现有台号 / 名称规则分组，旧清单与旧地址保持不变。' },
    smart: { label: '智能', hint: '按内容分类：4K 置顶，央视 / 卫视 / 河北 / 地方 / 影视 / 少儿 / 体育 等。' },
    mine: { label: '自定义', hint: '按「设置 → 自定义分组」里的分组与排序输出；保存后立即生效。' },
  };

  // ---------------------------------------------------------------- 顶栏状态

  async function loadHeaderStatus() {
    const dot = $('#statusDot');
    const text = $('#statusText');
    try {
      const s = await api('/api/status');
      state.status = s;
      $('#logoutBtn').hidden = !s.ui_password_set;
      if (s.snapshot_ready === false) {
        dot.className = 'dot warn';
        text.textContent = '尚未生成频道数据';
      } else {
        const renderFailed = s.render && s.render.ok === false;
        dot.className = renderFailed ? 'dot warn' : 'dot ok';
        text.textContent = (renderFailed ? '最近校验失败 · ' : '') + `更新于 ${s.updated || s.server_time || '—'}`;
      }
      if (state.page === 'settings') renderStatus();
    } catch (e) {
      dot.className = 'dot err';
      text.textContent = '服务不可达';
    }
  }

  // ---------------------------------------------------------------- 路由

  function route() {
    const raw = location.hash.slice(1);
    const page = ['watch', 'subscriptions', 'settings', 'logos', 'about'].includes(raw) ? raw : 'watch';
    state.page = page;
    $$('.page').forEach((sec) => { sec.hidden = sec.id !== `page-${page}`; });
    $$('.nav-link').forEach((a) => a.classList.toggle('on', a.dataset.page === page));
    if (page === 'watch') loadWatch();
    if (page === 'subscriptions') loadSubscriptions();
    if (page === 'settings') loadSettings();
    if (page === 'logos') loadLogos();
    if (page === 'about') loadAbout();
  }

  // ---------------------------------------------------------------- 观看页

  function currentSchemeData() {
    return state.watch.data && state.watch.scheme === state.scheme ? state.watch.data : null;
  }

  async function loadWatch(force = false) {
    if (!force && state.watch.scheme === state.scheme && state.watch.data) {
      renderWatch();
      return;
    }
    const list = $('#channelList');
    list.innerHTML = '<div class="empty">加载频道中…</div>';
    try {
      const data = await api(`/api/channels?scheme=${encodeURIComponent(state.scheme)}`);
      state.watch = { scheme: state.scheme, data };
      state.channelMap = new Map();
      (data.groups || []).forEach((g) => g.channels.forEach((c) => state.channelMap.set(c.id, c)));
      if (state.selected && !state.channelMap.has(state.selected)) {
        state.selected = null;
        state.guideData = null;
      }
      renderWatch();
      if (state.selected) loadGuide();
    } catch (e) {
      const extra = e.message.includes('尚未生成')
        ? '<br><a class="btn small" href="#settings">去设置页刷新</a>'
        : '';
      list.innerHTML = `<div class="empty">${esc(e.message)}${extra}<br><button type="button" class="btn small" data-retry-watch>重试</button></div>`;
      $('#watchMeta').textContent = '';
    }
  }

  function renderLogo(ch) {
    const initials = (ch.name || 'TV').slice(0, 2);
    const img = ch.has_logo
      ? `<img src="${esc(ch.logo)}" alt="" loading="lazy" onerror="this.remove()">`
      : '';
    return `<span class="logo-box" aria-hidden="true"><span>${esc(initials)}</span>${img}</span>`;
  }

  function filteredGroups(data) {
    const groups = data.groups || [];
    const q = state.query.trim().toLowerCase();
    const filter = state.filter;
    if (filter === 'recent') {
      const order = new Map(state.recent.map((id, idx) => [id, idx]));
      const all = [];
      groups.forEach((g) => g.channels.forEach((c) => { if (order.has(c.id)) all.push(c); }));
      all.sort((a, b) => order.get(a.id) - order.get(b.id));
      return [{ id: 'recent', title: '最近观看', channels: all }].filter((g) => g.channels.length || !q);
    }
    const out = [];
    for (const g of groups) {
      const channels = g.channels.filter((c) => {
        if (q && !(`${c.name} ${c.num} ${c.default_group} ${c.group}`.toLowerCase().includes(q))) return false;
        if (filter === 'fav') return state.favorites.has(c.id);
        if (filter === 'catchup') return c.has_catchup;
        if (filter === 'uhd') return c.is_4k;
        return true;
      });
      if (channels.length) out.push({ ...g, channels });
    }
    return out;
  }

  function renderChannelCard(ch) {
    const fav = state.favorites.has(ch.id);
    const badges = [];
    if (ch.is_4k) badges.push('<span class="badge warn">4K</span>');
    if (ch.has_catchup) badges.push('<span class="badge accent">回看</span>');
    if (ch.has_fcc) badges.push('<span class="badge">FCC</span>');
    let prog = '<span class="ch-now">暂无节目单</span>';
    if (ch.now || ch.next) {
      const parts = [];
      if (ch.now) parts.push(`<strong>${esc(ch.now.t)}</strong> ${tHM(ch.now.s)}–${tHM(ch.now.e)}`);
      else parts.push('当前无节目');
      if (ch.next) parts.push(`接下来 ${esc(ch.next.t)} ${tHM(ch.next.s)}`);
      prog = `<span class="ch-now">${parts.join(' · ')}</span>`;
    }
    const selected = state.selected === ch.id ? ' selected' : '';
    return `<article class="channel-card${selected}" data-channel-id="${esc(ch.id)}">
      <button type="button" class="channel-main" data-select="${esc(ch.id)}" title="查看节目单">
        ${renderLogo(ch)}
        <span class="ch-info">
          <span class="ch-top"><span class="ch-num">${esc(pad3(ch.num))}</span><span class="ch-name">${esc(ch.name)}</span>${badges.join('')}</span>
          ${prog}
        </span>
      </button>
      <button type="button" class="btn small primary" data-play="${esc(ch.id)}">播放</button>
      <button type="button" class="btn small ghost fav-btn${fav ? ' on' : ''}" data-fav="${esc(ch.id)}" aria-label="${fav ? '取消收藏' : '收藏'} ${esc(ch.name)}" aria-pressed="${fav}">${fav ? '★' : '☆'}</button>
    </article>`;
  }

  function renderWatch() {
    const data = currentSchemeData();
    $$('#schemeTabs button').forEach((b) => b.classList.toggle('on', b.dataset.scheme === state.scheme));
    $('#schemeHint').textContent = SCHEME_INFO[state.scheme].hint;
    $$('#watchFilters .chip').forEach((b) => b.classList.toggle('on', b.dataset.filter === state.filter));
    if (!data) return;
    const meta = $('#watchMeta');
    const hiddenText = data.hidden ? ` · 隐藏 ${data.hidden}` : '';
    meta.textContent = `${data.channels_total} 频道 · ${(data.groups || []).length} 分组${hiddenText} · ${data.layout_error ? '布局已退回种子 · ' : ''}更新 ${data.updated || '—'}`;
    const list = $('#channelList');
    const groups = filteredGroups(data);
    const totalShown = groups.reduce((n, g) => n + g.channels.length, 0);
    if (!groups.length || !totalShown) {
      let msg = '没有匹配的频道';
      if (!state.query && state.filter === 'fav') msg = '还没有收藏频道';
      else if (!state.query && state.filter === 'recent') msg = '还没有最近观看记录';
      else if (!state.query && state.filter === 'catchup') msg = '没有可回看的频道';
      else if (!state.query && state.filter === 'uhd') msg = '没有 4K 标记的频道';
      list.innerHTML = `<div class="empty">${msg}</div>`;
      return;
    }
    list.innerHTML = groups.map((g) => {
      const folded = state.folded.has(g.id);
      return `<section class="group-block${folded ? ' folded' : ''}" data-group="${esc(g.id)}">
        <header class="group-head"><button type="button" class="group-toggle" data-fold="${esc(g.id)}" aria-expanded="${!folded}"><span class="caret">▾</span><span>${esc(g.title)}</span><span class="count">${g.channels.length}</span></button></header>
        <div class="group-channels">${g.channels.map(renderChannelCard).join('')}</div>
      </section>`;
    }).join('');
  }

  function rememberRecent(id) {
    state.recent = [id, ...state.recent.filter((x) => x !== id)].slice(0, 24);
    writeLS('heiptv.recent', state.recent);
  }

  function toggleFavorite(id) {
    if (state.favorites.has(id)) state.favorites.delete(id);
    else state.favorites.add(id);
    writeLS('heiptv.favorites', [...state.favorites]);
    renderWatch();
    toast(state.favorites.has(id) ? '已收藏' : '已取消收藏');
  }

  function destroyTsPlayer() {
    tsPlaySeq += 1;
    if (tsPlayer) {
      const player = tsPlayer;
      tsPlayer = null;
      try { player.pause(); } catch (e) { /* ignore */ }
      try { player.unload(); } catch (e) { /* ignore */ }
      try { player.detachMediaElement(); } catch (e) { /* ignore */ }
      try { player.destroy(); } catch (e) { /* ignore */ }
    }
    const video = $('#playerVideo');
    if (video) {
      try { video.pause(); } catch (e) { /* ignore */ }
      video.removeAttribute('src');
      try { video.load(); } catch (e) { /* ignore */ }
    }
  }

  function setPlayerModalMode(mode) {
    const live = mode === 'live';
    $('#playerFrameWrap').hidden = !live;
    $('#playerVideoWrap').hidden = live;
    $('#playerNewWindow').hidden = !live;
    $('#playerFallback').hidden = live;
    $('#playerHint').hidden = !live;
    $('#playerStatus').hidden = live;
    if (live) {
      $('#playerStatus').textContent = '';
    } else {
      $('#playerFrame').src = 'about:blank';
    }
  }

  function playChannel(id) {
    const ch = state.channelMap.get(id);
    if (!ch) return;
    const player = (currentSchemeData() || {}).player_url;
    if (!player) {
      toast('未配置 BOFANG_SERVER，无法打开播放器');
      return;
    }
    destroyTsPlayer();
    setPlayerModalMode('live');
    rememberRecent(id);
    const url = `${player}#${ch.name}`;
    $('#playerTitle').textContent = `播放 · ${pad3(ch.num)} ${ch.name}`;
    const link = $('#playerNewWindow');
    link.href = url;
    $('#playerFrame').src = url;
    $('#playerModal').hidden = false;
    document.body.style.overflow = 'hidden';
  }

  async function playCatchup(id, start, end, info = {}) {
    const ch = state.channelMap.get(id);
    if (!ch) return;
    if (!ch.has_catchup) {
      toast('该频道不支持回看');
      return;
    }
    const player = (currentSchemeData() || {}).player_url || '';
    destroyTsPlayer();
    const seq = tsPlaySeq;
    setPlayerModalMode('catchup');
    $('#playerTitle').textContent = `回看 · ${pad3(ch.num)} ${ch.name}${info.time ? ` (${info.time})` : ''}${info.title ? ` · ${info.title}` : ''}`;
    const fallback = $('#playerFallback');
    if (player) {
      fallback.href = `${player}#${ch.name}`;
      fallback.hidden = false;
    } else {
      fallback.hidden = true;
    }
    const status = $('#playerStatus');
    status.hidden = false;
    status.textContent = '正在获取回看地址…';
    $('#playerModal').hidden = false;
    document.body.style.overflow = 'hidden';
    rememberRecent(id);
    try {
      const data = await api(`/api/catchup?id=${encodeURIComponent(id)}&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`);
      if (seq !== tsPlaySeq) return;
      const url = data.url || '';
      if (!url) throw new Error('未获取到回看地址');
      if (!window.mpegts) {
        status.textContent = '播放组件未加载（web/mpegts.js），可使用「用播放器打开」回看。';
        return;
      }
      if (!window.mpegts.isSupported()) {
        status.textContent = '当前浏览器不支持 MSE 播放，请使用 Chrome / Edge / Safari，或点「用播放器打开」回看。';
        return;
      }
      status.textContent = '回看加载中…（跨域被拦截时请确认 rtp2httpd 已配置 cors-allow-origin = *）';
      const video = $('#playerVideo');
      const ts = window.mpegts.createPlayer(
        { type: 'mpegts', isLive: true, url },
        { enableWorker: true, enableStashBuffer: false, stashInitialSize: 128, autoCleanupSourceBuffer: true },
      );
      tsPlayer = ts;
      ts.attachMediaElement(video);
      ts.on(window.mpegts.Events.ERROR, (_type, detail) => {
        if (seq !== tsPlaySeq) return;
        status.textContent = `回看播放失败（${detail || '未知错误'}）。请确认 rtp2httpd 已配置 cors-allow-origin = *，或点「用播放器打开」回看。`;
      });
      ts.on(window.mpegts.Events.LOADING_COMPLETE, () => {
        if (seq !== tsPlaySeq) return;
        status.textContent = '回看播放结束。';
      });
      ts.load();
      try {
        const p = ts.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => { status.textContent = '回看已就绪，请点击播放器上的播放按钮开始。'; });
        }
      } catch (e) { /* 自动播放被拦截时保留控件让用户点击 */ }
    } catch (e) {
      if (seq !== tsPlaySeq) return;
      status.textContent = `无法开始回看：${e.message || e}。可使用「用播放器打开」。`;
    }
  }

  function closeModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.hidden = true;
    if (id === 'playerModal') {
      destroyTsPlayer();
      $('#playerFrame').src = 'about:blank';
    }
    if (!$$('.modal').some((m) => !m.hidden)) document.body.style.overflow = '';
  }

  function selectChannel(id) {
    state.selected = id;
    renderWatch();
    loadGuide();
  }

  async function loadGuide() {
    const seq = ++state.guideSeq;
    const ch = state.selected ? state.channelMap.get(state.selected) : null;
    if (!ch) {
      $('#guideTitle').textContent = '选择频道';
      $('#guideSub').textContent = '点击左侧频道查看节目单';
      $('#guideList').innerHTML = '<div class="empty">选择左侧频道查看节目单</div>';
      $('#guidePlayBtn').disabled = true;
      return;
    }
    $('#guideTitle').textContent = `${pad3(ch.num)} ${ch.name}`;
    $('#guideSub').textContent = `${ch.group} · 默认分组 ${ch.default_group}${ch.has_catchup ? ' · 支持回看' : ''}`;
    $('#guidePlayBtn').disabled = false;
    $('#guideDate').value = state.guideDate;
    $('#guideTodayBadge').textContent = state.guideDate === todayStr() ? '今天' : '';
    $('#guideList').innerHTML = '<div class="empty">读取节目单中…</div>';
    try {
      const data = await api(`/api/programs?id=${encodeURIComponent(ch.id)}&date=${encodeURIComponent(state.guideDate)}`);
      if (seq !== state.guideSeq) return;
      state.guideData = data;
      renderGuide();
    } catch (e) {
      if (seq !== state.guideSeq) return;
      $('#guideList').innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    }
  }

  function renderGuide() {
    const data = state.guideData;
    const ch = state.selected ? state.channelMap.get(state.selected) : null;
    if (!data || !ch) return;
    const rows = data.programs || [];
    if (!rows.length) {
      $('#guideList').innerHTML = '<div class="empty">该日暂无节目单</div>';
      return;
    }
    $('#guideList').innerHTML = rows.map((p) => {
      const cls = p.live ? ' live' : (p.past ? ' past' : '');
      const playable = !!(p.past && ch.has_catchup);
      const tags = [];
      if (p.live) tags.push('<span class="badge live">直播中</span>');
      if (playable) {
        tags.push('<span class="badge accent">点击回看</span>');
        tags.push(`<button type="button" class="btn small ghost guide-catchup-btn" data-catchup-copy="1" data-catchup-id="${esc(ch.id)}" data-catchup-start="${p.s}" data-catchup-end="${p.e}" title="复制回看直链（rtp2httpd RTSP→HTTP），可粘贴到 VLC / FFmpeg 等支持 HTTP-TS 的播放器">复制</button>`);
      }
      const rowAttrs = playable
        ? ` class="guide-row${cls} clickable" role="button" tabindex="0" title="点击在网页内回看：${esc(p.title)}" data-catchup-play="1" data-catchup-id="${esc(ch.id)}" data-catchup-start="${p.s}" data-catchup-end="${p.e}" data-catchup-title="${esc(p.title)}" data-catchup-time="${esc(p.start)}–${esc(p.end)}"`
        : ` class="guide-row${cls}"`;
      return `<div${rowAttrs}>
        <span class="guide-time">${esc(p.start)}–${esc(p.end)}</span>
        <span class="guide-title">${esc(p.title)}</span>
        <span class="guide-tags">${tags.join('')}</span>
      </div>`;
    }).join('');
  }

  // ---------------------------------------------------------------- 订阅页

  async function loadSubscriptions() {
    const box = $('#subContent');
    if (state.subData) {
      renderSubscriptions();
      return;
    }
    box.innerHTML = '<div class="empty">加载订阅地址中…</div>';
    try {
      state.subData = await api('/api/subscriptions');
      renderSubscriptions();
    } catch (e) {
      box.innerHTML = `<div class="empty">${esc(e.message)}<br><button type="button" class="btn small" data-retry-subs>重试</button></div>`;
    }
  }

  function renderSubCard(f) {
    const exists = !!f.exists;
    const previewable = exists && (f.size || 0) < 512 * 1024 && /\.(m3u8?|json|txt)$/i.test(f.name || '');
    const dlHref = `/${encodeURIComponent(f.name)}`;
    const url = f.url || '';
    return `<article class="sub-card${exists ? '' : ' missing'}">
      <div class="sub-card-head">
        <h3>${esc(f.label || f.name)}</h3>
        <span class="badge">${esc(f.name || '')}</span>
      </div>
      ${f.desc ? `<p class="muted small">${esc(f.desc)}</p>` : ''}
      <div class="sub-url"><input type="text" readonly value="${esc(exists ? url : '尚未生成')}" aria-label="${esc(f.name)} 地址"></div>
      <div class="sub-meta">${exists ? `${esc(f.size_text || '')} · 更新 ${esc(f.updated || '—')}` : '尚未生成，请到设置页点“立即刷新”'}</div>
      <div class="actions">
        <button type="button" class="btn primary small" data-copy-url="${esc(exists ? url : '')}" ${exists ? '' : 'disabled'}>复制地址</button>
        ${previewable ? `<button type="button" class="btn small" data-preview-name="${esc(f.name)}" data-preview-url="${esc(dlHref)}">预览</button>` : ''}
        ${exists ? `<a class="btn small" href="${esc(dlHref)}" download="${esc(f.name)}">下载</a>` : ''}
        <button type="button" class="btn small ghost" data-copy-raw="${esc(f.name)}">复制文件名</button>
      </div>
    </article>`;
  }

  function renderSubscriptions() {
    const data = state.subData;
    if (!data) return;
    $$('#subViewTabs button').forEach((b) => b.classList.toggle('on', b.dataset.view === state.subView));
    const sections = state.subView === 'by_player' ? data.by_player : data.by_scheme;
    const box = $('#subContent');
    if (!sections || !sections.length) {
      box.innerHTML = '<div class="empty">暂无订阅产物，请到设置页点“立即刷新”</div>';
      return;
    }
    box.innerHTML = sections.map((sec) => {
      const files = sec.files || sec.items || [];
      return `<section class="sub-section">
        <div class="sub-section-head"><h2>${esc(sec.label || sec.id)}</h2>${sec.hint ? `<span class="hint">${esc(sec.hint)}</span>` : ''}</div>
        <div class="sub-grid">${files.map(renderSubCard).join('')}</div>
      </section>`;
    }).join('');
  }

  async function openPreview(name, url) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`读取失败（${res.status}）`);
      const text = await res.text();
      state.previewCopyText = text;
      $('#previewTitle').textContent = name;
      $('#previewText').textContent = text;
      $('#previewModal').hidden = false;
      document.body.style.overflow = 'hidden';
    } catch (e) {
      toast(e.message);
    }
  }

  // ---------------------------------------------------------------- 频道 Logo 页

  async function loadLogos() {
    const grid = $('#logoGrid');
    if (!state.logoData) grid.innerHTML = '<div class="empty">加载 Logo 中…</div>';
    try {
      const data = await api('/api/channels?scheme=default');
      const channels = [];
      const groups = [];
      (data.groups || []).forEach((g) => {
        const list = g.channels || [];
        groups.push({ id: g.id, title: g.title, count: list.length });
        list.forEach((c) => channels.push({ ...c, group: g.title }));
      });
      state.logoData = { channels, groups };
      renderLogos();
    } catch (e) {
      grid.innerHTML = `<div class="empty">${esc(e.message)}<br><button type="button" class="btn small" data-retry-logos>重试</button></div>`;
    }
  }

  function renderLogos() {
    const data = state.logoData;
    if (!data) return;
    const chips = [`<button type="button" class="chip${state.logoGroup ? '' : ' on'}" data-logo-group="">全部 ${data.channels.length}</button>`]
      .concat(data.groups.map((g) => `<button type="button" class="chip${state.logoGroup === g.title ? ' on' : ''}" data-logo-group="${esc(g.title)}">${esc(g.title)} ${g.count}</button>`));
    $('#logoGroupChips').innerHTML = chips.join('');
    const query = state.logoQuery.trim().toLowerCase();
    const rows = data.channels.filter((ch) => {
      if (state.logoGroup && ch.group !== state.logoGroup) return false;
      if (!query) return true;
      return `${ch.name} ${ch.num} ${ch.id} ${ch.group}`.toLowerCase().includes(query);
    });
    $('#logoMeta').textContent = `显示 ${rows.length} / 共 ${data.channels.length} 个频道图标`;
    if (!rows.length) {
      $('#logoGrid').innerHTML = '<div class="empty">没有匹配的频道 Logo</div>';
      return;
    }
    $('#logoGrid').innerHTML = rows.map((ch) => {
      const title = `${pad3(ch.num)} ${ch.name}`;
      if (!ch.has_logo) {
        return `<div class="logo-card missing">
          <span class="logo-box"><span class="logo-placeholder">暂无 Logo</span></span>
          <span class="logo-name">${esc(title)}</span>
          <span class="logo-meta">${esc(ch.group)}</span>
        </div>`;
      }
      return `<a class="logo-card" href="${esc(ch.logo)}" target="_blank" rel="noopener" title="查看 ${esc(ch.name)} 原图">
        <span class="logo-box"><img src="${esc(ch.logo)}" alt="${esc(ch.name)}" loading="lazy" decoding="async" onerror="var c=this.closest('.logo-card'); if(c){c.classList.add('missing'); c.removeAttribute('href');} this.hidden=true; var p=this.parentNode.querySelector('.logo-placeholder'); if(p) p.hidden=false;"><span class="logo-placeholder" hidden>暂无 Logo</span></span>
        <span class="logo-name">${esc(title)}</span>
        <span class="logo-meta">${esc(ch.group)}</span>
      </a>`;
    }).join('');
  }

  // ---------------------------------------------------------------- 设置页

  function switchSettingsTab(tab) {
    if (!SETTINGS_TABS.includes(tab)) tab = 'status';
    state.settingsTab = tab;
    writeLS('heiptv.settingsTab', tab);
    $$('#settingsTabs button[data-settings-tab]').forEach((btn) => {
      const on = btn.dataset.settingsTab === tab;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-selected', String(on));
    });
    $$('[data-settings-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.settingsPanel !== tab;
    });
  }

  function setConfigEditing(editing) {
    state.configEditing = !!editing;
    $('#configForm').hidden = !state.configEditing;
    $('#configSummary').hidden = state.configEditing;
    $('#editConfigBtn').hidden = state.configEditing;
    $('#configMessage').textContent = '';
    if (state.configEditing) $('#configNotice').textContent = '';
  }

  async function loadSettings() {
    $('#tokenInput').value = state.token;
    switchSettingsTab(state.settingsTab);
    setConfigEditing(false);
    $('#configNotice').textContent = '';
    loadStatus();
    loadConfig();
    loadLayoutEditor();
  }

  async function loadStatus() {
    try {
      const s = await api('/api/status');
      state.status = s;
      renderStatus();
      updateHeaderFromStatus(s);
      if (s.refresh_in_progress || (s.running && (s.running.iptv || s.running.logo))) pollRefresh();
    } catch (e) {
      $('#statGrid').innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    }
  }

  function updateHeaderFromStatus(s) {
    const dot = $('#statusDot');
    const text = $('#statusText');
    if (!s) return;
    $('#logoutBtn').hidden = !s.ui_password_set;
    if (s.snapshot_ready === false) {
      dot.className = 'dot warn';
      text.textContent = '尚未生成频道数据';
    } else {
      const failed = s.render && s.render.ok === false;
      dot.className = failed ? 'dot warn' : 'dot ok';
      text.textContent = (failed ? '最近校验失败 · ' : '') + `更新于 ${s.updated || '—'}`;
    }
  }

  function renderStatus() {
    const s = state.status;
    if (!s) return;
    const render = s.render || {};
    const renderText = !render.time ? '尚未运行' : (render.ok ? '通过' : '失败');
    const renderTile = renderText === '失败' && render.errors && render.errors.length
      ? `${renderText}：${render.errors[0]}`
      : renderText;
    const running = s.running || {};
    const tasksText = s.refresh_in_progress || running.iptv || running.logo ? '运行中' : '空闲';
    const tiles = [
      ['频道数', s.channel_count ?? '—', false],
      ['节目数', s.program_count ?? '—', false],
      ['最近更新', s.updated || '尚未生成', true],
      ['最近校验', renderTile, true],
      ['任务状态', tasksText, true],
      ['磁盘剩余', s.disk_free_gb != null ? `${s.disk_free_gb} GB` : '—', false],
      ['播放器地址', s.player_url || '未配置', true],
      ['服务端口', s.web_port || '—', false],
    ];
    $('#statGrid').innerHTML = tiles.map(([label, value, small]) =>
      `<div class="stat-tile"><div class="label">${esc(label)}</div><div class="value${small ? ' small-value' : ''}">${esc(value)}</div></div>`
    ).join('');
    const busy = !!(s.refresh_in_progress || running.iptv || running.logo);
    $('#refreshBtn').disabled = busy;
    const sch = s.schedule || {};
    $('#refreshHint').textContent = busy
      ? '后台任务运行中…完成后会自动刷新状态。'
      : `定时任务：频道 ${sch.iptv || '01:00 / 13:00'}，Logo ${sch.logo || '01:01 / 13:01'}（${s.schedule_enabled === false ? '调度已关闭' : '已启用'}）；可在「参数设置」修改自动更新时间。`;
    updateAboutFromStatus(s);
  }

  function updateAboutFromStatus(s) {
    if (!s) return;
    $('#aboutVersion').textContent = `版本 ${s.version || '—'}`;
    $('#aboutBase').textContent = `服务地址：${s.base_url || '—'}`;
    $('#aboutPlayer').textContent = `播放器地址：${s.player_url || '未配置'}`;
  }

  async function loadAbout() {
    try {
      const s = await api('/api/status');
      state.status = s;
      updateAboutFromStatus(s);
      updateHeaderFromStatus(s);
    } catch (e) { /* 顶栏状态或登录跳转已处理 */ }
  }

  function pollRefresh() {
    if (state.refreshPoll) {
      clearTimeout(state.refreshPoll);
      state.refreshPoll = null;
    }
    const tick = async () => {
      try {
        const s = await api('/api/status');
        state.status = s;
        renderStatus();
        updateHeaderFromStatus(s);
        const busy = s.refresh_in_progress || (s.running && (s.running.iptv || s.running.logo));
        if (busy) {
          state.refreshPoll = setTimeout(tick, 2500);
          return;
        }
        $('#refreshHint').textContent = '刷新完成。';
        state.watch = { scheme: null, data: null };
        state.channelMap = new Map();
        state.subData = null;
        loadConfig();
        loadLayoutEditor();
      } catch (e) {
        state.refreshPoll = setTimeout(tick, 4000);
      }
    };
    state.refreshPoll = setTimeout(tick, 1500);
  }

  async function startRefresh() {
    try {
      await api('/api/refresh', { method: 'POST', token: true, body: {} });
      $('#refreshHint').textContent = '已开始刷新…';
      pollRefresh();
      toast('已开始刷新');
    } catch (e) {
      toast(e.message);
    }
  }

  async function loadLogs() {
    const box = $('#logsBox');
    box.innerHTML = '<div class="empty">读取日志中…</div>';
    try {
      const data = await api('/api/logs?lines=200', { token: true });
      const logs = data.logs || {};
      const html = Object.entries(logs).map(([name, text]) =>
        `<div class="log-block"><h3>${esc(name)}</h3><pre>${esc(text || '（暂无日志）')}</pre></div>`
      ).join('');
      box.innerHTML = html || '<div class="empty">暂无日志</div>';
    } catch (e) {
      box.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    }
  }

  function renderConfigSummary(data) {
    const fields = data.fields || [];
    const values = data.values || {};
    const secretSet = data.secret_set || {};
    const byGroup = new Map();
    fields.forEach((field) => {
      if (!byGroup.has(field.group)) byGroup.set(field.group, []);
      byGroup.get(field.group).push(field);
    });
    const html = Array.from(byGroup.entries()).map(([group, items]) => {
      const rows = items.map((field) => {
        const key = field.key;
        let text;
        if (field.secret) {
          text = secretSet[key] ? '已设置' : '未设置';
        } else if (field.type === 'bool') {
          const current = String(values[key] ?? '1');
          text = ['0', 'false', 'no', 'off', ''].includes(current.toLowerCase()) ? '停用' : '启用';
        } else {
          const raw = values[key];
          text = (raw === undefined || raw === null || raw === '') ? '—' : String(raw);
        }
        return `<div class="summary-item"><dt>${esc(field.label || key)}</dt><dd>${esc(text)}</dd></div>`;
      }).join('');
      return `<div class="summary-group"><h3>${esc(group)}</h3><dl class="summary-grid">${rows}</dl></div>`;
    }).join('');
    $('#configSummary').innerHTML = html || '<div class="empty">没有可编辑的参数</div>';
  }

  function renderConfigForm(data) {
    const fields = data.fields || [];
    const values = data.values || {};
    const secretSet = data.secret_set || {};
    const groups = [];
    const byGroup = new Map();
    fields.forEach((field) => {
      if (!byGroup.has(field.group)) {
        byGroup.set(field.group, []);
        groups.push(field.group);
      }
      byGroup.get(field.group).push(field);
    });
    $('#configMessage').textContent = '';
    renderConfigSummary(data);
    $('#configBox').innerHTML = groups.map((group) => {
      const items = byGroup.get(group).map((field) => {
        const key = field.key;
        const id = `cfg-${key}`;
        const secret = !!field.secret;
        let control = '';
        if (field.type === 'bool') {
          const current = String(values[key] ?? '1');
          const on = !['0', 'false', 'no', 'off', ''].includes(current.toLowerCase());
          control = `<select id="${id}" data-key="${esc(key)}"><option value="1"${on ? ' selected' : ''}>启用</option><option value="0"${!on ? ' selected' : ''}>停用</option></select>`;
        } else if (secret) {
          const isSet = !!secretSet[key];
          control = `<input id="${id}" type="password" data-key="${esc(key)}" data-secret="1" value="" autocomplete="new-password" placeholder="${isSet ? '已设置，留空保持不变' : '未设置'}">`;
        } else {
          const value = values[key] ?? '';
          const inputMode = field.type === 'port' ? ' inputmode="numeric"' : '';
          const required = ['LAN_SERVER', 'BOFANG_SERVER'].includes(key) ? ' required' : '';
          control = `<input id="${id}" type="text" data-key="${esc(key)}" value="${esc(value)}" placeholder="${esc(field.hint || key)}"${inputMode}${required}>`;
        }
        const meta = secret
          ? `<span class="badge ${secretSet[key] ? 'accent' : ''} field-meta">${secretSet[key] ? '已设置' : '未设置'}</span>`
          : '';
        return `<div class="field"><label for="${id}">${esc(field.label || key)}${meta}</label>${control}${field.hint ? `<span class="field-hint">${esc(field.hint)}</span>` : ''}</div>`;
      }).join('');
      return `<fieldset class="config-group"><legend>${esc(group)}</legend><div class="field-grid">${items}</div></fieldset>`;
    }).join('') || '<div class="empty">没有可编辑的参数</div>';
  }

  async function loadConfig() {
    try {
      const data = await api('/api/config');
      renderConfigForm(data);
    } catch (e) {
      $('#configBox').innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    }
  }

  async function saveConfig(event) {
    if (event) event.preventDefault();
    const values = {};
    $$('#configForm [data-key]').forEach((el) => {
      const key = el.dataset.key;
      const value = String(el.value ?? '').trim();
      if (el.dataset.secret === '1') {
        if (value !== '') values[key] = value;  // 敏感项留空 = 保持原值
      } else {
        values[key] = value;
      }
    });
    const submittedAdmin = values.ADMIN_TOKEN || '';
    const msg = $('#configMessage');
    const btn = $('#saveConfigBtn');
    btn.disabled = true;
    msg.textContent = '保存中…';
    msg.style.color = '';
    try {
      const opts = { method: 'POST', body: { config: values } };
      if (state.token) opts.token = true;
      const res = await api('/api/config', opts);
      if (res.ui_token) {
        uiToken = res.ui_token;
        try { localStorage.setItem(UI_TOKEN_KEY, res.ui_token); } catch (e) { /* ignore */ }
      }
      if (submittedAdmin) {
        state.token = submittedAdmin;
        writeSS('heiptv.token', state.token);
        $('#tokenInput').value = state.token;
      }
      state.watch = { scheme: null, data: null };
      state.channelMap = new Map();
      state.subData = null;
      renderConfigForm(res);
      setConfigEditing(false);
      $('#configNotice').textContent = '已保存并立即生效；如修改了端口，仍请按提示重启服务。';
      toast('设置已保存并生效');
      loadStatus();
    } catch (e) {
      let message = e.message;
      if (e.status === 403 && !state.token && !message.includes('首次保存')) {
        message = '需要管理令牌：若已设置，请先在“状态与日志”里填写管理令牌；首次设置请在下方“管理令牌”填写后保存。';
      }
      msg.textContent = message;
      msg.style.color = 'var(--danger)';
    } finally {
      btn.disabled = false;
    }
  }

  // ---------------------------------------------------------------- 抓包 txt 提取参数

  function resetAuthExtract(message = '') {
    authExtractParams = null;
    $('#authExtractResult').hidden = true;
    $('#authExtractList').innerHTML = '';
    $('#authWriteMessage').textContent = '';
    $('#authExtractMessage').textContent = message;
    const input = $('#authTxtFile');
    if (input) input.value = '';
  }

  function renderAuthExtract(data) {
    authExtractParams = data.params || {};
    const items = data.items || [];
    const rows = items.map((item) =>
      `<div class="summary-item"><dt>${esc(item.label || item.key)}</dt><dd class="auth-param-value">${esc(item.value)}</dd></div>`
    ).join('');
    $('#authExtractList').innerHTML = `<div class="summary-group"><h3>提取到的参数（${items.length} 项）</h3><dl class="summary-grid">${rows}</dl></div>`;
    $('#authWriteMessage').textContent = '';
    $('#authExtractResult').hidden = false;
  }

  async function parseAuthTxt() {
    const input = $('#authTxtFile');
    const file = input && input.files && input.files[0];
    const msg = $('#authExtractMessage');
    if (!file) {
      msg.textContent = '请先选择抓包 txt 文件';
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      msg.textContent = '文件过大（最大 4 MB）';
      return;
    }
    const btn = $('#authParseBtn');
    btn.disabled = true;
    msg.textContent = '正在解析…';
    try {
      const text = await file.text();
      const opts = { method: 'POST', body: { content: text } };
      if (state.token) opts.token = true;
      const data = await api('/api/auth-extract', opts);
      renderAuthExtract(data);
      msg.textContent = `已解析出 ${data.count || (data.items || []).length} 项参数，请确认后选择写入 .env 或放弃。`;
      toast('解析完成');
    } catch (e) {
      authExtractParams = null;
      $('#authExtractResult').hidden = true;
      msg.textContent = e.message || '解析失败';
    } finally {
      btn.disabled = false;
    }
  }

  async function writeAuthExtract() {
    if (!authExtractParams) {
      $('#authExtractMessage').textContent = '请先解析 txt 文件';
      return;
    }
    const btn = $('#authWriteBtn');
    const msg = $('#authWriteMessage');
    const count = Object.keys(authExtractParams).length;
    btn.disabled = true;
    msg.textContent = '写入中…';
    msg.style.color = '';
    try {
      const opts = { method: 'POST', body: { config: authExtractParams } };
      if (state.token) opts.token = true;
      const res = await api('/api/config', opts);
      state.watch = { scheme: null, data: null };
      state.channelMap = new Map();
      state.subData = null;
      renderConfigForm(res);
      setConfigEditing(false);
      $('#configNotice').textContent = `已从 txt 写入 ${count} 项参数并立即生效。`;
      resetAuthExtract('已写入 .env。');
      toast('鉴权参数已写入 .env');
      loadStatus();
    } catch (e) {
      let message = e.message || '写入失败';
      if (e.status === 403 && !state.token && !message.includes('首次保存')) {
        message = '需要管理令牌：请先在“状态与日志”里填写管理令牌后再写入。';
      }
      msg.textContent = message;
      msg.style.color = 'var(--danger)';
    } finally {
      btn.disabled = false;
    }
  }

  // ---------------------------------------------------------------- 自定义分组编辑器

  function normalizeLayout(draft) {
    const out = JSON.parse(JSON.stringify(draft || {}));
    out.version = 1;
    out.seeded_from = out.seeded_from || 'default';
    out.groups = Array.isArray(out.groups) ? out.groups : [];
    out.groups.forEach((g) => {
      g.id = String(g.id || '');
      g.title = String(g.title || '');
      g.rules = Array.isArray(g.rules) ? g.rules : [];
      g.order = Array.isArray(g.order) ? g.order.map(String) : [];
      g.multi = !!g.multi;
    });
    out.placements = (out.placements && typeof out.placements === 'object') ? out.placements : {};
    out.hide = Array.isArray(out.hide) ? out.hide : [];
    out.order = Array.isArray(out.order) ? out.order : [];
    out.renumber = !!out.renumber;
    return out;
  }

  function setLayoutMessage(text, isError = false) {
    const el = $('#layoutMessage');
    el.textContent = text || '';
    el.style.color = isError ? 'var(--danger)' : 'var(--accent)';
  }

  async function loadLayoutEditor() {
    setLayoutMessage('加载自定义分组中…');
    try {
      const lr = await api('/api/layout');
      state.layoutSeed = normalizeLayout(lr.seed || { groups: [] });
      state.layout = normalizeLayout(lr.layout || lr.seed || { groups: [] });
      state.layoutPreview = { groups: lr.groups || [], stats: lr.stats || {} };
      state.layoutStatusText = lr.layout_error
        ? lr.layout_error
        : (lr.has_file ? '已加载 layout.json' : '未找到 layout.json，已载入默认种子');
      if (state.selectedGroup && !state.layout.groups.some((g) => g.id === state.selectedGroup)) {
        state.selectedGroup = null;
      }
    } catch (e) {
      state.layout = normalizeLayout({ groups: [] });
      state.layoutSeed = normalizeLayout({ groups: [] });
      state.layoutPreview = { groups: [], stats: {} };
      state.layoutStatusText = '';
      setLayoutMessage(`加载布局失败：${e.message}`, true);
    }
    try {
      const ch = await api('/api/channels?scheme=default');
      const flat = [];
      (ch.groups || []).forEach((g) => (g.channels || []).forEach((c) => flat.push(c)));
      state.channelsDefault = flat;
      state.channelsMap = new Map(flat.map((c) => [c.id, c]));
    } catch (e) {
      state.channelsDefault = [];
      state.channelsMap = new Map();
    }
    renderLayoutEditor();
    if (!state.channelsDefault.length) {
      setLayoutMessage('频道数据尚未生成，请先点“立即刷新”；布局仍可查看。', true);
    } else if (state.layoutStatusText) {
      setLayoutMessage(state.layoutStatusText, !!state.layoutStatusText.includes('无效'));
    }
  }

  function previewGroupMap() {
    const map = new Map();
    (state.layoutPreview.groups || []).forEach((g) => map.set(g.id, g));
    return map;
  }

  function renderLayoutPreview() {
    const stats = state.layoutPreview.stats || {};
    const parts = [];
    if (stats.total != null) parts.push(`全部 ${stats.total} 台`);
    if (stats.entries != null) parts.push(`输出 ${stats.entries} 条`);
    if (stats.groups != null) parts.push(`${stats.groups} 个非空分组`);
    if (stats.hidden) parts.push(`隐藏 ${stats.hidden} 台`);
    if (stats.multi) parts.push(`多组重复 ${stats.multi} 条`);
    $('#layoutPreviewStats').textContent = parts.length ? parts.join(' · ') : '—';
    const pills = (state.layoutPreview.groups || []).map((g) =>
      `<span class="preview-pill">${esc(g.title)} <b>${g.count}</b></span>`
    ).join('');
    $('#layoutPreviewGroups').innerHTML = pills || '<span class="hint">暂无频道</span>';
  }

  function renderLayoutGroups() {
    const groups = state.layout.groups || [];
    const counts = previewGroupMap();
    $('#layoutStatus').textContent = state.layoutStatusText || '';
    if (!groups.length) {
      $('#layoutGroupList').innerHTML = '<div class="empty">还没有分组，点击“新建分组”开始。</div>';
      return;
    }
    $('#layoutGroupList').innerHTML = groups.map((g, idx) => {
      const count = counts.get(g.id)?.count ?? 0;
      return `<div class="lg-row${state.selectedGroup === g.id ? ' on' : ''}" data-gid="${esc(g.id)}">
        <button type="button" class="lg-title" data-lg-select="${esc(g.id)}" title="点击查看并调整组内频道顺序">${esc(g.title)}<span>${count} 台</span></button>
        <div class="lg-actions">
          <label class="mini-check" title="规则命中多个分组时，是否允许该分组也收录（自动规则只进第一个命中的分组）"><input type="checkbox" data-lg-multi="${esc(g.id)}" ${g.multi ? 'checked' : ''}>多组</label>
          <button type="button" class="btn small ghost" data-lg-rename="${esc(g.id)}">改名</button>
          <button type="button" class="btn small icon" data-lg-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="上移分组">↑</button>
          <button type="button" class="btn small icon" data-lg-down="${idx}" ${idx === groups.length - 1 ? 'disabled' : ''} title="下移分组">↓</button>
          <button type="button" class="btn small ghost" data-lg-del="${esc(g.id)}" title="删除分组">删除</button>
        </div>
      </div>`;
    }).join('');
  }

  function channelTagsFor(channel) {
    const placements = state.layout.placements || {};
    const id = channel.id;
    const hasExplicit = Object.prototype.hasOwnProperty.call(placements, id);
    const tags = [];
    if (hasExplicit && Array.isArray(placements[id]) && placements[id].length === 0) {
      tags.push('<span class="badge danger">已隐藏</span>');
      return tags;
    }
    const titleOf = (gid) => gid === ':other' ? '其他' :
      ((state.layout.groups || []).find((g) => g.id === gid) || {}).title || gid;
    if (hasExplicit) {
      placements[id].forEach((gid) => tags.push(`<span class="badge warn">手动：${esc(titleOf(gid))}</span>`));
    } else {
      const inGroups = (state.layoutPreview.groups || []).filter((g) => (g.channel_ids || []).includes(id));
      if (inGroups.length) inGroups.forEach((g) => tags.push(`<span class="badge accent">自动：${esc(g.title)}</span>`));
      else tags.push('<span class="badge">自动</span>');
    }
    return tags;
  }

  function renderLayoutChannels() {
    const groups = state.layout.groups || [];
    const selectedGroup = groups.find((g) => g.id === state.selectedGroup);
    const showAllBtn = $('#showAllChannelsBtn');
    const list = $('#layoutChannelList');
    if (selectedGroup) {
      $('#groupPanelTitle').textContent = `分组「${selectedGroup.title}」频道顺序`;
      $('#groupPanelHint').textContent = '拖动或使用 ↑ ↓ 调整组内顺序';
      showAllBtn.hidden = false;
      $('#layoutSearch').hidden = true;
      const pg = previewGroupMap().get(selectedGroup.id);
      const ids = pg ? (pg.channel_ids || []) : [];
      const channels = ids.map((id) => state.channelsMap.get(id)).filter(Boolean);
      if (!channels.length) {
        list.innerHTML = '<div class="empty">该分组暂无频道。请回到“全部频道”，点击频道的「分组」把它加入此组。</div>';
        return;
      }
      list.innerHTML = channels.map((ch, idx) => `<div class="lch-row" draggable="true" data-order-idx="${idx}" data-order-id="${esc(ch.id)}">
        <span class="drag-handle" title="拖动排序" aria-hidden="true">⋮⋮</span>
        <div class="lch-info"><span class="lch-num">${esc(pad3(ch.num))}</span><span class="lch-name">${esc(ch.name)}</span></div>
        <div class="lch-actions">
          <button type="button" class="btn small icon" data-order-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="上移">↑</button>
          <button type="button" class="btn small icon" data-order-down="${idx}" ${idx === channels.length - 1 ? 'disabled' : ''} title="下移">↓</button>
        </div>
      </div>`).join('');
      return;
    }
    $('#groupPanelTitle').textContent = '全部频道';
    $('#groupPanelHint').textContent = '点击「分组」调整归组；手动指定优先于规则';
    showAllBtn.hidden = true;
    $('#layoutSearch').hidden = false;
    const q = (state.layoutSearch || '').trim().toLowerCase();
    const channels = state.channelsDefault.filter((ch) => {
      if (!q) return true;
      return `${ch.name} ${ch.num} ${ch.default_group} ${ch.id}`.toLowerCase().includes(q);
    });
    if (!channels.length) {
      list.innerHTML = `<div class="empty">${state.channelsDefault.length ? '没有匹配的频道' : '频道数据尚未生成'}</div>`;
      return;
    }
    list.innerHTML = channels.map((ch) => {
      const placements = state.layout.placements || {};
      const hasExplicit = Object.prototype.hasOwnProperty.call(placements, ch.id);
      return `<div class="lch-row">
        <div class="lch-info">
          <span class="lch-num">${esc(pad3(ch.num))}</span>
          <span class="lch-name">${esc(ch.name)}</span>
          <span class="lch-tags">${channelTagsFor(ch).join('')}</span>
        </div>
        <div class="lch-actions">
          ${hasExplicit ? `<button type="button" class="btn small ghost" data-auto="${esc(ch.id)}" title="恢复按规则自动归组">恢复自动</button>` : ''}
          <button type="button" class="btn small" data-assign="${esc(ch.id)}">分组</button>
        </div>
      </div>`;
    }).join('');
  }

  function renderLayoutEditor() {
    renderLayoutGroups();
    renderLayoutChannels();
    renderLayoutPreview();
  }

  async function refreshPreview(showOk = false) {
    try {
      const res = await api('/api/layout?preview=1', { method: 'POST', body: { layout: state.layout }, token: true });
      state.layoutPreview = { groups: res.groups || [], stats: res.stats || {} };
      renderLayoutEditor();
      if (showOk) {
        const st = res.stats || {};
        setLayoutMessage(`校验通过：输出 ${st.entries ?? 0} 条 · ${st.groups ?? 0} 个分组${st.hidden ? ` · 隐藏 ${st.hidden} 台` : ''}`);
      }
      return true;
    } catch (e) {
      setLayoutMessage(e.message, true);
      return false;
    }
  }

  function afterLayoutMutation() {
    renderLayoutEditor();
    refreshPreview();
  }

  function openAssignModal(channelId) {
    const ch = state.channelsMap.get(channelId);
    if (!ch) return;
    state.assignChannel = channelId;
    const placements = state.layout.placements || {};
    const hasExplicit = Object.prototype.hasOwnProperty.call(placements, channelId);
    const explicit = hasExplicit ? placements[channelId] : null;
    const effective = (state.layoutPreview.groups || [])
      .filter((g) => (g.channel_ids || []).includes(channelId)).map((g) => g.id);
    const checkedSet = new Set(hasExplicit ? (explicit || []) : effective);
    const options = (state.layout.groups || []).map((g) => ({ id: g.id, title: g.title, auto: !hasExplicit && effective.includes(g.id) }));
    options.push({ id: ':other', title: '其他（未归组）', auto: !hasExplicit && effective.includes(':other') });
    $('#assignChannelMeta').textContent = `${pad3(ch.num)} ${ch.name} · 默认分组：${ch.default_group || '—'}${hasExplicit ? (explicit.length ? ' · 已手动指定' : ' · 已隐藏') : ' · 当前为自动归组'}`;
    $('#assignGroups').innerHTML = options.map((g) => `<label class="assign-row">
      <input type="checkbox" value="${esc(g.id)}" ${checkedSet.has(g.id) ? 'checked' : ''}>
      <span>${esc(g.title)}</span>
      ${g.auto ? '<span class="auto-tag">当前自动归组</span>' : ''}
    </label>`).join('') || '<div class="empty">还没有分组，请先新建分组。</div>';
    $('#assignHint').textContent = '勾选一个或多个分组后点“应用分组”；只想按规则自动归组请点“恢复自动”，不输出该频道请点“隐藏频道”。';
    $('#assignModal').hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeAssignModal() {
    state.assignChannel = null;
    closeModal('assignModal');
  }

  function applyAssign() {
    const id = state.assignChannel;
    if (!id) return;
    const checked = $$('#assignGroups input[type=checkbox]:checked').map((x) => x.value);
    if (!checked.length) {
      $('#assignHint').textContent = '至少要勾选一个分组；如需隐藏频道，请点“隐藏频道”。';
      return;
    }
    if (checked.includes(':other') && checked.length > 1) {
      $('#assignHint').textContent = '“其他”不能和其他分组同时勾选。';
      return;
    }
    state.layout.placements[id] = checked;
    closeAssignModal();
    afterLayoutMutation();
  }

  function setChannelAuto(id) {
    delete state.layout.placements[id];
    afterLayoutMutation();
  }

  function hideChannel() {
    const id = state.assignChannel;
    if (!id) return;
    state.layout.placements[id] = [];
    closeAssignModal();
    afterLayoutMutation();
  }

  function moveArray(arr, from, to) {
    if (to < 0 || to >= arr.length || from === to) return arr;
    const copy = arr.slice();
    const [item] = copy.splice(from, 1);
    copy.splice(to, 0, item);
    return copy;
  }

  function moveGroup(idx, delta) {
    const groups = state.layout.groups || [];
    const next = idx + delta;
    if (next < 0 || next >= groups.length) return;
    state.layout.groups = moveArray(groups, idx, next);
    afterLayoutMutation();
  }

  function renameGroup(gid) {
    const group = (state.layout.groups || []).find((g) => g.id === gid);
    if (!group) return;
    const title = window.prompt('新的分组名称（最多 24 个字符）', group.title);
    if (title === null) return;
    const trimmed = title.trim();
    if (!trimmed) { toast('分组名称不能为空'); return; }
    if (trimmed.length > 24) { toast('分组名称不能超过 24 个字符'); return; }
    group.title = trimmed;
    afterLayoutMutation();
  }

  function addGroup() {
    const title = window.prompt('新分组名称（最多 24 个字符）', '');
    if (title === null) return;
    const trimmed = title.trim();
    if (!trimmed) { toast('分组名称不能为空'); return; }
    if (trimmed.length > 24) { toast('分组名称不能超过 24 个字符'); return; }
    const used = new Set((state.layout.groups || []).map((g) => g.id));
    let n = (state.layout.groups || []).length + 1;
    while (used.has(`g${n}`)) n += 1;
    const gid = `g${n}`;
    state.layout.groups.push({ id: gid, title: trimmed, rules: [], multi: false, order: [] });
    state.selectedGroup = gid;
    afterLayoutMutation();
  }

  function deleteGroup(gid) {
    const group = (state.layout.groups || []).find((g) => g.id === gid);
    if (!group) return;
    if (!window.confirm(`确定删除分组「${group.title}」？只手动归入该组的频道会回到自动规则。`)) return;
    state.layout.groups = state.layout.groups.filter((g) => g.id !== gid);
    const placements = state.layout.placements || {};
    Object.keys(placements).forEach((cid) => {
      const gids = placements[cid];
      if (!Array.isArray(gids) || !gids.includes(gid)) return;
      const rest = gids.filter((x) => x !== gid);
      if (!rest.length) delete placements[cid];
      else placements[cid] = rest;
    });
    if (state.selectedGroup === gid) state.selectedGroup = null;
    afterLayoutMutation();
  }

  function toggleGroupOrder(gid) {
    state.selectedGroup = state.selectedGroup === gid ? null : gid;
    renderLayoutEditor();
  }

  function groupDisplayedIds(gid) {
    const pg = previewGroupMap().get(gid);
    return pg ? (pg.channel_ids || []).slice() : [];
  }

  function moveGroupChannel(gid, idx, delta) {
    const group = (state.layout.groups || []).find((g) => g.id === gid);
    if (!group) return;
    const ids = groupDisplayedIds(gid);
    const next = idx + delta;
    if (next < 0 || next >= ids.length) return;
    group.order = moveArray(ids, idx, next);
    afterLayoutMutation();
  }

  function dropGroupChannel(gid, fromIdx, toIdx) {
    const group = (state.layout.groups || []).find((g) => g.id === gid);
    if (!group) return;
    const ids = groupDisplayedIds(gid);
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= ids.length || toIdx >= ids.length) return;
    group.order = moveArray(ids, fromIdx, toIdx);
    afterLayoutMutation();
  }

  async function saveLayout() {
    if (!state.layout) return;
    const btn = $('#saveLayoutBtn');
    btn.disabled = true;
    setLayoutMessage('正在保存并应用…');
    try {
      const res = await api('/api/layout', { method: 'POST', body: { layout: state.layout }, token: true });
      state.layout = normalizeLayout(res.layout || state.layout);
      if (res.groups) state.layoutPreview = { groups: res.groups, stats: res.stats || {} };
      state.layoutStatusText = '已保存并应用';
      state.watch = { scheme: null, data: null };
      state.channelMap = new Map();
      state.subData = null;
      renderLayoutEditor();
      setLayoutMessage('已保存并应用自定义清单；已订阅的播放器请手动刷新订阅。');
      toast('自定义分组已保存并应用');
    } catch (e) {
      setLayoutMessage(e.message, true);
    } finally {
      btn.disabled = false;
    }
  }

  function resetLayoutSeed() {
    if (!state.layoutSeed) return;
    if (!window.confirm('恢复为按当前“默认分组”生成的种子布局？当前未保存的修改会丢失（点击保存前不会写入文件）。')) return;
    state.layout = normalizeLayout(state.layoutSeed);
    state.selectedGroup = null;
    afterLayoutMutation();
    setLayoutMessage('已载入默认种子（尚未保存）');
  }

  // ---------------------------------------------------------------- 事件绑定与初始化

  function bindEvents() {
    window.addEventListener('hashchange', route);

    // 弹窗通用
    document.addEventListener('click', (e) => {
      const closeBtn = e.target.closest('[data-close]');
      if (closeBtn) closeModal(closeBtn.dataset.close);
    });
    $$('.modal').forEach((modal) => {
      modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(modal.id); });
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const open = $$('.modal').find((m) => !m.hidden);
      if (open) closeModal(open.id);
    });

    // 顶栏
    $('.brand').addEventListener('click', () => { location.hash = '#watch'; });
    $('#logoutBtn').addEventListener('click', async () => {
      try { await api('/api/logout', { method: 'POST', body: {} }); } catch (e) { /* ignore */ }
      try { localStorage.removeItem(UI_TOKEN_KEY); } catch (e) { /* ignore */ }
      uiToken = '';
      location.href = '/login';
    });

    // 观看页
    $('#schemeTabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-scheme]');
      if (!btn || btn.dataset.scheme === state.scheme) return;
      state.scheme = btn.dataset.scheme;
      writeLS('heiptv.scheme', state.scheme);
      loadWatch();
    });
    $('#watchFilters').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-filter]');
      if (!btn) return;
      state.filter = btn.dataset.filter;
      renderWatch();
    });
    // Logo 页
    $('#logoSearch').addEventListener('input', (e) => { state.logoQuery = e.target.value; renderLogos(); });
    $('#logoGroupChips').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-logo-group]');
      if (!btn) return;
      state.logoGroup = btn.dataset.logoGroup;
      renderLogos();
    });
    $('#logoGrid').addEventListener('click', (e) => {
      if (e.target.closest('[data-retry-logos]')) loadLogos();
    });

    $('#searchInput').addEventListener('input', (e) => {
      state.query = e.target.value;
      renderWatch();
    });
    $('#channelList').addEventListener('click', (e) => {
      const retry = e.target.closest('[data-retry-watch]');
      if (retry) { loadWatch(true); return; }
      const fav = e.target.closest('[data-fav]');
      if (fav) { toggleFavorite(fav.dataset.fav); return; }
      const play = e.target.closest('[data-play]');
      if (play) { playChannel(play.dataset.play); return; }
      const fold = e.target.closest('[data-fold]');
      if (fold) {
        const gid = fold.dataset.fold;
        if (state.folded.has(gid)) state.folded.delete(gid);
        else state.folded.add(gid);
        renderWatch();
        return;
      }
      const sel = e.target.closest('[data-select]');
      if (sel) selectChannel(sel.dataset.select);
    });
    $('#guidePlayBtn').addEventListener('click', () => { if (state.selected) playChannel(state.selected); });
    $('#guideList').addEventListener('click', async (e) => {
      const copyBtn = e.target.closest('[data-catchup-copy]');
      if (copyBtn) {
        copyBtn.disabled = true;
        try {
          const data = await api(`/api/catchup?id=${encodeURIComponent(copyBtn.dataset.catchupId)}&start=${encodeURIComponent(copyBtn.dataset.catchupStart)}&end=${encodeURIComponent(copyBtn.dataset.catchupEnd)}`);
          const url = data.url || '';
          const ok = await copyText(url);
          if (ok) toast('已复制回看地址');
          else if (url) window.prompt('回看地址（请手动复制）', url);
        } catch (err) {
          toast(err.message || '获取回看地址失败');
        } finally {
          copyBtn.disabled = false;
        }
        return;
      }
      const row = e.target.closest('[data-catchup-play]');
      if (row) {
        playCatchup(row.dataset.catchupId, Number(row.dataset.catchupStart), Number(row.dataset.catchupEnd), {
          title: row.dataset.catchupTitle || '',
          time: row.dataset.catchupTime || '',
        });
      }
    });
    $('#guideList').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const row = e.target.closest('[data-catchup-play]');
      if (!row || e.target.closest('button')) return;
      e.preventDefault();
      playCatchup(row.dataset.catchupId, Number(row.dataset.catchupStart), Number(row.dataset.catchupEnd), {
        title: row.dataset.catchupTitle || '',
        time: row.dataset.catchupTime || '',
      });
    });
    $('#playerVideo').addEventListener('playing', () => {
      if (!$('#playerVideoWrap').hidden) $('#playerStatus').textContent = '回看播放中';
    });
    $('#playerVideo').addEventListener('pause', () => {
      if (!$('#playerVideoWrap').hidden && $('#playerVideo').currentTime > 0 && !$('#playerVideo').ended) {
        $('#playerStatus').textContent = '已暂停';
      }
    });
    $('#guidePrevDay').addEventListener('click', () => { state.guideDate = shiftDate(state.guideDate, -1); loadGuide(); });
    $('#guideNextDay').addEventListener('click', () => { state.guideDate = shiftDate(state.guideDate, 1); loadGuide(); });
    $('#guideDate').addEventListener('change', (e) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) return;
      state.guideDate = e.target.value;
      loadGuide();
    });

    // 订阅页
    $('#subViewTabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-view]');
      if (!btn) return;
      state.subView = btn.dataset.view;
      writeLS('heiptv.subView', state.subView);
      renderSubscriptions();
    });
    $('#subContent').addEventListener('click', async (e) => {
      const retry = e.target.closest('[data-retry-subs]');
      if (retry) { state.subData = null; loadSubscriptions(); return; }
      const copyUrl = e.target.closest('[data-copy-url]');
      if (copyUrl) {
        const ok = await copyText(copyUrl.dataset.copyUrl);
        toast(ok ? '已复制地址' : '复制失败，请手动选择输入框');
        return;
      }
      const copyRaw = e.target.closest('[data-copy-raw]');
      if (copyRaw) {
        const ok = await copyText(copyRaw.dataset.copyRaw);
        toast(ok ? '已复制' : '复制失败');
        return;
      }
      const preview = e.target.closest('[data-preview-name]');
      if (preview) openPreview(preview.dataset.previewName, preview.dataset.previewUrl);
      const input = e.target.closest('.sub-url input');
      if (input) input.select();
    });
    $('#previewCopyBtn').addEventListener('click', async () => {
      const ok = await copyText(state.previewCopyText);
      toast(ok ? '已复制内容' : '复制失败');
    });

    // 设置页
    $('#saveTokenBtn').addEventListener('click', () => {
      state.token = $('#tokenInput').value.trim();
      writeSS('heiptv.token', state.token);
      toast(state.token ? '令牌已保存（仅当前会话）' : '已清除令牌');
    });
    $('#clearTokenBtn').addEventListener('click', () => {
      state.token = '';
      writeSS('heiptv.token', '');
      $('#tokenInput').value = '';
      toast('已清除管理令牌');
    });
    $('#reloadStatusBtn').addEventListener('click', loadStatus);
    $('#reloadConfigBtn').addEventListener('click', loadConfig);
    $('#settingsTabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-settings-tab]');
      if (btn) switchSettingsTab(btn.dataset.settingsTab);
    });
    $('#editConfigBtn').addEventListener('click', () => setConfigEditing(true));
    $('#cancelConfigBtn').addEventListener('click', () => { setConfigEditing(false); loadConfig(); });
    $('#authParseBtn').addEventListener('click', parseAuthTxt);
    $('#authWriteBtn').addEventListener('click', writeAuthExtract);
    $('#authDiscardBtn').addEventListener('click', () => {
      resetAuthExtract('已放弃，未写入 .env。');
      toast('已放弃');
    });
    $('#authTxtFile').addEventListener('change', () => {
      const input = $('#authTxtFile');
      authExtractParams = null;
      $('#authExtractResult').hidden = true;
      $('#authExtractList').innerHTML = '';
      const file = input.files && input.files[0];
      $('#authExtractMessage').textContent = file ? `已选择：${file.name}（点击“解析”提取参数）` : '';
    });
    $('#configForm').addEventListener('submit', saveConfig);
    $('#refreshBtn').addEventListener('click', startRefresh);
    $('#loadLogsBtn').addEventListener('click', loadLogs);

    // 布局编辑器
    $('#addGroupBtn').addEventListener('click', addGroup);
    $('#saveLayoutBtn').addEventListener('click', saveLayout);
    $('#previewLayoutBtn').addEventListener('click', () => refreshPreview(true));
    $('#resetLayoutBtn').addEventListener('click', resetLayoutSeed);
    $('#showAllChannelsBtn').addEventListener('click', () => { state.selectedGroup = null; renderLayoutEditor(); });
    $('#layoutSearch').addEventListener('input', (e) => { state.layoutSearch = e.target.value; renderLayoutChannels(); });
    $('#layoutGroupList').addEventListener('click', (e) => {
      const sel = e.target.closest('[data-lg-select]');
      if (sel) { toggleGroupOrder(sel.dataset.lgSelect); return; }
      const up = e.target.closest('[data-lg-up]');
      if (up) { moveGroup(Number(up.dataset.lgUp), -1); return; }
      const down = e.target.closest('[data-lg-down]');
      if (down) { moveGroup(Number(down.dataset.lgDown), 1); return; }
      const ren = e.target.closest('[data-lg-rename]');
      if (ren) { renameGroup(ren.dataset.lgRename); return; }
      const del = e.target.closest('[data-lg-del]');
      if (del) deleteGroup(del.dataset.lgDel);
    });
    $('#layoutGroupList').addEventListener('change', (e) => {
      const cb = e.target.closest('input[data-lg-multi]');
      if (!cb) return;
      const group = (state.layout.groups || []).find((g) => g.id === cb.dataset.lgMulti);
      if (group) { group.multi = cb.checked; afterLayoutMutation(); }
    });
    $('#layoutChannelList').addEventListener('click', (e) => {
      const assign = e.target.closest('[data-assign]');
      if (assign) { openAssignModal(assign.dataset.assign); return; }
      const auto = e.target.closest('[data-auto]');
      if (auto) { setChannelAuto(auto.dataset.auto); return; }
      const up = e.target.closest('[data-order-up]');
      if (up && state.selectedGroup) { moveGroupChannel(state.selectedGroup, Number(up.dataset.orderUp), -1); return; }
      const down = e.target.closest('[data-order-down]');
      if (down && state.selectedGroup) { moveGroupChannel(state.selectedGroup, Number(down.dataset.orderDown), 1); return; }
    });
    // 组内拖动排序
    let dragFrom = -1;
    $('#layoutChannelList').addEventListener('dragstart', (e) => {
      const row = e.target.closest('[data-order-idx]');
      if (!row) return;
      dragFrom = Number(row.dataset.orderIdx);
      row.classList.add('dragging');
      if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(dragFrom)); }
    });
    $('#layoutChannelList').addEventListener('dragover', (e) => {
      const row = e.target.closest('[data-order-idx]');
      if (!row) return;
      e.preventDefault();
      $$('#layoutChannelList .lch-row').forEach((r) => r.classList.toggle('drop-target', r === row));
    });
    $('#layoutChannelList').addEventListener('drop', (e) => {
      const row = e.target.closest('[data-order-idx]');
      if (!row || !state.selectedGroup) return;
      e.preventDefault();
      const to = Number(row.dataset.orderIdx);
      if (dragFrom >= 0) dropGroupChannel(state.selectedGroup, dragFrom, to);
      dragFrom = -1;
    });
    $('#layoutChannelList').addEventListener('dragend', () => {
      dragFrom = -1;
      $$('#layoutChannelList .lch-row').forEach((r) => r.classList.remove('dragging', 'drop-target'));
    });

    // 分组分配弹窗
    $('#assignApplyBtn').addEventListener('click', applyAssign);
    $('#assignCancelBtn').addEventListener('click', closeAssignModal);
    $('#assignAutoBtn').addEventListener('click', () => {
      const id = state.assignChannel;
      closeAssignModal();
      if (id) setChannelAuto(id);
    });
    $('#assignHideBtn').addEventListener('click', hideChannel);
  }

  function init() {
    bindEvents();
    loadHeaderStatus();
    route();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
