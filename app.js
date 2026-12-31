'use strict';

/* =========================================================
   設定：訂單寫入 Google 試算表
   部署 google-apps-script/Code.gs 後，把「網頁應用程式網址」貼在這裡。
   留空 = 示範模式，訂單只存在這台瀏覽器。
   ========================================================= */

// 會員登入也用同一個網址（Apps Script 依 action 分辨）
const ORDER_API_URL = 'https://script.google.com/macros/s/AKfycbxTGhvRYtE21u79IUoljpcIFvCSotKu40DmX0e-W9wVP6CQqk69MMWXo3AuL2wFN1zilw/exec';

// LINE 會員登入（LINE Developers → RayWang →「龍來刮 會員登入」頻道）
// redirectUri 要和 LINE 後台的 Callback URL 一字不差，所以只有正式網站能登入
const LINE_LOGIN = {
  channelId: '2011980723',
  // 保留舊站回傳；新站使用品牌網址。
  redirectUri: location.origin + location.pathname === 'https://minihorsewang.github.io/longlaigua/'
    ? 'https://minihorsewang.github.io/longlaigua/' : 'https://goldmonkey.royalcard.tw/',
};

/* =========================================================
   資料區：目前都是範例內容，之後接後端時改成從 API 取得即可
   ※ 商品價格若有更動，Google 試算表的「商品」工作表也要一起改，
     因為訂單金額是由試算表那邊重新計算的。
   ========================================================= */

const ANNOUNCEMENTS = [
  '週年慶刮刮樂開跑！消費滿 500 元送刮刮卡一張',
  '全館滿 NT$1,000 免運費',
];

const EVENTS = [
  { id: 'e1', title: '週年慶刮刮樂', emoji: '🎉', c1: '#d9875a', c2: '#8a4a2b',
    desc: '活動期間消費滿 500 元送刮刮卡一張，頭獎 NT$10,000 現金！', start: '2026-10-01', end: '2026-10-31' },
  { id: 'e2', title: '會員日點數 2 倍送', emoji: '💎', c1: '#3f86c6', c2: '#174a7c',
    desc: '每月 8 號會員日，會員點數加倍。', start: '2026-10-01', end: '2026-12-31' },
  { id: 'e3', title: '雙 11 加碼刮', emoji: '🛒', c1: '#d9434b', c2: '#7f1d24',
    desc: '11/1–11/11 下單即贈加碼刮刮卡，最高再送 1,111 點。', start: '2026-11-01', end: '2026-11-11' },
  { id: 'e4', title: '中秋限定刮刮卡', emoji: '🥮', c1: '#c99a6b', c2: '#6b4a2e',
    desc: '中秋節限定款刮刮卡已圓滿落幕，感謝大家熱情參與！', start: '2026-09-15', end: '2026-10-06' },
];

// 左側「產品選單」的分類
const CATEGORIES = [
  { id: 'cards', name: '刮刮卡', en: 'Scratch Cards', emoji: '🎫',
    desc: '從單張到 10 張組，金卡、鑽石卡、節慶限定款，刮開就有機會中大獎。' },
  { id: 'gifts', name: '禮盒組合', en: 'Gift Sets', emoji: '🎁',
    desc: '精美包裝的刮刮卡禮盒，送禮自用兩相宜，企業團購也適合。' },
  { id: 'goods', name: '周邊小物', en: 'Accessories', emoji: '🪙',
    desc: '開運刮板、收藏卡冊、鑰匙圈，讓刮刮樂更有儀式感。' },
];

// 商品以 Google 試算表「商品」工作表為準（網站開啟時讀取）；這份只在讀不到試算表、也沒有快取時顯示
const DEFAULT_PRODUCTS = [
  { id: 'p1', category: 'cards', name: '幸運刮刮卡（單張）', emoji: '🎫', price: 50, tag: '熱銷', hot: true },
  { id: 'p2', category: 'cards', name: '刮刮卡 10 張組', emoji: '🎟️', price: 450, tag: '9 折', hot: true },
  { id: 'p3', category: 'cards', name: '黃金刮刮卡', emoji: '🥇', price: 200, hot: true },
  { id: 'p4', category: 'cards', name: '鑽石刮刮卡', emoji: '💎', price: 500, tag: '新品', hot: true },
  { id: 'p5', category: 'cards', name: '節慶限定卡', emoji: '🏮', price: 100 },
  { id: 'p6', category: 'gifts', name: '週年慶禮盒', emoji: '🎁', price: 990, tag: '限量', hot: true },
  { id: 'p7', category: 'gifts', name: '新春開運禮盒', emoji: '🧧', price: 1280, hot: true },
  { id: 'p8', category: 'gifts', name: '好友分享組', emoji: '🤝', price: 680 },
  { id: 'p9', category: 'gifts', name: '企業贈禮組', emoji: '🏢', price: 2400 },
  { id: 'p10', category: 'goods', name: '開運刮板', emoji: '🪙', price: 30, hot: true },
  { id: 'p11', category: 'goods', name: '收藏卡冊', emoji: '📒', price: 280, hot: true },
  { id: 'p12', category: 'goods', name: '幸運鑰匙圈', emoji: '🔑', price: 150 },
  { id: 'p13', category: 'goods', name: '帆布托特包', emoji: '👜', price: 450, tag: '新品' },
];


// 效益試算的預設值（依「刮刮卡娃娃機獲利試算_基礎計算邏輯」測試案例 1）
const PROFIT_DEFAULTS = {
  cards: 80,
  customCards: false,
  spend: '',
  itemCost: '5',
  major: [{ name: 'A 獎', cost: '100', qty: '2' }],
  minor: [{ name: 'B 獎', cost: '5', qty: '20' }],
  fullName: '',
  fullCost: '',
  clearName: '',
  clearCost: '',
  rent: '6000',
  target: '300',
  runs: '30',
};
const CARD_PRESETS = [40, 80, 120, 160, 240];

/* =========================================================
   狀態：示範版存在瀏覽器 localStorage
   ========================================================= */

const STORAGE_PREFIX = 'lucky-scratch:';

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function save(key) {
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(state[key]));
  } catch {
    // 無痕模式等情況存不了，就只保留在記憶體中
  }
}

const state = {
  cart: load('cart', []),         // [{ id, qty }]
  lastPickup: load('lastPickup', null), // 上次填的 7-11 取貨資料，下次自動帶入
  profit: load('profit', structuredClone(PROFIT_DEFAULTS)), // 效益試算上次輸入的內容
  member: load('member', null),             // 登入中的會員資料（以 Google 試算表為準，這裡是快取）
  sessionToken: load('sessionToken', null), // Apps Script 發的登入憑證
  ranking: load('ranking', null),           // 已公布的每月消費排名（快取）：[{ month, entries: [{ rank, name }] }]
  pendingSignup: null,                      // LINE 驗證通過、但還沒填完註冊資料：{ ticket, name }
  authBusy: false,                          // 正在跟 LINE／試算表確認登入
  memberOrders: null,                       // 會員訂單（從試算表讀）：null 未讀取、'loading'、'error' 或陣列
};

const currentMember = () => state.member;

// 目前顯示的商品：先用上次從試算表讀到的快取（開站就有東西看），再於背景更新
let PRODUCTS = load('products', DEFAULT_PRODUCTS);

/* =========================================================
   工具
   ========================================================= */

const $ = (selector) => document.querySelector(selector);
const money = (n) => 'NT$' + n.toLocaleString('zh-TW');
const todayStr = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD
const productById = (id) => PRODUCTS.find((p) => p.id === id);
const productsIn = (categoryId) => PRODUCTS.filter((p) => p.category === categoryId);
const categoryById = (id) => CATEGORIES.find((c) => c.id === id);
const maskPhone = (phone) => phone.slice(0, 4) + '***' + phone.slice(-3);

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const pageHead = (title, sub) => `<h1 class="page-title">${title}</h1><p class="page-sub">${sub}</p>`;

const sectionTitle = (en, zh) => `<div class="section-title"><em>${en}</em><h2>${zh}</h2></div>`;

const emptyBox = (icon, text, extra = '') => `
  <div class="empty">
    <div class="empty-icon" aria-hidden="true">${icon}</div>
    <p>${text}</p>
    ${extra}
  </div>`;

function eventStatus(ev) {
  const today = todayStr();
  if (today < ev.start) return { key: 'soon', label: '即將開始' };
  if (today > ev.end) return { key: 'ended', label: '已結束' };
  return { key: 'live', label: '進行中' };
}

function statusTag(ev) {
  const s = eventStatus(ev);
  return `<span class="tag tag-${s.key}">${s.label}</span>`;
}

function memberLevel(points) {
  if (points >= 1000) return '金卡會員';
  if (points >= 300) return '銀卡會員';
  return '一般會員';
}

let toastTimer;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

/* =========================================================
   頁首：跑馬燈公告、左側產品選單
   ========================================================= */

function renderAnnounce() {
  // 最新公布的月份第 1 名，放進跑馬燈
  const latest = Array.isArray(state.ranking) ? state.ranking[0] : null;
  const champions = latest ? latest.entries.filter((e) => e.rank === 1) : [];
  const items = [
    ...ANNOUNCEMENTS.map((text) => `<span>${text}</span>`),
    ...champions.map((e) => `<span>🏆 恭喜 ${escapeHtml(e.name)} 獲得 <b>${monthLabel(latest.month)}消費排名第 1 名</b></span>`),
  ].join('');
  $('#announce').innerHTML = `
    <div class="announce-group">${items}</div>
    <div class="announce-group" aria-hidden="true">${items}</div>`;
}

// 選單上方的分類頁籤：「全部商品」+ 各分類
const DRAWER_TABS = [
  { id: 'all', name: '全部商品', en: 'All Items', emoji: '🛍️',
    desc: '本季熱銷精選，一次逛完所有好物。', href: '#products' },
  ...CATEGORIES.map((c) => ({ ...c, href: `#products/${c.id}` })),
];

const QUICK_LINKS = [
  { href: '#events', name: '活動專區', en: 'Events', emoji: '🎉', c1: '#d9434b', c2: '#7f1d24' },
  { href: '#winners', name: '中獎名單', en: 'Winners', emoji: '🏆', c1: '#e0a526', c2: '#8a5a00' },];

let drawerTab = 'all';

function renderDrawer() {
  $('#drawer-tabs').innerHTML = DRAWER_TABS.map((t) => `
    <button class="drawer-tab ${t.id === drawerTab ? 'active' : ''}" data-action="drawer-tab"
      data-id="${t.id}" aria-pressed="${t.id === drawerTab}">${t.name}</button>`).join('');

  const tab = DRAWER_TABS.find((t) => t.id === drawerTab);
  const list = tab.id === 'all' ? PRODUCTS.filter((p) => p.hot) : productsIn(tab.id);
  const total = tab.id === 'all' ? PRODUCTS.length : list.length;

  $('#drawer-body').innerHTML = `
    <div class="drawer-panel">
      <div class="drawer-intro">
        <span class="big-emoji" aria-hidden="true">${tab.emoji}</span>
        <em>${tab.en}</em>
        <h2>${tab.name}</h2>
        <p>${tab.desc}</p>
        <a class="btn btn-outline" href="${tab.href}">看全部 ${total} 件</a>
      </div>
      <div class="drawer-products">
        ${list.slice(0, 8).map((p) => `
          <a class="mp" href="#products/${p.category}">
            <span class="mp-img" aria-hidden="true">${productThumb(p)}</span>
            <span>${p.name}</span>
            <span class="price">${money(p.price)}</span>
          </a>`).join('')}
      </div>
    </div>
    <div class="drawer-quick">
      ${QUICK_LINKS.map((q) => `
        <a class="quick-card" href="${q.href}" style="--c1:${q.c1};--c2:${q.c2}">
          <span class="qc-emoji" aria-hidden="true">${q.emoji}</span>
          <em>${q.en}</em>
          <b>${q.name}</b>
        </a>`).join('')}
    </div>`;
}

function setDrawerTab(id) {
  if (id === drawerTab) return;
  drawerTab = id;
  renderDrawer();
}

let drawerOpener = null;

function openDrawer() {
  drawerOpener = document.activeElement;
  document.body.classList.add('drawer-open');
  $('#drawer').inert = false;
  $('.drawer-close').focus();
}

function closeDrawer() {
  if (!document.body.classList.contains('drawer-open')) return;
  document.body.classList.remove('drawer-open');
  $('#drawer').inert = true;
  drawerOpener?.focus();
}

/* =========================================================
   共用卡片
   ========================================================= */

function eventCard(ev) {
  return `
    <article class="card">
      <div class="event-banner" style="--c1:${ev.c1};--c2:${ev.c2}" aria-hidden="true">${ev.emoji}</div>
      <div class="card-body">
        ${statusTag(ev)}
        <h3>${ev.title}</h3>
        <p>${ev.desc}</p>
        <p class="muted small">📅 ${ev.start} ～ ${ev.end}</p>
      </div>
    </article>`;
}

// 商品圖：有照片用照片，沒有就用圖示（emoji）；照片載入失敗（網址錯、沒開分享）會自動退回圖示
function productThumb(p) {
  const icon = `<span aria-hidden="true">${p.emoji}</span>`;
  return p.image
    ? `${icon}<img class="product-photo" src="${p.image}" alt="" loading="lazy" onerror="this.remove()">`
    : icon;
}

function productCard(p) {
  return `
    <article class="product-card">
      <div class="product-img">
        ${p.tag ? `<span class="tag tag-hot">${p.tag}</span>` : ''}
        ${productThumb(p)}
      </div>
      <div class="product-body">
        <span class="product-cat">${categoryById(p.category)?.name ?? ''}</span>
        <h3 class="product-name">${p.name}</h3>
        <div class="price">${money(p.price)}</div>
        <button class="btn btn-light btn-sm" data-action="add-to-cart" data-id="${p.id}">加入購物車</button>
      </div>
    </article>`;
}

function productSection(en, zh, products, moreHref) {
  return `
    <section class="section">
      ${sectionTitle(en, zh)}
      <div class="grid grid-products">${products.map(productCard).join('')}</div>
      <div class="more"><a class="btn btn-outline" href="${moreHref}">看更多</a></div>
    </section>`;
}

/* =========================================================
   首頁
   ========================================================= */

let carouselTimer;

