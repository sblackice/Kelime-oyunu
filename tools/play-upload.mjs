// AAB dosyasını Google Play'e (Google Play Developer API) yükler. Ek paket gerektirmez.
// Kullanım: PLAY_SERVICE_ACCOUNT_JSON='{...}' node tools/play-upload.mjs <aab> <paket> <kanal> [durum] [notlar]
//   kanal : internal | alpha (kapalı test) | beta (açık test) | production | özel kapalı test adı
//   durum : completed (test edenlere hemen gider) | draft (Play Console'da taslak kalır)
import { readFileSync } from 'node:fs';
import { createSign } from 'node:crypto';

const [aab, pkg, track = 'alpha', status = 'completed', notes = ''] = process.argv.slice(2);
const raw = process.env.PLAY_SERVICE_ACCOUNT_JSON || '';
if (!aab || !pkg) { console.error('Kullanım: node tools/play-upload.mjs <aab> <paket> <kanal> [durum] [notlar]'); process.exit(2); }
if (!raw.trim()) { console.error('PLAY_SERVICE_ACCOUNT_JSON boş.'); process.exit(2); }

let sa;
try { sa = JSON.parse(raw); } catch { console.error('Hizmet hesabı JSON okunamadı (dosyanın tamamını kopyaladığından emin ol).'); process.exit(2); }

const b64 = (b) => Buffer.from(b).toString('base64url');
async function token() {
  const now = Math.floor(Date.now() / 1000);
  const body = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }));
  const sig = createSign('RSA-SHA256').update(body).sign(sa.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: body + '.' + sig }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error('Google girişi başarısız: ' + JSON.stringify(j));
  return j.access_token;
}

const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${pkg}`;
const UP = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${pkg}`;
let auth;
async function call(method, url, body, type = 'application/json') {
  const r = await fetch(url, { method, headers: { authorization: 'Bearer ' + auth, ...(body ? { 'content-type': type } : {}) }, body });
  const t = await r.text();
  if (!r.ok) {
    const e = new Error(`${method} ${url.replace(/\?.*/, '')} → ${r.status}: ${t}`);
    e.status = r.status; e.text = t; throw e;
  }
  return t ? JSON.parse(t) : {};
}

async function run(st) {
  const edit = await call('POST', `${API}/edits`);
  const id = edit.id;
  const bundle = await call('POST', `${UP}/edits/${id}/bundles?uploadType=media`, readFileSync(aab), 'application/octet-stream');
  console.log('Yüklendi. Sürüm kodu:', bundle.versionCode);
  const release = { versionCodes: [String(bundle.versionCode)], status: st };
  if (notes) release.releaseNotes = [{ language: 'tr-TR', text: notes.slice(0, 500) }];
  await call('PUT', `${API}/edits/${id}/tracks/${track}`, JSON.stringify({ track, releases: [release] }));
  await call('POST', `${API}/edits/${id}:commit`);
  console.log(`Tamam: sürüm ${bundle.versionCode} → "${track}" kanalına (${st}) gönderildi.`);
  return bundle.versionCode;
}

try {
  auth = await token();
  try { await run(status); }
  catch (e) {
    // Hiç incelenmemiş (taslak) uygulamalarda Google yalnızca "draft" kabul eder.
    if (status !== 'draft' && /draft app/i.test(e.text || '')) {
      console.log('Uygulama henüz taslak; sürüm taslak olarak gönderiliyor...');
      await run('draft');
    } else throw e;
  }
} catch (e) {
  const m = String(e.message || e);
  console.error('::error::' + m);
  if (e.status === 404) console.error(`::error::"${pkg}" paket adlı uygulama bulunamadı ya da hizmet hesabının bu uygulamaya izni yok.`);
  if (e.status === 403 || /invalid_grant/.test(m)) console.error('::error::Hizmet hesabına Play Console → Kullanıcılar ve izinler bölümünden bu uygulama için "Sürüm yayınlama" izni ver (ya da JSON anahtarı hatalı/silinmiş).');
  if (/APK specifies a version code that has already been used|version code/i.test(m)) console.error('::error::Bu sürüm kodu daha önce yüklenmiş. İşlemi yeniden çalıştır (yeni numara alır).');
  process.exit(1);
}
