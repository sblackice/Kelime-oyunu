# Kelime Avı: Anadolu Yolculuğu – Google Play'e Yükleme (adım adım)

Bu belge, oyunu Google Play'e yüklemek için yapılacak her şeyi sırasıyla anlatır.
**Kodla ilgili ayarlar hazırdır.** Aşağıdaki adımlar yalnızca senin hesabınla yapılabilen işlerdir.

> **Dürüst not:** Google'ın ekranları ve kuralları zamanla değişir. Menü adları senin ekranında biraz farklı olabilir.
> Bu belge 29 Kasım 2026'da yazıldı. Google'ın geliştirici sayfalarına (developers.google.com) bu çalışma ortamından
> erişilemedi; o sayfalara dayanan bilgiler arama sonuçlarındaki alıntılardan alındı ve aşağıda **"doğrula"** diye işaretlendi.

## 0. Ne hazır, sana ne kaldı?

| Hazır (kodda) | Senin yapacakların |
|---|---|
| Hedef Android 16 (API 36) — Google Play'in yeni uygulama şartı | 1. ✅ Gizlilik sayfası dolduruldu. Sana kalan: Pages ayarını aç (1 dakika) |
| Google Play için imzalı `.aab` üreten otomatik iş akışı | 2. Yükleme anahtarı oluştur ve sakla (15 dakika) |
| Yükleme anahtarı yerine test anahtarı kullanılırsa derlemeyi durduran denetim | 3. Anahtarı GitHub'a gizli bilgi olarak ekle (10 dakika) |
| Deneme reklam kimlikleriyle Play sürümü derlenirse derlemeyi durduran denetim | 4. ✅ Kendiliğinden: AdMob kimlikleri yoksa Play paketi reklamsız derlenir |
| Gizlilik politikası sayfası (`docs/gizlilik.html`) ve oyunun Ayarlar penceresinde bağlantısı | 5. AAB dosyasını üret ve indir (tek tık + 10 dakika bekleme) |
| Mağaza metinleri ve görselleri (`docs/MAGAZA-METINLERI.md`, `store/`) | 6. Play Console'da uygulamayı oluştur, formları doldur (geliştirici adı: **sblackice.Studio**) |
| Sürüm 1.0, sürüm kodu her yüklemede kendiliğinden artar | 7. Kapalı test (en az 12 kişi, 14 gün) ve yayın başvurusu |

## 1. Gizlilik politikasını yayınla

Reklam gösteren uygulamalarda Google Play herkesin açabileceği bir gizlilik politikası adresi ister.

1. ✅ **Yapıldı:** `docs/gizlilik.html` dolduruldu. Geliştirici: **sblackice.Studio**, tarih: 5 Aralık 2026.
   İletişim olarak e-posta yerine GitHub'daki soru sayfası (Issues) yazıldı; böylece kişisel e-postan sayfada görünmez.
   Play Console senden yine bir geliştirici e-postası ister; o adres mağaza sayfasında görünür (oyun için ayrı bir Gmail açman iyi olur).
2. **(Sen yapacaksın — benim erişimim bu ayara izin vermiyor)** GitHub'da deponu aç → **Settings** → soldan **Pages**.
3. **Source:** `Deploy from a branch`. **Branch:** `claude/confident-meitner-vsw0sr`, klasör: `/docs` → **Save**.
4. 1–2 dakika bekle. Sayfa şu adreste açılır: <https://sblackice.github.io/Kelime-oyunu/gizlilik.html>
   Oyundaki **Ayarlar → Gizlilik politikası** bağlantısı da bu adrese gider.

**Bilmen gereken:** Deponun tamamı zaten herkese açık (public). Pages açılınca `docs/` klasöründeki belgeler de bir web sitesi olarak okunabilir hâle gelir.

## 2. Yükleme anahtarı (upload key) oluştur

Google Play'de iki anahtar vardır:

- **Uygulama imzalama anahtarı:** Google oluşturur ve saklar. Buna "Play Uygulama İmzalama" denir.
- **Yükleme anahtarı:** Sen oluşturursun. Google'a yüklediğin dosyayı bununla imzalarsın.

Yükleme anahtarını kaybedersen, hesap sahibi Play Console'dan [yükleme anahtarının sıfırlanmasını isteyebilir](https://support.google.com/googleplay/android-developer/answer/9842756). Yine de kaybetmemek en iyisidir.