function renderHome() {
  const slides = EVENTS.filter((e) => eventStatus(e).key !== 'ended');
  const slideHtml = slides.map((ev) => `
    <div class="slide" style="--c1:${ev.c1};--c2:${ev.c2}">
      <div class="slide-text">
        ${statusTag(ev)}
        <h2>${ev.title}</h2>
        <p>${ev.desc}</p>
        <div class="actions">
          <a class="btn btn-ghost" href="#events">活動詳情</a>
        </div>
      </div>
      <div class="slide-art" aria-hidden="true">${ev.emoji}</div>
    </div>`).join('');
  const dots = slides.map((_, i) => `
    <button class="dot ${i === 0 ? 'active' : ''}" aria-label="第 ${i + 1} 張"></button>`).join('');

  $('#page-home').innerHTML = `
    <section class="cat-hero" aria-labelledby="cat-hero-title">
      <div class="cat-hero-copy">
        <span class="cat-eyebrow">金猴刮 · LUCKY SCRATCH</span>
        <h1 id="cat-hero-title">金猴刮，<br>把<span>好運刮出來。</span></h1>
        <p>金猴刮（原龍來刮）提供娃娃機刮刮卡商品資訊、活動與站點查詢，並支援 LINE 會員服務。<br>原有 QR Code 仍可使用。</p>
        <div class="actions"><a class="btn btn-primary" href="#products">逛逛好運商品 ↗</a></div>
        <div class="cat-hero-note">貓貓迎春 <span>✦</span> 蔚藍海洋 <span>✦</span> 每天都有小期待</div>
      </div>
      <div class="cat-hero-art">
        <span class="cat-art-label">GOOD LUCK, GOOD DAY</span>
        <span class="cat-spark cat-spark-one" aria-hidden="true">✦</span>
        <div class="cat-photo cat-photo-hero" role="img" aria-label="照片中的虎斑招財貓，抱著大吉紅牌"></div>
        <span class="cat-spark cat-spark-two" aria-hidden="true">✧</span>
        <div class="cat-blessing">今日好運，貓貓幫你招！</div>
        <span class="cat-edition">貓貓迎春 / LUCKY CAT</span>
      </div>
    </section>
    <div class="cat-perks"><span>✦ 把驚喜送給自己</span><span>滿 NT$1,000 免運</span><span>7-11 取貨付款</span></div>
    <div class="carousel">
      <div class="slides" id="slides">${slideHtml}</div>
      <div class="dots">${dots}</div>
    </div>

    ${productSection('Hot Items', '熱銷商品', PRODUCTS.filter((p) => p.hot).slice(0, 8), '#products')}
    ${CATEGORIES.map((c) => productSection(c.en, c.name, productsIn(c.id).slice(0, 4), `#products/${c.id}`)).join('')}

    <section class="section">
      ${sectionTitle('Events', '熱門活動')}
      <div class="grid grid-3">${slides.slice(0, 3).map(eventCard).join('')}</div>
      <div class="more"><a class="btn btn-outline" href="#events">看更多</a></div>
    </section>`;

  setupCarousel();
}

function setupCarousel() {
  const track = $('#slides');
  const dots = [...document.querySelectorAll('.dot')];
  const current = () => Math.round(track.scrollLeft / track.clientWidth);
  const go = (i) => track.scrollTo({ left: i * track.clientWidth });

  dots.forEach((dot, i) => dot.addEventListener('click', () => go(i)));
  track.addEventListener('scroll', () => {
    const i = current();
    dots.forEach((dot, j) => dot.classList.toggle('active', i === j));
  }, { passive: true });

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduceMotion && dots.length > 1) {
    carouselTimer = setInterval(() => {
      if (!track.matches(':hover')) go((current() + 1) % dots.length);
    }, 5000);
  }
}

/* =========================================================
   活動
   ========================================================= */

const EVENT_FILTERS = [['all', '全部'], ['live', '進行中'], ['soon', '即將開始'], ['ended', '已結束']];
let eventFilter = 'all';

function renderEvents() {
  const list = EVENTS.filter((e) => eventFilter === 'all' || eventStatus(e).key === eventFilter);
  const chips = EVENT_FILTERS.map(([value, label]) => `
    <button class="chip ${value === eventFilter ? 'active' : ''}" data-action="event-filter"
      data-value="${value}" aria-pressed="${value === eventFilter}">${label}</button>`).join('');

  $('#page-events').innerHTML = `
    ${pageHead('活動', '最新優惠與刮刮卡活動，一次看清楚')}
    <div class="chips">${chips}</div>
    ${list.length
      ? `<div class="grid grid-3">${list.map(eventCard).join('')}</div>`
      : emptyBox('📭', '目前沒有符合的活動')}`;
}

/* =========================================================
   商品（左側分類 + 搜尋）
   ========================================================= */

function renderProducts(categoryId, params) {
  const query = (params.get('q') ?? '').trim();
  const category = categoryById(categoryId);
  let list = category ? productsIn(category.id) : PRODUCTS;
  if (query) list = list.filter((p) => p.name.toLowerCase().includes(query.toLowerCase()));

  const activeId = query ? null : (category?.id ?? 'all');
  const links = [
    { id: 'all', name: '全部商品', href: '#products', count: PRODUCTS.length },
    ...CATEGORIES.map((c) => ({ id: c.id, name: c.name, href: `#products/${c.id}`, count: productsIn(c.id).length })),
  ];
  const title = query ? `搜尋「${escapeHtml(query)}」` : (category?.name ?? '全部商品');

  $('#page-products').innerHTML = `
    <div class="shop-layout">
      <aside class="shop-side" aria-label="產品分類">
        <h2>產品選單</h2>
        <em>Products</em>
        ${links.map((l) => `
          <a class="side-link ${l.id === activeId ? 'active' : ''}" href="${l.href}">${l.name}<small>${l.count}</small></a>`).join('')}
      </aside>

      <div class="shop-main">
        <form class="search search-inline" role="search">
          <input type="search" name="q" placeholder="搜尋商品" aria-label="搜尋商品" value="${escapeHtml(query)}">
          <button type="submit" aria-label="搜尋">
            <svg class="ico" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
          </button>
        </form>
        <nav class="shop-chips" aria-label="產品分類">
          ${links.map((l) => `<a class="chip ${l.id === activeId ? 'active' : ''}" href="${l.href}">${l.name}</a>`).join('')}
        </nav>
        <div class="shop-head">
          <h1>${title}</h1>
          <span class="muted small">共 ${list.length} 件商品</span>
        </div>
        ${list.length
          ? `<div class="grid grid-products">${list.map(productCard).join('')}</div>`
          : emptyBox('🔍', '找不到符合的商品', '<a class="btn btn-light" href="#products">看全部商品</a>')}
      </div>
    </div>`;
}

function search(form) {
  const q = form.elements.q.value.trim();
  const target = q ? `#products?q=${encodeURIComponent(q)}` : '#products';
  if (location.hash === target) route();
  else location.hash = target;
}

/* =========================================================
   中獎：每月消費排名（店家在試算表計算、勾選「公布」後才會出現）
   ========================================================= */

let winnerMonth = null; // 目前選的月份（yyyy-MM），null＝最新一個月

const monthLabel = (ym) => `${ym.slice(0, 4)} 年 ${Number(ym.slice(5, 7))} 月`;

async function loadRanking() {
  if (!ORDER_API_URL) return;
  try {
    const res = await fetch(`${ORDER_API_URL}?action=ranking`);
    const result = await res.json();
    if (!result.ok || !Array.isArray(result.months)) return;
    state.ranking = result.months
      .filter((m) => /^\d{4}-\d{2}$/.test(m.month) && Array.isArray(m.entries))
      .map((m) => ({ month: m.month, entries: m.entries.map((e) => ({ rank: Number(e.rank), name: String(e.name) })) }));
    save('ranking');
  } catch {
    return; // 讀不到就沿用快取
  }
  renderAnnounce();
  if (!$('#page-winners').hidden) renderWinners();
}

function renderWinners() {
  const months = Array.isArray(state.ranking) ? state.ranking : [];
  const current = months.find((m) => m.month === winnerMonth) ?? months[0];
  const rules = `
    <details class="panel rank-rules">
      <summary>參加方式與規則</summary>
      <ul>
        <li>須為龍來刮<b>網站會員</b>（<a href="#member">用 LINE 登入註冊</a>）</li>
        <li>網站、<b>蝦皮</b>、<b>賣貨便</b>的消費<b>合併計算</b>，以商品售價計算（不含運費，優惠券折抵前）</li>
        <li>蝦皮：請在會員中心<b>綁定蝦皮帳號</b>；賣貨便：請用<b>會員註冊的手機</b>收件</li>
        <li>每月結算上個月，<b>第 1 名</b>可獲得獎品，我們會以 LINE 或電話聯絡得獎者</li>
        <li>取消、退貨的訂單不列入計算；店家保有活動解釋與調整的權利</li>
      </ul>
    </details>`;

  if (!current) {
    $('#page-winners').innerHTML = `
      ${pageHead('每月消費排名', '網站、蝦皮、賣貨便的消費合併計算，每月第 1 名可獲得獎品')}
      ${emptyBox('🏆', '每月排名公布後會顯示在這裡')}
      ${rules}`;
    return;
  }

  const options = months.map((m) => `
    <option value="${m.month}" ${m.month === current.month ? 'selected' : ''}>${monthLabel(m.month)}</option>`).join('');
  const rows = current.entries.map((e) => `
    <li class="${e.rank === 1 ? 'champion' : ''}">
      <span class="rank-no" aria-label="第 ${e.rank} 名">${e.rank === 1 ? '🏆' : e.rank}</span>
      <div class="winner-main"><strong>${escapeHtml(e.name)}</strong>
        ${e.rank === 1 ? '<span class="prize-text">本月得主</span>' : ''}</div>
      <div class="winner-meta">第 ${e.rank} 名</div>
    </li>`).join('');

  $('#page-winners').innerHTML = `
    ${pageHead('每月消費排名', '網站、蝦皮、賣貨便的消費合併計算，每月第 1 名可獲得獎品')}
    <div class="toolbar">
      <label class="sr-only" for="winner-filter">選擇月份</label>
      <select id="winner-filter" class="select">${options}</select>
      <span class="muted small">${monthLabel(current.month)}前 ${current.entries.length} 名</span>
    </div>
    <ul class="winner-list">${rows}</ul>
    ${rules}`;
}

/* =========================================================
   小程式：效益試算（給台主用的檯面獲利試算）
   公式依「刮刮卡娃娃機獲利試算_基礎計算邏輯」v1.0：
   期望停止刮數 = 獎數 ×（總刮數 + 1）÷（獎數 + 1），即隨機排列中最後一個獎平均落在第幾刮
   ========================================================= */

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};
const prizeQty = (list) => list.reduce((sum, p) => sum + num(p.qty), 0);
const prizeTotal = (list) => list.reduce((sum, p) => sum + num(p.cost) * num(p.qty), 0);
const cardsFmt = (n) => `${n.toFixed(1)} 刮`;
const pctFmt = (n) => `${(n * 100).toFixed(1)}%`;
const signedMoney = (n) => (n < 0 ? '−' : '') + money(Math.round(Math.abs(n)));

function calcProfit(p) {
  const total = num(p.cards);
  const itemCost = num(p.itemCost);
  const stopAt = (count) => (count > 0 && total > 0 ? (count * (total + 1)) / (count + 1) : total);

  const majorCount = prizeQty(p.major);
  const allCount = majorCount + prizeQty(p.minor);
  const majorCost = prizeTotal(p.major);
  const allCost = majorCost + prizeTotal(p.minor);
  const clearCost = num(p.clearCost);
  const fullCost = num(p.fullCost);
  const target = num(p.target);

  const majorStop = stopAt(majorCount);
  const suggested = majorStop > 0 ? Math.ceil((target + majorCost + majorStop * itemCost) / majorStop) : 0;
  const userSpend = num(p.spend);
  const spend = userSpend > 0 ? userSpend : suggested;

  const mode = (stop, prizeCost) => {
    const revenue = stop * spend;
    const goods = stop * itemCost;
    const profit = revenue - prizeCost - goods;
    return { stop, revenue, prizeCost, goods, profit, margin: revenue > 0 ? profit / revenue : 0 };
  };
  const major = mode(majorStop, majorCost);
  // 清獎賞：所有大獎＋小獎都出完才送，所以算在全獎模式
  const all = mode(stopAt(allCount), allCost + clearCost);
  // 完刮：整版刮完，全部獎項、清獎賞、完刮獎都會送出
  const full = fullCost > 0 ? mode(total, allCost + clearCost + fullCost) : null;

  const runs = num(p.runs);
  const rent = num(p.rent);
  const monthlyGross = major.profit * runs;
  return {
    total, majorCount, allCount, target, suggested, spend, userSpend, major, all, full, runs, rent,
    monthlyRevenue: major.revenue * runs,
    monthlyGross,
    monthlyNet: monthlyGross - rent,
    breakEven: runs > 0 ? rent / runs : 0,
  };
}

function renderMini() {
  const p = state.profit;
  const presetChips = CARD_PRESETS.map((n) => `
    <button type="button" class="chip ${!p.customCards && num(p.cards) === n ? 'active' : ''}"
      data-action="profit-cards" data-value="${n}">${n} 刮</button>`).join('');
  const field = (name, label, value, { unit = '$', placeholder = '' } = {}) => `
    <label class="field">${label}
      <span class="unit-input">${unit === '$' ? '<span>$</span>' : ''}
        <input name="${name}" type="number" min="0" inputmode="decimal" value="${escapeHtml(value)}" placeholder="${placeholder}">
        ${unit !== '$' && unit ? `<span>${unit}</span>` : ''}
      </span>
    </label>`;

  $('#page-mini').innerHTML = `
    ${pageHead('📊 效益試算', '輸入版型、獎項與成本，用期望值算出建議均出與每月獲利')}
    <div class="profit-layout">
      <form id="profit-form" class="profit-inputs" autocomplete="off">
        <section class="panel">
          <h2><span class="step-no">01</span>版型與成本</h2>
          <div class="chips">${presetChips}
            <button type="button" class="chip ${p.customCards ? 'active' : ''}" data-action="profit-cards" data-value="custom">自訂</button>
          </div>
          ${p.customCards ? field('cards', '自訂總刮數', p.cards, { unit: '刮' }) : ''}
          <div class="field-row-2">
            ${field('spend', '均出（選填）', p.spend, { placeholder: '空白則反推' })}
            ${field('itemCost', '每刮商品成本', p.itemCost)}
          </div>
          <p class="hint">均出 = 總營業額 ÷ 實際出貨刮數；每刮商品成本 = 台內商品平均成本</p>
        </section>

        <section class="panel prize-panel gold">
          <h2><span class="step-no">02</span>🏆 大獎設定 <small>出完即廢套</small></h2>
          <div id="prize-major">${prizeRows('major')}</div>
        </section>

        <section class="panel prize-panel blue">
          <h2><span class="step-no">03</span>🎁 小獎設定 <small>不影響廢套</small></h2>
          <div id="prize-minor">${prizeRows('minor')}</div>
        </section>

        <section class="panel">
          <h2><span class="step-no">04</span>✨ 特殊獎項 <small>空白不計算</small></h2>
          <div class="field-row-2">
            <label class="field">完刮獎名稱<input name="fullName" maxlength="20" value="${escapeHtml(p.fullName)}" placeholder="例：神秘大獎"></label>
            ${field('fullCost', '完刮獎成本', p.fullCost, { placeholder: '例：500' })}
          </div>
          <p class="hint">完刮獎：整版全部刮完才送出，吸引客人刮完最後幾格</p>
          <div class="field-row-2">
            <label class="field">清獎賞名稱<input name="clearName" maxlength="20" value="${escapeHtml(p.clearName)}" placeholder="例：清版大禮"></label>
            ${field('clearCost', '清獎賞成本', p.clearCost, { placeholder: '例：300' })}
          </div>
          <p class="hint">清獎賞：大獎＋小獎全部出完後額外贈送，吸引客人拚完小獎</p>
        </section>

        <section class="panel">
          <h2><span class="step-no">05</span>🎯 目標設定</h2>
          ${field('rent', '每月台租', p.rent)}
          ${field('target', '每版目標獲利（用來反推建議均出）', p.target)}
          ${field('runs', '預計每月跑幾版', p.runs, { unit: '版' })}
          <button type="button" class="btn btn-light btn-sm" data-action="profit-reset">恢復範例數值</button>
        </section>
      </form>

      <div class="profit-results" id="profit-results" aria-live="polite"></div>
    </div>

    <section class="panel rng-panel">
      <h2>🎲 隨機號碼產生器</h2>
      <p class="muted small">輸入總刮數與獎號數量，一鍵產生不重複的中獎號碼，排版時用來決定獎項位置。</p>
      <div class="field-row-2">
        <label class="field">總刮數<input id="rng-total" type="number" min="1" max="1000" inputmode="numeric" value="${num(p.cards) || 80}"></label>
        <label class="field">獎號數量<input id="rng-count" type="number" min="1" inputmode="numeric" value="${prizeQty(p.major) || 2}"></label>
      </div>
      <button type="button" class="btn btn-primary btn-block" data-action="rng">產生號碼</button>
      <div class="rng-result" id="rng-result"></div>
    </section>`;

  renderProfitResults();
}

