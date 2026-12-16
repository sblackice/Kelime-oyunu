// Kelime Avı – uçtan uca test.
// Kullanım:  node tools/test-e2e.mjs [ekran-görüntüsü-klasörü]
// Gerçek bir oyuncu gibi tarayıcıda oynar: harfleri sürükler, ipucu kullanır, bütün bölümleri bitirir;
// seviyeleri, bonus kelimeleri, reklam yerlerini (deneme kipi) ve geri tuşunu da dener.
// Gerekli: Playwright + Chromium (npm i -D playwright && npx playwright install chromium)

import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(process.argv[2] || join(ROOT, 'test-output'));
mkdirSync(OUT, { recursive: true });
const FILE = 'file://' + join(ROOT, 'dist', 'kelime-avi.html');

let failures = 0, checks = 0;
function check(cond, msg) {
  checks++;
  if (cond) console.log('  ✓ ' + msg);
  else { failures++; console.log('  ✗ ' + msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const st = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__kelimeAvi.state())));
const scr = (page) => page.evaluate(() => window.__kelimeAvi.screen());
async function waitScreen(page, name, timeout = 8000) {
  await page.waitForFunction((n) => window.__kelimeAvi && window.__kelimeAvi.screen() === n, name, { timeout });
}
async function shot(page, name) { await page.screenshot({ path: join(OUT, name + '.png') }); }