**Yol A – Android Studio ile (en kolay):**
1. [Android Studio](https://developer.android.com/studio)'yu kur (ücretsiz, resmî Google aracı).
2. Kaynak ZIP'teki `android/` klasörünü aç: **File → Open**.
3. **Build → Generate Signed App Bundle or APK → Android App Bundle → Next → Create new...**
4. **Key store path:** Proje klasörünün **dışında** bir yer seç. Örnek: `Belgeler/KelimeAvi-gizli/upload.jks`.
5. İki parola belirle, **Alias** alanına `upload` yaz. Ad soyad alanını doldur (ülke kodu: `TR`) → **OK**.
6. Anahtar oluştu; pencereyi kapatabilirsin. Paketi GitHub üretecek.

**Yol B – Komutla:** Java ya da Android Studio kuruluysa terminalde şunu çalıştır:
```bash
keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
```
Windows'ta `keytool` bulunamazsa tam yolunu yaz:
`"C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe"`

**Çok önemli:**
- `upload.jks` dosyasını ve iki parolayı **iki ayrı güvenli yerde** sakla. Örnek: bir parola yöneticisi ve bir USB bellek.
- Bu dosyayı ve parolaları **kimseyle paylaşma, sohbete yapıştırma, e-postayla gönderme**. Claude'a da verme; bir sonraki adımda yalnızca GitHub'ın gizli kasasına girilecek.

## 3. Anahtarı GitHub'a gizli bilgi (secret) olarak ekle

GitHub, gizli bilgileri şifreli saklar. Herkese açık depolarda da başkaları bu bilgileri göremez; günlüklerde `***` olarak gizlenirler.

1. Anahtar dosyasını metne (base64) çevir ve panoya kopyala:
   - **Windows (PowerShell):**
     ```powershell
     [Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\Users\ADIN\Documents\KelimeAvi-gizli\upload.jks")) | Set-Clipboard
     ```
   - **Mac (Terminal):** `base64 -i ~/Documents/KelimeAvi-gizli/upload.jks | pbcopy`
2. GitHub'da deponu aç → **Settings → Secrets and variables → Actions → New repository secret**. Şu 4 bilgiyi tek tek ekle:

| Name (birebir aynı yaz) | Secret (değer) |
|---|---|
| `PLAY_UPLOAD_KEYSTORE_BASE64` | Panoya kopyaladığın uzun metin |
| `PLAY_UPLOAD_KEYSTORE_PASSWORD` | Anahtar deposu (key store) parolası |
| `PLAY_UPLOAD_KEY_ALIAS` | `upload` (ya da kendi verdiğin takma ad) |
| `PLAY_UPLOAD_KEY_PASSWORD` | Anahtar (key) parolası |

## 4. Reklam kimlikleri

✅ **Kendiliğinden ayarlanır, bir şey yapman gerekmez.** Deneme reklamları para kazandırmadığı için Play paketi onlarla yayınlanmaz:

- `android/ads.properties` içinde hâlâ Google'ın **deneme** kimlikleri varsa, "Google Play paketi (AAB)" işlemi Play paketini **reklamsız** derler ve bunu sayfanın üstünde sarı bir uyarıyla yazar. GitHub'daki test APK'ları deneme reklamlarıyla kalır.
- **Reklamı açmak için (sonra):** [AdMob](https://admob.google.com)'da uygulamayı ve 3 reklam birimini (Banner, Geçiş, Ödüllü) oluştur ve 4 kimliği bana yaz. Kimlikler yazılınca Play paketi kendiliğinden reklamlı derlenir; sürüm kodu artmış yeni AAB'yi yüklersin. Ayrıntı: [`PLAY-STORE-REHBERI.md`](PLAY-STORE-REHBERI.md) bölüm 3.
- Reklamsız pakette de Google'ın reklam kütüphanesi uygulamanın içinde durur. Bu yüzden Play Console formlarında aşağıdaki gibi "reklam içeriyor" demek en güvenli cevaptır.

## 5. AAB dosyasını üret ve indir

1. GitHub'da deponu aç → **Actions** → soldan **Google Play paketi (AAB)** → **Run workflow** → **Run workflow**.
2. Yaklaşık 5–10 dakika bekle. Yeşil tik çıkınca çalıştırmaya tıkla.
3. Sayfanın altında **Artifacts → google-play-aab** dosyasını indir. İçinden `kelime-avi-1.0.0-10NN.aab` çıkar.
4. Kırmızı çarpı çıkarsa çalıştırmaya tıkla ve hata satırını oku. En sık sebepler:
   - "Eksik gizli bilgi" → 3. adımdaki 4 bilgiden biri eksik.

Dosya GitHub'da 30 gün saklanır. Her çalıştırmada sürüm kodu bir artar; Google Play bunu ister.

## 6. Play Console'da uygulamayı oluştur

[Play Console](https://play.google.com/console) → **Uygulama oluştur**:
- **Ad:** Kelime Avı: Anadolu Yolculuğu
- **Varsayılan dil:** Türkçe
- **Tür:** Oyun · **Ücretsiz**
- Beyan kutularını oku ve işaretle.

### 6a. Uygulama içeriği formları (önerilen cevaplar)

Cevaplar uygulamanın **bugünkü** hâline göredir. Uygulama değişirse cevaplar da değişmeli. Yanlış beyan, uygulamanın kaldırılmasına yol açabilir.

| Form | Önerilen cevap | Neden |
|---|---|---|
| **Gizlilik politikası** | `https://sblackice.github.io/Kelime-oyunu/gizlilik.html` | 1. adım |
| **Uygulama erişimi** | Tüm işlevler özel erişim olmadan kullanılabilir | Giriş/hesap yok |
| **Reklamlar** | Evet, uygulamam reklam içeriyor | AdMob var |
| **İçerik derecelendirmesi** | Kategori: Oyun. Şiddet, cinsellik, küfür, kumar, uyuşturucu: **Hayır**. Kullanıcılar arası iletişim/paylaşım: **Hayır**. Konum paylaşımı: **Hayır**. Dijital satın alma: **Evet** (Google Play'den elmas paketi) | Uygulama içi satın alma var. Sıralamada oyuncular yalnızca birbirlerinin takma adını ve puanını görür; mesajlaşma yok. Takma adların "kullanıcılar arası etkileşim" sayılıp sayılmadığını anketi doldururken **doğrula** |
| **Hedef kitle** | 13–15, 16–17, 18 ve üzeri (**13 yaş altını seçme**) | 13 yaş altı seçilirse Aileler politikası ve sıkı reklam kuralları devreye girer |
| **Reklam kimliği** | Evet, kullanıyor → amaç: Reklam veya pazarlama (ve gerekirse Analiz, Sahtekârlık önleme) | APK'da `AD_ID` izni var (reklam kütüphanesi ekliyor) |
| **Haber uygulaması / Devlet / Finans / Sağlık** | Hayır / Hiçbiri | — |
| **Mağaza sayfası: uygulama içi satın alma** | Evet ("Uygulama içi satın alma içerir") | Elmas paketleri |

### 6b. Veri güvenliği formu (**doğrula**)

Geliştirici olarak sen hiçbir veri toplamıyorsun. Ancak Google'ın reklam kütüphanesi topluyor ve bunun da beyan edilmesi gerekiyor. Google'ın açıklamasına göre bu kütüphane [IP adresi, kullanıcı etkileşimleri, tanılama bilgileri ve cihaz tanımlayıcılarını reklam, analiz ve sahtekârlığı önleme amacıyla kendiliğinden topluyor](https://developers.google.com/admob/android/privacy/play-data-disclosure). Ayrıca [verileri aktarım sırasında TLS ile şifreliyor](https://developers.google.com/admob/android/privacy/play-data-disclosure).

| Soru | Önerilen cevap |
|---|---|
| Uygulama zorunlu veri türlerinden herhangi birini topluyor ya da paylaşıyor mu? | Evet |
| Veriler aktarım sırasında şifreleniyor mu? | Evet |
| **Konum →** Yaklaşık konum | Toplanıyor (IP adresinden) · Amaç: Reklam, Analiz, Sahtekârlık önleme |
| **Uygulama etkinliği →** Uygulama etkileşimleri | Toplanıyor · Amaç: Reklam, Analiz |
| **Uygulama bilgileri ve performansı →** Kilitlenme günlükleri, Tanılama | Toplanıyor · Amaç: Analiz, Sahtekârlık önleme |
| **Cihaz veya diğer kimlikler** | Toplanıyor · Amaç: Reklam, Analiz, Sahtekârlık önleme |

**Sıralama ve satın alma için eklenenler (doğrula):** Bunlar yalnızca `src/online-config.js` doldurulup sıralama açıldıysa geçerlidir (bkz. [`SIRALAMA-KURULUM.md`](SIRALAMA-KURULUM.md)). Ayar boşsa oyun sıralamaya hiçbir şey göndermez.

| Soru | Önerilen cevap |
|---|---|
| **Kişisel bilgiler →** Ad | Toplanıyor (oyuncunun seçtiği takma ad) · Paylaşılmıyor · **İsteğe bağlı** · Amaç: Uygulama işlevleri |
| **Kişisel bilgiler →** Kullanıcı kimlikleri | Toplanıyor (Firebase'in anonim oyuncu numarası) · Paylaşılmıyor · **İsteğe bağlı** · Amaç: Uygulama işlevleri |
| **Finansal bilgiler →** Satın alma geçmişi (formda "İşlem geçmişi" diye de geçebilir) | **doğrula:** Oyun satın alma bilgisini yalnızca telefonda işler, hiçbir sunucuya göndermez. Google'ın tanımına göre yalnızca cihazda işlenen veri "toplanan veri" sayılmayabilir; emin değilsen işaretlemek daha güvenli olabilir. Bu karar doğrulanmadı |
| Kullanıcılar verilerinin silinmesini isteyebilir mi? | **doğrula:** Oyuncu sıralama kaydını oyundaki "Sıralamadan çık" düğmesiyle kendisi siler. Form bir silme bağlantısı (URL) isterse gizlilik politikası adresini ve e-posta yolunu yazabilirsin |
| Hesap oluşturma | "Hesap oluşturmaya izin vermiyor" cevabı korunabilir (takma ad için e-posta/şifre yok, anonim kimlik kullanılıyor) — **doğrula** |

Firebase Google'ın bir hizmeti olduğu ve verileri senin adına işlediği için "paylaşılıyor" yerine "toplanıyor" seçildi (**doğrula**). `veri-guvenligi-kelime-avi.csv` dosyasında Ad ve Kullanıcı kimlikleri satırları bu şekilde işaretlendi; satın alma geçmişi ve silme sorusu işaretlenmedi, onları formda kendin seç.

**"Paylaşılıyor mu?" ve "isteğe bağlı mı?" sorularının cevabını doğrulayamadım.** Formu göndermeden önce Google'ın [Play veri açıklama sayfasını](https://developers.google.com/admob/android/privacy/play-data-disclosure) aç; oradaki tablo, kullandığın kütüphane sürümüne göre kesin cevabı verir (projede `play-services-ads 24.4.0`).

### 6c. Mağaza sayfası
Metinler: [`MAGAZA-METINLERI.md`](MAGAZA-METINLERI.md). Görseller: `store/` klasörü.

| Alan | Dosya / değer |
|---|---|
| Uygulama simgesi | `store/simge-512.png` |
| Öne çıkan görsel | `store/one-cikan-1024x500.png` |
| Telefon ekran görüntüleri | `store/ekran-1.png` … `ekran-6.png` |
| Kategori | Oyun → Kelime |
| İletişim e-postası | `sblackice.studio@gmail.com` (herkese görünür) |

## 7. Kapalı test ve yayın başvurusu

Google'ın resmî sayfasına göre, **13 Kasım 2023'ten sonra açılan kişisel geliştirici hesapları**, yayın başvurusundan önce [en az 12 test kullanıcısıyla, en az 14 gün kesintisiz kapalı test](https://support.google.com/googleplay/android-developer/answer/14151465) yapmak zorunda. Kuruluş hesapları bu şarttan muaf.

1. Play Console → **Test → Kapalı test → Kanal oluştur**.
2. **Test kullanıcıları:** En az 12 kişinin Gmail adresini bir listeye ekle. Bu kişilerin 14 gün boyunca katılımda kalması gerekir; aileni ve arkadaşlarını düşünebilirsin.
3. **Yeni sürüm oluştur.** İlk yüklemede **Play Uygulama İmzalama** sorulur; Google'ın anahtar oluşturmasını kabul et. Ardından 5. adımdaki `.aab` dosyasını yükle.
4. Sürüm notu yaz, ör. "İlk test sürümü". Sonra **İncelemeye gönder**.
5. Test kullanıcıları, Play Console'un verdiği katılım bağlantısıyla oyunu Play Store'dan kurar.
6. 14 gün dolunca: **Panel → Üretim erişimi için başvur**. Google birkaç soru sorar ve testten ne öğrendiğini ister.

**Önemli:** Telefonuna daha önce GitHub'dan (APK ile) kurduğun test sürümü farklı bir anahtarla imzalı. Play Store'dan kurmadan önce onu silmen gerekir. Silince telefondaki ilerleme de silinir.

## 8. Yayından sonra

1. **AdMob'u Play'e bağla:** AdMob → Uygulamalar → uygulamanı seç → **Uygulama ayarları → Uygulama mağazası bilgileri → Ekle**.
2. **app-ads.txt dosyası:** AdMob bu küçük dosyayı, Play'deki "geliştirici web sitesi" alanına yazdığın alan adının **kök dizinine** koymanı ister.
   - GitHub Pages ile bunun için ayrı bir `sblackice.github.io` deposu gerekir; şu anki proje sayfası bir alt klasörde durduğu için uygun değil.
   - Hazır olduğunda birlikte yaparız.
3. **Avrupa izin mesajı:** AdMob → **Gizlilik ve mesajlaşma** → Avrupa düzenlemeleri mesajını oluştur ve yayınla. Oyundaki kod bu pencereyi kendiliğinden gösterir.

## 9. Yeni sürüm (güncelleme) yükleme

1. GitHub → **Actions** → **Google Play paketi (AAB)** → **Run workflow**. Bitince sayfanın altından **google-play-aab** dosyasını indir, ZIP'ten `.aab` dosyasını çıkar.
2. Play Console → uygulaman → **Test → Kapalı test** → kanalını aç → **Yeni sürüm oluştur**.
3. `.aab` dosyasını sürükle. Sürüm kodu her derlemede kendiliğinden artar (1004, 1005 …); Play daha küçük ya da aynı kodu kabul etmez.
4. Sürüm notu yaz (ör. "Menü, süre ve puan, sıralama, elmas mağazası eklendi") → **İleri** → **Kaydet** → **İncelemeye gönder**.
5. Test kullanıcıları güncellemeyi Play Store'dan alır; telefondaki ilerlemeleri silinmez.

**Uygulamanın istediği izinler** (Play Console bunları paketin içinden kendisi okur; senin ayrıca bir şey eklemen gerekmez):
`INTERNET` ve `ACCESS_NETWORK_STATE` (reklam ve sıralama), `com.google.android.gms.permission.AD_ID` (reklam kütüphanesi ekler), `com.android.vending.BILLING` (satın alma kütüphanesi ekler). Konum, kamera, rehber gibi hassas izin **yok**.

## Uygulama içi ürünler (elmas paketleri)

Oyundaki mağaza, elmas paketlerini Google Play üzerinden satar. Kod hazır; ürünleri Play Console'da senin oluşturman gerekir.

**Önce şunlar olmalı:**
- **Ödeme profili (satıcı hesabı):** Play Console → **Ayarlar → Ödeme profili**. Para alabilmek için gerekli; yoksa ürün oluşturamazsın.
- **Satın alma özelliği olan bir AAB yüklenmiş olmalı:** Play, uygulama içi ürün oluşturmana ancak satın alma iznini (BILLING) içeren bir sürüm yüklendikten sonra izin verir (**doğrula**). Bu güncellemeden sonra ürettiğin AAB'yi kapalı ya da dahili teste yüklemen yeterli.

**Ürünleri oluştur:** Play Console → uygulaman → **Para kazanma (Monetize) → Ürünler → Uygulama içi ürünler → Ürün oluştur**. Aşağıdaki 4 ürünü, kimlikleri **harfi harfine aynı** yazarak oluştur (kimlik sonradan değiştirilemez):

| Ürün kimliği | Ne verir |
|---|---|
| `gems_500` | 500 elmas |
| `gems_1200` | 1200 elmas |
| `gems_2500` | 2500 elmas |
| `gems_6500` | 6500 elmas |

- Her birine bir ad ve açıklama yaz (ör. "500 Elmas"), **fiyatı sen belirle**; Play diğer ülkelerin fiyatlarını kendisi önerir.
- Her ürünü **Etkinleştir**. Ürünler oyunda birkaç saat sonra görünebilir.
- Bunlar "tüketilebilir" ürünlerdir: oyuncu aynı paketi istediği kadar tekrar alabilir. Bunu oyun kendisi yönetir, Play'de ayrıca seçmen gereken bir şey yoktur.

**Para ödemeden test et:**
1. Play Console → **Ayarlar → Lisans testi** → kendi Gmail adresini (ve test edecek kişileri) ekle.
2. Uygulamayı Play Store'dan (dahili/kapalı test bağlantısıyla) bu hesapla kur.
3. Mağazada bir pakete dokun: ödeme penceresinde "Test kartı, her zaman onaylanır" gibi seçenekler çıkar; gerçek para çekilmez.
4. "Yavaş test kartı" seçeneğiyle "Ödeme bekleniyor" durumunu da deneyebilirsin.

**Bilinmesi gerekenler:**
- GitHub'dan kurulan test APK'sında ya da Play Store olmayan telefonda/emülatörde mağaza paketleri görünmez; oyun bozulmaz, yalnızca satın alma kapalı kalır.
- Satın alma sırasında uygulama kapanırsa, elmaslar oyun bir sonraki açıldığında eklenir.
- **Bilinen sınırlama:** Satın almalar bir sunucuda doğrulanmıyor (oyunun sunucusu yok). Elmaslar telefonda saklanır; çok ısrarcı bir hileci bunu atlatabilir. Küçük bir oyun için kabul edilebilir bir risktir.
- Para iadesi yapılırsa verilen elmaslar oyundan geri alınmaz.

## 10. Otomatik yükleme (bir kez kurulur, sonra tek tıkla güncelleme)

Bunu bir kez yaparsan her yeni sürüm, GitHub'da tek düğmeyle Google Play'e kendiliğinden gider.

**A. Google Cloud'da "hizmet hesabı" (robot kullanıcı) oluştur**
1. https://console.cloud.google.com adresine gir (Play Console'daki Google hesabınla).
2. Üstten bir proje seç ya da **Yeni proje** oluştur (adı: kelime-avi).
3. Arama kutusuna **Google Play Android Developer API** yaz → aç → **Etkinleştir**.
4. Sol menü: **IAM ve Yönetici → Hizmet hesapları → + Hizmet hesabı oluştur**. Ad: `play-yukleyici` → **Bitti** (rol verme).
5. Oluşan hesaba tıkla → **Anahtarlar** sekmesi → **Anahtar ekle → Yeni anahtar oluştur → JSON** → bir `.json` dosyası iner.
   ⚠️ Bu dosya bir paroladır. Kimseyle paylaşma, sohbete yapıştırma.
6. Hizmet hesabının e-posta adresini kopyala (…@….iam.gserviceaccount.com).

**B. Play Console'da robota izin ver**
1. Play Console → **Kullanıcılar ve izinler → Yeni kullanıcı davet et**.
2. E-posta: az önce kopyaladığın adres.
3. **Uygulama izinleri → Uygulama ekle → Kelime Avı** → **Sürümler** altındaki izinleri (sürümleri test kanallarına/üretime yayınlama) işaretle → **Kullanıcı davet et**.

**C. GitHub'a anahtarı ekle**
1. GitHub → Kelime-oyunu deposu → **Settings → Secrets and variables → Actions → New repository secret**.
2. Name: `PLAY_SERVICE_ACCOUNT_JSON`  Secret: `.json` dosyasının **tamamını** (Not Defteri ile açıp) yapıştır → **Add secret**.
3. Bilgisayardaki `.json` dosyasını güvenli bir yere taşı ya da sil.

**D. Güncellemeyi gönder**
GitHub → **Actions → Google Play paketi (AAB) → Run workflow** → Kanal: `alpha` (kapalı test) → **Run workflow**.
Yeşil tik gelince güncelleme Play'e gitmiştir; Google incelemesi genelde birkaç saat–birkaç gün sürer.

Notlar:
- `alpha` = Play Console'daki varsayılan **Kapalı test** kanalı. Kendi adını verdiğin bir kapalı test kanalı kullanıyorsan bu çalışmayabilir; o zaman AAB'yi elle yükle (bölüm 9).
- Hata "bulunamadı" derse: Play Console'daki uygulamanın paket adı `sblackice.studio.kelimeavi` değildir. Paket adı sonradan değiştirilemez.
- Kanal `yok` seçilirse sadece AAB üretilir, Play'e gönderilmez.