function prizeRows(kind) {
  const list = state.profit[kind];
  const label = kind === 'major' ? '大獎' : '小獎';
  return `
    ${list.map((prize, i) => `
      <div class="prize-row">
        <span class="row-no">#${i + 1}</span>
        <input aria-label="${label}名稱" maxlength="20" placeholder="${label}名稱" value="${escapeHtml(prize.name)}"
          data-kind="${kind}" data-index="${i}" data-field="name">
        <span class="unit-input"><span>$</span><input aria-label="${label}單價" type="number" min="0" inputmode="decimal"
          value="${escapeHtml(prize.cost)}" data-kind="${kind}" data-index="${i}" data-field="cost"></span>
        <span class="unit-input"><input aria-label="${label}數量" type="number" min="0" inputmode="numeric"
          value="${escapeHtml(prize.qty)}" data-kind="${kind}" data-index="${i}" data-field="qty"><span>個</span></span>
        <button type="button" class="icon-btn" data-action="profit-remove" data-kind="${kind}" data-index="${i}"
          aria-label="刪除${escapeHtml(prize.name || label)}">✕</button>
      </div>`).join('')}
    <div class="prize-foot">
      <button type="button" class="btn btn-light btn-sm" data-action="profit-add" data-kind="${kind}">＋ 新增${label}</button>
      <span class="muted small">共 ${prizeQty(list)} 個 · 成本 ${money(Math.round(prizeTotal(list)))}</span>
    </div>`;
}

function renderProfitResults() {
  const p = state.profit;
  const r = calcProfit(p);
  const reached = r.major.profit >= r.target;

  let heroText;
  if (!r.userSpend) {
    heroText = `<b>要達到每版獲利 ${money(r.target)}（大獎即停模式）</b><p>建議均出設定為 <b>${money(r.suggested)}</b></p>`;
  } else if (reached) {
    heroText = `<b>✅ 目前均出 ${money(r.userSpend)} 已達每版目標獲利 ${money(r.target)}</b>
      <p>預估每版毛利 ${signedMoney(r.major.profit)}，超出 ${money(Math.round(r.major.profit - r.target))}</p>`;
  } else {
    heroText = `<b>⚠️ 目前均出 ${money(r.userSpend)} 尚未達到每版目標獲利 ${money(r.target)}</b>
      <p>均出需從 ${money(r.userSpend)} 調高至 <b>${money(r.suggested)}</b>（差 ${money(Math.max(0, r.suggested - r.userSpend))}）</p>`;
  }

  const modeCard = (title, tone, m, extraLabel) => `
    <article class="mode-card ${tone}">
      <h3>${title}</h3>
      <div class="sum-row"><span>期望停止刮數</span><span>${cardsFmt(m.stop)}</span></div>
      <div class="sum-row"><span>期望營業額</span><span>${money(Math.round(m.revenue))}</span></div>
      <div class="sum-row"><span>${extraLabel}</span><span>${money(Math.round(m.prizeCost))}</span></div>
      <div class="sum-row"><span>商品成本</span><span>${money(Math.round(m.goods))}</span></div>
      <div class="sum-row"><span>毛利率</span><span class="${m.margin < 0.2 ? 'neg' : 'pos'}">${pctFmt(m.margin)}</span></div>
      <div class="sum-row total"><span>整版毛利</span><span class="${m.profit < 0 ? 'neg' : 'pos'}">${signedMoney(m.profit)}</span></div>
    </article>`;

  const rangeOf = (qty) => {
    const q = num(qty);
    if (!q || !r.total) return '—';
    const step = (r.total + 1) / (q + 1);
    return q === 1 ? `約第 ${step.toFixed(1)} 刮` : `${step.toFixed(1)}～${(q * step).toFixed(1)} 刮`;
  };
  const prizeTable = [
    ...p.major.map((x) => ({ ...x, type: '大獎', tone: 'gold' })),
    ...p.minor.map((x) => ({ ...x, type: '小獎', tone: 'blue' })),
  ].map((x) => `
    <tr>
      <td><i class="dot ${x.tone}"></i>${escapeHtml(x.name || '未命名')}<small> ${x.type}</small></td>
      <td>${money(num(x.cost))}</td><td>${num(x.qty)}</td>
      <td>${money(Math.round(num(x.cost) * num(x.qty)))}</td><td>${rangeOf(x.qty)}</td>
    </tr>`).join('');

  const advice = [];
  advice.push([r.major.margin >= 0.2, `大獎即停毛利率 ${pctFmt(r.major.margin)}，${r.major.margin >= 0.2 ? '配置良好。' : '偏低，建議檢查獎品成本或均出設定。'}`]);
  advice.push([r.all.profit >= r.major.profit, `全獎出完模式每版毛利 ${signedMoney(r.all.profit)}，比大獎即停${r.all.profit >= r.major.profit ? '多' : '少'} ${money(Math.round(Math.abs(r.all.profit - r.major.profit)))}。`]);
  advice.push([r.major.profit >= r.breakEven, `每版過租門檻：至少需獲利 ${money(Math.round(r.breakEven))}（台租 ${money(r.rent)} ÷ ${r.runs} 版），目前每版毛利 ${signedMoney(r.major.profit)}。`]);
  advice.push([r.monthlyNet >= 0, r.monthlyNet >= 0
    ? `月預估淨利 ${signedMoney(r.monthlyNet)}（${r.runs} 版 × ${signedMoney(r.major.profit)} − 台租 ${money(r.rent)}）。`
    : `扣除台租後月淨利 ${signedMoney(r.monthlyNet)}，建議增加版數、提高均出或降低成本。`]);
  if (r.allCount > r.total) advice.push([false, `獎項總數 ${r.allCount} 個超過總刮數 ${r.total} 刮，請調整配置。`]);
  if (!r.majorCount) advice.push([false, '尚未設定大獎，大獎即停模式以整版刮完計算。']);

  $('#profit-results').innerHTML = `
    <div class="profit-hero">
      <div class="hero-num"><small>建議均出</small><strong>${money(r.suggested)}</strong><small>每刮定價</small></div>
      <div class="hero-text">${heroText}</div>
    </div>

    <h2 class="results-title">模式比較 <small>依目前輸入即時計算${r.userSpend ? '' : '，以建議均出試算'}</small></h2>
    <div class="mode-grid">
      ${modeCard('🏆 大獎出完即廢套', 'gold', r.major, '大獎成本')}
      ${modeCard('☀️ 全獎出完', 'blue', r.all, `大獎＋小獎${num(p.clearCost) ? '＋清獎賞' : ''}成本`)}
      ${r.full
        ? modeCard(`🎯 完刮${p.fullName ? `（${escapeHtml(p.fullName)}）` : ''}`, 'purple', r.full, '全部獎項＋完刮獎成本')
        : '<article class="mode-card empty">✨<br>填入完刮獎成本<br>即可啟用完刮分析</article>'}
    </div>

    <section class="panel">
      <h2>禮品配置明細</h2>
      <div class="table-wrap">
        <table class="prize-table">
          <thead><tr><th>禮品</th><th>成本</th><th>數量</th><th>小計</th><th>預期出現區間</th></tr></thead>
          <tbody>${prizeTable || '<tr><td colspan="5" class="muted">尚未設定獎項</td></tr>'}</tbody>
        </table>
      </div>
      <p class="note">預期出現區間：隨機排版時，該獎第一個～最後一個平均落在第幾刮。</p>
    </section>

    <section class="panel">
      <h2>月營收試算 <small>大獎即停模式</small></h2>
      <div class="sum-row"><span>每版期望營業額</span><span>${money(Math.round(r.major.revenue))}</span></div>
      <div class="sum-row"><span>每版毛利</span><span>${signedMoney(r.major.profit)}</span></div>
      <div class="sum-row"><span>× 每月版數</span><span>${r.runs} 版</span></div>
      <div class="sum-row"><span>月營業額</span><span>${money(Math.round(r.monthlyRevenue))}</span></div>
      <div class="sum-row"><span>月毛利</span><span>${signedMoney(r.monthlyGross)}</span></div>
      <div class="sum-row"><span>− 月台租</span><span>${money(r.rent)}</span></div>
      <div class="sum-row total"><span>月淨利</span><span class="${r.monthlyNet < 0 ? 'neg' : 'pos'}">${signedMoney(r.monthlyNet)}</span></div>
    </section>

    <section class="panel">
      <h2>診斷建議</h2>
      <ul class="advice">${advice.map(([good, text]) => `<li class="${good ? 'good' : 'warn'}">${text}</li>`).join('')}</ul>
    </section>

    <p class="note">⚠️ 以上為機率期望值試算，實際大獎出現位置與營收可能不同，請作為配置參考，不是獲利保證。</p>`;
}

function updateProfitField(input) {
  const p = state.profit;
  if (input.dataset.kind) {
    p[input.dataset.kind][Number(input.dataset.index)][input.dataset.field] = input.value;
    // 更新該區的小計，不重畫輸入框（避免游標跳掉）
    const foot = input.closest('.prize-panel').querySelector('.prize-foot .small');
    const list = p[input.dataset.kind];
    foot.textContent = `共 ${prizeQty(list)} 個 · 成本 ${money(Math.round(prizeTotal(list)))}`;
  } else if (input.name in p) {
    p[input.name] = input.value;
  } else {
    return;
  }
  save('profit');
  renderProfitResults();
}

function setProfitCards(value) {
  const p = state.profit;
  if (value === 'custom') {
    p.customCards = true;
  } else {
    p.customCards = false;
    p.cards = Number(value);
  }
  save('profit');
  renderMini();
}

function changePrizeList(kind, index) {
  const list = state.profit[kind];
  if (index === undefined) list.push({ name: '', cost: '', qty: '1' });
  else list.splice(Number(index), 1);
  save('profit');
  $(`#prize-${kind}`).innerHTML = prizeRows(kind);
  renderProfitResults();
}

function resetProfit() {
  state.profit = structuredClone(PROFIT_DEFAULTS);
  save('profit');
  renderMini();
  toast('已恢復範例數值');
}