async function letterPoints(page, word) {
  return page.evaluate((word) => {
    const els = [...document.querySelectorAll('#wheel .letter')];
    const used = new Set();
    const out = [];
    for (const ch of Array.from(word)) {
      const i = els.findIndex((e, k) => e.textContent === ch && !used.has(k));
      if (i < 0) return null;
      used.add(i);
      const r = els[i].getBoundingClientRect();
      out.push({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    }
    return out;
  }, word);
}
async function dragWord(page, word) {
  const pts = await letterPoints(page, word);
  if (!pts) throw new Error('Çemberde harf yok: ' + word);
  await page.mouse.move(pts[0].x, pts[0].y);
  await page.mouse.down();
  for (let k = 1; k < pts.length; k++) await page.mouse.move(pts[k].x, pts[k].y, { steps: 6 });
  await page.mouse.up();
}
async function touchWord(page, cdp, word) {
  const pts = await letterPoints(page, word);
  const tp = (p) => [{ x: p.x, y: p.y, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(pts[0]) });
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k];
    for (let s = 1; s <= 6; s++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp({ x: a.x + ((b.x - a.x) * s) / 6, y: a.y + ((b.y - a.y) * s) / 6 }) });
    }
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function waitIdle(page) {
  await page.waitForFunction(() => !document.querySelector('.flyer'), null, { timeout: 5000 });
  await sleep(120);
}
async function levelWords(page) {
  return page.evaluate(() => window.__kelimeAvi.level().words.map((w) => w.w));
}
async function solveRemaining(page) {
  const s = await st(page);
  for (const w of await levelWords(page)) {
    if (s.cur && s.cur.found.includes(w)) continue;
    if ((await scr(page)) !== 'game') break;
    await dragWord(page, w);
    await waitIdle(page);
  }
}
// Hızlı çözüm (toplu bölüm testi): harfleri klavye olayıyla gönderir
async function solveFast(page) {
  for (const w of await levelWords(page)) {
    await page.evaluate((w) => {
      for (const ch of Array.from(w)) document.dispatchEvent(new KeyboardEvent('keydown', { key: ch }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    }, w);
    await page.waitForFunction((w) => { const s = window.__kelimeAvi.state(); return !s.cur || s.cur.found.includes(w); }, w, { timeout: 5000 });
    await page.waitForFunction(() => !document.querySelector('.flyer'), null, { timeout: 5000 });
  }
}
// Tebrikler ekranı: pencereleri kapat, "sonraki" düğmesini bekle
async function finishComplete(page, expect) {
  await waitScreen(page, 'complete', 10000);
  const seen = { gift: false, card: null, tier: false };
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const modal = await page.evaluate(() => { const m = document.querySelector('#modal'); return m.hidden ? null : m.innerText; });
    if (modal) {
      if (/Hediye kutusu/.test(modal)) seen.gift = true;
      if (/seviyesini bitirdin/.test(modal)) seen.tier = true;
      const name = await page.evaluate(() => document.querySelector('#modal .card-name')?.textContent || null);
      if (name) seen.card = name;
      if (expect && expect.shotModal) await shot(page, expect.shotModal + (name ? '-kart' : /seviyesini/.test(modal) ? '-seviye' : '-hediye'));
      await page.click('#modal [data-close]');
      await sleep(expect.fast ? 40 : 250);
      continue;
    }
    const btn = await page.evaluate(() => { const b = document.querySelector('#btn-next'); return b.hidden ? null : b.textContent; });
    if (btn && btn === expect.next) break;
    await sleep(expect.fast ? 30 : 120);
  }
  return seen;
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const cdp = await ctx.newCDPSession(page);

  console.log('Açılış');
  await page.goto(FILE);
  await shot(page, '00-yukleniyor');
  await waitScreen(page, 'home');
  await sleep(500);
  await shot(page, '01-ana-ekran');
  check((await page.textContent('#btn-play')) === 'BÖLÜM 1', 'ana ekran "BÖLÜM 1" gösteriyor');
  const META = await page.evaluate(() => ({ levels: LEVELS.length, per: LEVELS_PER_LOCATION, locs: LOCATIONS.map((l) => l.name), tiers: TIERS.map((t) => t.name) }));
  check(META.levels === META.locs.length * META.per && META.levels >= 200, `${META.levels} bölüm, ${META.locs.length} durak, ${META.tiers.length} seviye`);
  check((await page.textContent('#home-tier-name')) === 'SEVİYE 1 · ÇIRAK', 'ana ekranda seviye adı (ÇIRAK)');
  check((await page.textContent('#home-tier-loc')) === `Kapadokya · 0/${META.per}`, 'ana ekranda durak ilerlemesi');
  await page.click('[data-act="map"]');
  await sleep(400);
  await shot(page, '01b-seviyeler');
  check((await page.$$eval('.map-tier', (e) => e.length)) === META.tiers.length, 'Seviyeler penceresi bütün seviyeleri listeliyor');
  check((await page.$$eval('.map-row.now', (e) => e.length)) === 1 && (await page.$$eval('.map-row.locked', (e) => e.length)) === META.locs.length - 1, 'Seviyeler: 1 durak açık, diğerleri kilitli');
  check(await page.evaluate(() => window.__kelimeAvi.back()) === true && await page.isHidden('#modal'), 'geri tuşu açık pencereyi kapatıyor');
  check(await page.evaluate(() => window.__kelimeAvi.back()) === false, 'ana sayfada geri tuşu uygulamadan çıkışa izin veriyor');
  check((await page.textContent('#home-count')) === '0', 'yolculuk sayacı 0');
  const ver = await page.evaluate(() => window.__kelimeAvi.version);
  check(/^\d+\.\d+\.\d+$/.test(ver) && (await page.textContent('#home-ver')) === 'sürüm ' + ver, `ana ekranda sürüm numarası yazıyor (sürüm ${ver})`);
  check((await st(page)).gems === 200, 'başlangıç elması 200');

  console.log('Bölüm 1 (eğitim)');
  await page.click('#btn-play');
  await waitScreen(page, 'game');
  await sleep(500);
  await shot(page, '02-bolum1-egitim');
  check((await page.textContent('#tut-text')) === 'KOY kelimesinin harflerini birleştir.', 'eğitim yönergesi doğru');
  check(await page.isHidden('#btn-shuffle'), 'ilk bölümde karıştırma düğmesi gizli');
  check((await page.textContent('#lvl-label')) === 'BÖLÜM 1', 'oyun ekranında bölüm numarası yazıyor');
  await dragWord(page, 'OKY');
  await sleep(150);
  check(await page.evaluate(() => document.querySelector('#preview').classList.contains('shake')), 'geçersiz kelimede balon titriyor');
  await sleep(500);
  check((await st(page)).cur.found.length === 0, 'geçersiz kelime kabul edilmedi');
  check((await st(page)).gems === 200, 'geçersiz kelimede ceza yok');
  await dragWord(page, 'KOY');
  await sleep(200);
  await shot(page, '03-harfler-ucuyor');
  await waitIdle(page);
  check((await st(page)).cur.found.includes('KOY'), 'KOY bulundu');
  check(await page.isHidden('#tut'), 'ilk kelimeden sonra eğitim kapandı');
  check((await page.$$eval('.cell.found', (e) => e.length)) === 3, '3 hücre bulundu olarak işaretlendi');
  await sleep(1700);
  check((await page.$$eval('.cell.outlined', (e) => e.length)) >= 1, 'kalan kelimenin yeri çerçevelendi');
  await shot(page, '04-kalan-kelime-vurgusu');
  await dragWord(page, 'KOY');
  await waitIdle(page);
  check((await st(page)).cur.found.length === 1, 'aynı kelimeyi tekrar girmek bir şey değiştirmedi');
  await dragWord(page, 'YOK');
  await sleep(700);
  await shot(page, '05-ovgu-bandi');
  const seen1 = await finishComplete(page, { next: 'BÖLÜM 2' });
  await shot(page, '06-tebrikler');
  check((await page.textContent('#cmp-count')) === '1', 'tebrikler: 1 yolculuk');
  check((await page.textContent('#gift-text')) === '1/8', 'hediye çubuğu 1/8');
  check((await page.textContent('#loc-text')) === `1/${META.per}`, `durak çubuğu 1/${META.per}`);
  check((await page.textContent('#loc-title')) === 'KAPADOKYA', 'durak adı KAPADOKYA');
  check(!seen1.gift && !seen1.card, 'ilk bölümde hediye/kart yok');

  console.log('Bölüm 2 (dokunmatik ve klavye)');
  await page.click('#btn-next');
  await waitScreen(page, 'game');
  await sleep(500);
  await touchWord(page, cdp, 'YAT');
  await waitIdle(page);
  check((await st(page)).cur.found.includes('YAT'), 'dokunmatik sürükleme ile YAT bulundu');
  await page.keyboard.type('tay');
  await page.keyboard.press('Enter');
  await sleep(1050);
  await shot(page, '05b-ovgu-bandi');
  check(await page.evaluate(() => document.querySelector('#praise').classList.contains('show')), 'son kelimeden sonra övgü bandı çıktı');
  await finishComplete(page, { next: 'BÖLÜM 3' });
  check((await st(page)).completed === 2, 'klavye ile TAY bulundu, bölüm bitti');

  console.log('Bölüm 3 (ipucu eğitimi)');
  await page.click('#btn-next');
  await waitScreen(page, 'game');
  await sleep(500);
  await shot(page, '07-ipucu-egitimi');
  check((await page.textContent('#tut-text')) === 'Takılırsan İPUCU kullanabilirsin.', 'ipucu eğitimi gösterildi');
  check((await page.textContent('#hint-badge')) === '2', 'ipucu rozetinde 2 ücretsiz hak');
  check(await page.isVisible('#tut-arrow'), 'ipucu eğitiminde ok görünüyor');
  await page.click('#tut-ok');
  await page.click('#btn-hint');
  await sleep(300);
  await page.click('#btn-hint');
  await sleep(300);
  let s3 = await st(page);
  check(s3.cur.rev.length + 0 >= 2 || s3.cur.found.length > 0, 'iki ipucu harf açtı');
  check(s3.gems === 200, 'eğitim ipuçları ücretsiz (elmas 200)');
  check(await page.isVisible('#hint-price'), 'ücretsiz haklar bitince fiyat görünüyor');
  await shot(page, '08-ipucu-kullanildi');
  await solveRemaining(page);
  await finishComplete(page, { next: 'BÖLÜM 4' });

  console.log('Bölüm 4 (bonus kelime, geri tuşu)');
  await page.click('#btn-next');
  await waitScreen(page, 'game');
  await sleep(400);
  const bonus4 = await page.evaluate(() => window.__kelimeAvi.level().x);
  check(bonus4.length > 0, `bölüm 4'te bonus kelime var (${bonus4.join(', ')})`);
  const g4 = (await st(page)).gems;
  await dragWord(page, bonus4[0]);
  await sleep(250);
  await shot(page, '09-bonus-kelime');
  let s4 = await st(page);
  check(s4.gems === g4 + 5 && s4.cur.bonus.includes(bonus4[0]) && s4.bonus === 1, 'bonus kelime +5 elmas kazandırdı');
  check(/Bonus kelime/.test(await page.textContent('#toast')), 'bonus kelime bildirimi çıktı');
  check(s4.cur.found.length === 0, 'bonus kelime bulmacaya yazılmadı');
  await sleep(700);
  await dragWord(page, bonus4[0]);
  await sleep(250);
  check((await st(page)).gems === g4 + 5, 'aynı bonus kelime ikinci kez ödül vermedi');
  check(await page.evaluate(() => window.__kelimeAvi.back()) === true, 'oyunda geri tuşu işlendi');
  await waitScreen(page, 'home');
  check((await page.textContent('#btn-play')) === 'BÖLÜM 4', 'geri tuşu ana sayfaya döndürdü, bölüm korundu');
  await sleep(900);
  check(/GÜNLÜK ÖDÜL/.test(await page.textContent('#modal')) && await page.isVisible('#modal'), '3 bölümden sonra ana ekranda günlük ödül çıktı');
  await shot(page, '09b-gunluk-odul');
  const sd = await st(page);
  check(sd.gems === g4 + 5 + 20 && sd.daily.streak === 1, 'günlük ödül: 1. gün +20 elmas');
  await page.click('#modal [data-close]');
  await page.evaluate(() => window.__kelimeAvi.back());
  await page.click('#btn-play'); await waitScreen(page, 'game');
  await page.evaluate(() => window.__kelimeAvi.back()); await waitScreen(page, 'home'); await sleep(700);
  check(await page.isHidden('#modal') && (await st(page)).gems === g4 + 25, 'günlük ödül aynı gün ikinci kez verilmedi');
  await page.click('#btn-play');
  await waitScreen(page, 'game');
  await sleep(400);
  await solveRemaining(page);
  await finishComplete(page, { next: 'BÖLÜM 5' });
  check((await page.textContent('#loc-title')) === 'KAPADOKYA', 'durak hâlâ KAPADOKYA');

  console.log('Bölüm 5 (karıştırma, kaydetme)');
  await page.click('#btn-next');
  await waitScreen(page, 'game');
  await sleep(500);
  await shot(page, '10-efes-karistirma-egitimi');
  const before = (await st(page)).cur.order.join(',');
  await page.click('#btn-shuffle');
  await sleep(450);
  check((await st(page)).cur.order.join(',') !== before, 'karıştırma harflerin yerini değiştirdi');
  const w5 = await levelWords(page);
  await dragWord(page, w5[0]);
  await waitIdle(page);
  await sleep(1000);
  await page.reload();
  await waitScreen(page, 'home');
  check((await page.textContent('#btn-play')) === 'BÖLÜM 5', 'yeniden açınca ana ekran BÖLÜM 5');
  await page.click('#btn-play');
  await waitScreen(page, 'game');
  await sleep(400);
  check((await st(page)).cur.found.includes(w5[0]), 'bölüm içindeki ilerleme korundu');
  check((await page.$$eval('.cell.found', (e) => e.length)) >= 4, 'bulunan kelime ızgarada geri geldi');
  await solveRemaining(page);
  await finishComplete(page, { next: 'BÖLÜM 6' });

  console.log('Bölüm 6 (elmas yetmezse)');
  await page.click('#btn-next');
  await waitScreen(page, 'game');
  await sleep(400);
  await page.click('#btn-hint'); await sleep(250);
  await page.click('#btn-hint'); await sleep(250);
  check((await st(page)).gems === 25, 'iki ücretli ipucundan sonra elmas 25 (bonus kelime + günlük ödül)');
  await page.click('#btn-hint'); await sleep(350);
  check(/Elmasın bitti/.test(await page.textContent('#modal')), 'elmas yetmeyince "Elmasın bitti" penceresi çıktı');
  check((await page.$('#gem-ad')) === null, 'reklamsız sürümde "reklam izle" düğmesi yok');
  await shot(page, '11-yetersiz-elmas');
  await page.click('#modal .close');
  await solveRemaining(page);
  await finishComplete(page, { next: 'BÖLÜM 7' });

  // Kalan bölümler hızlı kipte (azaltılmış hareket) oynanır; her durağın ilk bölümünün ekran görüntüsü alınır
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await waitScreen(page, 'home');
  await page.click('#btn-play');
  await waitScreen(page, 'game');
  const N = META.levels, PER = META.per;
  const gifts = [], cards = [], tiers = [], overlaps = [], badBoards = [];
  const boardCheck = () => page.evaluate(() => {
    const h = document.querySelector('#btn-hint').getBoundingClientRect();
    const hintHit = [...document.querySelectorAll('#wheel .letter')].some((l) => {
      const r = l.getBoundingClientRect();
      return r.right > h.left - 4 && r.left < h.right + 4 && r.bottom > h.top - 4 && r.top < h.bottom + 4;
    });
    const cells = [...document.querySelectorAll('.cell')].map((c) => c.getBoundingClientRect());
    const wheel = document.querySelector('#wheel').getBoundingClientRect();
    const top = document.querySelector('#scr-game .topbar').getBoundingClientRect();
    const ok = Math.min(...cells.map((r) => r.width)) >= 24 && Math.max(...cells.map((r) => r.bottom)) < wheel.top - 20 &&
      Math.min(...cells.map((r) => r.top)) >= top.bottom - 1 && Math.min(...cells.map((r) => r.left)) >= 0 && Math.max(...cells.map((r) => r.right)) <= innerWidth;
    return { hintHit, ok };
  });
  const t0 = Date.now();
  for (let n = 7; n <= N; n++) {
    if (n > 7) { await page.click('#btn-next'); await waitScreen(page, 'game'); }
    await sleep(60);
    const s = await st(page);
    if (s.level !== n) { check(false, `bölüm ${n} açılmadı (durum: ${s.level})`); break; }
    if (await page.isVisible('#tut-ok')) await page.click('#tut-ok');
    if ((n - 1) % PER === 0) { await sleep(900); await shot(page, `12-durak-${String((n - 1) / PER + 1).padStart(2, '0')}`); }
    const bc = await boardCheck();
    if (bc.hintHit) overlaps.push(n);
    if (!bc.ok) badBoards.push(n);
    await solveFast(page);
    const next = n < N ? `BÖLÜM ${n + 1}` : 'DEVAM';
    const seen = await finishComplete(page, { next, fast: true, shotModal: n === PER ? '19-ilk-durak' : n === PER * 3 ? '19-ilk-seviye' : null });
    if (seen.gift) gifts.push(n);
    if (seen.card) cards.push(seen.card);
    if (seen.tier) tiers.push(n);
  }
  console.log(`Bölüm 7-${N} (${Math.round((Date.now() - t0) / 1000)} sn)`);
  const range = (step) => Array.from({ length: Math.floor(N / step) }, (_, i) => (i + 1) * step);
  check(overlaps.length === 0, `ipucu düğmesi hiçbir harfle çakışmıyor${overlaps.length ? ' (çakışan: ' + overlaps.join(', ') + ')' : ''}`);
  check(badBoards.length === 0, `bütün bulmacalar ekrana sığıyor, kutular en az 24 px${badBoards.length ? ' (sorunlu: ' + badBoards.join(', ') + ')' : ''}`);
  check(JSON.stringify(gifts) === JSON.stringify(range(8)), `hediye kutuları her 8 bölümde (${gifts.length} adet)`);
  check(JSON.stringify(cards) === JSON.stringify(META.locs), `her durak sonunda kart kazanıldı (${cards.length} kart)`);
  check(JSON.stringify(tiers) === JSON.stringify(range(PER * 3)), `seviye ödülleri ${range(PER * 3).join(', ')}. bölümlerde`);
  const fin = await st(page);
  check(fin.completed === N && fin.level === N + 1, `${N} bölüm tamamlandı`);
  check(fin.cards.length === META.locs.length, `${META.locs.length} kartın hepsi açıldı`);
  const expGems = 25 + range(8).length * 100 + META.tiers.length * 250;
  check(fin.gems === expGems, `elmas: 25 + ${range(8).length} hediye × 100 + ${META.tiers.length} seviye × 250 = ${expGems} (${fin.gems})`);
  await shot(page, '20-son-tebrikler');
  await page.click('#btn-next');
  await waitScreen(page, 'end');
  await sleep(500);
  await shot(page, '21-yolculuk-bitti');
  await page.click('#scr-end [data-act="cards"]');
  await sleep(300);
  await page.click('#modal .close');
  await page.evaluate(() => window.__kelimeAvi.back());
  await waitScreen(page, 'home');
  await page.click('[data-act="map"]');
  await sleep(300);
  await shot(page, '21b-seviyeler-bitti');
  check((await page.$$eval('.map-row.done', (e) => e.length)) === META.locs.length, 'Seviyeler: bütün duraklar tamamlandı görünüyor');
  await page.click('#modal .close');
  await page.click('#btn-play');
  await waitScreen(page, 'game');
  check((await st(page)).level === 1, 'baştan oyna bölüm 1’i açtı');
  await page.evaluate(() => window.__kelimeAvi.back());
  await waitScreen(page, 'home');
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  console.log('Ayarlar ve kartlar');
  check((await page.$('#scr-home [data-act="rank"]')) === null && (await page.$('#scr-home [data-act="cards"]')) === null && (await page.$('[data-act="settings"]')) === null, 'ana ekranda ayrı sıralama/kartlar/ayarlar düğmesi yok (hepsi menüde)');
  await page.click('#scr-home [data-act="menu"]');
  await sleep(300);
  await shot(page, '22a-menu');
  check(JSON.stringify(await page.$$eval('#modal .menu-row b', (e) => e.map((x) => x.firstChild.textContent))) === JSON.stringify(['Mağaza', 'Elmas kazan', 'Sıralama', 'Kartlarım', 'Ayarlar']), 'menü: Mağaza, Elmas kazan, Sıralama, Kartlarım, Ayarlar');
  await page.click('[data-menu="cards"]');
  await sleep(500);
  await shot(page, '22-kartlarim');
  check((await page.$$eval('.mini-card:not(.locked)', (e) => e.length)) === META.locs.length, `koleksiyonda ${META.locs.length} açık kart`);
  await page.click('#modal .close');
  check(await page.isVisible('#modal .menu-list'), 'menüden açılan pencere kapatılınca menüye dönülüyor');
  await page.click('[data-menu="rank"]'); await sleep(200);
  check(await page.evaluate(() => window.__kelimeAvi.back()) === true && await page.isVisible('#modal .menu-list'), 'geri tuşu alt pencereden menüye dönüyor');
  await page.keyboard.press('Escape'); await sleep(100);
  check(await page.isHidden('#modal'), 'Esc menüyü kapatıyor');
  await page.click('#scr-home [data-act="menu"]'); await sleep(200);
  await page.click('[data-menu="gems"]'); await sleep(200);
  await page.click('#gem-shop'); await sleep(200);
  check(await page.isVisible('#shop-list') && await page.evaluate(() => window.__kelimeAvi.back()) === true && await page.isVisible('#modal .menu-list'), 'elmas → mağaza geçişinden sonra geri tuşu menüye dönüyor');
  check(await page.evaluate(() => window.__kelimeAvi.back()) === true && await page.isHidden('#modal'), 'menüdeyken geri tuşu menüyü kapatıyor');
  await page.click('#scr-home [data-act="menu"]'); await sleep(200);
  await page.click('[data-menu="settings"]');
  await sleep(400);
  await shot(page, '23-ayarlar');
  await page.click('#set-sound');
  check((await st(page)).sound === false, 'ses ayarı kapatıldı');
  await page.click('#set-reset');
  await page.click('#set-do-reset');
  await waitScreen(page, 'home');
  const rs = await st(page);
  check(rs.completed === 0 && rs.gems === 200 && rs.cards.length === 0 && rs.sound === false, 'sıfırlama ilerlemeyi sildi, ses ayarını korudu');

  console.log('Eski kayıttan geçiş');
  await page.evaluate(() => localStorage.setItem('kelime-avi:v1', JSON.stringify({ v: 1, level: 9, completed: 8, gems: 150, tut: { first: true }, cards: ['kapadokya', 'efes'], daily: { day: window.__kelimeAvi.today(), streak: 6 }, cur: { n: 9, found: ['BALIK', 'BAL'], rev: [], order: [0, 1, 2, 3, 4] } })));
  await page.reload();
  await waitScreen(page, 'home');
  const mg = await st(page);
  check(mg.level === 9 && mg.gems === 150 && mg.cur === null && mg.daily.streak === 6, 'eski sürüm kaydı açıldı; uyuşmayan yarım bölüm güvenle sıfırlandı');
  await page.click('#btn-play');
  await waitScreen(page, 'game');
  check((await page.$$eval('.cell.found', (e) => e.length)) === 0, 'geçiş sonrası bölüm temiz başladı');

  console.log('Reklam yerleri (deneme kipi: ?reklam=demo)');
  {
    const pa = await ctx.newPage();
    pa.on('pageerror', (e) => errors.push(e.message));
    const seed = (level, gems) => pa.evaluate(([level, gems]) => localStorage.setItem('kelime-avi:v1', JSON.stringify({ v: 1, level, completed: level - 1, gems, tut: { first: true, hintShown: true, hintGiven: true, shuffle: true }, cards: [], daily: { day: window.__kelimeAvi.today(), streak: 1 } })), [level, gems]);
    const bannerOn = () => pa.evaluate(() => getComputedStyle(document.querySelector('#ad-demo')).display !== 'none');
    await pa.goto(FILE + '?reklam=demo');
    await waitScreen(pa, 'home');
    await seed(2, 200);
    await pa.reload();
    await waitScreen(pa, 'home');
    await pa.click('#btn-play');
    await waitScreen(pa, 'game');
    check(!(await bannerOn()), 'ilk 3 bölümde reklam alanı yok');
    await seed(7, 0);
    await pa.reload();
    await waitScreen(pa, 'home');
    await sleep(300);
    check(await bannerOn(), 'ana ekranda alt reklam alanı görünüyor');
    await shot(pa, '26-reklam-ana-ekran');
    await pa.click('#btn-play');
    await waitScreen(pa, 'game');
    await sleep(600);
    const geo = await pa.evaluate(() => {
      const ad = document.querySelector('#ad-demo').getBoundingClientRect();
      const wheel = document.querySelector('#wheel').getBoundingClientRect();
      const cells = [...document.querySelectorAll('.cell')].map((c) => c.getBoundingClientRect());
      return { adTop: ad.top, adH: ad.height, wheelBottom: wheel.bottom, vh: innerHeight, lowest: Math.max(...cells.map((r) => r.bottom)), wheelTop: wheel.top };
    });
    check(geo.adH === 60 && Math.abs(geo.adTop + geo.adH - geo.vh) < 1, 'reklam alanı ekranın en altında, 60 px');
    check(geo.wheelBottom <= geo.adTop - 8, `harf çemberi reklam alanına değmiyor (${Math.round(geo.adTop - geo.wheelBottom)} px boşluk)`);
    check(geo.lowest < geo.wheelTop - 20, 'reklam alanı varken bulmaca çemberle çakışmıyor');
    await shot(pa, '27-reklam-oyun');
    // ödüllü reklam
    await pa.click('#btn-hint');
    await sleep(350);
    check(await pa.isVisible('#gem-ad'), 'elmas bitince "REKLAM İZLE" düğmesi çıkıyor');
    await shot(pa, '28-reklam-izle-dugmesi');
    await pa.click('#gem-ad');
    await sleep(300);
    check(await pa.isVisible('#ad-full'), 'ödüllü reklam tam ekran açıldı');
    check(await pa.evaluate(() => window.__kelimeAvi.back()) === true && await pa.isVisible('#ad-full'), 'reklam sırasında geri tuşu oyunu bozmuyor');
    await shot(pa, '29-reklam-tam-ekran');
    await pa.click('#ad-full-close');
    await sleep(300);
    check((await st(pa)).gems === 25 && (await st(pa)).adDay.n === 1 && await pa.isHidden('#modal'), 'ödüllü reklam bitince +25 elmas verildi, günlük sayaç 1');
    // bölüm arası reklam: 7. bölümü bitir
    await solveRemaining(pa);
    await finishComplete(pa, { next: 'BÖLÜM 8' });
    await pa.click('#btn-next');
    await sleep(400);
    check(!(await pa.isVisible('#ad-full')), 'son reklamdan 2 dakika geçmeden bölüm arası reklam çıkmıyor');
    await waitScreen(pa, 'game');
    await solveRemaining(pa);
    await finishComplete(pa, { next: 'BÖLÜM 9' });
    await pa.evaluate(() => window.__kelimeAvi.ads.testClock(130000));
    await pa.click('#btn-next');
    await sleep(400);
    check(await pa.isVisible('#ad-full'), 'süre dolunca bölüm arasında tam ekran reklam çıktı');
    check((await scr(pa)) === 'complete', 'reklam kapanmadan sonraki bölüm başlamıyor');
    await pa.click('#ad-full-close');
    await waitScreen(pa, 'game');
    check((await st(pa)).level === 9, 'reklam kapanınca sonraki bölüm açıldı');
    await solveRemaining(pa);
    await finishComplete(pa, { next: 'BÖLÜM 10' });
    await pa.evaluate(() => window.__kelimeAvi.ads.testClock(130000));
    await pa.click('#btn-next');
    await sleep(400);
    check(!(await pa.isVisible('#ad-full')), 'art arda bölümlerde reklam çıkmıyor (en sık 3 bölümde bir)');
    // hediye kutusunu reklamla ikiye katlama: 8. bölüm bitince hediye çıkar
    const dstr = (off) => pa.evaluate((off) => { const d = new Date(); d.setDate(d.getDate() + off); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }, off);
    await seed(8, 0);
    await pa.reload(); await waitScreen(pa, 'home');
    await pa.click('#btn-play'); await waitScreen(pa, 'game'); await sleep(400);
    await solveRemaining(pa);
    await waitScreen(pa, 'complete', 10000);
    await pa.waitForSelector('#gift-x2', { timeout: 8000 });
    await shot(pa, '30-hediye-iki-kati');
    await pa.click('#gift-x2'); await sleep(300);
    await pa.click('#ad-full-close'); await sleep(400);
    check((await st(pa)).gems === 200, 'hediye kutusu reklamla ikiye katlandı (+200 elmas)');
    // günlük seri: dün alındıysa 2. gün, gün atlandıysa 1. gün
    for (const [off, streak0, expStreak, expGems, msg] of [[-1, 1, 2, 30, 'dün girildiyse seri 2. güne çıkıyor (+30)'], [-3, 4, 1, 20, 'gün atlanınca seri baştan başlıyor (+20)'], [-1, 7, 1, 20, '7. günden sonra seri 1. güne dönüyor (+20)']]) {
      const day = await dstr(off);
      await pa.evaluate(([day, streak0]) => localStorage.setItem('kelime-avi:v1', JSON.stringify({ v: 1, level: 10, completed: 9, gems: 0, tut: { first: true }, cards: [], daily: { day, streak: streak0 } })), [day, streak0]);
      await pa.reload(); await waitScreen(pa, 'home'); await sleep(900);
      const sx = await st(pa);
      check(sx.daily.streak === expStreak && sx.gems === expGems && await pa.isVisible('#modal'), 'günlük ödül: ' + msg);
      if (off === -1 && streak0 === 1) await shot(pa, '31-gunluk-odul-2-gun');
    }
    await pa.close();
  }

  console.log('Küçük ekran ve masaüstü (en büyük bulmacalar, reklam alanı açık)');
  const big = await page.evaluate(() => {
    const byCols = LEVELS.reduce((a, b) => (b.cols > a.cols || (b.cols === a.cols && b.rows > a.rows) ? b : a));
    const byRows = LEVELS.reduce((a, b) => (b.rows > a.rows || (b.rows === a.rows && b.cols > a.cols) ? b : a));
    return [...new Set([byCols.n, byRows.n, LEVELS.length])];
  });
  for (const [w, h, name] of [[360, 640, '24-kucuk-ekran'], [320, 568, '24b-cok-kucuk-ekran'], [1280, 800, '25-masaustu']]) {
    const p2 = await browser.newPage({ viewport: { width: w, height: h } });
    p2.on('pageerror', (e) => errors.push(e.message));
    await p2.goto(FILE + '?reklam=demo');
    await p2.waitForFunction(() => window.__kelimeAvi && window.__kelimeAvi.screen() === 'home');
    for (const lvl of big) {
      await p2.evaluate((lvl) => { localStorage.setItem('kelime-avi:v1', JSON.stringify({ v: 1, level: lvl, completed: lvl - 1, gems: 300, tut: { first: true, hintShown: true, hintGiven: true, shuffle: true }, cards: [], daily: { day: window.__kelimeAvi.today(), streak: 1 } })); }, lvl);
      await p2.reload();
      await p2.waitForFunction(() => window.__kelimeAvi.screen() === 'home');
      await p2.click('#btn-play');
      await p2.waitForFunction(() => window.__kelimeAvi.screen() === 'game');
      await sleep(600);
      const o = await p2.evaluate(() => {
        const cells = [...document.querySelectorAll('.cell')].map((c) => c.getBoundingClientRect());
        const wheel = document.querySelector('#wheel').getBoundingClientRect();
        const ad = document.querySelector('#ad-demo').getBoundingClientRect();
        const top = document.querySelector('#scr-game .topbar').getBoundingClientRect();
        return { lowest: Math.max(...cells.map((r) => r.bottom)), highest: Math.min(...cells.map((r) => r.top)), topBottom: top.bottom, size: Math.min(...cells.map((r) => r.width)), wheelTop: wheel.top, wheelBottom: wheel.bottom, adTop: ad.top, scrollW: document.documentElement.scrollWidth, vw: innerWidth, L: window.__kelimeAvi.level() };
      });
      check(o.lowest < o.wheelTop - 20 && o.highest >= o.topBottom - 1, `${w}x${h} bölüm ${lvl} (${o.L.cols}x${o.L.rows}): bulmaca çemberle ve üst çubukla çakışmıyor`);
      check(o.size >= 22, `${w}x${h} bölüm ${lvl}: kutu boyu ${Math.round(o.size)} px (en az 22)`);
      check(o.wheelBottom <= o.adTop, `${w}x${h} bölüm ${lvl}: çember reklam alanının üstünde`);
      check(o.scrollW <= o.vw, `${w}x${h} bölüm ${lvl}: yatay kaydırma yok`);
      if (lvl === big[0]) await p2.screenshot({ path: join(OUT, name + '.png') });
    }
    await p2.close();
  }

  // Hata düzeltmesi: son kelime bulunduktan hemen sonra uygulama kapanırsa bölüm 58'de olduğu gibi takılı kalmasın
  {
    const kayitlar = [
      ['bütün kelimeler kayıtlı', { found: ['KALEM', 'KALE', 'ELMA', 'MAL', 'KEL'], rev: [] }],
      ['son kelimenin harfleri ipucuyla açık, kelime kayıtta yok', { found: ['KALEM', 'KALE', 'ELMA', 'MAL'], rev: ['4,0', '4,2'] }],
    ];
    const p3 = await browser.newPage({ viewport: { width: 390, height: 844 } });
    p3.on('pageerror', (e) => errors.push(String(e)));
    await p3.goto(FILE);
    await p3.waitForFunction(() => window.__kelimeAvi && window.__kelimeAvi.screen() === 'home');
    for (const [ad, cur] of kayitlar) {
      await p3.evaluate((cur) => { localStorage.setItem('kelime-avi:v1', JSON.stringify({ v: 1, level: 58, completed: 57, gems: 300, freeHints: 0, tut: { first: true, hintShown: true, hintGiven: true, shuffle: true }, cards: [], daily: { day: window.__kelimeAvi.today(), streak: 1 }, cur: { n: 58, found: cur.found, rev: cur.rev, order: [0, 1, 2, 3, 4], bonus: [] } })); }, cur);
      await p3.reload();
      await p3.waitForFunction(() => window.__kelimeAvi.screen() === 'home');
      await p3.click('#btn-play');
      const bitti = await p3.waitForFunction(() => window.__kelimeAvi.screen() === 'complete', null, { timeout: 8000 }).then(() => true, () => false);
      const n = await p3.evaluate(() => window.__kelimeAvi.state().completed);
      check(bitti && n === 58, `yarım kalan bölüm kaydı (${ad}) açılınca bölüm tamamlanıyor`);
    }
    await p3.close();
  }

  // Süre, puan, mağaza, sıralama ve ödüllü reklam sınırı
  {
    console.log('Süre ve puan');
    const TUT = { first: true, hintShown: true, hintGiven: true, shuffle: true };
    const p4 = await browser.newPage({ viewport: { width: 390, height: 844 } });
    p4.on('pageerror', (e) => errors.push(String(e)));
    await p4.goto(FILE);
    await waitScreen(p4, 'home');
    const seedP = (o) => p4.evaluate(([o, TUT]) => localStorage.setItem('kelime-avi:v1', JSON.stringify({ v: 1, gems: 300, freeHints: 0, tut: TUT, cards: [], daily: { day: window.__kelimeAvi.today(), streak: 1 }, ...o })), [o, TUT]);
    await seedP({ level: 10, completed: 9 });
    await p4.reload(); await waitScreen(p4, 'home');
    await p4.click('#btn-play'); await waitScreen(p4, 'game');
    await sleep(2300);
    const t1 = (await st(p4)).cur.t;
    check(t1 >= 1500 && t1 <= 3000 && /^0:0[1-3]$/.test(await p4.textContent('#lvl-time')), `bölüm süresi ilerliyor (${t1} ms, ${await p4.textContent('#lvl-time')})`);
    const setHidden = (h) => p4.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { value: h, configurable: true });
      Object.defineProperty(document, 'visibilityState', { value: h ? 'hidden' : 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, h);
    await setHidden(true);
    const t2 = (await st(p4)).cur.t;
    await sleep(1500);
    const t3 = (await st(p4)).cur.t;
    check(t3 - t2 < 100, `uygulama arka plandayken süre durdu (${t3 - t2} ms)`);
    check(await p4.evaluate(() => JSON.parse(localStorage.getItem('kelime-avi:v1')).cur.t) >= t2 - 300, 'arka plana geçince süre kaydedildi');
    await setHidden(false);
    check(await p4.isVisible('#time-pill') && (await p4.getAttribute('#time-pill', 'data-bonus')) === 'full', 'süre göstergesi yeşil (tam bonus)');
    const bonusAt = (k) => p4.evaluate((k) => { const K = window.__kelimeAvi, c = K.state().cur, t0 = c.t; const E = (15 + K.level().words.reduce((a, p) => a + Array.from(p.w).length, 0) * 5) * 1000; c.t = Math.round(E * k); K.clock.draw(); const b = document.querySelector('#time-pill').dataset.bonus; c.t = t0; K.clock.draw(); return b; }, k);
    check(await bonusAt(2) === 'dec' && await bonusAt(3.5) === 'none' && await bonusAt(1) === 'full', 'süre göstergesi: sarı (bonus azalıyor), gri (bonus bitti)');
    await p4.click('#scr-game [data-act="menu"]'); await sleep(200);
    const t4 = (await st(p4)).cur.t;
    await sleep(1200);
    check((await st(p4)).cur.t - t4 < 100, 'pencere açıkken süre durdu');
    await p4.click('#modal .close');
    await sleep(800);
    check((await st(p4)).cur.t > t4 + 300, 'pencere kapanınca süre devam etti');
    // Yeniden açınca süre kaldığı yerden devam eder
    await p4.evaluate(() => window.__kelimeAvi.back());
    await waitScreen(p4, 'home');
    const tSaved = (await st(p4)).cur.t;
    await p4.reload(); await waitScreen(p4, 'home');
    check(Math.abs((await st(p4)).cur.t - tSaved) < 300, 'yeniden açınca kayıtlı süre korunuyor');
    await p4.click('#btn-play'); await waitScreen(p4, 'game');
    await solveFast(p4);
    await waitScreen(p4, 'complete', 10000);
    await sleep(1300);
    const s10 = await st(p4);
    const pts10 = Number(await p4.getAttribute('#cmp-score', 'data-pts'));
    const base10 = await p4.evaluate(() => LEVELS[9].words.reduce((a, p) => a + Array.from(p.w).length, 0) * 10);
    check(s10.score === pts10 && pts10 >= base10 && pts10 <= base10 * 2 && s10.scored === 10, `bölüm bitince puan verildi (+${pts10}, taban ${base10})`);
    check(/^Süre \d+:\d\d · \+[\d.]+ puan$/.test(await p4.textContent('#cmp-score')) && (await p4.textContent('#cmp-score')).endsWith(`+${pts10.toLocaleString('tr-TR')} puan`), `tebrikler ekranında süre ve puan: "${await p4.textContent('#cmp-score')}"`);
    await shot(p4, '40-sure-puan');
    const sc = (cur) => p4.evaluate((cur) => window.__kelimeAvi.levelScore(LEVELS[57], cur).total, cur);
    check(await sc({ t: 0, h: 0, bonus: [] }) === 380 && await sc({ t: 330000, h: 0, bonus: [] }) === 190 && await sc({ t: 110000, h: 2, bonus: ['A'] }) === 190 + 152 + 20 && await sc({ t: 0, h: 20, bonus: [] }) === 190, 'puan formülü: süre bonusu, ipucu cezası, bonus kelime');
    // Kurtarılan bölüm (son kelimeden sonra uygulama kapandı): puan yalnızca bir kez
    await seedP({ level: 58, completed: 57, score: 1000, scored: 57, cur: { n: 58, found: ['KALEM', 'KALE', 'ELMA', 'MAL', 'KEL'], rev: [], order: [0, 1, 2, 3, 4], bonus: [], t: 30000, h: 0 } });
    await p4.reload(); await waitScreen(p4, 'home');
    await p4.click('#btn-play');
    await waitScreen(p4, 'complete', 10000);
    await sleep(1300);
    check((await st(p4)).score === 1380 && (await p4.textContent('#cmp-score')).startsWith('Süre 0:3'), `kurtarılan bölüm kayıtlı süreyle bir kez puan aldı (${(await st(p4)).score})`);
    await p4.reload(); await waitScreen(p4, 'home');
    await p4.click('#scr-home [data-act="menu"]'); await sleep(200);
    check((await st(p4)).score === 1380 && (await p4.textContent('#menu-score')) === '1.380 puan', 'yeniden açınca puan ikinci kez verilmedi; menüde toplam puan');
    await shot(p4, '41-menu-puan');
    await p4.evaluate(() => window.__kelimeAvi.back());
    // Baştan oynanan bölüm puan vermez
    await seedP({ level: 58, completed: 300, score: 1000, scored: 240, cur: { n: 58, found: ['KALEM', 'KALE', 'ELMA', 'MAL', 'KEL'], rev: [], order: [0, 1, 2, 3, 4], bonus: [], t: 0, h: 0 } });
    await p4.reload(); await waitScreen(p4, 'home');
    await p4.click('#btn-play'); await waitScreen(p4, 'complete', 10000);
    check((await st(p4)).score === 1000, 'tekrar oynanan bölüm puanı değiştirmiyor');

    console.log('Mağaza (Google Play yok)');
    await p4.goto(FILE); await waitScreen(p4, 'home');
    await p4.click('#scr-home [data-act="shop"]'); await sleep(200);
    const packs = await p4.$$eval('#shop-list [data-buy]', (b) => b.map((x) => ({ id: x.dataset.buy, dis: x.disabled })));
    check(packs.map((p) => p.id).join(',') === 'gems_500,gems_1200,gems_2500,gems_6500' && packs.every((p) => p.dis), 'mağaza 4 paketi gösteriyor, düğmeler kapalı');
    check((await p4.textContent('#shop-note')) === 'Satın alma yalnızca Google Play sürümünde.', 'tarayıcıda "yalnızca Google Play sürümünde" yazıyor');
    check(/En popüler/.test(await p4.textContent('#shop-list')) && /\+%20/.test(await p4.textContent('#shop-list')), 'paket rozetleri görünüyor');
    await shot(p4, '42-magaza');
    await p4.click('#shop-free'); await sleep(200);
    check(/Elmas kazan/.test(await p4.textContent('#modal')) && await p4.isVisible('#gem-shop'), 'mağazadan elmas kazanma penceresine geçiliyor');
    await p4.click('#gem-shop'); await sleep(200);
    check(await p4.isVisible('#shop-list'), 'elmas penceresinden mağazaya geçiliyor');
    await p4.click('#modal .close');

    console.log('Sıralama (çevrim dışı, ayar boş)');
    await p4.click('#scr-home [data-act="menu"]'); await sleep(200);
    await p4.click('[data-menu="rank"]'); await sleep(200);
    check(await p4.isVisible('#rank-soon') && /Sıralama yakında/.test(await p4.textContent('#rank-soon')), 'sıralama penceresi "Sıralama yakında" diyor');
    check((await p4.textContent('#rank-score')) === '1.000', 'sıralama penceresinde kendi puanın');
    const tryNick = async (v) => { await p4.fill('#nick-in', v); await p4.click('#nick-save'); await sleep(150); return (await p4.isVisible('#nick-err')) ? await p4.textContent('#nick-err') : ''; };
    check(/en az 3/.test(await tryNick('ab')), 'takma ad: 2 karakter reddedildi');
    check(/harf, rakam/.test(await tryNick('ali<b>')), 'takma ad: geçersiz karakter reddedildi');
    check(/uygun değil/.test(await tryNick('0r0spu çocuk')), 'takma ad: küfür süzgeci çalışıyor');
    check(await p4.evaluate(() => ['Kemal', 'Işık_42', 'Ayşe Gül', 'Sıkı Oyuncu'].every((n) => !window.__kelimeAvi.checkNick(n).error)), 'takma ad: olağan Türkçe adlar kabul ediliyor');
    check(await tryNick('Işık_42') === '' && /Işık_42/.test(await p4.textContent('#nick-me')), 'takma ad kaydedildi');
    await shot(p4, '43-siralama');
    await p4.click('#nick-leave'); await sleep(200);
    check(await p4.isVisible('#nick-form') && await p4.evaluate(() => !JSON.parse(localStorage.getItem('kelime-avi:online') || '{}').nick), '"Sıralamadan çık" takma adı sildi');
    await p4.close();

    console.log('Ödüllü reklam günlük sınırı');
    const p5 = await browser.newPage({ viewport: { width: 390, height: 844 } });
    p5.on('pageerror', (e) => errors.push(String(e)));
    await p5.goto(FILE + '?reklam=demo'); await waitScreen(p5, 'home');
    const seedAd = (n) => p5.evaluate(([n, TUT]) => localStorage.setItem('kelime-avi:v1', JSON.stringify({ v: 1, level: 10, completed: 9, gems: 0, freeHints: 0, tut: TUT, cards: [], daily: { day: window.__kelimeAvi.today(), streak: 1 }, adDay: { day: window.__kelimeAvi.today(), n } })), [n, TUT]);
    await seedAd(9);
    await p5.reload(); await waitScreen(p5, 'home');
    await p5.click('#btn-play'); await waitScreen(p5, 'game'); await sleep(300);
    await p5.click('#btn-hint'); await sleep(300);
    await p5.click('#gem-ad'); await sleep(300);
    await p5.click('#ad-full-close'); await sleep(300);
    const s9 = await st(p5);
    check(s9.gems === 25 && s9.adDay.n === 10, '10. reklam +25 elmas verdi, sayaç 10');
    await p5.click('#btn-hint'); await sleep(300);
    check(await p5.isDisabled('#gem-ad') && /Bugünlük reklam hakkın bitti/.test(await p5.textContent('#gem-ad-note')), 'günde 10 reklamdan sonra "Bugünlük reklam hakkın bitti"');
    await shot(p5, '44-reklam-siniri');
    await p5.click('#modal .close'); await sleep(200);
    await p5.evaluate(() => { window.__kelimeAvi.state().adDay.day = '2000-01-01'; });
    await p5.click('#btn-hint'); await sleep(300);
    check(!(await p5.isDisabled('#gem-ad')), 'ertesi gün reklam hakkı yenilendi');
    // Deneme kipinde satın alma akışı
    await p5.click('#gem-shop'); await sleep(200);
    await p5.click('[data-buy="gems_500"]'); await sleep(200);
    await p5.click('#demo-ok'); await sleep(300);
    check((await st(p5)).gems === 25 + 500, 'deneme kipinde satın alma +500 elmas verdi');
    await p5.close();

    console.log('Mağaza (Google Play köprüsü taklidi)');
    const bctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await bctx.addInitScript(() => {
      window.__buys = [];
      window.AndroidBilling = {
        isReady: () => true,
        getProducts: () => JSON.stringify([{ id: 'gems_500', price: '₺49,99', title: '500 elmas' }, { id: 'gems_1200', price: '₺99,99', title: '1200 elmas' }]),
        buy: (id) => { window.__buys.push(id); setTimeout(() => window.__kelimeAviShop.onPurchase(id, true, ''), 50); return true; },
      };
      // Açılışta geri yüklenen satın alma (mağaza hiç açılmadan)
      if (location.protocol === 'file:' && !localStorage.getItem('test-restored')) {
        localStorage.setItem('test-restored', '1');
        const f = () => (window.__kelimeAviShop ? window.__kelimeAviShop.onPurchase('gems_1200', true, '') : setTimeout(f, 2));
        f();
      }
    });
    const p6 = await bctx.newPage();
    p6.on('pageerror', (e) => errors.push(String(e)));
    await p6.goto(FILE); await waitScreen(p6, 'home');
    await sleep(300);
    check((await st(p6)).gems === 200 + 1200 && await p6.evaluate(() => JSON.parse(localStorage.getItem('kelime-avi:v1')).gems) === 1400, 'açılışta geri yüklenen satın alma bir kez verildi ve kaydedildi');
    await p6.click('#scr-home [data-act="shop"]'); await sleep(200);
    check((await p6.textContent('[data-buy="gems_500"]')) === '₺49,99' && !(await p6.isDisabled('[data-buy="gems_500"]')), 'fiyat Google Play\'den geliyor, düğme açık');
    check(await p6.isDisabled('[data-buy="gems_2500"]'), 'fiyatı gelmeyen paket kapalı');
    await p6.evaluate(() => window.__kelimeAviShop.onProducts(JSON.stringify([{ id: 'gems_2500', price: '₺199,99', title: '' }])));
    check((await p6.textContent('[data-buy="gems_2500"]')) === '₺199,99', 'onProducts açık mağazayı güncelliyor');
    await p6.click('[data-buy="gems_500"]'); await sleep(500);
    const sb = await st(p6);
    check(sb.gems === 1400 + 500 && (await p6.evaluate(() => window.__buys)).join() === 'gems_500', 'satın alma +500 elmas verdi (bir kez)');
    check((await p6.textContent('#shop-gems')) === '1.900', 'mağazadaki elmas sayısı güncellendi');
    await p6.evaluate(() => { window.__kelimeAviShop.onPurchase('gems_bilinmeyen', true, ''); window.__kelimeAviShop.onPurchase('gems_500', false, 'Satın alma iptal edildi.'); });
    await sleep(100);
    check((await st(p6)).gems === 1900 && /iptal/.test(await p6.textContent('#toast')), 'bilinmeyen ürün ve iptal elmas vermedi, iptal mesajı gösterildi');
    await shot(p6, '45-magaza-play');
    check(await p6.evaluate(() => JSON.parse(localStorage.getItem('kelime-avi:v1')).gems) === 1900, 'satın alınan elmas kaydedildi');
    await bctx.close();
  }

  check(errors.length === 0, 'tarayıcıda hata yok' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  console.log(`\n${checks - failures}/${checks} kontrol geçti. Ekran görüntüleri: ${OUT}`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
