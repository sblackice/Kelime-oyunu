/* Kelime Avı – oyun mantığı.
   Bağımlılık yok. levels.js (LOCATIONS, LEVELS, LEVELS_PER_LOCATION) ve
   build sırasında eklenen SCENES (arka plan görselleri) bu dosyadan önce yüklenir. */
(function () {
  'use strict';

  // ---------- sabitler ----------
  const HINT_COST = 100;      // Words of Wonders'ta gözlenen ipucu fiyatı
  const START_GEMS = 200;     // Words of Wonders'ta gözlenen başlangıç bakiyesi
  const FREE_TUTORIAL_HINTS = 2;
  const GIFT_EVERY = 8;       // 8 bölümde bir hediye kutusu (gözlenen çubuk)
  const GIFT_GEMS = 100;      // hediyenin içeriği WOW'da görülmedi; bu oyunun kendi tercihi
  const PRAISES = ['GÜZEL', 'SÜPER', 'HARİKA', 'MÜKEMMEL'];
  const BONUS_GEMS = 5;       // bulmacada olmayan geçerli kelime (bonus kelime) ödülü
  const TIER_GEMS = 250;      // bir seviyeyi (3 durak) bitirme ödülü
  // Ödüllü reklam: bir ipucunun (100) dörtte biri. docs/WOW-analiz-raporu.md'de ödüllü reklamın kaç elmas
  // verdiğine dair bir gözlem yok; 25 elmas ve günde en çok 10 reklam bu oyunun tercihidir
  // (reklamla günde en çok 250 elmas = 2,5 ipucu; elmasın asıl kaynağı oyun içi ödüller kalsın).
  const REWARD_GEMS = 25;
  const REWARD_DAILY_CAP = 10;
  // Puan (süre baskısı yok, kaybetmek yok):
  //   harf   = bölümdeki bulmaca kelimelerinin toplam harf sayısı
  //   taban  = harf × 10
  //   beklenen süre E = 15 sn + harf × 5 sn
  //   süre bonusu = taban × oran; oran: süre ≤ E ise 1, E ile 3E arasında doğrusal azalır, 3E ve sonrası 0
  //   ipucu cezası: ücretli her ipucu tabanın %10'u kadar süre bonusundan düşer (bonus 0'ın altına inmez)
  //   bonus kelime: bölümde bulunan her bonus kelime +20 puan
  //   bölüm puanı = taban + max(0, süre bonusu − ipucu cezası) + bonus kelime × 20
  // Puan yalnızca bir bölüm İLK kez bitirilince verilir (baştan oynamada verilmez); böylece toplam puanın
  // bir üst sınırı olur (sıralama kuralları bu sınırı denetler, bkz. docs/SIRALAMA-KURULUM.md).
  const PTS_PER_LETTER = 10;
  const PTS_BONUS_WORD = 20;
  const HINT_PENALTY = 0.1;
  const expectedMs = (letters) => (15 + letters * 5) * 1000;
  const MAX_SCORE = 200000;   // sıralamaya gönderilen en yüksek puan (240 bölümün kuramsal üst sınırı ≈185 bin)
  // Elmas paketleri: kimlikler Google Play Console'daki ürün kimlikleriyle aynıdır. Fiyatlar koda yazılmaz,
  // Google Play'den (AndroidBilling.getProducts) gelir. docs/WOW-analiz-raporu.md yalnızca Words of Wonders'ta
  // para paketleri olduğunu not eder (büyüklükleri görülmedi); Wordscapes/Word Cookies için repoda veri yok.
  // Paket büyüklükleri bu oyunun tercihidir.
  const SHOP_PACKS = [
    { id: 'gems_500', gems: 500, badge: '' },
    { id: 'gems_1200', gems: 1200, badge: '+%20' },
    { id: 'gems_2500', gems: 2500, badge: 'En popüler' },
    { id: 'gems_6500', gems: 6500, badge: 'En iyi değer' },
  ];
  // Reklam düzeni (yalnızca Android uygulamasında ya da ?reklam=demo ile açılır)
  const AD_FREE_LEVELS = 3;   // ilk 3 bölümde hiç reklam yok (oyuncu önce oyunu öğrensin)
  const INTER_MIN_LEVEL = 6;  // tam ekran reklam en erken 6. bölümden sonra
  const INTER_EVERY = 3;      // en sık 3 bölümde bir
  const INTER_MIN_GAP = 120e3; // iki tam ekran reklam arasında en az 2 dakika
  const STORE_KEY = 'kelime-avi:v1';
  const DAILY_GEMS = [20, 30, 40, 50, 60, 80, 150]; // günlük ödül: üst üste girilen 1.–7. gün
  const VERSION = window.KELIMEAVI_SURUM || '1.0.0'; // derleme sırasında yazılır (ör. 1.0.12)
  // Gizlilik politikası (Google Play'deki adresle aynı olmalı). GitHub Pages açılınca bu adreste yayınlanır.
  const PRIVACY_URL = 'https://sblackice.github.io/Kelime-oyunu/gizlilik.html';

  // ---------- mağaza köprüsü (Android → oyun) ----------
  // Android katmanı satın alma sonucunu uygulama açılırken de (geri yüklenen satın alma) bildirebilir;
  // bu yüzden köprü betiğin en başında tanımlanır. Kayıt henüz yüklenmediyse ödül sıraya alınır.
  let stateReady = false;
  const pendingGrants = [];
  const grantedTokens = new Set();
  let shopProducts = {};       // ürün kimliği → { price, title }
  window.__kelimeAviShop = {
    onProducts(json) {
      try {
        const list = typeof json === 'string' ? JSON.parse(json || '[]') : json;
        if (Array.isArray(list)) for (const p of list) if (p && typeof p.id === 'string') shopProducts[p.id] = { price: String(p.price || ''), title: String(p.title || '') };
      } catch (e) { /* bozuk liste: yok say */ }
      try { if (document.querySelector('#shop-list')) renderShopList(); } catch (e) { /* yok say */ }
    },
    // token (isteğe bağlı): Google Play satın alma anahtarı. Aynı satın alma bu oturumda iki kez bildirilirse
    // elmaslar bir kez verilir. true dönüşü Android katmanına "elmaslar kaydedildi / sıraya alındı" demektir.
    onPurchase(productId, ok, message, token) {
      if (!ok) { if (message) try { toast(String(message)); } catch (e) { /* yok say */ } return false; }
      const pack = SHOP_PACKS.find((p) => p.id === productId);
      if (!pack) return true;         // bilinmeyen ürün: hiçbir şey verme
      if (token) { if (grantedTokens.has(String(token))) return true; grantedTokens.add(String(token)); }
      if (!stateReady) { pendingGrants.push(pack); return true; }
      grantPack(pack);
      return true;
    },
  };

  // ---------- yardımcılar ----------
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const T = (ms) => (REDUCED ? Math.min(ms, 60) : ms);
  const up = (s) => s.toLocaleUpperCase('tr-TR');
  const chars = (s) => Array.from(s);
  const sceneUrl = (id) => (window.SCENES && SCENES[id]) || '';
  const locOf = (levelNo) => Math.min(LOCATIONS.length - 1, Math.floor((levelNo - 1) / LEVELS_PER_LOCATION));
  const tierOfLoc = (loc) => Math.max(0, TIERS.findIndex((t) => t.locs.includes(loc)));

  // ---------- durum ----------
  function defaultState() {
    return { v: 1, level: 1, completed: 0, gems: START_GEMS, bonus: 0, daily: { day: '', streak: 0 }, freeHints: 0, tut: {}, cards: [], sound: true, haptics: true, cur: null, updatedAt: 0, score: 0, scored: 0, adDay: { day: '', n: 0 } };
  }
  function sanitize(d) {
    const s = defaultState();
    if (!d || typeof d !== 'object' || d.v !== 1) return s;
    const num = (x, def, min, max) => (Number.isFinite(x) ? Math.min(max, Math.max(min, Math.floor(x))) : def);
    s.level = num(d.level, 1, 1, LEVELS.length + 1);
    s.completed = num(d.completed, 0, 0, 1e7);
    s.gems = num(d.gems, START_GEMS, 0, 1e7);
    s.bonus = num(d.bonus, 0, 0, 1e7);
    if (d.daily && typeof d.daily.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.daily.day)) s.daily = { day: d.daily.day, streak: num(d.daily.streak, 1, 1, DAILY_GEMS.length) };
    s.freeHints = num(d.freeHints, 0, 0, 99);
    s.tut = d.tut && typeof d.tut === 'object' ? { ...d.tut } : {};
    s.cards = Array.isArray(d.cards) ? d.cards.filter((c) => LOCATIONS.some((l) => l.id === c)) : [];
    s.sound = d.sound !== false;
    s.haptics = d.haptics !== false;
    s.updatedAt = Number.isFinite(d.updatedAt) ? d.updatedAt : 0;
    s.score = num(d.score, 0, 0, 1e9);
    s.scored = num(d.scored, 0, 0, LEVELS.length);
    if (d.adDay && typeof d.adDay.day === 'string') s.adDay = { day: d.adDay.day, n: num(d.adDay.n, 0, 0, 999) };
    const c = d.cur;
    if (c && c.n === s.level && Array.isArray(c.found) && Array.isArray(c.rev) && Array.isArray(c.order)) {
      const L = LEVELS[s.level - 1];
      const okOrder = L && c.order.length === L.letters.length && c.order.every((i) => Number.isInteger(i) && i >= 0 && i < L.letters.length) && new Set(c.order).size === c.order.length;
      // Bölümler güncellenmiş olabilir: kayıtlı kelimeler bu bölüme ait değilse yarım kalan bölüm baştan başlar
      const okFound = L && c.found.every((w) => L.words.some((p) => p.w === w));
      if (okOrder && okFound) {
        s.cur = {
          n: c.n,
          found: [...new Set(c.found)],
          rev: c.rev.filter((k) => typeof k === 'string' && /^\d+,\d+$/.test(k)),
          order: c.order.slice(),
          bonus: Array.isArray(c.bonus) ? [...new Set(c.bonus.filter((w) => (L.x || []).includes(w)))] : [],
          t: num(c.t, 0, 0, 864e5),   // bölümde geçen süre (ms), uygulama arka plandayken saymaz
          h: num(c.h, 0, 0, 999),     // ücretli ipucu sayısı (puan hesabı için)
        };
      }
    }
    return s;
  }
  let S = defaultState();

  // ---------- kayıt: tarayıcı + (varsa) hesaba bağlı bulut ----------
  function loadLocal() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function saveLocal() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* gizli pencere vb. */ }
  }
  let cloudRef = null, cloudBusy = false, cloudAgain = false, cloudTimer = null;
  function save() {
    S.updatedAt = Date.now();
    saveLocal();
    clearTimeout(cloudTimer);
    cloudTimer = setTimeout(cloudPush, 900);
  }
  async function cloudPush() {
    if (!cloudRef) return;
    if (cloudBusy) { cloudAgain = true; return; }
    cloudBusy = true;
    try {
      await cloudRef.set({ state: JSON.parse(JSON.stringify(S)) });
    } catch (e) {
      const code = e && e.code;
      if (code && code !== 'unavailable' && code !== 'resource_exhausted') cloudRef = null;
    }
    cloudBusy = false;
    if (cloudAgain) { cloudAgain = false; cloudPush(); }
  }
  async function cloudInit() {
    try {
      const c = window.claude;
      if (!c || typeof c.use !== 'function') return;
      const [db, user] = await Promise.all([c.use('db'), c.use('user')]);
      if (!db || !user) return;
      const id = await user.id();
      if (!id) return;
      const ref = db.doc('data/users/' + id + '/progress');
      const snap = await ref.get();
      cloudRef = ref;
      const remote = snap && snap.exists ? snap.data() : null;
      const rs = remote && remote.state;
      if (rs && rs.v === 1 && (rs.updatedAt || 0) > (S.updatedAt || 0) && (screen === 'home' || screen === 'loading')) {
        S = sanitize(rs);
        saveLocal();
        if (screen === 'home') renderHome();
      } else if (!rs || (S.updatedAt || 0) > (rs.updatedAt || 0)) {
        cloudPush();
      }
    } catch (e) { cloudRef = null; }
  }

  // ---------- reklamlar ----------
  // Android uygulamasında gerçek reklamlar yerel (native) katmanda gösterilir; bu bölüm yalnızca
  // "ne zaman" gösterileceğine karar verir. Tarayıcıda adresin sonuna ?reklam=demo eklenirse
  // reklam yerleri gri kutularla gösterilir (tasarımı görmek ve otomatik test için).
  const Ads = (() => {
    const native = window.AndroidAds || null;
    let demo = false;
    try { demo = !native && /[?&]reklam=demo\b/.test(location.search); } catch (e) { /* yok say */ }
    const enabled = !!native || demo;
    let lastInter = Date.now();
    let lastInterLevel = 0;
    let waiting = null;          // tam ekran reklam kapanınca çözülecek söz (promise)
    let bannerOn = false;
    const log = [];              // test için: gösterilen reklamlar

    function settle(value) { const w = waiting; waiting = null; if (w) { clearTimeout(w.timer); w.resolve(value); } }
    function wait(ms) {
      return new Promise((resolve) => { waiting = { resolve, timer: setTimeout(() => settle(false), ms) }; });
    }
    function demoOverlay(kind) {
      return new Promise((resolve) => {
        const el = document.createElement('div');
        el.className = 'ad-full';
        el.id = 'ad-full';
        el.innerHTML = `<div class="ad-full-box"><small>REKLAM (deneme)</small><b>${kind === 'rewarded' ? 'Ödüllü video reklam' : 'Tam ekran reklam'}</b>
          <p>Gerçek uygulamada burada Google reklamı görünür.</p><button class="btn-plain" id="ad-full-close">${kind === 'rewarded' ? 'Videoyu bitir' : 'Kapat'}</button></div>`;
        document.body.appendChild(el);
        el.querySelector('#ad-full-close').addEventListener('click', () => { el.remove(); resolve(true); });
      });
    }
    function banner(show) {
      show = !!show && enabled;
      if (show === bannerOn) return;
      bannerOn = show;
      if (native) { try { native.setBanner(show); } catch (e) { /* yok say */ } }
      else if (demo) { document.documentElement.classList.toggle('ad-banner-on', show); window.dispatchEvent(new Event('resize')); }
    }
    async function interstitial(completed) {
      if (!enabled || completed < INTER_MIN_LEVEL) return false;
      if (completed - lastInterLevel < INTER_EVERY || Date.now() - lastInter < INTER_MIN_GAP) return false;
      let shown = false;
      if (native) {
        try { shown = !!native.showInterstitial(); } catch (e) { shown = false; }
        if (shown) await wait(180e3);
      } else { shown = true; await demoOverlay('interstitial'); }
      if (shown) { lastInter = Date.now(); lastInterLevel = completed; log.push('interstitial@' + completed); }
      return shown;
    }
    function rewardedReady() {
      if (demo) return true;
      try { return !!(native && native.isRewardedReady()); } catch (e) { return false; }
    }
    async function rewarded() {
      if (!enabled) return false;
      let earned = false;
      if (native) {
        let started = false;
        try { started = !!native.showRewarded(); } catch (e) { started = false; }
        if (started) earned = await wait(300e3);
      } else earned = await demoOverlay('rewarded');
      if (earned) { lastInter = Date.now(); log.push('rewarded'); }
      return !!earned;
    }
    // Android katmanı bu işlevleri çağırır
    window.__kelimeAviAds = {
      onInterstitialClosed: () => settle(true),
      onRewardedClosed: (earned) => settle(!!earned),
    };
    return {
      enabled, demo, banner, interstitial, rewarded, rewardedReady, log,
      privacyRequired: () => { try { return !!(native && native.isPrivacyOptionsRequired()); } catch (e) { return false; } },
      showPrivacy: () => { try { native && native.showPrivacyOptions(); } catch (e) { /* yok say */ } },
      testClock: (ms) => { lastInter -= ms; },
    };
  })();

  // ---------- ses (Web Audio ile üretilen, dosyasız efektler) ----------
  const Sound = (() => {
    let ctx = null, master = null;
    function ensure() {
      if (!S.sound) return null;
      try {
        if (!ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          ctx = new AC();
          master = ctx.createGain();
          master.gain.value = 0.55;
          master.connect(ctx.destination);
        }
        if (ctx.state === 'suspended') ctx.resume();
        return ctx;
      } catch (e) { return null; }
    }
    function tone(freq, start, dur, type, vol) {
      const c = ensure();
      if (!c) return;
      const t = c.currentTime + start;
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master);
      o.start(t); o.stop(t + dur + 0.05);
    }
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];
    return {
      unlock: () => ensure(),
      tap: (i) => tone(scale[Math.min(i, scale.length - 1)], 0, 0.13, 'triangle', 0.22),
      good: () => [659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.07, 0.24, 'triangle', 0.2)),
      bad: () => { tone(196, 0, 0.12, 'square', 0.06); tone(155.56, 0.09, 0.18, 'square', 0.06); },
      already: () => { tone(587.33, 0, 0.1, 'sine', 0.14); tone(587.33, 0.13, 0.1, 'sine', 0.14); },
      hint: () => [1318.5, 1567.98, 2093].forEach((f, i) => tone(f, i * 0.05, 0.2, 'sine', 0.13)),
      win: () => [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.11, 0.32, 'triangle', 0.18)),
      click: () => tone(880, 0, 0.06, 'sine', 0.1),
      gift: () => [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => tone(f, i * 0.09, 0.38, 'sine', 0.16)),
    };
  })();
  function buzz(ms) {
    if (!S.haptics || !navigator.vibrate) return;
    try { navigator.vibrate(ms); } catch (e) { /* desteklenmiyor */ }
  }

  // ---------- ekranlar ----------
  let screen = 'loading';
  const SCREENS = { loading: '#scr-loading', home: '#scr-home', game: '#scr-game', complete: '#scr-complete', end: '#scr-end' };
  function showScreen(name) {
    for (const [k, sel] of Object.entries(SCREENS)) {
      const el = $(sel);
      if (k === name) {
        el.hidden = false;
        requestAnimationFrame(() => el.classList.remove('out'));
      } else if (!el.hidden) {
        el.classList.add('out');
        setTimeout(() => { if (screen !== k) el.hidden = true; }, 360);
      }
    }
    screen = name;
    $('#app').classList.toggle('dim-bg', name === 'complete' || name === 'end');
    Ads.banner(name !== 'loading' && S.completed >= AD_FREE_LEVELS);
  }

  let bgFront = 'a', bgScene = '';
  function setBackground(id) {
    if (bgScene === id) return;
    bgScene = id;
    const next = bgFront === 'a' ? 'b' : 'a';
    const nEl = $('#bg-' + next), oEl = $('#bg-' + bgFront);
    nEl.style.backgroundImage = `url("${sceneUrl(id)}")`;
    nEl.style.opacity = '1';
    oEl.style.opacity = '0';
    bgFront = next;
  }

  let shownGems = START_GEMS;
  function updateGems(bump) {
    for (const el of $$('[data-gems] span')) el.textContent = String(shownGems);
    if (bump) for (const el of $$('[data-gems]')) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }

  // ---------- ana ekran ----------
  function renderHome() {
    shownGems = S.gems;
    updateGems(false);
    $('#home-count').textContent = String(S.completed);
    $('#home-ver').textContent = 'sürüm ' + VERSION;
    $('#btn-play').textContent = S.level <= LEVELS.length ? `BÖLÜM ${S.level}` : 'BAŞTAN OYNA';
    const loc = locOf(S.level);
    const tier = tierOfLoc(loc);
    const done = S.level > LEVELS.length ? LEVELS_PER_LOCATION : (S.level - 1) % LEVELS_PER_LOCATION;
    $('#home-tier-name').textContent = `SEVİYE ${tier + 1} · ${up(TIERS[tier].name)}`;
    $('#home-tier-loc').textContent = `${LOCATIONS[loc].name} · ${done}/${LEVELS_PER_LOCATION}`;
    $('#home-journey').classList.remove('zoom-out');
  }
  function showHome() {
    Clock.flush();   // bölüm süresi kaydedilsin
    clearLevelTimers();
    hideTutorial();
    setBackground('kizkulesi');
    renderHome();
    showScreen('home');
    maybeDaily();
  }

  // ---------- günlük ödül ----------
  const dayStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = () => dayStr(new Date());
  // Günde bir kez, ana ekrana gelince verilir. Dün de alındıysa seri 1 artar (7'den sonra 1'e döner);
  // gün atlandıysa seri baştan başlar. İlk 3 bölümde (oyun öğrenilirken) gösterilmez.
  function maybeDaily() {
    if (S.completed < AD_FREE_LEVELS || S.daily.day === today()) return;
    const y = new Date(); y.setDate(y.getDate() - 1);
    const streak = S.daily.day === dayStr(y) ? (S.daily.streak % DAILY_GEMS.length) + 1 : 1;
    const reward = DAILY_GEMS[streak - 1];
    const before = S.gems;
    S.daily = { day: today(), streak };
    S.gems += reward;
    save();
    setTimeout(() => {
      if (screen !== 'home' || !$('#modal').hidden) { shownGems = S.gems; updateGems(false); return; }
      shownGems = before;
      updateGems(false);
      dailyModal(streak, reward).then(() => { shownGems = S.gems; updateGems(true); });
    }, T(450));
  }

  // ---------- bölüm ----------
  let L = null;                 // geçerli bölüm tanımı
  let cells = new Map();        // "r,c" -> {el, ch, words:Set, state}
  let words = [];               // [{w, keys, found}]
  let letterEls = [];           // harf indeksi -> eleman
  let centers = [];             // harf indeksi -> {x, y}
  let letterSize = 60;
  let sel = [];                 // seçili harf indeksleri
  let dragging = false, lastPt = null;
  let busy = false;
  let completing = false;      // bölüm bitiş akışı çalışıyor mu
  let levelTimers = [];
  let tutMode = null;           // 'first' | 'hint' | 'shuffle' | null

  function clearLevelTimers() { levelTimers.forEach(clearTimeout); levelTimers = []; }

  // ---------- bölüm süresi ----------
  // Süre yalnızca oyun ekranı açıkken, pencere/reklam/tam ekran yokken ve uygulama ön plandayken ilerler.
  // Geçen süre S.cur.t'de (ms) tutulur; uygulama kapanıp açılınca kaldığı yerden devam eder.
  const fmtTime = (ms) => { const sec = Math.floor(ms / 1000); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
  const Clock = (() => {
    let last = Date.now(), lastSave = 0, shown = '', dirty = false, shownBonus = '';
    const running = () => screen === 'game' && !completing && S.cur && L && S.cur.n === L.n &&
      $('#modal').hidden && !$('#ad-full') && !document.hidden && document.visibilityState !== 'hidden';
    function draw() {
      const el = $('#lvl-time');
      const txt = fmtTime((S.cur && S.cur.t) || 0);
      if (el && txt !== shown) { el.textContent = txt; shown = txt; }
      drawBonus();
    }
    // Süre çerçevesinin rengi puan formülündeki süre bonusunu gösterir (yalnızca görünüm; süre hesabı değişmez):
    // yeşil = tam bonus (t ≤ E), sarı = bonus azalıyor (E..3E), gri = bonus bitti.
    const BONUS_TITLE = { full: 'Hızlı bitir, bonus puan kazan!', dec: 'Acele et, bonus puan azalıyor!', none: 'Süre bonusu bitti. Acele etme, keyfini çıkar!' };
    function drawBonus() {
      const pill = $('#time-pill');
      if (!pill || !L) return;
      const E = expectedMs(L.words.reduce((a, p) => a + chars(p.w).length, 0));
      const t = (S.cur && S.cur.t) || 0;
      const b = t <= E ? 'full' : t < 3 * E ? 'dec' : 'none';
      if (b === shownBonus) return;
      const changed = shownBonus !== '';
      shownBonus = b;
      pill.dataset.bonus = b;
      pill.title = BONUS_TITLE[b];
      if (changed) { pill.classList.remove('pulse'); void pill.offsetWidth; pill.classList.add('pulse'); }
    }
    function tick() {
      const now = Date.now();
      // Aradaki süre 1,5 sn'den uzunsa (telefon uyudu, sekme donduruldu) sayılmaz
      const dt = now - last;
      last = now;
      if (!running() || dt <= 0 || dt > 1500) return;
      S.cur.t = Math.min(864e5, (S.cur.t || 0) + dt);
      dirty = true;
      draw();
      if (now - lastSave > 5000) flush();
    }
    // Yalnızca süre gerçekten ilerlediyse yazar (başka sekmede değişen kaydı boş yere ezmesin)
    function flush() { if (dirty && S.cur) { dirty = false; lastSave = Date.now(); saveLocal(); } }
    setInterval(tick, 250);
    window.addEventListener('pagehide', () => flush());
    document.addEventListener('visibilitychange', () => {
      tick();
      last = Date.now();
      if (document.hidden) flush();
    });
    return { reset() { last = Date.now(); shown = ''; shownBonus = ''; dirty = false; draw(); }, draw, tick, flush };
  })();

  // Bölüm puanı (formül en üstteki sabitlerin yanında açıklandı)
  function levelScore(level, cur) {
    const letters = level.words.reduce((a, p) => a + chars(p.w).length, 0);
    const base = letters * PTS_PER_LETTER;
    const E = expectedMs(letters);
    const t = Math.max(0, (cur && cur.t) || 0);
    const ratio = t <= E ? 1 : t >= 3 * E ? 0 : (3 * E - t) / (2 * E);
    const timeBonus = Math.round(base * ratio);
    const penalty = Math.round(base * HINT_PENALTY * ((cur && cur.h) || 0));
    const bonusWords = ((cur && cur.bonus) || []).length * PTS_BONUS_WORD;
    return { base, timeBonus: Math.max(0, timeBonus - penalty), bonusWords, total: base + Math.max(0, timeBonus - penalty) + bonusWords, t };
  }
  const fmtNum = (n) => Number(n || 0).toLocaleString('tr-TR');
  function later(fn, ms) { levelTimers.push(setTimeout(fn, ms)); }

  function startLevel() {
    clearLevelTimers();
    hideTutorial();
    if (S.level > LEVELS.length) { showEnd(); return; }
    L = LEVELS[S.level - 1];
    if (!S.cur || S.cur.n !== L.n) S.cur = { n: L.n, found: [], rev: [], order: L.letters.map((_, i) => i), bonus: [], t: 0, h: 0 };
    if (!Array.isArray(S.cur.bonus)) S.cur.bonus = [];
    if (!Number.isFinite(S.cur.t)) S.cur.t = 0;
    if (!Number.isFinite(S.cur.h)) S.cur.h = 0;
    Clock.reset();
    $('#lvl-label').textContent = `BÖLÜM ${L.n}`;
    if (L.n === 3 && !S.tut.hintGiven) { S.freeHints += FREE_TUTORIAL_HINTS; S.tut.hintGiven = true; }
    busy = false;
    completing = false;
    sel = [];
    $('#scr-game').classList.remove('leaving');
    setBackground(LOCATIONS[L.loc].id);
    buildBoard();
    buildWheel();
    $('#btn-shuffle').hidden = L.n === 1;
    shownGems = S.gems;
    updateGems(false);
    updateHintBtn();
    showScreen('game');
    requestAnimationFrame(() => { layoutAll(); maybeTutorial(); });
    // Son kelime bulunduktan sonra uygulama kapandıysa bölüm tamamlanmamış kalırdı: kaldığı yerden bitir
    recoverFinishedLevel();
    save();
  }

  // Tüm harfleri açılmış ama bölüm bitmemişse (ör. son kelimeden hemen sonra uygulama kapandı) bölümü tamamla
  function recoverFinishedLevel() {
    if (!L || completing) return;
    let changed = false;
    for (const ws of words) {
      if (!ws.found && ws.keys.every((k) => cells.get(k).state !== 'empty')) {
        ws.found = true;
        if (!S.cur.found.includes(ws.w)) S.cur.found.push(ws.w);
        ws.keys.forEach((k) => setCell(k, 'found'));
        changed = true;
      }
    }
    if (changed) save();
    if (words.length && words.every((ws) => ws.found)) later(() => { if (screen === 'game' && !completing) levelComplete(); }, T(700));
  }

  function buildBoard() {
    const board = $('#board');
    board.innerHTML = '';
    cells = new Map();
    words = [];
    L.words.forEach((p, wi) => {
      const keys = [];
      chars(p.w).forEach((ch, k) => {
        const r = p.d === 'v' ? p.r + k : p.r;
        const c = p.d === 'h' ? p.c + k : p.c;
        const key = r + ',' + c;
        let cell = cells.get(key);
        if (!cell) {
          const el = document.createElement('div');
          el.className = 'cell';
          el.dataset.key = key;
          board.appendChild(el);
          cell = { el, ch, r, c, words: new Set(), state: 'empty' };
          cells.set(key, cell);
        }
        cell.words.add(wi);
        keys.push(key);
      });
      words.push({ w: p.w, keys, found: S.cur.found.includes(p.w) });
    });
    for (const ws of words) if (ws.found) ws.keys.forEach((k) => setCell(k, 'found'));
    for (const k of S.cur.rev) { const c = cells.get(k); if (c && c.state === 'empty') setCell(k, 'hint'); }
  }

  function setCell(key, state, anim) {
    const cell = cells.get(key);
    if (!cell) return;
    cell.state = state;
    cell.el.classList.remove('hint', 'found', 'outlined');
    if (state !== 'empty') cell.el.classList.add(state);
    cell.el.textContent = state === 'empty' ? '' : cell.ch;
    if (anim) { cell.el.classList.remove('pop'); void cell.el.offsetWidth; cell.el.classList.add('pop'); }
  }

  function layoutBoard() {
    if (!L) return;
    const wrap = $('#board-wrap');
    const cs = getComputedStyle(wrap);
    const W = wrap.clientWidth - 8;
    const H = wrap.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const gapRatio = 0.09;
    const byW = W / (L.cols + (L.cols - 1) * gapRatio);
    const byH = H / (L.rows + (L.rows - 1) * gapRatio);
    const size = Math.max(22, Math.floor(Math.min(byW, byH, 68)));
    const gap = Math.max(3, Math.round(size * gapRatio));
    const board = $('#board');
    board.style.width = L.cols * size + (L.cols - 1) * gap + 'px';
    board.style.height = L.rows * size + (L.rows - 1) * gap + 'px';
    for (const cell of cells.values()) {
      const st = cell.el.style;
      st.width = st.height = size + 'px';
      st.left = cell.c * (size + gap) + 'px';
      st.top = cell.r * (size + gap) + 'px';
      st.fontSize = Math.round(size * 0.56) + 'px';
    }
  }

  // ---------- harf çemberi ----------
  function buildWheel() {
    const wheel = $('#wheel');
    $$('.letter', wheel).forEach((e) => e.remove());
    letterEls = L.letters.map((ch) => {
      const el = document.createElement('div');
      el.className = 'letter';
      el.textContent = ch;
      el.setAttribute('aria-hidden', 'true');
      wheel.insertBefore(el, $('#btn-shuffle'));
      return el;
    });
    clearSelection();
  }

  function layoutWheel() {
    if (!L) return;
    const stage = $('#stage');
    const D = Math.max(170, Math.floor(Math.min(stage.clientWidth * 0.8, 300, stage.clientHeight - 66)));
    $('#app').style.setProperty('--wheel', D + 'px');
    const n = L.letters.length;
    letterSize = D * (n <= 3 ? 0.3 : n === 4 ? 0.28 : n === 5 ? 0.25 : n === 6 ? 0.225 : 0.205);
    const R = D / 2 - letterSize * 0.66;
    centers = [];
    S.cur.order.forEach((letterIdx, pos) => {
      const a = -Math.PI / 2 + (pos * 2 * Math.PI) / n;
      const x = D / 2 + R * Math.cos(a);
      const y = D / 2 + R * Math.sin(a);
      centers[letterIdx] = { x, y };
      const st = letterEls[letterIdx].style;
      st.left = x + 'px';
      st.top = y + 'px';
      st.width = st.height = letterSize + 'px';
      st.fontSize = Math.round(letterSize * 0.66) + 'px';
    });
    const svg = $('#wheel-lines');
    svg.setAttribute('viewBox', `0 0 ${D} ${D}`);
    drawLines();
  }

  function layoutAll() { layoutWheel(); layoutBoard(); }

  function localPoint(e) {
    const r = $('#wheel').getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function hitLetter(pt, factor) {
    let best = -1, bestD = Infinity;
    centers.forEach((c, i) => {
      const d = Math.hypot(pt.x - c.x, pt.y - c.y);
      if (d < letterSize * factor && d < bestD) { best = i; bestD = d; }
    });
    return best;
  }
  function onSelChange() {
    letterEls.forEach((el, i) => el.classList.toggle('on', sel.includes(i)));
    const pv = $('#preview');
    pv.classList.remove('shake', 'launch');
    pv.innerHTML = sel.map((i) => `<span>${L.letters[i]}</span>`).join('');
    pv.classList.toggle('show', sel.length > 0);
    if (sel.length) { Sound.tap(sel.length - 1); buzz(8); }
  }
  function drawLines() {
    const svg = $('#wheel-lines');
    if (!sel.length) { svg.innerHTML = ''; return; }
    const pts = sel.map((i) => centers[i]).filter(Boolean);
    if (dragging && lastPt) pts.push(lastPt);
    const w = Math.max(6, letterSize * 0.17);
    svg.innerHTML = `<polyline points="${pts.map((p) => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ')}" fill="none" stroke="#1f4fa3" stroke-width="${w.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" opacity="0.92"/>`;
  }
  function clearSelection() {
    sel = [];
    dragging = false;
    lastPt = null;
    letterEls.forEach((el) => el.classList.remove('on'));
    drawLines();
    const pv = $('#preview');
    pv.classList.remove('show', 'shake', 'launch');
  }

  function initWheelInput() {
    const wheel = $('#wheel');
    wheel.addEventListener('pointerdown', (e) => {
      if (busy || screen !== 'game' || (tutMode && tutMode !== 'first')) return;
      Sound.unlock();
      const pt = localPoint(e);
      const i = hitLetter(pt, 0.62);
      if (i < 0) return;
      e.preventDefault();
      try { wheel.setPointerCapture(e.pointerId); } catch (err) { /* yok say */ }
      dragging = true;
      lastPt = pt;
      sel = [i];
      onSelChange();
      drawLines();
    });
    wheel.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const pt = localPoint(e);
      lastPt = pt;
      const i = hitLetter(pt, 0.5);
      if (i >= 0) {
        if (!sel.includes(i)) { sel.push(i); onSelChange(); }
        else if (sel.length > 1 && i === sel[sel.length - 2]) { sel.pop(); onSelChange(); }
      }
      drawLines();
    });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      lastPt = null;
      submit();
    };
    wheel.addEventListener('pointerup', end);
    wheel.addEventListener('pointercancel', end);
    wheel.addEventListener('lostpointercapture', end);
  }

  // Klavye: masaüstünde harf yazıp Enter ile gönderme
  function initKeyboard() {
    document.addEventListener('keydown', (e) => {
      if (screen !== 'game' || busy || !$('#modal').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
      if (tutMode && tutMode !== 'first') return;
      if (e.key === 'Enter') { if (sel.length) { e.preventDefault(); submit(); } return; }
      if (e.key === 'Backspace') { sel.pop(); onSelChange(); drawLines(); e.preventDefault(); return; }
      if (e.key === 'Escape') { clearSelection(); return; }
      if (e.key.length !== 1) return;
      let ch = up(e.key);
      const free = (c) => L.letters.findIndex((x, i) => x === c && !sel.includes(i));
      let i = free(ch);
      if (i < 0 && ch === 'İ') i = free('I');
      else if (i < 0 && ch === 'I') i = free('İ');
      if (i >= 0) { Sound.unlock(); sel.push(i); onSelChange(); drawLines(); }
    });
  }

  function submit() {
    const word = sel.map((i) => L.letters[i]).join('');
    const pv = $('#preview');
    const rects = $$('span', pv).map((s) => s.getBoundingClientRect());
    sel = [];
    letterEls.forEach((el) => el.classList.remove('on'));
    drawLines();
    if (chars(word).length < 2) { pv.classList.remove('show'); return; }
    const wi = words.findIndex((ws) => ws.w === word);
    if (wi < 0 && (L.x || []).includes(word)) { bonusWord(word); return; }
    if (wi >= 0 && !words[wi].found) acceptWord(wi, rects);
    else if (wi >= 0) {
      pv.classList.remove('show');
      Sound.already();
      for (const k of words[wi].keys) { const el = cells.get(k).el; el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
    } else rejectWord();
  }

  // Bulmacada yeri olmayan ama Türkçede var olan kelime: küçük bir elmas ödülü
  function bonusWord(word) {
    const pv = $('#preview');
    if (S.cur.bonus.includes(word)) {
      pv.classList.remove('show');
      Sound.already();
      toast('Bu bonus kelimeyi zaten buldun.');
      return;
    }
    S.cur.bonus.push(word);
    S.bonus += 1;
    S.gems += BONUS_GEMS;
    shownGems = S.gems;
    updateGems(true);
    save();
    Sound.hint();
    buzz(15);
    pv.classList.add('bonus');
    later(() => { if (!sel.length) pv.classList.remove('show'); pv.classList.remove('bonus'); }, T(650));
    toast(`Bonus kelime: ${word}  +${BONUS_GEMS} elmas` + (L.n > S.scored ? ` · +${PTS_BONUS_WORD} puan` : ''));
  }

  function rejectWord() {
    const pv = $('#preview');
    pv.classList.remove('shake'); void pv.offsetWidth; pv.classList.add('shake');
    Sound.bad();
    buzz(30);
    later(() => { if (!sel.length) pv.classList.remove('show'); pv.classList.remove('shake'); }, T(430));
  }

  async function acceptWord(wi, rects) {
    busy = true;
    const ws = words[wi];
    ws.found = true;
    S.cur.found.push(ws.w);
    save();
    Sound.good();
    buzz(15);
    const pv = $('#preview');
    pv.classList.add('launch');
    const anims = ws.keys.map((key, k) => {
      const cell = cells.get(key);
      const src = rects[k];
      const dst = cell.el.getBoundingClientRect();
      if (!src) { setCell(key, 'found', true); return Promise.resolve(); }
      const fl = document.createElement('div');
      fl.className = 'flyer';
      fl.textContent = cell.ch;
      const size = Math.max(src.height, 20);
      fl.style.width = fl.style.height = size + 'px';
      fl.style.fontSize = Math.round(size * 0.8) + 'px';
      document.body.appendChild(fl);
      const sx = src.left + src.width / 2 - size / 2, sy = src.top + src.height / 2 - size / 2;
      const dx = dst.left + dst.width / 2 - size / 2, dy = dst.top + dst.height / 2 - size / 2;
      const sc = (dst.height * 0.92) / size;
      const done = () => { fl.remove(); setCell(key, 'found', true); };
      if (!fl.animate) { done(); return Promise.resolve(); }
      const a = fl.animate(
        [{ transform: `translate(${sx}px, ${sy}px) scale(1)` }, { transform: `translate(${dx}px, ${dy}px) scale(${sc})` }],
        { duration: T(380), delay: T(k * 70), easing: 'cubic-bezier(.5, 0, .25, 1)', fill: 'forwards' }
      );
      return a.finished.then(done, done);
    });
    await Promise.all(anims);
    pv.classList.remove('show', 'launch');
    busy = false;
    afterWordFound();
  }

  function afterWordFound() {
    if (tutMode === 'first') hideTutorial();
    const remaining = words.filter((w) => !w.found);
    if (!remaining.length) { levelComplete(); return; }
    if (remaining.length === 1) {
      const target = remaining[0];
      // Words of Wonders'taki gibi: ~1,5 sn sonra kalan kelimenin yeri bir kez zıplar ve çerçevelenir
      later(() => {
        if (target.found || screen !== 'game') return;
        for (const k of target.keys) {
          const c = cells.get(k);
          c.el.classList.remove('nudge'); void c.el.offsetWidth; c.el.classList.add('nudge');
          if (c.state !== 'found') c.el.classList.add('outlined');
        }
      }, T(1500));
    }
  }

  // ---------- ipucu ve karıştırma ----------
  function updateHintBtn() {
    const free = S.freeHints > 0;
    $('#hint-badge').hidden = !free;
    $('#hint-badge').textContent = String(S.freeHints);
    $('#hint-price').hidden = free;
    $('#btn-hint').setAttribute('aria-label', free ? `İpucu: bir harf aç (${S.freeHints} ücretsiz)` : `İpucu: bir harf aç (${HINT_COST} elmas)`);
  }

  function useHint() {
    if (busy || screen !== 'game' || dragging) return;
    if (tutMode === 'hint') hideTutorial();
    Sound.unlock();
    const cand = [];
    for (const ws of words) if (!ws.found) for (const k of ws.keys) if (cells.get(k).state === 'empty' && !cand.includes(k)) cand.push(k);
    if (!cand.length) return;
    if (S.freeHints > 0) S.freeHints -= 1;
    else if (S.gems >= HINT_COST) { S.gems -= HINT_COST; S.cur.h = (S.cur.h || 0) + 1; shownGems = S.gems; updateGems(true); }
    else {
      const b = $('#btn-hint'); b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake');
      Sound.bad();
      gemsModal(true);
      return;
    }
    // Önce tek kelimeye ait hücreler (WOW'da ipucu ortak hücreyi açmadı)
    const single = cand.filter((k) => cells.get(k).words.size === 1);
    const pool = single.length ? single : cand;
    const key = pool[Math.floor(Math.random() * pool.length)];
    setCell(key, 'hint', true);
    S.cur.rev.push(key);
    Sound.hint();
    updateHintBtn();
    // Tüm harfleri açılan kelime bulunmuş sayılır
    let completedAny = false;
    for (const ws of words) {
      if (!ws.found && ws.keys.every((k) => cells.get(k).state !== 'empty')) {
        ws.found = true;
        S.cur.found.push(ws.w);
        ws.keys.forEach((k) => setCell(k, 'found', true));
        completedAny = true;
      }
    }
    save();
    if (completedAny) { Sound.good(); afterWordFound(); }
  }

  function shuffle() {
    if (busy || dragging || screen !== 'game' || L.letters.length < 2) return;
    if (tutMode === 'shuffle') hideTutorial();
    Sound.unlock();
    const prev = S.cur.order.join(',');
    let o = S.cur.order.slice();
    for (let t = 0; t < 10 && o.join(',') === prev; t++) {
      for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; }
    }
    S.cur.order = o;
    clearSelection();
    layoutWheel();
    Sound.click();
    save();
  }

  // ---------- eğitim ----------
  let tutOpts = null;
  function showTutorial(mode, text, opts) {
    tutMode = mode;
    tutOpts = opts;
    $('#tut-text').textContent = text;
    $('#tut-ok').hidden = !opts.ok;
    $('#tut').hidden = false;
    $('#app').classList.add('tut-on');
    $$('.tut-focus').forEach((e) => e.classList.remove('tut-focus'));
    (opts.focus || []).forEach((e) => e.classList.add('tut-focus'));
    positionTutorial();
  }
  function positionTutorial() {
    if (!tutMode || !tutOpts) return;
    const box = $('#tut-box');
    const appR = $('#app').getBoundingClientRect();
    const wheelR = $('#wheel').getBoundingClientRect();
    // Kutu, kelime balonunun çıkacağı yerin hemen üstünde dursun
    box.style.top = Math.max(64, wheelR.top - appR.top - 58 - box.offsetHeight) + 'px';
    const arrow = $('#tut-arrow');
    arrow.hidden = !tutOpts.arrowTo;
    if (tutOpts.arrowTo) {
      const r = tutOpts.arrowTo.getBoundingClientRect();
      arrow.style.left = r.left - appR.left - 44 + 'px';
      arrow.style.top = r.top - appR.top + r.height / 2 - 12 + 'px';
    }
  }
  function hideTutorial() {
    if (!tutMode && $('#tut').hidden) return;
    if (tutMode === 'first') S.tut.first = true;
    if (tutMode === 'hint') S.tut.hintShown = true;
    if (tutMode === 'shuffle') S.tut.shuffle = true;
    tutMode = null;
    tutOpts = null;
    $('#tut').hidden = true;
    $('#app').classList.remove('tut-on');
    $$('.tut-focus').forEach((e) => e.classList.remove('tut-focus'));
    save();
  }
  function maybeTutorial() {
    if (screen !== 'game') return;
    if (L.n === 1 && !S.tut.first && !words[0].found) {
      const first = words[0];
      showTutorial('first', `${first.w} kelimesinin harflerini birleştir.`, {
        focus: [$('#wheel'), ...first.keys.map((k) => cells.get(k).el)],
      });
    } else if (L.n === 3 && !S.tut.hintShown) {
      showTutorial('hint', 'Takılırsan İPUCU kullanabilirsin.', { ok: true, focus: [$('#btn-hint')], arrowTo: $('#btn-hint') });
    } else if (L.n === 5 && !S.tut.shuffle) {
      showTutorial('shuffle', 'Harflerin yerini değiştirmek için ortadaki karıştırma düğmesine dokun.', { ok: true, focus: [$('#wheel')] });
    }
  }

  // ---------- bölüm sonu ----------
  async function levelComplete() {
    if (completing) return;
    completing = true;
    busy = true;
    clearLevelTimers();
    const n = L.n;
    const loc = L.loc;
    const locStep = ((n - 1) % LEVELS_PER_LOCATION) + 1;
    await wait(T(380));
    const pr = $('#praise');
    pr.textContent = PRAISES[Math.floor(Math.random() * PRAISES.length)];
    pr.classList.remove('show'); void pr.offsetWidth; pr.classList.add('show');
    Sound.win();
    buzz(25);
    await wait(T(1250));
    $('#scr-game').classList.add('leaving');
    await wait(T(420));
    pr.classList.remove('show');

    const prevCompleted = S.completed;
    const prevGems = S.gems;
    // Puan: S.cur ile aynı anda (tek adımda) işlenir, böylece kurtarılan bölümde de yalnızca bir kez verilir
    const sc = levelScore(L, S.cur);
    const firstTime = n > S.scored;
    if (firstTime) { S.score = Math.min(1e9, S.score + sc.total); S.scored = n; }
    S.completed += 1;
    S.level = n + 1;
    S.cur = null;
    const giftNow = S.completed % GIFT_EVERY === 0;
    if (giftNow) S.gems += GIFT_GEMS;
    const cardNow = locStep === LEVELS_PER_LOCATION && !S.cards.includes(LOCATIONS[loc].id);
    if (cardNow) S.cards.push(LOCATIONS[loc].id);
    // Seviyenin son durağı ilk kez bittiyse seviye ödülü
    const tier = tierOfLoc(loc);
    const tierNow = cardNow && TIERS[tier].locs[TIERS[tier].locs.length - 1] === loc;
    if (tierNow) S.gems += TIER_GEMS;
    save();
    if (firstTime) Online.queueUpload();
    busy = false;
    completing = false;
    // Oyuncu bu sırada ana sayfaya döndüyse tebrik ekranını açma (ilerleme zaten kaydedildi)
    if (screen !== 'game') { if (screen === 'home') renderHome(); return; }
    await showComplete({ n, loc, locStep, prevCompleted, prevGems, giftNow, cardNow, tierNow, tier, t: sc.t, pts: firstTime ? sc.total : null });
  }

  function setBar(fillId, textId, value, max) {
    $(fillId).style.width = (Math.max(0, Math.min(max, value)) / max) * 100 + '%';
    $(textId).textContent = `${value}/${max}`;
  }
  function setLocBar(loc, value) {
    $('#loc-title').textContent = up(LOCATIONS[loc].name);
    $('#loc-thumb').style.backgroundImage = `url("${sceneUrl(LOCATIONS[loc].id)}")`;
    setBar('#loc-fill', '#loc-text', value, LEVELS_PER_LOCATION);
  }

  let completeRun = 0;
  async function showComplete(info) {
    const run = ++completeRun;
    const alive = () => run === completeRun && screen === 'complete';
    setBackground(LOCATIONS[info.loc].id);
    shownGems = info.prevGems;
    updateGems(false);
    $('#cmp-count').textContent = String(S.completed);
    $('#cmp-journey').classList.remove('zoom-out');
    const fills = [$('#gift-fill'), $('#loc-fill')];
    fills.forEach((f) => (f.style.transition = 'none'));
    setBar('#gift-fill', '#gift-text', info.prevCompleted % GIFT_EVERY, GIFT_EVERY);
    setLocBar(info.loc, info.locStep - 1);
    void fills[0].offsetWidth;
    fills.forEach((f) => (f.style.transition = ''));
    const btn = $('#btn-next');
    btn.hidden = true;
    btn.classList.remove('pulse');
    btn.textContent = `BÖLÜM ${info.n}`;
    const scEl = $('#cmp-score');
    const scText = (p) => `Süre ${fmtTime(info.t)} · ` + (info.pts == null ? 'tekrar oyun, puan yok' : `+${fmtNum(p)} puan`);
    scEl.textContent = scText(0);
    scEl.dataset.pts = info.pts == null ? '' : String(info.pts);
    showScreen('complete');
    if (info.pts != null) {
      // Puan sayarak artar
      const t0 = performance.now(), dur = REDUCED ? 1 : 900;
      const stepFn = (now) => {
        if (run !== completeRun) return;
        const k = Math.min(1, (now - t0) / dur);
        scEl.textContent = scText(Math.round(info.pts * (1 - Math.pow(1 - k, 3))));
        if (k < 1) requestAnimationFrame(stepFn);
      };
      requestAnimationFrame(stepFn);
    }

    await wait(T(550)); if (!alive()) return;
    const giftVal = S.completed % GIFT_EVERY || GIFT_EVERY;
    setBar('#gift-fill', '#gift-text', giftVal, GIFT_EVERY);
    Sound.click();
    await wait(T(500)); if (!alive()) return;
    setBar('#loc-fill', '#loc-text', info.locStep, LEVELS_PER_LOCATION);
    Sound.click();
    await wait(T(650)); if (!alive()) return;

    if (info.giftNow) {
      const gi = $('#gift-icon'); gi.classList.remove('bounce'); void gi.offsetWidth; gi.classList.add('bounce');
      await giftModal();
      shownGems = Math.min(S.gems, info.prevGems + GIFT_GEMS * 2);
      if (!info.tierNow) shownGems = S.gems;
      updateGems(true);
      fills[0].style.transition = 'none';
      setBar('#gift-fill', '#gift-text', 0, GIFT_EVERY);
      void fills[0].offsetWidth; fills[0].style.transition = '';
      if (!alive()) return;
    }
    if (info.cardNow) {
      await cardModal(info.loc, true);
      if (info.loc + 1 < LOCATIONS.length) {
        fills[1].style.transition = 'none';
        setLocBar(info.loc + 1, 0);
        void fills[1].offsetWidth; fills[1].style.transition = '';
      }
      if (!alive()) return;
    }
    if (info.tierNow) {
      await tierModal(info.tier);
      if (!alive()) return;
    }
    shownGems = S.gems;
    updateGems(false);
    btn.hidden = false;
    await wait(T(450)); if (!alive()) return;
    btn.textContent = S.level <= LEVELS.length ? `BÖLÜM ${S.level}` : 'DEVAM';
    btn.classList.remove('pulse'); void btn.offsetWidth; btn.classList.add('pulse');
  }

  let goingNext = false;
  async function goNext() {
    if (goingNext) return;
    goingNext = true;
    try {
      Sound.click();
      const run = completeRun;
      // Bölüm arası tam ekran reklam (kurallar Ads.interstitial içinde)
      await Ads.interstitial(S.completed);
      if (run !== completeRun || screen !== 'complete') return;
      if (S.level > LEVELS.length) { showEnd(); return; }
      $('#cmp-journey').classList.add('zoom-out');
      await wait(T(420));
      if (run !== completeRun || screen !== 'complete') return;
      startLevel();
    } finally { goingNext = false; }
  }

  function showEnd() {
    clearLevelTimers();
    $('#end-text').textContent = `${LOCATIONS.length} tarihî durağın ${LEVELS.length} bölümünü bitirdin. Yeni duraklar eklenene kadar bölümleri baştan oynayabilirsin.`;
    setBackground('kizkulesi');
    showScreen('end');
  }

  // ---------- pencereler ----------
  let modalResolve = null;
  // Menüden açılan pencerelerde (ve onlardan geçilenlerde) Kapat / geri / Esc menüye döner.
  let menuCtx = false, modalBack = null;
  function openModal(html, onBind) {
    const m = $('#modal');
    modalBack = menuCtx ? menuModal : null;
    // Açık bir pencere varsa onu bekleyen akış takılı kalmasın
    if (modalResolve) { const prev = modalResolve; modalResolve = null; prev(); }
    m.innerHTML = `<div class="sheet">${html}</div>`;
    m.hidden = false;
    return new Promise((resolve) => {
      modalResolve = resolve;
      if (onBind) onBind(m);
      const first = m.querySelector('[data-focus]') || m.querySelector('button');
      if (first) first.focus({ preventScroll: true });
    });
  }
  function closeModal(value) {
    menuCtx = false;
    modalBack = null;
    const m = $('#modal');
    m.hidden = true;
    m.innerHTML = '';
    const r = modalResolve;
    modalResolve = null;
    if (r) r(value);
  }
  // Oyuncunun kapatması (Kapat, geri tuşu, Esc, boşluğa dokunma): menüden gelindiyse menüye döner
  function dismissModal() {
    if (modalBack) modalBack();
    else closeModal();
  }
  const closeBtn = '<button class="close" data-close aria-label="Kapat"><svg aria-hidden="true"><use href="#i-close"/></svg></button>';

  // ---------- menü ----------
  const MENU_ITEMS = [
    { id: 'shop', icon: 'i-shop', label: 'Mağaza', open: () => shopModal() },
    { id: 'gems', icon: 'i-gem', label: 'Elmas kazan', open: () => gemsModal(false) },
    { id: 'rank', icon: 'i-trophy', label: 'Sıralama', open: () => rankModal() },
    { id: 'cards', icon: 'i-cards', label: 'Kartlarım', open: () => cardsModal() },
    { id: 'settings', icon: 'i-gear', label: 'Ayarlar', open: () => settingsModal() },
  ];
  function menuModal() {
    menuCtx = false;
    const sub = { rank: `<small id="menu-score">${fmtNum(S.score)} puan</small>`, cards: `<small>${S.cards.length}/${LOCATIONS.length} kart</small>` };
    const rows = MENU_ITEMS.map((it) => `<button class="menu-row" data-menu="${it.id}"><span class="mi"><svg aria-hidden="true"><use href="#${it.icon}"/></svg></span><b>${it.label}${sub[it.id] || ''}</b><svg class="chev" aria-hidden="true"><use href="#i-chev"/></svg></button>`).join('');
    return openModal(
      `${closeBtn}<h2>Menü</h2><nav class="menu-list" aria-label="Menü">${rows}</nav>`,
      (m) => m.querySelector('.menu-list').addEventListener('click', (e) => {
        const r = e.target.closest('[data-menu]');
        const it = r && MENU_ITEMS.find((x) => x.id === r.dataset.menu);
        if (!it) return;
        Sound.click();
        menuCtx = true;
        it.open();
      })
    );
  }

  function giftModal() {
    Sound.gift();
    // Reklam hazırsa oyuncu isterse izleyip hediyeyi ikiye katlar
    const x2 = Ads.enabled && Ads.rewardedReady() && adsLeftToday() > 0;
    return openModal(
      `<div class="eyebrow">${GIFT_EVERY} BÖLÜM TAMAM</div><h2>Hediye kutusu!</h2>
       <svg class="gift-big" aria-hidden="true"><use href="#i-gift"/></svg>
       <div class="reward"><svg aria-hidden="true"><use href="#i-gem"/></svg>+${GIFT_GEMS}</div>
       <div class="stack"><button class="btn-blue" data-close data-focus>AL</button>
       ${x2 ? `<button class="btn-plain ad-btn" id="gift-x2"><svg aria-hidden="true"><use href="#i-play"/></svg><span>Reklam izle, 2 katını al</span></button>` : ''}</div>`,
      (m) => {
        const b = $('#gift-x2', m);
        if (!b) return;
        b.addEventListener('click', async () => {
          b.disabled = true;
          const earned = await watchRewarded();
          if (earned) { S.gems += GIFT_GEMS; save(); Sound.gift(); toast(`Hediye ikiye katlandı: +${GIFT_GEMS * 2} elmas`); }
          if (b.isConnected) closeModal();
        });
      }
    );
  }

  function dailyModal(streak, reward) {
    Sound.gift();
    const days = DAILY_GEMS.map((g, i) => `<li class="${i + 1 < streak ? 'past' : i + 1 === streak ? 'now' : ''}"><small>${i + 1}. gün</small><b>${g}</b></li>`).join('');
    return openModal(
      `<div class="eyebrow">GÜNLÜK ÖDÜL</div><h2>Hoş geldin!</h2>
       <ul class="days">${days}</ul>
       <div class="reward"><svg aria-hidden="true"><use href="#i-gem"/></svg>+${reward}</div>
       <p>Her gün gir, ödül büyüsün. Bir gün atlarsan seri baştan başlar.</p>
       <div class="stack" style="margin-top:14px"><button class="btn-blue" data-close data-focus>AL</button></div>`
    );
  }

  function tierModal(tier) {
    Sound.gift();
    const next = TIERS[tier + 1];
    return openModal(
      `<div class="eyebrow">SEVİYE ${tier + 1} TAMAM</div><h2>${TIERS[tier].name} seviyesini bitirdin!</h2>
       <p>${next ? `Sıradaki seviye: <b>${next.name}</b> (${next.desc}).` : 'Bütün seviyeleri bitirdin. Harikasın!'}</p>
       <div class="reward"><svg aria-hidden="true"><use href="#i-gem"/></svg>+${TIER_GEMS}</div>
       <button class="btn-blue" data-close data-focus>DEVAM</button>`
    );
  }

  // Seviyeler: hangi seviyede hangi duraklar var, nereye kadar gelindi
  function mapModal() {
    const curLoc = locOf(S.level);
    const allDone = S.level > LEVELS.length;
    const html = TIERS.map((t, ti) => {
      const rows = t.locs.map((li) => {
        const l = LOCATIONS[li];
        const done = allDone || li < curLoc ? LEVELS_PER_LOCATION : li === curLoc ? (S.level - 1) % LEVELS_PER_LOCATION : 0;
        const state = done >= LEVELS_PER_LOCATION ? 'done' : li === curLoc ? 'now' : 'locked';
        const first = li * LEVELS_PER_LOCATION + 1;
        return `<div class="map-row ${state}">
          <div class="map-thumb" style="background-image:url(&quot;${sceneUrl(l.id)}&quot;)">${state === 'locked' ? '<svg aria-hidden="true"><use href="#i-lock"/></svg>' : ''}</div>
          <div class="map-meta"><b>${l.name}</b><small>Bölüm ${first}–${first + LEVELS_PER_LOCATION - 1} · ${l.city}</small>
            <div class="map-bar"><i style="width:${(done / LEVELS_PER_LOCATION) * 100}%"></i></div></div>
          <div class="map-num">${done}/${LEVELS_PER_LOCATION}</div></div>`;
      }).join('');
      return `<div class="map-tier"><div class="map-head"><b>SEVİYE ${ti + 1} · ${up(t.name)}</b><small>${t.desc}</small></div>${rows}</div>`;
    }).join('');
    return openModal(`${closeBtn}<h2>Seviyeler</h2><div class="map">${html}</div>`);
  }

  // ---------- ödüllü reklam: günlük sınır ----------
  function adsLeftToday() {
    if (!S.adDay || S.adDay.day !== today()) return REWARD_DAILY_CAP;
    return Math.max(0, REWARD_DAILY_CAP - S.adDay.n);
  }
  // Sınır doluysa reklam açılmaz. İzlenip ödül kazanılırsa bugünkü sayaç 1 artar.
  async function watchRewarded() {
    if (adsLeftToday() <= 0) return false;
    const earned = await Ads.rewarded();
    if (earned) {
      if (!S.adDay || S.adDay.day !== today()) S.adDay = { day: today(), n: 0 };
      S.adDay.n += 1;
      save();
    }
    return earned;
  }
  const AD_CAP_TEXT = 'Bugünlük reklam hakkın bitti. Yarın yine izleyebilirsin.';

  // Elmas kazanma yolları (+ varsa ödüllü reklam) ve mağaza düğmesi
  function gemsModal(needHint) {
    const capped = adsLeftToday() <= 0;
    const adRow = Ads.enabled
      ? `<button class="btn-blue ad-btn" id="gem-ad" ${capped ? 'disabled' : ''}><svg aria-hidden="true"><use href="#i-play"/></svg><span>REKLAM İZLE</span><em><svg aria-hidden="true"><use href="#i-gem"/></svg>+${REWARD_GEMS}</em></button>
         <div class="small" id="gem-ad-note" ${capped ? '' : 'hidden'}>${capped ? AD_CAP_TEXT : 'Şu an gösterilecek reklam yok. Biraz sonra tekrar dene.'}</div>`
      : '';
    return openModal(
      `${closeBtn}<h2>${needHint ? 'Elmasın bitti' : 'Elmas kazan'}</h2>
       <div class="reward"><svg aria-hidden="true"><use href="#i-gem"/></svg>${S.gems}</div>
       ${needHint ? `<p>İpucu ${HINT_COST} elmas tutar.</p>` : ''}
       <div class="stack" style="margin-top:14px">${adRow}
         <button class="btn-plain shop-open" id="gem-shop"><svg aria-hidden="true"><use href="#i-gem"/></svg><span>MAĞAZA</span></button></div>
       <ul class="ways">
         <li><b>Bonus kelime</b> Bulmacada yeri olmayan her doğru kelime +${BONUS_GEMS} elmas</li>
         <li><b>Günlük ödül</b> Her gün ilk girişte ${DAILY_GEMS[0]}–${DAILY_GEMS[DAILY_GEMS.length - 1]} elmas</li>
         <li><b>Hediye kutusu</b> Her ${GIFT_EVERY} bölümde +${GIFT_GEMS} elmas</li>
         <li><b>Seviye ödülü</b> Bir seviye bitince +${TIER_GEMS} elmas</li>
         ${Ads.enabled ? `<li><b>Ödüllü reklam</b> Her reklam +${REWARD_GEMS} elmas, günde en çok ${REWARD_DAILY_CAP} reklam</li>` : ''}
       </ul>`,
      (m) => {
        $('#gem-shop', m).addEventListener('click', () => { Sound.click(); shopModal(); });
        const b = $('#gem-ad', m);
        if (!b) return;
        b.addEventListener('click', async () => {
          const note = $('#gem-ad-note', m);
          if (adsLeftToday() <= 0) { b.disabled = true; note.textContent = AD_CAP_TEXT; note.hidden = false; return; }
          if (!Ads.rewardedReady()) { note.hidden = false; return; }
          b.disabled = true;
          const earned = await watchRewarded();
          if (earned) {
            S.gems += REWARD_GEMS;
            shownGems = S.gems;
            updateGems(true);
            save();
            Sound.gift();
            if (!$('#modal').hidden && $('#gem-ad')) closeModal();
            toast(`+${REWARD_GEMS} elmas kazandın!`);
          } else if (b.isConnected) { b.disabled = false; note.hidden = false; }
        });
      }
    );
  }

  // ---------- mağaza (Google Play üzerinden elmas paketi) ----------
  const Billing = () => window.AndroidBilling || null;
  const shopDemo = () => !Billing() && Ads.demo;
  function grantPack(pack) {
    S.gems = Math.min(1e7, S.gems + pack.gems);
    save();
    shownGems = S.gems;
    try {
      updateGems(true);
      const g = $('#shop-gems'); if (g) g.textContent = fmtNum(S.gems);
      Sound.gift();
      toast(`+${fmtNum(pack.gems)} elmas eklendi. Teşekkürler!`);
    } catch (e) { /* ekran henüz hazır değil */ }
  }
  function loadProducts() {
    const nb = Billing();
    if (!nb) return;
    try { window.__kelimeAviShop.onProducts(nb.getProducts()); } catch (e) { /* yok say */ }
  }
  function renderShopList() {
    const list = $('#shop-list');
    if (!list) return;
    const nb = Billing();
    let ready = false;
    try { ready = !!(nb && nb.isReady()); } catch (e) { ready = false; }
    const note = $('#shop-note');
    if (!nb && !shopDemo()) note.textContent = 'Satın alma yalnızca Google Play sürümünde.';
    else if (nb && !ready) note.textContent = 'Google Play\'e bağlanılıyor… Biraz sonra tekrar dene.';
    else note.textContent = shopDemo() ? 'Deneme kipi: gerçek ödeme alınmaz.' : 'Ödeme Google Play üzerinden yapılır.';
    list.innerHTML = SHOP_PACKS.map((p) => {
      const pr = shopProducts[p.id];
      const can = shopDemo() || (nb && ready && pr && pr.price);
      const label = shopDemo() ? 'DENEME' : pr && pr.price ? esc(pr.price) : nb ? '…' : '—';
      return `<li class="pack">
        <svg aria-hidden="true"><use href="#i-gem"/></svg>
        <div class="pack-meta"><b>${fmtNum(p.gems)} elmas</b>${p.badge ? `<span class="pack-badge">${p.badge}</span>` : ''}</div>
        <button class="btn-blue pack-buy" data-buy="${p.id}" ${can ? '' : 'disabled'}>${label}</button></li>`;
    }).join('');
  }
  function demoPurchase(pack) {
    return openModal(
      `<div class="eyebrow">DENEME SATIN ALMA</div><h2>${fmtNum(pack.gems)} elmas</h2>
       <p>Gerçek uygulamada burada Google Play ödeme penceresi açılır.</p>
       <div class="row" style="margin-top:14px"><button class="btn-plain" id="demo-cancel">Vazgeç</button><button class="btn-blue" id="demo-ok">ONAYLA</button></div>`,
      (m) => {
        $('#demo-cancel', m).addEventListener('click', () => { closeModal(); window.__kelimeAviShop.onPurchase(pack.id, false, 'Satın alma iptal edildi.'); });
        $('#demo-ok', m).addEventListener('click', () => { closeModal(); window.__kelimeAviShop.onPurchase(pack.id, true, ''); });
      }
    );
  }
  function shopModal() {
    loadProducts();
    return openModal(
      `${closeBtn}<h2>Mağaza</h2>
       <div class="reward"><svg aria-hidden="true"><use href="#i-gem"/></svg><span id="shop-gems">${fmtNum(S.gems)}</span></div>
       <ul class="packs" id="shop-list"></ul>
       <div class="small" id="shop-note"></div>
       <button class="btn-plain" id="shop-free" style="margin-top:12px">Ücretsiz elmas kazan</button>`,
      (m) => {
        renderShopList();
        $('#shop-free', m).addEventListener('click', () => { Sound.click(); gemsModal(false); });
        $('#shop-list', m).addEventListener('click', (e) => {
          const b = e.target.closest('[data-buy]');
          if (!b || b.disabled) return;
          const pack = SHOP_PACKS.find((p) => p.id === b.dataset.buy);
          if (!pack) return;
          Sound.click();
          if (shopDemo()) { demoPurchase(pack).then(() => {}); return; }
          let started = false;
          try { started = !!Billing().buy(pack.id); } catch (err) { started = false; }
          if (!started) toast('Satın alma başlatılamadı. Biraz sonra tekrar dene.');
        });
      }
    );
  }

  // ---------- sıralama ----------
  const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Takma ad kuralları: 3–16 karakter; harf, rakam, boşluk ve alt çizgi. Basit bir küfür süzgeci vardır
  // (her şeyi yakalamaz; uygunsuz adlar Firebase konsolundan silinebilir).
  const BAD_ROOTS = ['orospu', 'orspu', 'oruspu', 'amcik', 'amina', 'aminak', 'siktir', 'sikis', 'sikik', 'sikerim', 'sikeyim', 'yarrak', 'yarak', 'dalyarak', 'pezevenk', 'yavsak', 'kahpe', 'surtuk', 'kaltak', 'gavat', 'ibne', 'puşt', 'pust', 'kancik', 'gerizekali', 'serefsiz', 'fuck', 'shit', 'bitch'];
  const BAD_WORDS = ['amk', 'aq', 'amq', 'mk', 'sik', 'got', 'pic', 'oc', 'sg', 'skm', 'amcik', 'salak', 'aptal', 'ass'];
  function normNick(x) {
    return x.toLocaleLowerCase('tr-TR')
      .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ö/g, 'o').replace(/ü/g, 'u')
      .replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't');
  }
  function checkNick(raw) {
    const nick = String(raw || '').replace(/\s+/g, ' ').trim();
    if (chars(nick).length < 3) return { error: 'Takma ad en az 3 karakter olmalı.' };
    if (chars(nick).length > 16) return { error: 'Takma ad en çok 16 karakter olabilir.' };
    if (!/^[\p{L}\p{N} _]+$/u.test(nick)) return { error: 'Yalnızca harf, rakam, boşluk ve _ kullanabilirsin.' };
    const n = normNick(nick);
    const flat = n.replace(/[ _]/g, '');
    if (BAD_ROOTS.some((r) => flat.includes(normNick(r))) || n.split(/[ _]+/).some((w) => BAD_WORDS.includes(w))) return { error: 'Bu takma ad uygun değil. Başka bir ad dene.' };
    return { nick };
  }

  // Firebase (ücretsiz Spark planı) ile REST üzerinden konuşur; SDK yok. Ayar boşsa ya da internet yoksa
  // hiçbir şey yapmaz, oyunu asla bekletmez. Ayrıntılar: docs/SIRALAMA-KURULUM.md
  const Online = (() => {
    const cfg = window.KELIMEAVI_ONLINE || {};
    const enabled = !!(cfg && typeof cfg.apiKey === 'string' && cfg.apiKey && typeof cfg.projectId === 'string' && cfg.projectId);
    const KEY = 'kelime-avi:online';
    let o = {};
    try { o = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { o = {}; }
    if (typeof o !== 'object') o = {};
    const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* yok say */ } };
    const DB = () => `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents`;
    async function req(url, opt = {}) {
      if (!enabled || typeof fetch !== 'function') return null;
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), 8000) : null;
      try {
        const r = await fetch(url, { ...opt, signal: ctl ? ctl.signal : undefined });
        if (!r.ok) return { ok: false, status: r.status };
        const text = await r.text();
        return { ok: true, data: text ? JSON.parse(text) : {} };
      } catch (e) { return null; } finally { if (timer) clearTimeout(timer); }
    }
    // Anonim hesap: yalnızca oyuncu takma ad seçtiyse açılır
    // Aynı anda iki istek iki ayrı anonim hesap açmasın: süren token isteği paylaşılır
    let tokP = null;
    function token() {
      if (!tokP) tokP = tokenNow().finally(() => { tokP = null; });
      return tokP;
    }
    async function tokenNow() {
      const now = Date.now();
      if (o.idToken && o.exp > now + 60e3) return o.idToken;
      if (o.refreshToken) {
        const r = await req(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(cfg.apiKey)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(o.refreshToken),
        });
        if (r && r.ok && r.data.id_token) {
          o.idToken = r.data.id_token; o.refreshToken = r.data.refresh_token || o.refreshToken; o.uid = r.data.user_id || o.uid;
          o.exp = now + (Number(r.data.expires_in) || 3600) * 1000; persist();
          return o.idToken;
        }
        if (!r || r.status >= 500) return null;   // bağlantı yok: hesabı silme, sonra yine dener
      }
      const r = await req(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(cfg.apiKey)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }),
      });
      if (!r || !r.ok || !r.data.idToken) return null;
      o.idToken = r.data.idToken; o.refreshToken = r.data.refreshToken; o.uid = r.data.localId;
      o.exp = now + (Number(r.data.expiresIn) || 3600) * 1000; persist();
      return o.idToken;
    }
    async function upload() {
      if (!enabled || !o.nick) return false;
      const t = await token();
      if (!t || !o.uid) return false;
      const fields = {
        nick: { stringValue: o.nick },
        skor: { integerValue: String(Math.min(MAX_SCORE, Math.max(0, S.score))) },
        bolum: { integerValue: String(Math.min(LEVELS.length + 1, Math.max(1, S.level))) },
        guncelleme: { timestampValue: new Date().toISOString() },
      };
      const r = await req(`${DB()}/skorlar/${encodeURIComponent(o.uid)}?key=${encodeURIComponent(cfg.apiKey)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ fields }),
      });
      if (r && r.ok) { o.sent = fields.skor.integerValue + '/' + fields.bolum.integerValue + '/' + o.nick; persist(); return true; }
      return false;
    }
    // Son gönderimden beri puan/bölüm/ad değiştiyse (ör. çevrimdışı bitirilen bölümler) yeniden gönderir
    function syncIfNeeded() {
      if (!enabled || !o.nick) return;
      const cur = String(Math.min(MAX_SCORE, Math.max(0, S.score))) + '/' + String(Math.min(LEVELS.length + 1, Math.max(1, S.level))) + '/' + o.nick;
      if (o.sent !== cur) queueUpload();
    }
    let upTimer = null;
    function queueUpload() {
      if (!enabled || !o.nick) return;
      clearTimeout(upTimer);
      upTimer = setTimeout(() => { upload(); }, 2500);
    }
    const intOf = (v) => Number((v && (v.integerValue ?? v.doubleValue)) || 0);
    async function top() {
      const r = await req(`${DB()}:runQuery?key=${encodeURIComponent(cfg.apiKey)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'skorlar' }], orderBy: [{ field: { fieldPath: 'skor' }, direction: 'DESCENDING' }], limit: 50 } }),
      });
      if (!r || !r.ok || !Array.isArray(r.data)) return null;
      return r.data.filter((x) => x && x.document).map((x) => ({
        id: String(x.document.name || '').split('/').pop(),
        nick: String(((x.document.fields || {}).nick || {}).stringValue || '?'),
        skor: intOf((x.document.fields || {}).skor),
      }));
    }
    async function rank() {
      const r = await req(`${DB()}:runAggregationQuery?key=${encodeURIComponent(cfg.apiKey)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ structuredAggregationQuery: {
          structuredQuery: { from: [{ collectionId: 'skorlar' }], where: { fieldFilter: { field: { fieldPath: 'skor' }, op: 'GREATER_THAN', value: { integerValue: String(Math.min(MAX_SCORE, S.score)) } } } },
          aggregations: [{ alias: 'n', count: {} }],
        } }),
      });
      if (!r || !r.ok || !Array.isArray(r.data) || !r.data[0] || !r.data[0].result) return null;
      return intOf(r.data[0].result.aggregateFields.n) + 1;
    }
    async function setNick(nick) {
      o.nick = nick; persist();
      if (enabled) return upload();
      return false;
    }
    // Sıralamadan çık: kendi kaydını siler, takma adı ve anonim kimliği bu cihazdan unutur
    async function leave() {
      let ok = true;
      if (enabled && o.uid) {
        const t = await token();
        const r = t ? await req(`${DB()}/skorlar/${encodeURIComponent(o.uid)}?key=${encodeURIComponent(cfg.apiKey)}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + t } }) : null;
        ok = !!(r && r.ok);
      }
      if (ok) { o = {}; persist(); }
      return ok;
    }
    if (enabled) window.addEventListener('online', () => { try { syncIfNeeded(); } catch (e) { /* yok say */ } });
    return { enabled, queueUpload, syncIfNeeded, upload, top, rank, setNick, leave, nick: () => o.nick || '', uid: () => o.uid || '' };
  })();

  function rankModal() {
    const nick = Online.nick();
    const form = `<div class="nick-form" id="nick-form" ${nick ? 'hidden' : ''}>
         <p>Sıralamada görünmek istersen bir takma ad seç. ${Online.enabled ? 'Takma adın, puanın, bölümün ve rastgele bir oyuncu numarası Google Firebase\'e gönderilir.' : ''}</p>
         <input id="nick-in" type="text" maxlength="16" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="Takma ad (3–16 karakter)" aria-label="Takma ad" value="${esc(nick)}">
         <div class="nick-err" id="nick-err" role="alert" hidden></div>
         <button class="btn-blue" id="nick-save">${nick ? 'KAYDET' : 'KATIL'}</button></div>`;
    const me = nick ? `<div class="nick-me" id="nick-me"><span>Takma adın: <b>${esc(nick)}</b></span>
         <div class="row"><button class="btn-plain" id="nick-edit">Adı değiştir</button><button class="btn-plain" id="nick-leave">Sıralamadan çık</button></div></div>` : '';
    return openModal(
      `${closeBtn}<h2>Sıralama</h2>
       <div class="stats"><div><b id="rank-score">${fmtNum(S.score)}</b>puanın</div><div><b>${S.completed}</b>bölüm</div><div><b id="rank-pos">–</b>sıran</div></div>
       ${Online.enabled ? '<ol class="rank-list" id="rank-list"><li class="rank-wait">Yükleniyor…</li></ol>' : '<p class="rank-soon" id="rank-soon">Sıralama yakında! Şimdilik kendi puanını görebilirsin.</p>'}
       ${me}${form}`,
      (m) => {
        const err = $('#nick-err', m);
        const showErr = (t) => { err.textContent = t; err.hidden = !t; };
        $('#nick-save', m).addEventListener('click', async () => {
          const c = checkNick($('#nick-in', m).value);
          if (c.error) { showErr(c.error); return; }
          showErr('');
          const b = $('#nick-save', m); b.disabled = true;
          const ok = await Online.setNick(c.nick);
          if (!$('#nick-save')) return;
          toast(Online.enabled ? (ok ? `Sıralamaya katıldın: ${c.nick}` : 'Takma ad kaydedildi. İnternet olunca sıralamaya gönderilecek.') : 'Takma ad kaydedildi. Sıralama açılınca bu adla görüneceksin.');
          rankModal();
        });
        const edit = $('#nick-edit', m);
        if (edit) edit.addEventListener('click', () => { $('#nick-form', m).hidden = false; $('#nick-me', m).hidden = true; $('#nick-in', m).focus(); });
        const leave = $('#nick-leave', m);
        if (leave) leave.addEventListener('click', async () => {
          leave.disabled = true;
          const ok = await Online.leave();
          if (!$('#nick-leave')) return;
          if (ok) { toast('Sıralamadan çıktın. Kaydın silindi.'); rankModal(); }
          else { leave.disabled = false; toast('Şu an silinemedi. İnternet bağlantını kontrol edip tekrar dene.'); }
        });
        if (Online.enabled) loadRanks(m);
      }
    );
  }
  async function loadRanks(m) {
    let list = null, pos = null;
    try { [list, pos] = await Promise.all([Online.top(), Online.nick() ? Online.rank() : Promise.resolve(null)]); } catch (e) { list = null; }
    const ol = $('#rank-list', m);
    if (!ol || !ol.isConnected) return;
    if (!list) { ol.innerHTML = '<li class="rank-wait">Sıralama şu an yüklenemedi. İnternet bağlantını kontrol et.</li>'; return; }
    if (!list.length) { ol.innerHTML = '<li class="rank-wait">Henüz kimse yok. İlk sen ol!</li>'; return; }
    const uid = Online.uid();
    ol.innerHTML = list.map((r, i) => `<li class="${r.id === uid ? 'me' : ''}"><span>${i + 1}</span><b>${esc(r.nick)}</b><em>${fmtNum(r.skor)}</em></li>`).join('');
    const p = $('#rank-pos', m);
    if (p && pos) p.textContent = String(pos);
  }

  function cardModal(loc, isNew) {
    const l = LOCATIONS[loc];
    if (isNew) Sound.gift();
    return openModal(
      `${isNew ? '<div class="eyebrow">YENİ KART KAZANDIN</div>' : closeBtn}
       <div class="post-card" style="background-image:url(&quot;${sceneUrl(l.id)}&quot;)" role="img" aria-label="${l.name} çizimi"></div>
       <div class="card-name">${l.name}</div><div class="card-city">${up(l.city)}</div>
       <button class="btn-blue" data-close data-focus>${isNew ? 'DEVAM' : 'TAMAM'}</button>`
    );
  }

  function cardsModal() {
    const items = LOCATIONS.map((l, i) => {
      const open = S.cards.includes(l.id);
      return `<button class="mini-card${open ? '' : ' locked'}" data-card="${i}" ${open ? '' : 'disabled'} aria-label="${open ? l.name : 'Kilitli kart'}">
        <div class="img" style="background-image:url(&quot;${sceneUrl(l.id)}&quot;)">${open ? '' : '<span class="lock"><svg aria-hidden="true"><use href="#i-lock"/></svg></span>'}</div>
        <div class="meta"><b>${open ? l.name : 'Kilitli'}</b><small>${open ? l.city : `Bölüm ${(i + 1) * LEVELS_PER_LOCATION} ile açılır`}</small></div></button>`;
    }).join('');
    return openModal(
      `${closeBtn}<h2>Kartlarım</h2>
       <div class="stats"><div><b>${S.completed}</b>bölüm</div><div><b>${S.cards.length}/${LOCATIONS.length}</b>kart</div></div>
       <div class="cards">${items}</div>`,
      (m) => m.addEventListener('click', (e) => {
        const c = e.target.closest('[data-card]');
        if (c && !c.disabled) { const i = Number(c.dataset.card); const ctx = menuCtx; closeModal(); cardModal(i, false).then(() => { menuCtx = ctx; cardsModal(); }); }
      })
    );
  }

  function settingsModal() {
    const inGame = screen === 'game';
    const sw = (id, on, label) => `<div class="setting"><span id="${id}-l">${label}</span><button class="switch" id="${id}" role="switch" aria-checked="${on}" aria-labelledby="${id}-l"></button></div>`;
    return openModal(
      `${closeBtn}<h2>Ayarlar</h2>
       ${sw('set-sound', S.sound, 'Ses efektleri')}
       ${sw('set-haptics', S.haptics, 'Titreşim')}
       <div class="stack" style="margin-top:16px">
         ${inGame ? '<button class="btn-blue" id="set-home">ANA SAYFA</button>' : ''}
         <button class="btn-plain" id="set-reset">İlerlemeyi sıfırla</button>
         <div class="confirm" id="set-confirm" hidden><p>Bölümler, elmaslar ve kartlar silinecek. Bu işlem geri alınamaz.</p>
           <div class="row"><button class="btn-plain" id="set-cancel">Vazgeç</button><button class="btn-danger" id="set-do-reset">Sıfırla</button></div></div>
       </div>
       ${Ads.privacyRequired() ? '<button class="btn-plain" id="set-privacy" style="margin-top:10px">Reklam gizlilik ayarları</button>' : ''}
       ${PRIVACY_URL ? `<a class="link" href="${PRIVACY_URL}" target="_blank" rel="noopener">Gizlilik politikası</a>` : ''}
       <div class="small">Kelime Avı: Anadolu Yolculuğu · sürüm ${VERSION} · ${LEVELS.length} bölüm<br>Kelimeler, bölümler ve çizimler bu oyuna özgüdür.</div>`,
      (m) => {
        $('#set-sound', m).addEventListener('click', (e) => { S.sound = !S.sound; e.currentTarget.setAttribute('aria-checked', String(S.sound)); save(); if (S.sound) Sound.click(); });
        $('#set-haptics', m).addEventListener('click', (e) => { S.haptics = !S.haptics; e.currentTarget.setAttribute('aria-checked', String(S.haptics)); save(); buzz(20); });
        const priv = $('#set-privacy', m);
        if (priv) priv.addEventListener('click', () => Ads.showPrivacy());
        const home = $('#set-home', m);
        if (home) home.addEventListener('click', () => { closeModal(); showHome(); });
        $('#set-reset', m).addEventListener('click', () => { $('#set-confirm', m).hidden = false; $('#set-reset', m).hidden = true; $('#set-cancel', m).focus(); });
        $('#set-cancel', m).addEventListener('click', () => { $('#set-confirm', m).hidden = true; $('#set-reset', m).hidden = false; });
        $('#set-do-reset', m).addEventListener('click', () => {
          const keep = { sound: S.sound, haptics: S.haptics };
          S = defaultState();
          Object.assign(S, keep);
          save();
          closeModal();
          toast('İlerleme sıfırlandı.');
          showHome();
        });
      }
    );
  }

  // ---------- olaylar ----------
  function bindUI() {
    document.addEventListener('click', (e) => {
      const t = e.target.closest('[data-act], [data-close]');
      if (!t) return;
      if (t.hasAttribute('data-close')) { Sound.click(); dismissModal(); return; }
      const act = t.dataset.act;
      Sound.unlock();
      Sound.click();
      if (act === 'menu') menuModal();
      else if (act === 'settings') settingsModal();
      else if (act === 'cards') cardsModal();
      else if (act === 'map') mapModal();
      else if (act === 'gems') gemsModal(false);
      else if (act === 'shop') shopModal();
      else if (act === 'rank') rankModal();
      else if (act === 'home') { completeRun++; showHome(); }
    });
    $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal' && $('.close', e.currentTarget)) dismissModal(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden && $('#modal .close')) dismissModal(); });
    $('#btn-play').addEventListener('click', async () => {
      Sound.unlock();
      Sound.click();
      if (S.level > LEVELS.length) { S.level = 1; S.cur = null; save(); }
      $('#home-journey').classList.add('zoom-out');
      await wait(T(380));
      startLevel();
    });
    $('#btn-next').addEventListener('click', goNext);
    $('#btn-restart').addEventListener('click', () => { Sound.click(); S.level = 1; S.cur = null; save(); startLevel(); });
    $('#btn-hint').addEventListener('click', useHint);
    $('#btn-shuffle').addEventListener('click', shuffle);
    $('#tut-ok').addEventListener('click', () => { Sound.click(); hideTutorial(); });
    initWheelInput();
    initKeyboard();
    let rz = null;
    window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (screen === 'game') { layoutAll(); positionTutorial(); } }, 120); });
  }

  // ---------- açılış ----------
  async function preload() {
    const ids = Object.keys(window.SCENES || {});
    let done = 0;
    const fill = $('#load-fill');
    const step = () => { done++; fill.style.width = Math.round((done / Math.max(1, ids.length)) * 100) + '%'; };
    await Promise.all(ids.map((id) => new Promise((res) => {
      const img = new Image();
      img.onload = img.onerror = () => { step(); res(); };
      img.src = sceneUrl(id);
    })));
    fill.style.width = '100%';
  }

  async function start(hotData) {
    const fromHot = hotData && hotData.S;
    S = sanitize(fromHot || loadLocal() || null);
    stateReady = true;
    while (pendingGrants.length) grantPack(pendingGrants.shift());
    shownGems = S.gems;
    bindUI();
    setBackground('kizkulesi');
    const t0 = Date.now();
    await preload();
    await wait(Math.max(0, T(700) - (Date.now() - t0)));
    if (fromHot && fromHot.level === S.level && S.cur) startLevel();
    else showHome();
    cloudInit();
    Online.syncIfNeeded();
  }

  // Sayfa güncellenince açık oyunun durumu korunsun (yalnızca Claude görüntüleyicisinde vardır)
  const hot = window.claude && window.claude.hot;
  if (hot && typeof hot.snapshot === 'function') { try { hot.snapshot(() => ({ S })); } catch (e) { /* yok say */ } }
  if (hot && typeof hot.ready === 'function') hot.ready(start);
  else start((hot && hot.data) || {});

  // Android "geri" tuşu: pencere açıksa kapatır, oyundaysa ana sayfaya döner.
  // false dönerse uygulama arka plana alınır (ana sayfadayken).
  function back() {
    if ($('#ad-full')) return true;
    if (!$('#modal').hidden) { dismissModal(); return true; }
    if (tutMode && tutMode !== 'first') { hideTutorial(); return true; }
    if (busy) return true;
    if (screen === 'game' || screen === 'complete' || screen === 'end') { completeRun++; showHome(); return true; }
    return false;
  }

  // Android katmanı ve testler için küçük bir pencere (oyun mantığını değiştirmez)
  window.__kelimeAvi = { state: () => S, level: () => L, screen: () => screen, back, ads: Ads, today, version: VERSION, levelScore, checkNick, online: Online, clock: Clock };
})();