function generateNumbers() {
  const total = Math.floor(num($('#rng-total').value));
  const count = Math.floor(num($('#rng-count').value));
  const out = $('#rng-result');
  if (total < 1 || total > 1000) {
    out.innerHTML = '<p class="form-error">總刮數請輸入 1～1000</p>';
    return;
  }
  if (count < 1 || count > total) {
    out.innerHTML = `<p class="form-error">獎號數量請輸入 1～${total}</p>`;
    return;
  }
  // Fisher–Yates：只洗前 count 個，取得不重複號碼
  const pool = Array.from({ length: total }, (_, i) => i + 1);
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(Math.random() * (total - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const picked = pool.slice(0, count).sort((a, b) => a - b);
  out.innerHTML = `
    <p class="muted small">從 1～${total} 中抽出 ${count} 個號碼：</p>
    <div class="rng-numbers">${picked.map((n) => `<span>${n}</span>`).join('')}</div>`;
}

/* =========================================================
   購物車（右側滑出）與結帳
   ========================================================= */

const SHIPPING_FEE = 80;
const FREE_SHIPPING_THRESHOLD = 1000;

function cartLines() {
  return state.cart
    .map(({ id, qty }) => ({ product: productById(id), qty }))
    .filter((line) => line.product);
}

function cartSummary(lines = cartLines()) {
  const subtotal = lines.reduce((sum, l) => sum + l.product.price * l.qty, 0);
  const shipping = subtotal === 0 || subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_FEE;
  return { subtotal, shipping, total: subtotal + shipping };
}

function updateCartBadge() {
  const count = state.cart.reduce((n, item) => n + item.qty, 0);
  const badge = $('#cart-count');
  badge.textContent = count > 99 ? '99+' : count;
  badge.hidden = count === 0;
}

function addToCart(id) {
  const item = state.cart.find((i) => i.id === id);
  if (item) item.qty += 1;
  else state.cart.push({ id, qty: 1 });
  save('cart');
  updateCartBadge();
  openCart(id);
}

function changeQty(id, delta) {
  const item = state.cart.find((i) => i.id === id);
  if (!item) return;
  item.qty += delta;
  if (item.qty <= 0) state.cart = state.cart.filter((i) => i.id !== id);
  cartChanged();
}

function removeFromCart(id) {
  state.cart = state.cart.filter((i) => i.id !== id);
  cartChanged();
}

function cartChanged() {
  save('cart');
  updateCartBadge();
  renderCartDrawer();
  if (!$('#page-order').hidden) renderCheckoutSummary();
  if (!$('#page-pickup').hidden) renderPickupSummary();
}

function summaryRows({ subtotal, shipping, total }) {
  return `
    <div class="sum-row"><span>商品小計</span><span>${money(subtotal)}</span></div>
    <div class="sum-row"><span>運費</span><span>${shipping ? money(shipping) : '免運'}</span></div>
    <div class="sum-row total"><span>合計</span><span class="price">${money(total)}</span></div>`;
}

function renderCartDrawer(highlightId) {
  const lines = cartLines();
  const count = lines.reduce((n, l) => n + l.qty, 0);
  $('#cart-head-count').textContent = count ? `（${count} 件）` : '';

  if (!lines.length) {
    $('#cart-body').innerHTML = emptyBox('🛒', '購物車還是空的',
      '<button class="btn btn-primary" data-action="close-cart">去逛逛商品</button>');
    $('#cart-foot').hidden = true;
    return;
  }

  $('#cart-body').innerHTML = lines.map(({ product: p, qty }) => `
    <div class="cart-item ${p.id === highlightId ? 'just-added' : ''}">
      <span class="cart-thumb" aria-hidden="true">${productThumb(p)}</span>
      <div class="cart-info">
        <div class="cart-name">${p.name}</div>
        <div class="price small">${money(p.price * qty)}</div>
        <button class="remove-btn" data-action="remove-from-cart" data-id="${p.id}">刪除</button>
      </div>
      <div class="qty">
        <button type="button" data-action="qty" data-id="${p.id}" data-delta="-1" aria-label="減少 ${p.name}">−</button>
        <span>${qty}</span>
        <button type="button" data-action="qty" data-id="${p.id}" data-delta="1" aria-label="增加 ${p.name}">＋</button>
      </div>
    </div>`).join('');

  const summary = cartSummary(lines);
  const gap = FREE_SHIPPING_THRESHOLD - summary.subtotal;
  const progress = Math.min(100, (summary.subtotal / FREE_SHIPPING_THRESHOLD) * 100);
  $('#cart-foot').hidden = false;
  $('#cart-foot').innerHTML = `
    <div class="ship-progress">
      ${gap > 0 ? `再買 <b>${money(gap)}</b> 即可免運` : '🎉 已達免運門檻'}
      <div class="ship-bar"><span style="width:${progress}%"></span></div>
    </div>
    ${summaryRows(summary)}
    <div class="cart-actions">
      <a class="btn btn-primary btn-block" href="#order">前往結帳</a>
      <button class="btn btn-light btn-block" data-action="close-cart">繼續購物</button>
    </div>`;
}

let cartOpener = null;

function openCart(highlightId) {
  renderCartDrawer(highlightId);
  if (document.body.classList.contains('cart-open')) return;
  cartOpener = document.activeElement;
  document.body.classList.add('cart-open');
  $('#cart-drawer').inert = false;
  $('#cart-drawer .icon-btn').focus();
}

function closeCart() {
  if (!document.body.classList.contains('cart-open')) return;
  document.body.classList.remove('cart-open');
  $('#cart-drawer').inert = true;
  cartOpener?.focus();
}

function renderOrder() {
  const el = $('#page-order');
  if (!cartLines().length) {
    el.innerHTML = `
      ${pageHead('結帳', '確認購物車內容並填寫收件資料')}
      ${emptyBox('🛒', '購物車還是空的', '<a class="btn btn-primary" href="#products">去逛逛商品</a>')}`;
    return;
  }

  const member = currentMember();
  el.innerHTML = `
    ${pageHead('結帳', '確認購物車內容，下一步填寫 7-11 取貨資料')}
    ${checkoutSteps(1)}
    <div class="order-layout">
      <section class="panel" id="checkout-summary"></section>
      <section class="panel">
        <h2>取貨與付款方式</h2>
        <div class="pay-method">
          <span class="pay-icon" aria-hidden="true">🏪</span>
          <div>
            <b>7-11 取貨付款</b>
            <p class="muted small">包裹寄到你指定的 7-11 門市，到店取貨時再付款，不用先付錢。</p>
          </div>
        </div>
        ${member ? '<a class="btn btn-primary btn-block" id="order-submit" href="#pickup"></a>' : checkoutLoginGate()}
      </section>
    </div>`;
  renderCheckoutSummary();
}

// 限會員下單：沒登入時在結帳頁顯示 LINE 登入（登入完會回到結帳頁，購物車保留）
function checkoutLoginGate() {
  return `
    <div class="login-gate">
      <b>下單前請先登入會員</b>
      <p class="muted small">使用 LINE 一鍵登入，第一次登入需填寫基本資料。登入後會自動回到結帳頁，購物車內容會保留。</p>
      <button class="btn-social btn-line" data-action="sign-in">${LINE_ICON}使用 LINE 登入</button>
    </div>`;
}

function checkoutSteps(current) {
  const steps = ['確認訂單', '取貨資料', '完成'];
  return `
    <ol class="steps">
      ${steps.map((s, i) => `
        <li class="${i + 1 === current ? 'current' : ''} ${i + 1 < current ? 'done' : ''}"
          ${i + 1 === current ? 'aria-current="step"' : ''}><span>${i + 1}</span>${s}</li>`).join('')}
    </ol>`;
}

// 只重畫訂單明細，避免使用者已填的表單被清掉
function renderCheckoutSummary() {
  const lines = cartLines();
  if (!lines.length) {
    renderOrder();
    return;
  }
  const summary = cartSummary(lines);
  const rows = lines.map(({ product: p, qty }) => `
    <div class="cart-item">
      <span class="cart-thumb" aria-hidden="true">${productThumb(p)}</span>
      <div class="cart-info">
        <div class="cart-name">${p.name}</div>
        <div class="muted small">${money(p.price)} × ${qty}</div>
      </div>
      <span class="price">${money(p.price * qty)}</span>
    </div>`).join('');

  $('#checkout-summary').innerHTML = `
    <div class="summary-head">
      <h2>訂單明細</h2>
      <button class="btn btn-light btn-sm" data-action="open-cart">修改購物車</button>
    </div>
    ${rows}
    <div class="summary-total">${summaryRows(summary)}</div>`;
  const submit = $('#order-submit');
  if (submit) submit.textContent = `確認下單 · ${money(summary.total)}`;
}

/* ---------- 填寫 7-11 取貨資料（欄位規則參考快速建單） ----------
   之後串綠界電子地圖時，「店號／門市名稱」兩欄改由地圖帶入即可 */

const SEVEN_STORE_SEARCH_URL = 'https://emap.pcsc.com.tw/';

function renderPickup() {
  const el = $('#page-pickup');
  if (!cartLines().length) {
    el.innerHTML = `
      ${pageHead('填寫取貨資料', '購物車是空的，先挑選商品吧')}
      ${emptyBox('🛒', '購物車還是空的', '<a class="btn btn-primary" href="#products">去逛逛商品</a>')}`;
    return;
  }

  // 優先帶入上次填的取貨資料，其次是會員資料
  const member = currentMember();
  if (!member) {
    el.innerHTML = `
      ${pageHead('填寫 7-11 取貨資料', '包裹會寄到你指定的 7-11 門市，取貨時付款')}
      ${checkoutSteps(2)}
      <section class="panel auth-box">${checkoutLoginGate()}</section>`;
    return;
  }
  const last = state.lastPickup ?? {};
  const value = (key, fallback = '') => escapeHtml(last[key] ?? fallback);

  el.innerHTML = `
    ${pageHead('填寫 7-11 取貨資料', '包裹會寄到你指定的 7-11 門市，取貨時付款')}
    ${checkoutSteps(2)}
    <div class="order-layout">
      <section class="panel">
        <h2>收件人與門市</h2>
        <p class="member-linked">此訂單會記錄在會員 <b>${escapeHtml(member.memberCode || member.name)}</b> 名下，可到會員中心查看</p>
        <form id="pickup-form" class="form">
          <label class="field">收件人姓名
            <input name="name" required minlength="2" maxlength="10" autocomplete="name"
              value="${value('name', member?.name)}">
            <small class="hint">2～10 個字，取貨時要出示證件，請填證件上的姓名</small>
          </label>
          <label class="field">收件人手機
            <input name="phone" type="tel" required pattern="09\\d{8}" maxlength="10" placeholder="0912345678"
              title="請輸入 09 開頭的 10 碼手機號碼" autocomplete="tel" value="${value('phone', member?.phone)}">
            <small class="hint">包裹到店時會傳簡訊到這支手機</small>
          </label>
          <div class="field-row">
            <label class="field">7-11 門市店號
              <input name="storeCode" required pattern="\\d{6}" maxlength="6" inputmode="numeric"
                placeholder="6 碼數字" title="請輸入 6 碼數字的門市店號" value="${value('storeCode')}">
            </label>
            <label class="field">門市名稱
              <input name="storeName" required maxlength="20" placeholder="例如：○○門市"
                value="${value('storeName')}">
            </label>
          </div>
          <a class="store-search" href="${SEVEN_STORE_SEARCH_URL}" target="_blank" rel="noopener">
            🗺️ 不知道店號？到 7-11 官方門市查詢 ↗
          </a>
          <label class="field">備註
            <textarea name="note" rows="2" maxlength="60" placeholder="選填，60 字以內"></textarea>
          </label>
          <p class="form-error" id="pickup-error" role="alert" hidden></p>
          <button class="btn btn-primary btn-block" id="pickup-submit" type="submit"></button>
          <a class="btn btn-light btn-block" href="#order">回上一步</a>
        </form>
      </section>
      <section class="panel" id="pickup-summary"></section>
    </div>`;
  renderPickupSummary();
}

// 只重畫右側金額，避免使用者已填的表單被清掉
function renderPickupSummary() {
  const lines = cartLines();
  if (!lines.length) {
    renderPickup();
    return;
  }
  const summary = cartSummary(lines);
  $('#pickup-summary').innerHTML = `
    <div class="summary-head">
      <h2>訂單金額</h2>
      <button class="btn btn-light btn-sm" data-action="open-cart">修改購物車</button>
    </div>
    <ul class="list">
      ${lines.map(({ product: p, qty }) => `
        <li><span>${p.name} × ${qty}</span><span>${money(p.price * qty)}</span></li>`).join('')}
    </ul>
    <div class="summary-total">${summaryRows(summary)}</div>
    <p class="note">付款方式：7-11 取貨付款（到店取貨時付 ${money(summary.total)}）</p>`;
  $('#pickup-submit').textContent = `送出訂單 · ${money(summary.total)}`;
}

// 送到 Google 試算表（Apps Script）。用純文字送出，瀏覽器才不會先發 CORS 預檢請求
// 呼叫 Apps Script；失敗時丟出可直接顯示給客人的錯誤（err.expired = 登入已過期）
async function callApi(payload, offlineMessage = '服務暫時無法連線，請稍後再試') {
  let result;
  try {
    const res = await fetch(ORDER_API_URL, { method: 'POST', body: JSON.stringify(payload) });
    result = await res.json();
  } catch {
    throw new Error(offlineMessage);
  }
  if (!result.ok) {
    throw Object.assign(new Error(result.error || '操作失敗，請稍後再試'), {
      expired: result.expired,
      needLogin: result.needLogin,
    });
  }
  return result;
}

async function sendOrder(payload) {
  return callApi(payload, '訂單服務暫時無法連線，請稍後再試'); // { ok, id, subtotal, shipping, total }
}

async function submitPickup(form) {
  const lines = cartLines();
  if (!lines.length) {
    renderPickup();
    return;
  }
  const pickup = Object.fromEntries(
    ['name', 'phone', 'storeCode', 'storeName', 'note'].map((k) => [k, form.elements[k].value.trim()]),
  );
  const button = $('#pickup-submit');
  const error = $('#pickup-error');
  button.disabled = true;
  button.textContent = '送出中…';
  error.hidden = true;

  let result;
  try {
    result = ORDER_API_URL
      ? await sendOrder({
        ...pickup,
        items: lines.map(({ product, qty }) => ({ id: product.id, qty })),
        token: state.sessionToken ?? undefined, // 有登入就附上，後端驗證後記下會員編號
      })
      : { id: 'DEMO' + Date.now().toString().slice(-8), ...cartSummary(lines) };
  } catch (err) {
    if (err.needLogin) {
      // 登入過期：清掉登入狀態，改顯示登入按鈕（購物車保留，登入後回到這一頁）
      clearSession();
      toast(err.message);
      renderPickup();
      return;
    }
    error.textContent = err.message;
    error.hidden = false;
    button.disabled = false;
    renderPickupSummary();
    return;
  }

  const { note, ...rememberedPickup } = pickup;
  state.lastPickup = rememberedPickup;
  state.cart = [];
  state.memberOrders = null; // 會員中心下次重新讀取，才看得到這筆
  save('lastPickup');
  save('cart');
  updateCartBadge();
  renderCartDrawer();

  const memberNote = result.memberCode
    ? `<p class="member-linked">已記錄在會員 <b>${escapeHtml(result.memberCode)}</b> 的訂單中，可到會員中心查看</p>`
    : '';
  $('#page-pickup').innerHTML = `
    ${checkoutSteps(3)}
    <div class="panel success">
      <div class="success-icon" aria-hidden="true">✅</div>
      <h1 class="page-title">訂單已送出！</h1>
      <p>訂單編號 <b>${escapeHtml(result.id)}</b></p>
      <p>取貨門市：<b>7-11 ${escapeHtml(pickup.storeName)}（${escapeHtml(pickup.storeCode)}）</b><br>
        取貨時付款：<b class="price">${money(result.total)}</b></p>
      <p class="muted">包裹到店後會以簡訊通知 ${escapeHtml(pickup.phone)}，請帶證件到門市取貨付款。</p>
      ${memberNote}
      ${ORDER_API_URL ? '' : '<p class="note">※ 示範模式：尚未設定 Google 試算表，訂單只存在這台瀏覽器中。</p>'}
      <div class="actions">
        ${result.memberCode ? '<a class="btn btn-primary" href="#member">查看我的訂單</a>' : ''}
        <a class="btn btn-light" href="#products">繼續購物</a>
      </div>
    </div>`;
  updateLineFloating();
  window.scrollTo(0, 0);
}

/* =========================================================
   會員：LINE 登入，第一次登入要填姓名、電話、Email 完成註冊
   ① 轉到 LINE 同意頁 → ② LINE 帶著授權碼回到網站（?code=…&state=…）
   ③ 授權碼交給 Apps Script，由它向 LINE 驗證並查「會員」工作表 → ④ 拿到登入憑證
   會員資料存在 Google 試算表；瀏覽器只留登入憑證與一份快取。
   ========================================================= */

const LINE_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#06C755"/><path fill="#fff" d="M12 5.2c-4.4 0-8 2.8-8 6.3 0 3.1 2.8 5.7 6.6 6.2.3.1.6.2.7.4.1.2.1.5 0 .8l-.1.7c0 .2-.2.8.7.4.9-.4 4.9-2.9 6.6-4.9 1.2-1.3 1.6-2.6 1.6-3.9 0-3.5-3.6-6-8.1-6z"/></svg>`;

const PROVIDERS = {
  line: { name: 'LINE', icon: LINE_ICON },
};

const LINE_STATE_KEY = 'lucky-scratch:lineLogin';
const LINE_LOGIN_TTL = 10 * 60 * 1000;
const LINE_PENDING_PREFIX = LINE_STATE_KEY + ':pending:';

// 依隨機 state 分開保存，讓 LINE App 回到同一瀏覽器的新分頁時仍能驗證。
// 不把 nonce 放進回傳網址，也不接受沒有本機登入紀錄的回傳。
function saveLineAttempt(login) {
  const now = Date.now();
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(LINE_PENDING_PREFIX)) continue;
      try {
        const old = JSON.parse(localStorage.getItem(key));
        if (!old || !Number.isFinite(old.createdAt) || now - old.createdAt > LINE_LOGIN_TTL) localStorage.removeItem(key);
      } catch { localStorage.removeItem(key); }
    }
    localStorage.setItem(LINE_PENDING_PREFIX + login.state, JSON.stringify({ ...login, createdAt: now }));
    return true;
  } catch {
    // 禁止共用儲存時仍可在原分頁登入；跨分頁需重新登入。
    try {
      sessionStorage.setItem(LINE_STATE_KEY, JSON.stringify({ ...login, createdAt: now }));
      return true;
    } catch { return false; }
  }
}

function consumeLineAttempt(returnedState) {
  if (!returnedState || !/^[a-zA-Z0-9-]{20,100}$/.test(returnedState)) return null;
  let login = null;
  try {
    const key = LINE_PENDING_PREFIX + returnedState;
    const raw = localStorage.getItem(key);
    if (raw) {
      localStorage.removeItem(key); // 用過即移除，重整不再重送授權碼。
      login = JSON.parse(raw);
    }
  } catch { /* 儲存不可用時檢查原分頁備援。 */ }
  if (!login) {
    try {
      const raw = sessionStorage.getItem(LINE_STATE_KEY);
      const fallback = raw ? JSON.parse(raw) : null;
      if (fallback?.state === returnedState) {
        sessionStorage.removeItem(LINE_STATE_KEY);
        login = fallback;
      }
    } catch { return null; }
  }
  const age = Date.now() - login?.createdAt;
  return login?.state === returnedState && typeof login.nonce === 'string' && login.nonce.length >= 20 &&
    Number.isFinite(age) && age >= 0 && age <= LINE_LOGIN_TTL ? login : null;
}

const CHECKOUT_PAGES = ['#order', '#pickup'];
let shipmentDrawCode = '';
let cardClaimCredential = '';
let cardClaimBusy = false;
const validCardCredential = value => typeof value === 'string' && value.length <= 1500 && (/^R3_[a-f0-9]{64}$/.test(value) || /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(value));
function cardClaimHash() { return '#card-claim?' + (cardClaimCredential.startsWith('R3_') ? 'code=' : 'credential=') + encodeURIComponent(cardClaimCredential); }


// 登入或註冊完成後回到原本的頁面（只允許回到結帳頁，其他一律回會員頁）
function goAfterLogin(returnHash) {
  const target = returnHash?.startsWith('#card-claim') && validCardCredential(cardClaimCredential) ? cardClaimHash() :
    returnHash === '#draw' && shipmentDrawCode ? '#draw' :
    CHECKOUT_PAGES.includes(returnHash) ? returnHash : '#member';
  if (location.hash === target) route();
  else location.hash = target;
}

function signIn() {
  // 只在後端與 LIFF 設定都完成後切換。官方 LIFF 網址負責開啟 LINE App。
  if (typeof APP_LINE_CONFIG !== 'undefined' && APP_LINE_CONFIG.enabled && APP_LINE_CONFIG.liffId) {
    const target = location.hash.startsWith('#card-claim') && validCardCredential(cardClaimCredential) ? 'card-claim' : CHECKOUT_PAGES.includes(location.hash) ? location.hash.slice(1) : 'member';
    const params = new URLSearchParams({ target });
    if (target === 'card-claim') params.set(cardClaimCredential.startsWith('R3_') ? 'code' : 'credential', cardClaimCredential);
    // 僅傳商品編號與數量；不傳會員資料或登入憑證，金額仍由後端重算。
    const items = state.cart.map(item => ({ id: item.id, qty: item.qty }));
    if (items.length && items.length <= 50) params.set('cart', JSON.stringify(items));
    location.href = 'https://liff.line.me/' + encodeURIComponent(APP_LINE_CONFIG.liffId) + '?' + params;
    return;
  }
  if (location.origin + location.pathname !== LINE_LOGIN.redirectUri) {
    toast('LINE 登入只能在正式網站使用');
    return;
  }
  const login = {
    state: crypto.randomUUID(),
    nonce: crypto.randomUUID(),
    // 從結帳頁登入的，登入完要回到結帳頁
    returnHash: location.hash.startsWith('#card-claim') && validCardCredential(cardClaimCredential) ? cardClaimHash() : CHECKOUT_PAGES.includes(location.hash) ? location.hash : '#member',
  };
  if (!saveLineAttempt(login)) {
    toast('瀏覽器無法暫存登入資料，請使用一般 Safari 或 Chrome 再試');
    return;
  }
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: LINE_LOGIN.channelId,
    redirect_uri: LINE_LOGIN.redirectUri,
    state: login.state,
    nonce: login.nonce,
    scope: 'profile openid',
    disable_auto_login: 'true', // 從第一次登入就留在瀏覽器，避免 App 返回其他瀏覽器。
    bot_prompt: 'normal', // 已連結官方帳號時顯示加入好友選項，是否勾選由 LINE 與使用者決定
  });
  location.href = `https://access.line.me/oauth2/v2.1/authorize?${params}`;
}

// 網站載入時：如果是 LINE 登入完導回來的（網址帶 ?code= 或 ?error=），就完成登入
async function handleLineCallback() {
  const params = new URLSearchParams(location.search);
  if (!params.has('code') && !params.has('error')) return false;

  const login = consumeLineAttempt(params.get('state'));
  // 把 ?code= 從網址拿掉，避免重新整理時重複使用；登入結果顯示在會員頁
  history.replaceState(null, '', location.pathname + '#member');

  if (params.has('error')) {
    toast('已取消 LINE 登入');
    return true;
  }
  if (!login || params.get('state') !== login.state) {
    route();
    toast('登入資料已失效，請重新登入，並在 LINE 網頁使用帳號確認或帳密登入');
    return true;
  }

  if (login.returnHash?.startsWith('#card-claim?')) cardClaimCredential = new URLSearchParams(login.returnHash.split('?')[1]).get('code') || new URLSearchParams(login.returnHash.split('?')[1]).get('credential') || '';
  state.authBusy = true;
  route();
  try {
    const result = await callApi({ action: 'lineLogin', code: params.get('code'), nonce: login.nonce, redirectUri: LINE_LOGIN.redirectUri });
    if (result.needSignup) {
      state.pendingSignup = { ticket: result.ticket, name: result.lineName, returnHash: login.returnHash };
      state.authBusy = false;
      route(); // 新會員先在會員頁填註冊資料
      return true;
    }
    setSession(result);
    toast(`歡迎回來，${result.member.name}！`);
    state.authBusy = false;
    goAfterLogin(login.returnHash);
    return true;
  } catch (err) {
    toast(err.message);
  }
  state.authBusy = false;
  route();
  return true;
}

// 已登入改為官方帳號客服入口；會員中心仍由上方會員選單進入。
const LINE_SERVICE_URL = 'https://line.me/R/oaMessage/%40902rnber';
function updateLineFloating() {
  const button = document.getElementById('line-floating');
  if (!button) return;
  const loggedIn = !!currentMember();
  const label = loggedIn ? 'LINE 客服' : 'LINE 登入';
  const hint = loggedIn ? '聯絡龍來刮客服' : '加入好友・會員中心';
  button.querySelector('span').innerHTML = label + '<small>' + hint + '</small>';
  button.setAttribute('aria-label', loggedIn ? '開啟龍來刮 LINE 客服聊天室' : 'LINE 登入或進入會員中心');
  button.title = loggedIn ? 'LINE 客服' : 'LINE 登入／會員中心';
}
function openLineEntry() {
  if (state.authBusy) { toast('正在確認登入，請稍候'); return; }
  if (currentMember()) { location.href = LINE_SERVICE_URL; return; }
  if (state.pendingSignup) {
    if (location.hash === '#member') renderMember();
    else location.hash = '#member';
    return;
  }
  signIn();
}

function setSession({ token, member }) {
  state.sessionToken = token;
  state.member = member;
  state.memberOrders = null;
  save('sessionToken');
  save('member');
  updateLineFloating();
}

function clearSession() {
  memberEditing = false;
  state.sessionToken = null;
  state.member = null;
  state.memberOrders = null;
  save('sessionToken');
  save('member');
}

// 會員中心的「我的訂單」：從試算表讀取這位會員的訂單（依會員編號對應）
async function loadMemberOrders() {
  if (!state.sessionToken || state.memberOrders === 'loading') return;
  state.memberOrders = 'loading';
  try {
    const { orders } = await callApi({ action: 'myOrders', token: state.sessionToken });
    state.memberOrders = orders;
  } catch (err) {
    if (err.expired) {
      clearSession();
      toast('登入已過期，請重新登入');
    } else {
      state.memberOrders = 'error';
    }
  }
  if (!$('#page-member').hidden) renderMember();
}

const ORDER_STATUS_TAG = { 待出貨: 'tag-soon', 已出貨: 'tag-live' };

function memberOrderList() {
  const orders = state.memberOrders;
  if (orders === null || orders === 'loading') return emptyBox('⏳', '訂單讀取中…');
  if (orders === 'error') {
    return emptyBox('⚠️', '訂單暫時無法讀取', '<button class="btn btn-light btn-sm" data-action="reload-orders">重新讀取</button>');
  }
  if (!orders.length) return emptyBox('🧾', '還沒有訂單', '<a class="btn btn-light btn-sm" href="#products">去逛逛</a>');
  return `<ul class="list order-list">${orders.map((o) => `
    <li>
      <div>
        <b>${escapeHtml(o.id)}</b>
        <span class="tag ${ORDER_STATUS_TAG[o.status] ?? 'tag-ended'}">${escapeHtml(o.status || '處理中')}</span>
        <div class="muted small">${escapeHtml(o.date)} · 7-11 ${escapeHtml(o.store)}</div>
        <div class="small">${escapeHtml(o.product)}</div>
      </div>
      <span class="price">${money(o.total)}</span>
    </li>`).join('')}</ul>`;
}

// 網站開啟時向試算表確認登入是否還有效，順便更新點數等資料
async function refreshMember() {
  if (!state.sessionToken) return;
  try {
    const { member } = await callApi({ action: 'me', token: state.sessionToken });
    state.member = member;
    save('member');
    updateLineFloating();
  } catch (err) {
    if (!err.expired) return; // 連線問題就先沿用快取
    clearSession();
    toast('登入已過期，請重新登入');
  }
  if (!$('#page-member').hidden) renderMember();
}

async function signUp(form) {
  if (!TAIWAN_COUNTIES.includes(state.pendingSignup?.county)) {
    toast('請先選擇所在縣市');
    return;
  }
  const button = form.querySelector('[type="submit"]');
  const error = $('#signup-error');
  button.disabled = true;
  button.textContent = '註冊中…';
  error.hidden = true;
  try {
    const result = await callApi({
      action: 'signup',
      ticket: state.pendingSignup.ticket,
      county: state.pendingSignup.county,
      name: form.elements.name.value.trim(),
      phone: form.elements.phone.value.trim(),
      email: form.elements.email.value.trim(),
      shopee: form.elements.shopee.value.trim(),
    });
    const { returnHash } = state.pendingSignup;
    state.pendingSignup = null;
    setSession(result);
    toast(`註冊成功，歡迎 ${result.member.name}！`);
    goAfterLogin(returnHash);
  } catch (err) {
    if (err.expired) {
      state.pendingSignup = null;
      toast(err.message);
      renderMember();
      return;
    }
    error.textContent = err.message;
    error.hidden = false;
    button.disabled = false;
    button.textContent = '完成註冊';
  }
}

function cancelSignup() {
  stopCountyMapAnimation();
  state.pendingSignup = null;
  renderMember();
}

async function logout() {
  const token = state.sessionToken;
  clearSession();
  toast('已登出');
  renderMember();
  if (token) callApi({ action: 'logout', token }).catch(() => {}); // 試算表那邊的憑證也刪掉
}

function renderLogin() {
  return `
    <div class="panel auth-box">
      <div class="auth-head">
        <span class="auth-logo" aria-hidden="true">🎫</span>
        <h1 class="page-title">會員登入</h1>
        <p class="page-sub">使用 LINE 帳號登入<br>首次註冊請先選擇縣市，再填寫基本資料</p>
      </div>
      <div class="social-btns">
        <button class="btn-social btn-line" data-action="sign-in">${LINE_ICON}使用 LINE 登入</button>
      </div>
      <p class="note">${typeof APP_LINE_CONFIG !== 'undefined' && APP_LINE_CONFIG.enabled
        ? '點擊後透過 LINE 開啟會員頁並確認身分，第一次使用需完成註冊。'
        : '請在 LINE 官方網頁確認帳號或輸入帳密；為避免手機切換瀏覽器，請勿選擇「使用 LINE 程式登入」。帳密只輸入在 LINE 官方頁面。'}</p>
      <ul class="perks">
        <li>🧾 訂單紀錄隨時查詢</li>
        <li>💎 會員日點數 2 倍送</li>
      </ul>
      <p class="note">登入時可選擇加入「龍來刮」LINE 官方帳號好友，接收出貨與活動通知。</p>
    </div>`;
}

const TAIWAN_COUNTIES = ['臺北市', '新北市', '基隆市', '桃園市', '新竹市', '新竹縣', '苗栗縣', '臺中市', '彰化縣', '南投縣', '雲林縣', '嘉義市', '嘉義縣', '臺南市', '高雄市', '屏東縣', '宜蘭縣', '花蓮縣', '臺東縣', '澎湖縣', '金門縣', '連江縣'];
let countyMapAnimation = 0;
let countyMapFrame = 0;
let countyMapTimer = 0;
let countyPickupTimer = 0;
const COUNTY_CLAW_DURATION = 3200; // 先水平移動，再下降、合爪、提起、歸位；主動點選的抓取動作保留播放。

// 各縣市標籤附在地圖內；小縣市也可以直接點文字，不需要下方方格。
const COUNTY_MAP_LABELS = [
  ['臺北市', 357, 16], ['新北市', 391, 72], ['基隆市', 423, 35],
  ['桃園市', 316, 72], ['新竹縣', 314, 116], ['新竹市', 251, 88],
  ['苗栗縣', 266, 146], ['臺中市', 271, 195], ['彰化縣', 183, 231],
  ['南投縣', 281, 266], ['雲林縣', 174, 283], ['嘉義縣', 239, 333],
  ['嘉義市', 176, 321], ['臺南市', 174, 377], ['高雄市', 220, 414],
  ['屏東縣', 228, 518], ['宜蘭縣', 389, 128], ['花蓮縣', 346, 276],
  ['臺東縣', 300, 447], ['連江縣', 68, 146], ['金門縣', 83, 225], ['澎湖縣', 61, 573],
];

function renderCountyPicker(pending) {
  const county = TAIWAN_COUNTIES.includes(pending.county) ? pending.county : '';
  const paths = typeof TAIWAN_COUNTY_PATHS === 'undefined' ? [] : TAIWAN_COUNTY_PATHS;
  return `<section class="panel auth-box county-picker">
    <div class="county-machine" data-map-stage="overview" style="--claw-duration:${COUNTY_CLAW_DURATION}ms">
      <div class="county-machine-top"><span class="machine-lights" aria-hidden="true">● ● ●</span><h1 class="county-machine-title">步驟 1 / 2 · 選擇縣市</h1><span aria-hidden="true">✦</span></div>
      <div class="county-map-wrap"><svg class="county-map" viewBox="0 -100 460 720" aria-label="台灣縣市選擇地圖，點選後會放大，請再確認縣市">
      <defs><pattern id="county-ocean-grid" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0H0V24" fill="none" stroke="#ddc9b3" stroke-width=".5" opacity=".35"/></pattern></defs>
      <rect x="-1000" y="-1000" width="3000" height="3000" fill="url(#county-ocean-grid)" pointer-events="none"/>
      <g class="county-map-terrain" data-view="0 -100 460 720">
      ${paths.map(p => `<path d="${p.d}" class="county-region${county === p.name ? ' is-selected' : ''}" data-action="select-county" data-county="${escapeHtml(p.name)}" role="button" tabindex="0" aria-label="${escapeHtml(p.name)}" aria-pressed="${county === p.name}"><title>${escapeHtml(p.name)}</title></path>`).join('')}
      ${COUNTY_MAP_LABELS.map(([name,x,y]) => `<g class="county-map-name${county === name ? ' is-selected' : ''}" data-action="select-county" data-county="${name}" role="button" tabindex="0" aria-label="選擇${name}" aria-pressed="${county === name}" transform="translate(${x} ${y})"><g class="county-map-label-content"><rect x="-29" y="-13" width="58" height="26" rx="12"/><text text-anchor="middle" dominant-baseline="central">${name}</text></g></g>`).join('')}
      </g>
      <g class="county-claw-track" aria-hidden="true" pointer-events="none"><rect class="county-rail-background" x="0" y="-100" width="460" height="100"/><line class="county-rail-line" x1="25" y1="-88" x2="435" y2="-88"/></g>
      <g class="county-claw" transform="translate(65 -50) scale(1.4)" aria-hidden="true" pointer-events="none"><g class="county-claw-horizontal"><g class="county-claw-carriage">
        <g class="county-claw-payload"><g class="county-payload-scale"><path class="county-carried-shape" fill-rule="evenodd"/></g></g>
        <path class="claw-cable" d="M0 -700V-30"/><rect class="claw-head" x="-19" y="-35" width="38" height="30" rx="10"/>
        <circle cx="0" cy="-20" r="5" fill="#fff6dc"/>
        <g class="claw-finger claw-finger-left"><path d="M-11 -7L-31 15Q-33 21 -22 30L-11 24"/></g>
        <g class="claw-finger claw-finger-right"><path d="M11 -7L31 15Q33 21 22 30L11 24"/></g>
        <path class="claw-middle" d="M0 -4V20L-6 27"/>
      </g></g></g>
    </svg>
      <div class="county-catch-result" hidden aria-label="抓取結果"><div class="county-catch-name"><strong class="county-held-city"></strong></div><button type="button" class="btn btn-primary county-catch-confirm" data-action="confirm-signup-county">確認抓取</button></div>
      <div class="county-map-tools"><button type="button" data-action="county-map-reset" aria-label="回到全台地圖">↺ 全台</button><button type="button" data-action="county-map-zoom-in" aria-label="放大地圖">＋</button><button type="button" data-action="county-map-zoom-out" aria-label="縮小地圖">−</button></div>
      <span class="county-map-tip" hidden>點選縣市 · 爪爪幫你放大</span>
      </div>
      <div class="county-machine-bottom"><span aria-hidden="true">✦</span> 把好運，夾回你的城市 <span aria-hidden="true">✦</span></div>
    </div>
    <div class="county-selection" hidden role="status" aria-live="polite">${county ? `已選擇：${escapeHtml(county)}` : '先點地圖上的縣市，爪爪就會出發'}</div>
    <button type="button" class="county-replay" hidden data-action="replay-county-claw" ${county ? '' : 'disabled'}>↻ 再看一次抓取動畫</button>
    <button type="button" class="btn btn-light btn-block" data-action="cancel-signup">取消</button>
    <p class="note map-credit">縣市界線：內政部圖資／taiwan-atlas（MIT）。離島以分區方式呈現。</p>
  </section>`;
}

function countyZoomBox(box, minimumWidth = 160) {
  // 留下鄰近縣市，讓第一次點到的區域能在放大後精準重選。
  const width = Math.min(460, Math.max(minimumWidth, box.width * 1.5, box.height * 1.5 * 460 / 620));
  const contentHeight = width * 620 / 460;
  const railHeight = width * 100 / 460;
  return [Math.max(0, Math.min(460 - width, box.x + box.width / 2 - width / 2)),
    Math.max(0, Math.min(620 - contentHeight, box.y + box.height / 2 - contentHeight / 2)) - railHeight,
    width, contentHeight + railHeight];
}

function stopCountyMapAnimation() {
  countyMapAnimation++;
  cancelAnimationFrame(countyMapFrame);
  clearTimeout(countyMapTimer);
  clearTimeout(countyPickupTimer);
  document.querySelectorAll('.county-page-transition').forEach(node => node.remove());
  // 重選、回全台或離開註冊時，清除上次夾取的圖形與原地淡色標記。
  document.querySelectorAll('.county-region.is-carried').forEach(region => region.classList.remove('is-carried'));
  document.querySelectorAll('.county-claw.has-payload').forEach(claw => claw.classList.remove('has-payload'));
}

function readCountyView(map) {
  return map.querySelector('.county-map-terrain').dataset.view.split(/\s+/).map(Number);
}

function projectCountyPoint(point, view) {
  const scale = 460 / view[2];
  const contentTop = view[1] + view[2] * 100 / 460;
  return { x: (point.x - view[0]) * scale, y: (point.y - contentTop) * scale };
}

function renderCountyView(map, view) {
  const terrain = map.querySelector('.county-map-terrain');
  const scale = 460 / view[2];
  const origin = projectCountyPoint({ x: 0, y: 0 }, view);
  terrain.dataset.view = view.join(' ');
  terrain.setAttribute('transform', `matrix(${scale} 0 0 ${scale} ${origin.x} ${origin.y})`);
  map.style.setProperty('--map-label-scale', String(view[2] / 460));
}

function countyCatchView(from, focused, progress) {
  const mix = (a, b, amount) => {
    const eased = amount * amount * (3 - 2 * amount);
    return a.map((value, i) => value + (b[i] - value) * eased);
  };
  // 與下爪／合爪／提起的 CSS 時間點對齊；滑軌與爪子不參與地圖縮放。
  if (progress <= .24) return from;
  if (progress < .50) return mix(from, focused, (progress - .24) / .26);
  if (progress <= .66) return focused;
  if (progress < .88) return mix(focused, [0, -100, 460, 720], (progress - .66) / .22);
  return [0, -100, 460, 720];
}

function countyCatchFocus(box, currentView) {
  let focused = countyZoomBox(box);
  if (focused[2] >= currentView[2]) {
    focused = countyZoomBox({ x: box.x + box.width / 2, y: box.y + box.height / 2, width: 0, height: 0 }, Math.max(45, currentView[2] * .7));
  }
  // 放大只靠近目標，不把目標左右移到中央；水平滑軌先對準，再垂直下爪。
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const screenX = projectCountyPoint(center, currentView).x;
  focused[0] = center.x - screenX * focused[2] / 460;
  return focused;
}

function animateCountyView(map, target, onFinish = () => {}) {
  cancelAnimationFrame(countyMapFrame);
  const from = readCountyView(map);
  const start = performance.now();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const frame = now => {
    if (!map.isConnected) return;
    const progress = reducedMotion ? 1 : Math.min(1, (now - start) / 620);
    const eased = 1 - Math.pow(1 - progress, 3);
    const view = target.map((value, i) => from[i] + (value - from[i]) * eased);
    renderCountyView(map, view);
    if (progress < 1) countyMapFrame = requestAnimationFrame(frame);
    else onFinish();
  };
  countyMapFrame = requestAnimationFrame(frame);
}

function highlightSignupCounty(picker, county) {
  picker.querySelectorAll('[data-action="select-county"]').forEach(node => {
    const selected = node.dataset.county === county;
    node.classList.toggle('is-selected', selected);
    node.setAttribute('aria-pressed', String(selected));
  });
}

function positionCountyClawTrack(map, view) {
  const [x, y, width] = view;
  const scale = width / 460;
  const background = map.querySelector('.county-rail-background');
  for (const [attribute, value] of Object.entries({ x, y, width, height: 100 * scale })) background.setAttribute(attribute, value);
  const line = map.querySelector('.county-rail-line');
  for (const [attribute, value] of Object.entries({ x1: x + 25 * scale, x2: x + width - 25 * scale, y1: y + 12 * scale, y2: y + 12 * scale })) line.setAttribute(attribute, value);
}

function countyClawDock(view) {
  const [x, y, width] = view;
  const mapScale = width / 460;
  return { x: x + 65 * mapScale, y: y + 50 * mapScale, scale: mapScale * 1.4 };
}

function parkCountyClaw(map) {
  const view = map.getAttribute('viewBox').split(/\s+/).map(Number);
  const dock = countyClawDock(view);
  positionCountyClawTrack(map, view);
  map.querySelector('.county-claw').setAttribute('transform', `translate(${dock.x} ${dock.y}) scale(${dock.scale})`);
}

function countyPayloadFit(box, scale) {
  return { startScale: 1 / scale, endScale: Math.min(44 / Math.max(1, box.width), 24 / Math.max(1, box.height)) };
}

function prepareCountyPayload(claw, region, box, dock, anchor, drop, focusedView) {
  const worldCenter = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const center = projectCountyPoint(worldCenter, focusedView);
  const fit = countyPayloadFit(box, dock.scale);
  const payload = claw.querySelector('.county-claw-payload');
  const shape = payload.querySelector('.county-carried-shape');
  // 圖形是夾爪的子元素，提起與左移完全共用同一條路徑，不會中途掉回地圖。
  shape.setAttribute('d', region.getAttribute('d'));
  shape.setAttribute('transform', `translate(${-worldCenter.x} ${-worldCenter.y})`);
  shape.setAttribute('data-county', region.dataset.county);
  payload.style.setProperty('--payload-start-x', `${(center.x - anchor.x) / dock.scale}px`);
  payload.style.setProperty('--payload-start-y', `${(center.y - dock.y) / dock.scale - drop}px`);
  payload.style.setProperty('--payload-start-scale', String(fit.startScale * 460 / focusedView[2]));
  payload.style.setProperty('--payload-end-scale', String(fit.endScale));
}

function selectSignupCounty(el) {
  const pending = state.pendingSignup;
  if (!pending || !TAIWAN_COUNTIES.includes(el.dataset.county) || el.closest('.county-machine')?.dataset.mapStage === 'transitioning') return;
  const picker = el.closest('.county-picker');
  const machine = picker.querySelector('.county-machine');
  const map = picker.querySelector('.county-map');
  const region = [...map.querySelectorAll('.county-region')].find(node => node.dataset.county === el.dataset.county);
  const showCandidate = () => {
    if (!picker.isConnected || state.pendingSignup !== pending) return;
    parkCountyClaw(map);
    machine.dataset.mapStage = 'focused';
    picker.querySelector('.county-selection').textContent = `已夾住 ${pending.mapCandidate}，帶回左上角了`;
    picker.querySelector('.county-held-city').textContent = pending.mapCandidate;
    const result = picker.querySelector('.county-catch-result');
    result.hidden = false;
    picker.querySelector('.county-map-tip').textContent = '確認抓取即可繼續，也可點地圖重選';
    // 南部縣市可能在畫面下方；抓回左上後把結果帶入視野，避免確認鍵留在螢幕外。
    result.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  stopCountyMapAnimation();
  const run = countyMapAnimation;
  pending.mapCandidate = el.dataset.county;
  pending.county = ''; // 尚未確認的候選縣市不得送進註冊表單。
  highlightSignupCounty(picker, pending.mapCandidate);
  picker.querySelector('.county-catch-result').hidden = true;
  picker.querySelector('[data-action="replay-county-claw"]').disabled = false;
  const claw = picker.querySelector('.county-claw');
  claw.classList.remove('is-catching');
  machine.dataset.mapStage = 'preparing';
  const box = region.getBBox();
  const view = readCountyView(map);
  const focusedView = countyCatchFocus(box, view);
  const dock = countyClawDock([0, -100, 460, 720]);
  const { scale } = dock;
  const projected = projectCountyPoint({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, focusedView);
  const anchor = {
    x: projected.x,
    y: Math.max(20 * scale, Math.min(620 - 40 * scale, projected.y)),
  };
  claw.setAttribute('transform', `translate(${dock.x} ${dock.y}) scale(${scale})`);
  claw.style.setProperty('--claw-travel', `${(anchor.x - dock.x) / scale}px`);
  const drop = Math.max(28, (anchor.y - dock.y) / scale - 18);
  claw.style.setProperty('--claw-drop', `${drop}px`);
  prepareCountyPayload(claw, region, box, dock, anchor, drop, focusedView);
  // 重新觸發 CSS 動畫；快速改點時取消前一個候選，避免舊計時器覆蓋新選擇。
  void claw.getBoundingClientRect();
  claw.classList.add('is-catching');
  machine.dataset.mapStage = 'catching';
  const started = performance.now();
  const frame = now => {
    if (run !== countyMapAnimation || !map.isConnected || state.pendingSignup !== pending) return;
    const progress = Math.min(1, (now - started) / COUNTY_CLAW_DURATION);
    renderCountyView(map, countyCatchView(view, focusedView, progress));
    if (progress < 1) countyMapFrame = requestAnimationFrame(frame);
  };
  countyMapFrame = requestAnimationFrame(frame);
  picker.querySelector('.county-selection').textContent = `爪爪移到 ${pending.mapCandidate} 上方，準備抓取…`;
  picker.querySelector('.county-map-tip').textContent = '下爪時放大，抓起後縮回全台';
  countyPickupTimer = setTimeout(() => {
    if (run !== countyMapAnimation || !map.isConnected || state.pendingSignup !== pending) return;
    region.classList.add('is-carried');
    claw.classList.add('has-payload');
    picker.querySelector('.county-selection').textContent = `夾到 ${pending.mapCandidate} 了！帶回左上角…`;
  }, COUNTY_CLAW_DURATION * .61);
  countyMapTimer = setTimeout(() => {
    if (run !== countyMapAnimation || !map.isConnected || state.pendingSignup !== pending) return;
    claw.classList.remove('is-catching');
    renderCountyView(map, [0, -100, 460, 720]);
    showCandidate();
  }, COUNTY_CLAW_DURATION);
}

function replaySignupCountyClaw() {
  const county = state.pendingSignup?.mapCandidate || state.pendingSignup?.county;
  const region = [...document.querySelectorAll('.county-region')].find(node => node.dataset.county === county);
  if (region) {
    region.closest('.county-machine').scrollIntoView({ block: 'center', behavior: 'auto' });
    selectSignupCounty(region);
  }
}

// 使用同一個縣市輪廓串起掉落、展開及第二頁背景，不重新登入或送出資料。
async function confirmSignupCounty() {
  const pending = state.pendingSignup;
  const picker = $('.county-picker');
  if (!pending || !picker || picker.querySelector('.county-machine').dataset.mapStage !== 'focused' || !TAIWAN_COUNTIES.includes(pending.mapCandidate) || !picker.querySelector('.county-claw.has-payload')) return;
  const machine = picker.querySelector('.county-machine');
  machine.dataset.mapStage = 'transitioning'; // 鎖住連點及重新選擇。
  document.documentElement.classList.add('county-scroll-settling');
  window.scrollTo({ top: window.scrollY, behavior: 'instant' }); // 停止上一段平滑捲動。
  picker.querySelector('.county-catch-confirm').disabled = true;
  const run = countyMapAnimation;
  const shape = picker.querySelector('.county-carried-shape');
  const rect = shape.getBoundingClientRect();
  const region = [...picker.querySelectorAll('.county-region')].find(node => node.dataset.county === pending.mapCandidate);
  const box = region.getBBox();
  pending.countyBackdrop = { path: region.getAttribute('d'), box: [box.x, box.y, box.width, box.height] };
  const overlay = document.createElement('div');
  overlay.className = 'county-page-transition';
  overlay.setAttribute('aria-hidden', 'true');
  overlay.innerHTML = countyBackdropSvg(pending.countyBackdrop);
  Object.assign(overlay.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${Math.max(1, rect.width)}px`, height: `${Math.max(1, rect.height)}px` });
  document.body.appendChild(overlay);
  const claw = picker.querySelector('.county-claw');
  claw.classList.add('is-releasing');
  claw.classList.remove('has-payload');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const valid = () => run === countyMapAnimation && picker.isConnected && state.pendingSignup === pending;
  let nextPanel;
  let completed = false;
  try {
    const dropDuration = reduced ? 100 : 520;
    const expandDuration = reduced ? 120 : 900;
    // 掉落時舊頁就開始淡出，不等放大結束才切頁。
    picker.animate([{ opacity: 1 }, { opacity: .3 }], { duration: dropDuration, fill: 'forwards' });
    await overlay.animate([
      { transform: 'translateY(0) rotate(0deg)' },
      { transform: 'translateY(150px) rotate(8deg)' }
    ], { duration: dropDuration, easing: 'cubic-bezier(.5,0,1,.6)', fill: 'forwards' }).finished;
    if (!valid()) return;
    // 提前放入真正的第二頁，與縣市放大同時顯現；過場期間不開放輸入。
    const template = document.createElement('template');
    template.innerHTML = renderSignup({ ...pending, county: pending.mapCandidate, detailsStep: true });
    nextPanel = template.content.firstElementChild;
    nextPanel.classList.add('signup-transition-preview');
    nextPanel.inert = true;
    picker.parentElement.classList.add('county-transition-host');
    picker.parentElement.appendChild(nextPanel);
    // 過場表單從公告列下方淡入，與完成後定位一致，不沿用地圖的捲動位置。
    const pickerBounds = picker.getBoundingClientRect();
    Object.assign(nextPanel.style, { top: `${signupFormViewportTop()}px`, left: `${pickerBounds.left}px`, width: `${pickerBounds.width}px` });
    const target = nextPanel.getBoundingClientRect();
    const nextFade = nextPanel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: expandDuration, easing: 'ease-in-out', fill: 'forwards' });
    const finishOldFade = picker.animate([{ opacity: .3 }, { opacity: 0 }], { duration: expandDuration, fill: 'forwards' });
    await Promise.all([nextFade.finished, finishOldFade.finished, overlay.animate([
      { left: `${rect.left}px`, top: `${rect.top+150}px`, width: `${Math.max(1,rect.width)}px`, height: `${Math.max(1,rect.height)}px`, transform: 'rotate(8deg)', opacity: 1 },
      { left: `${target.left}px`, top: `${target.top}px`, width: `${target.width}px`, height: `${Math.max(1,target.height)}px`, transform: 'rotate(0deg)', opacity: .16 }
    ], { duration: expandDuration, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'forwards' }).finished]);
    if (!valid()) return;
    pending.county = pending.mapCandidate;
    pending.detailsStep = true;
    stopCountyMapAnimation();
    renderMember();
    completed = true;
  } catch (error) {
    // 離開畫面會取消過場；仍在原畫面時恢復確認，避免卡住。
    if (valid()) {
      picker.getAnimations().forEach(animation => animation.cancel());
      machine.dataset.mapStage = 'focused';
      claw.classList.add('has-payload');
      picker.querySelector('.county-catch-confirm').disabled = false;
    }
  } finally {
    nextPanel?.remove();
    document.querySelector('.county-transition-host')?.classList.remove('county-transition-host');
    overlay.remove();
    claw.classList.remove('is-releasing');
    if (!completed) document.documentElement.classList.remove('county-scroll-settling');
  }
  // 必須在舊地圖與固定過場圖層全部移除後，再校準位置。
  if (completed) settleSignupFormPosition(pending);
}

function settleSignupFormPosition(pending) {
  let stopped = false;
  const events = ['touchstart', 'wheel', 'keydown'];
  const cleanup = () => {
    stopped = true;
    document.documentElement.classList.remove('county-scroll-settling');
    events.forEach(event => window.removeEventListener(event, cleanup));
  };
  events.forEach(event => window.addEventListener(event, cleanup, { passive: true, once: true }));
  const align = () => {
    const panel = $('#page-member:not([hidden]) .signup-map-form');
    if (stopped || state.pendingSignup !== pending || !panel) return;
    const top = window.scrollY + panel.getBoundingClientRect().top - signupFormViewportTop();
    window.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
  };
  align();
  // 手機 WebView 在換頁縮短文件後可能再次調整捲動；等版面穩定後重算。
  requestAnimationFrame(() => { align(); requestAnimationFrame(align); });
  setTimeout(() => { align(); cleanup(); }, 220);
}

function signupFormViewportTop() {
  // 頁首包含 Logo、導覽與公告列；依實際高度計算，適用手機與桌機。
  return Math.max(0, document.querySelector('.site-header')?.getBoundingClientRect().bottom || 0);
}

function countyBackdropSvg(backdrop) {
  if (!backdrop) return '';
  return `<svg viewBox="${backdrop.box.join(' ')}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><path d="${escapeHtml(backdrop.path)}" fill-rule="evenodd"/></svg>`;
}

function resetSignupCountyMap() {
  const picker = $('.county-picker');
  if (!picker || !state.pendingSignup || picker.querySelector('.county-machine').dataset.mapStage === 'transitioning') return;
  stopCountyMapAnimation();
  const machine = picker.querySelector('.county-machine');
  machine.dataset.mapStage = 'overview';
  picker.querySelector('.county-claw').classList.remove('is-catching');
  picker.querySelector('.county-catch-result').hidden = true;
  picker.querySelector('[data-action="replay-county-claw"]').disabled = true;
  state.pendingSignup.mapCandidate = '';
  state.pendingSignup.county = '';
  highlightSignupCounty(picker, '');
  picker.querySelector('.county-selection').textContent = '重新點選你的所在縣市';
  picker.querySelector('.county-map-tip').textContent = '點選縣市 · 爪爪幫你放大';
  const map = picker.querySelector('.county-map');
  animateCountyView(map, [0, -100, 460, 720], () => parkCountyClaw(map));
}

function zoomSignupCountyMap(factor) {
  const picker = $('.county-picker');
  if (!picker || ['catching', 'zooming', 'transitioning'].includes(picker.querySelector('.county-machine').dataset.mapStage)) return;
  const map = picker.querySelector('.county-map');
  const [x, y, width, height] = readCountyView(map);
  animateCountyView(map, countyZoomBox({ x: x + width / 2, y: y + (height + width * 100 / 460) / 2, width: 0, height: 0 }, Math.max(65, Math.min(460, width * factor))), () => parkCountyClaw(map));
}

function renderSignup(pending) {
  const { name, county } = pending;
  if (!TAIWAN_COUNTIES.includes(county) || !pending.detailsStep) return renderCountyPicker(pending);
  return `
    <div class="panel auth-box signup-map-form">
      <div class="signup-county-backdrop" aria-hidden="true">${countyBackdropSvg(pending.countyBackdrop)}</div>
      <p class="signup-step">步驟 2 / 2 · 填寫資料</p>
      <div class="signup-county">所在縣市：<strong>${escapeHtml(county)}</strong> <button type="button" class="btn btn-ghost btn-sm" data-action="change-signup-county">重新選擇</button></div>
      <form id="signup-form" class="form">
        <label class="field"><span class="signup-field-label">姓名<small>（必填）</small></span>
          <input name="name" required maxlength="20" autocomplete="name" value="${escapeHtml(pending.draft?.name ?? name)}">
        </label>
        <label class="field"><span class="signup-field-label">電話<small>（必填）</small></span>
          <input name="phone" type="tel" required pattern="09\\d{8}" maxlength="10" placeholder="0912345678"
            title="請輸入 09 開頭的 10 碼手機號碼" autocomplete="tel" value="${escapeHtml(pending.draft?.phone || '')}">
        </label>
        <label class="field"><span class="signup-field-label">Email<small>（必填）</small></span>
          <input name="email" type="email" required maxlength="100" placeholder="name@example.com" autocomplete="email" value="${escapeHtml(pending.draft?.email || '')}">
        </label>
        <label class="field"><span class="signup-field-label">蝦皮帳號<small>（選填）</small></span>
          <input name="shopee" maxlength="30" pattern="@?[A-Za-z0-9._]{3,30}" placeholder="例如 lucky_cat88" autocomplete="off"
            title="只能有英文、數字、底線、句點，3～30 個字" value="${escapeHtml(pending.draft?.shopee || '')}">
          <small class="hint">有在蝦皮購買請務必填寫，才能參與活動</small>
        </label>
        <p class="form-error" id="signup-error" role="alert" hidden></p>
        <button class="btn btn-primary btn-block" type="submit">完成註冊</button>
        <button class="btn btn-light btn-block" type="button" data-action="cancel-signup">取消</button>
      </form>
    </div>`;
}

let memberEditing = false;
let memberEditSaving = false;
function renderMemberEdit(member) {
  return `<section class="panel auth-box">
    <h1 class="page-title">修改會員資料</h1>
    <p class="note">不會更改已成立訂單的收件資料。蝦皮帳號如需修改，請聯絡 LINE 客服。</p>
    <form id="member-edit-form" class="form">
      <label class="field">姓名<input name="name" required maxlength="20" autocomplete="name" value="${escapeHtml(member.name)}"></label>
      <label class="field">手機<input name="phone" type="tel" required pattern="09\\d{8}" maxlength="10" autocomplete="tel" title="請輸入 09 開頭的 10 碼手機號碼" value="${escapeHtml(member.phone)}"></label>
      <label class="field">Email<input name="email" type="email" required maxlength="100" autocomplete="email" value="${escapeHtml(member.email)}"></label>
      <p class="form-error" id="member-edit-error" role="alert" hidden></p>
      <button type="submit" class="btn btn-primary btn-block">儲存修改</button>
      <button type="button" class="btn btn-light btn-block" data-action="cancel-member-edit">取消</button>
    </form>
  </section>`;
}
async function saveMemberEdit(form) {
  if (memberEditSaving || !state.sessionToken) return;
  const token = state.sessionToken;
  const buttons = [...form.querySelectorAll('button')];
  const error = form.querySelector('#member-edit-error');
  memberEditSaving = true;
  buttons.forEach(button => { button.disabled = true; });
  buttons[0].textContent = '儲存中…';
  error.hidden = true;
  try {
    const { member } = await callApi({ action: 'updateMember', token,
      name: form.elements.name.value.trim(), phone: form.elements.phone.value.trim(), email: form.elements.email.value.trim() });
    if (state.sessionToken !== token) return; // 已登出或切換帳號，不回填舊請求。
    state.member = member;
    save('member');
    memberEditing = false;
    updateLineFloating();
    toast('會員資料已更新');
    if (!$('#page-member').hidden) renderMember();
  } catch (err) {
    if (state.sessionToken !== token) return;
    if (err.expired) {
      memberEditing = false;
      clearSession();
      toast(err.message);
      if (!$('#page-member').hidden) renderMember();
    } else { error.textContent = err.message; error.hidden = false; }
  } finally {
    memberEditSaving = false;
    buttons.forEach(button => { button.disabled = false; });
    buttons[0].textContent = '儲存修改';
  }
}

function renderMember() {
  const el = $('#page-member');
  const member = currentMember();

  if (state.authBusy) {
    el.innerHTML = `<div class="panel auth-box">${emptyBox('⏳', 'LINE 登入確認中，請稍候…')}</div>`;
    return;
  }
  if (!member) {
    el.innerHTML = state.pendingSignup ? renderSignup(state.pendingSignup) : renderLogin();
    return;
  }

  if (memberEditing) {
    // 訂單非同步更新畫面時保留編輯中的輸入，避免被重畫清空。
    if (!$('#member-edit-form')) el.innerHTML = renderMemberEdit(member);
    return;
  }
  if (state.memberOrders === null) loadMemberOrders();
  const orderCount = Array.isArray(state.memberOrders) ? state.memberOrders.length : '—';
  const prizeList = member.prizes.length
    ? `<ul class="list">${member.prizes.map((p) => `
        <li><span>🎉 ${p.label}</span><span class="muted small">${p.date}</span></li>`).join('')}</ul>`
    : emptyBox('🎫', '還沒有中獎紀錄');
  const provider = PROVIDERS[member.provider];

  el.innerHTML = `
    <div class="member-card">
      <span class="avatar avatar-lg" aria-hidden="true">${escapeHtml(member.name[0])}</span>
      <div>
        <div class="member-name">${escapeHtml(member.name)}</div>
        ${member.memberCode ? `<div class="member-code">會員編號 <b>${escapeHtml(member.memberCode)}</b></div>` : ''}
        <div class="small">${maskPhone(member.phone)} · ${escapeHtml(member.email)}</div>
        ${member.county ? `<div class="small">所在縣市：${escapeHtml(member.county)}</div>` : ''}
        <span class="level">${memberLevel(member.points)}</span>
        <span class="level level-provider">${provider.icon}${provider.name} 登入</span>
      </div>
      <div class="actions"><button class="btn btn-ghost btn-sm" data-action="edit-member">修改會員資料</button><button class="btn btn-ghost btn-sm" data-action="logout">登出</button></div>
    </div>
    <div class="stats">
      <div class="stat"><b>${member.points.toLocaleString('zh-TW')}</b><span>我的點數</span></div>
      <div class="stat"><b>${orderCount}</b><span>訂單</span></div>
      <div class="stat"><b>${member.prizes.length}</b><span>中獎次數</span></div>
    </div>
    <div class="member-sections">
      <section class="panel"><h2>我的訂單</h2>${memberOrderList()}</section>
      <section class="panel"><h2>蝦皮帳號</h2>${shopeePanel(member)}</section>
      <section class="panel"><h2>中獎紀錄</h2>${prizeList}</section>
    </div>`;
}

// 會員中心的蝦皮帳號：已綁定就顯示；沒綁定可以補填一次（之後要改請聯絡客服）
function shopeePanel(member) {
  if (member.shopee) {
    return `
      <p class="shopee-bound">已綁定 <b>${escapeHtml(member.shopee)}</b></p>
      <p class="note">蝦皮的消費會一起計入每月排名。如需修改請聯絡客服。</p>`;
  }
  return `
    <p class="note">有在蝦皮購買的話，綁定蝦皮帳號後，蝦皮的消費也能參加每月排名。<b>綁定後不能自行修改</b>，請確認正確。</p>
    <form id="shopee-form" class="form shopee-form">
      <label class="field">蝦皮帳號
        <input name="shopee" required maxlength="30" pattern="@?[A-Za-z0-9._]{3,30}" placeholder="例如 lucky_cat88"
          title="只能有英文、數字、底線、句點，3～30 個字" autocomplete="off">
      </label>
      <p class="form-error" id="shopee-error" role="alert" hidden></p>
      <button class="btn btn-primary btn-sm" type="submit">綁定</button>
    </form>`;
}

async function bindShopee(form) {
  const shopee = form.elements.shopee.value.trim();
  if (!confirmShopee(shopee)) return;
  const button = form.querySelector('[type="submit"]');
  const error = $('#shopee-error');
  button.disabled = true;
  error.hidden = true;
  try {
    const { member } = await callApi({ action: 'setShopee', token: state.sessionToken, shopee });
    state.member = member;
    save('member');
    toast('蝦皮帳號綁定成功');
    renderMember();
  } catch (err) {
    if (err.expired) {
      clearSession();
      toast(err.message);
      renderMember();
      return;
    }
    error.textContent = err.message;
    error.hidden = false;
    button.disabled = false;
  }
}

// 綁定前再確認一次（綁定後不能自行修改）
let shopeeConfirmTarget = '';
function confirmShopee(shopee) {
  if (shopeeConfirmTarget === shopee) return true;
  shopeeConfirmTarget = shopee;
  const error = $('#shopee-error');
  error.textContent = `確定要綁定「${shopee}」嗎？綁定後不能自行修改。確定的話請再按一次「綁定」。`;
  error.hidden = false;
  return false;
}

/* =========================================================
   路由與事件
   網址格式：#products、#products/cards、#products?q=關鍵字
   ========================================================= */

function renderShipmentDraw() {
  const page = $('#page-draw');
  page.innerHTML = '<section class="panel auth-box"><h1 class="page-title">出貨抽獎</h1><div id="shipment-draw-content" aria-live="polite"></div></section>';
  if (!shipmentDrawCode) {
    $('#shipment-draw-content').textContent = '請掃描包裹內的抽獎 QR Code。';
    return;
  }
  loadShipmentDraw('status');
}

async function loadShipmentDraw(operation, button) {
  const content = $('#shipment-draw-content');
  if (!content) return;
  if (button) button.disabled = true;
  const code = shipmentDrawCode;
  const auth = state.pendingSignup ? { ticket: state.pendingSignup.ticket } : { token: state.sessionToken };
  const message = document.createElement('p');
  message.textContent = '處理中，請稍候…';
  content.replaceChildren(message);
  try {
    const result = await callApi({ action: 'shipmentPrize', operation, code, ...auth });
    if (!content.isConnected || code !== shipmentDrawCode) return;
    if (result.claimId) {
      content.innerHTML = '<p>已確認領取 <strong>' + escapeHtml(result.prize) +
        '</strong></p><p>領獎單號：' + escapeHtml(result.claimId) +
        '</p><p>處理狀態：' + escapeHtml(result.status) + '</p>';
    } else if (result.prize) {
      const action = state.pendingSignup
        ? '<a class="btn btn-primary btn-block" href="#member">完成會員註冊，繼續領獎</a>'
        : '<button type="button" class="btn btn-primary btn-block" data-action="claim-shipment-prize">確認領獎</button>';
      content.innerHTML = '<p>你抽中了 <strong>' + escapeHtml(result.prize) + '</strong></p>' + action;
    } else {
      content.innerHTML = '<p>這張出貨抽獎碼可以使用。</p><button type="button" class="btn btn-primary btn-block" data-action="draw-shipment-prize">開始抽獎</button>';
    }
  } catch (err) {
    if (!content.isConnected || code !== shipmentDrawCode) return;
    message.textContent = err.message;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn btn-light btn-block';
    retry.textContent = err.expired ? '重新驗證 LINE' : '重新查詢結果';
    if (err.expired) {
      retry.onclick = () => { location.href = 'https://liff.line.me/' + encodeURIComponent(APP_LINE_CONFIG.liffId) + '?draw=' + encodeURIComponent(code); };
    } else {
      retry.dataset.action = 'retry-shipment-prize';
    }
    content.appendChild(retry);
  }
}

// 實體中獎券：只用後端驗證過的獎項；網址內容不直接當成中獎證明。
function renderCardClaim(_, params = new URLSearchParams()) {
  cardClaimCredential = params.get('code') || params.get('credential') || '';
  const page = $('#page-card-claim');
  page.innerHTML = '<section class="panel auth-box"><h1 class="page-title">刮卡領獎</h1><div id="card-claim-content" aria-live="polite"></div></section>';
  const content = $('#card-claim-content');
  if (!validCardCredential(cardClaimCredential)) { content.textContent = '領獎網址不完整，請重新掃描卡片上的 QR Code。'; return; }
  if (state.pendingSignup) {
    state.pendingSignup.returnHash = cardClaimHash();
    content.innerHTML = '<p>請完成會員註冊，再確認這張刮卡的獎項。</p><a class="btn btn-primary btn-block" href="#member">完成會員註冊</a>'; return;
  }
  if (!currentMember() || !state.sessionToken) {
    content.innerHTML = '<p>請使用 LINE 登入，確認這張刮卡的獎項。首次登入需完成會員註冊。</p><button class="btn-social btn-line" data-action="sign-in">'+LINE_ICON+'使用 LINE 登入領獎</button>'; return;
  }
  loadCardClaim('status');
}
async function loadCardClaim(operation) {
  if (cardClaimBusy) return;
  const content = $('#card-claim-content'), credential = cardClaimCredential;
  if (!content || !validCardCredential(credential)) return;
  cardClaimBusy = true;
  content.textContent = operation === 'claim' ? '正在確認領取，請稍候…' : '正在查詢獎項…';
  try {
    const result = await callApi({action:'cardClaim', operation, credential, token:state.sessionToken});
    if (!content.isConnected || credential !== cardClaimCredential) return;
    if (result.status === 'already_claimed') { content.textContent = '此獎券已領取。如有疑問，請聯絡 LINE 客服。'; return; }
    if (!['available','claimed'].includes(result.status) || !result.prize?.name) throw new Error('無法確認獎項，請重新查詢。');
    // 序號僅供顯示；領獎權限與獎項皆由伺服器驗證，不能由前端更改。
    let serial = result.serial || '';
    try { const bytes=Uint8Array.from(atob(credential.split('.')[0].replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));const p=JSON.parse(new TextDecoder().decode(bytes));if(p[0]===2)serial=p[6]; } catch (_) {}
    content.innerHTML = (serial ? '<p>刮卡序號：<strong>'+escapeHtml(serial)+'</strong></p>' : '') +
      '<p>獎項：<strong>'+escapeHtml(result.prize.name)+'</strong></p>' +
      (result.status === 'claimed' ? '<p role="status">已完成領獎登記</p><p>領獎單號：'+escapeHtml(result.claimId)+'</p><p class="note">實際交付請依店家通知；需要協助可聯絡 LINE 客服。</p>' : '<p>請核對獎項，再按下確認領取。</p><button class="btn btn-primary btn-block" data-action="claim-card">確認領取獎品</button>');
  } catch (err) {
    if (!content.isConnected || credential !== cardClaimCredential) return;
    if (err.expired) clearSession();
    content.innerHTML = '<p role="alert">'+escapeHtml(err.message)+'</p>' + (err.expired ? '<button class="btn-social btn-line" data-action="sign-in">使用 LINE 重新登入</button>' : '<button class="btn btn-light btn-block" data-action="retry-card">重新查詢領獎結果</button>');
  } finally { cardClaimBusy = false; }
}

const PAGES = {
  'card-claim': renderCardClaim,
  locations: renderStationMap,
  home: renderHome,
  events: renderEvents,
  products: renderProducts,
  winners: renderWinners,
  mini: renderMini,
  order: renderOrder,
  pickup: renderPickup,
  member: renderMember,
  draw: renderShipmentDraw,
};

/* ---------- 商品：從 Google 試算表「商品」工作表讀取 ---------- */

// 試算表的資料由人工輸入，這裡先清理、跳脫，畫面各處就能直接使用
function normalizeProduct(raw) {
  const id = String(raw.id ?? '').trim();
  const price = Number(raw.price);
  if (!/^[\w-]{1,40}$/.test(id) || !raw.name || !(price > 0)) return null;
  const categoryName = String(raw.category ?? '').trim();
  const category = CATEGORIES.find((c) => c.name === categoryName || c.id === categoryName);
  const image = String(raw.image ?? '').trim();
  return {
    id,
    name: escapeHtml(String(raw.name).trim()),
    price,
    category: category?.id ?? '',
    tag: escapeHtml(String(raw.tag ?? '').trim()),
    hot: raw.hot === true,
    emoji: escapeHtml(String(raw.emoji ?? '').trim() || category?.emoji || '🎁'),
    image: /^https:\/\//.test(image) ? escapeHtml(image) : '',
    desc: escapeHtml(String(raw.desc ?? '').trim()),
  };
}

async function loadProducts() {
  if (!ORDER_API_URL) return;
  let result;
  try {
    const res = await fetch(`${ORDER_API_URL}?action=products`);
    result = await res.json();
  } catch {
    return; // 讀不到就沿用快取
  }
  if (!result.ok || !Array.isArray(result.products)) return;
  PRODUCTS = result.products.map(normalizeProduct).filter(Boolean);
  try {
    localStorage.setItem(STORAGE_PREFIX + 'products', JSON.stringify(PRODUCTS));
  } catch {
    // 存不了快取沒關係
  }
  refreshProductViews();
}

// 商品更新後重畫有商品的地方；結帳頁只更新金額，避免清掉客人已填的資料
function refreshProductViews() {
  renderDrawer();
  updateCartBadge();
  renderCartDrawer();
  const [path, query = ''] = location.hash.slice(1).split('?');
  const [page, param] = path.split('/');
  if (!Object.hasOwn(PAGES, page) || page === 'home' || page === 'products') {
    // 不呼叫 route()：避免關掉客人剛打開的購物車、捲回頂端
    clearInterval(carouselTimer);
    const name = Object.hasOwn(PAGES, page) ? page : 'home';
    PAGES[name](param && decodeURIComponent(param), new URLSearchParams(query));
  } else if (page === 'order' && !$('#page-order').hidden) {
    renderOrder();
  } else if (page === 'pickup' && $('#pickup-summary')) {
    renderPickupSummary();
  }
}

function route() {
  const [path, query = ''] = location.hash.slice(1).split('?');
  const [page, param] = path.split('/');
  const name = Object.hasOwn(PAGES, page) ? page : 'home';

  clearInterval(carouselTimer);
  closeDrawer();
  closeCart();

  document.querySelectorAll('.page').forEach((el) => {
    el.hidden = el.id !== `page-${name}`;
  });
  document.querySelectorAll('.main-nav a').forEach((a) => {
    const active = a.dataset.page === name;
    a.classList.toggle('active', active);
    if (active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  PAGES[name](param && decodeURIComponent(param), new URLSearchParams(query));
  window.scrollTo(0, 0);
}

const ACTIONS = {
  'claim-card': () => loadCardClaim('claim'),
  'retry-card': () => loadCardClaim('status'),
  'draw-shipment-prize': el => loadShipmentDraw('draw', el),
  'claim-shipment-prize': el => loadShipmentDraw('claim', el),
  'retry-shipment-prize': el => loadShipmentDraw('status', el),
  'add-to-cart': (el) => addToCart(el.dataset.id),
  'qty': (el) => changeQty(el.dataset.id, Number(el.dataset.delta)),
  'remove-from-cart': (el) => removeFromCart(el.dataset.id),
  'open-cart': () => openCart(),
  'close-cart': closeCart,
  'event-filter': (el) => { eventFilter = el.dataset.value; renderEvents(); },
  'profit-cards': (el) => setProfitCards(el.dataset.value),
  'profit-add': (el) => changePrizeList(el.dataset.kind),
  'profit-remove': (el) => changePrizeList(el.dataset.kind, el.dataset.index),
  'profit-reset': resetProfit,
  'rng': generateNumbers,
  'open-drawer': openDrawer,
  'drawer-tab': (el) => setDrawerTab(el.dataset.id),
  'close-drawer': closeDrawer,
  'line-entry': openLineEntry,
  'edit-member': () => { if (currentMember()) { memberEditing = true; renderMember(); } },
  'cancel-member-edit': () => { if (!memberEditSaving) { memberEditing = false; renderMember(); } },
  'sign-in': signIn,
  'cancel-signup': cancelSignup,
  'select-county': selectSignupCounty,
  'replay-county-claw': replaySignupCountyClaw,
  'confirm-signup-county': confirmSignupCounty,
  'county-map-reset': resetSignupCountyMap,
  'county-map-zoom-in': () => zoomSignupCountyMap(.7),
  'county-map-zoom-out': () => zoomSignupCountyMap(1.4),
  'change-signup-county': () => {
    if (!state.pendingSignup) return;
    const form = $('#signup-form');
    if (form?.querySelector('[type="submit"]').disabled) return;
    state.pendingSignup.draft = Object.fromEntries(['name', 'phone', 'email', 'shopee'].map(key => [key, form.elements[key].value]));
    state.pendingSignup.detailsStep = false;
    renderMember();
  },
  'logout': logout,
  'reload-orders': () => { state.memberOrders = null; renderMember(); },
};

const FORMS = {
  'pickup-form': submitPickup,
  'profit-form': () => {}, // 邊輸入邊算，按 Enter 不必送出
  'signup-form': signUp,
  'member-edit-form': saveMemberEdit,
  'shopee-form': bindShopee,
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (el) ACTIONS[el.dataset.action]?.(el);
  // 點選單內連到目前頁面的連結時，hashchange 不會觸發，所以這裡也要關
  if (e.target.closest('.drawer a')) closeDrawer();
});

document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.county-region, .county-map-name')) {
    e.preventDefault();
    selectSignupCounty(e.target);
  }
});

document.addEventListener('submit', (e) => {
  const form = e.target;
  const handler = form.classList.contains('search') ? search : FORMS[form.id];
  if (!handler) return;
  e.preventDefault();
  handler(form);
});

document.addEventListener('change', (e) => {
  if (e.target.id !== 'winner-filter') return;
  winnerMonth = e.target.value;
  renderWinners();
  $('#winner-filter').focus();
});

// 效益試算：邊輸入邊重算
document.addEventListener('input', (e) => {
  if (e.target.closest('#profit-form')) updateProfitField(e.target);
});

// 電腦上滑鼠移到分類頁籤就切換內容
document.addEventListener('mouseover', (e) => {
  const tab = e.target.closest('.drawer-tab');
  if (tab) setDrawerTab(tab.dataset.id);
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  closeDrawer();
  closeCart();
});

window.addEventListener('hashchange', route);

renderAnnounce();
renderDrawer();
updateCartBadge();
renderCartDrawer();
route();
loadProducts();
loadRanking();
if (document.body.dataset.liffEntry !== 'true') {
  handleLineCallback().then((handled) => { if (!handled) refreshMember(); });
}
