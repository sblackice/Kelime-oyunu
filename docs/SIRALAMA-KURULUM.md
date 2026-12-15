# Sıralamayı açma (Firebase kurulumu, adım adım)

Oyundaki **Sıralama** penceresi, ayar yapılmadıkça "Sıralama yakında" der ve yalnızca oyuncunun kendi puanını gösterir.
Gerçek sıralamayı açmak için Google'ın ücretsiz **Firebase** hizmetinde küçük bir proje açıp iki bilgiyi oyuna yazman yeterli.
Kod hazır; sunucu kurman ya da para ödemen gerekmez (Firebase'in ücretsiz **Spark** planı kullanılır).

> Firebase konsolundaki menü ve düğme adları zamanla değişebilir. Aşağıdaki adlar bu belge yazılırken bilinenlerdir;
> ekranda biraz farklı görürsen en yakın seçeneği seç. Konsol ekranları bu belge için tek tek **doğrulanmadı**.

## Oyun ne gönderiyor?

- Yalnızca oyuncu bir **takma ad seçerse** gönderilir. Seçmezse sıralamaya hiçbir şey gitmez.
- Firebase'de `skorlar` adlı bir koleksiyon vardır. Her oyuncunun bir belgesi olur; belgenin adı oyuncunun anonim numarasıdır (uid).
- Belgedeki alanlar: `nick` (takma ad), `skor` (toplam puan), `bolum` (kaçıncı bölümde), `guncelleme` (zaman).
- Oyuncu "Sıralamadan çık" derse kendi belgesi silinir.
- İnternet yoksa ya da Firebase cevap vermezse oyun hiç beklemez, bozulmaz; sıralama sadece yüklenemez.

## 1. Firebase projesi aç

1. Bilgisayarda <https://console.firebase.google.com> adresine git ve Google hesabınla gir.
2. **Proje oluştur** (Create a project) düğmesine bas.
3. Proje adı yaz, örneğin `kelime-avi`. Firebase altına bir **proje kimliği** (Project ID) önerir, ör. `kelime-avi-1a2b3`. Bunu bir kenara yaz; 5. adımda lazım.
4. Google Analytics sorulursa **kapat** (sıralama için gerekmez, gizlilik metnini de değiştirmen gerekmez).
5. **Proje oluştur** de ve bitmesini bekle.

## 2. Anonim girişi aç

Oyuncudan e-posta ya da şifre istemiyoruz; Firebase her oyuncuya rastgele bir numara verir.

1. Sol menüde **Derleme (Build) → Authentication**'a gir, **Başlayın** (Get started) de.
2. **Sign-in method** (Oturum açma yöntemi) sekmesinde **Anonymous** (Anonim) satırını bul.
3. **Etkinleştir** anahtarını aç ve **Kaydet**.

## 3. Firestore veritabanını oluştur

1. Sol menüde **Derleme (Build) → Firestore Database**'e gir, **Veritabanı oluştur** de.
2. Konum (location) seç. Türkiye'ye yakın bir Avrupa konumu seçebilirsin. **Dikkat:** konum sonradan değiştirilemez.
3. Başlangıç modu sorulursa **üretim modu** (production mode) seç. Kuralları bir sonraki adımda biz yazacağız.
4. Oluşturulmasını bekle. Koleksiyonu elle açmana gerek yok; ilk oyuncu takma ad seçince `skorlar` kendiliğinden oluşur.

## 4. Güvenlik kurallarını yapıştır

1. Firestore Database sayfasında **Kurallar** (Rules) sekmesine geç.
2. Oradaki her şeyi sil ve aşağıdakini **olduğu gibi** yapıştır.
3. **Yayınla** (Publish) düğmesine bas.

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // Sıralama: herkes okuyabilir, herkes yalnızca KENDİ belgesini yazıp silebilir.
    match /skorlar/{uid} {
      allow read: if true;

      allow delete: if request.auth != null && request.auth.uid == uid;

      allow create, update: if request.auth != null
        && request.auth.uid == uid
        && request.resource.data.keys().hasOnly(['nick', 'skor', 'bolum', 'guncelleme'])
        && request.resource.data.nick is string
        && request.resource.data.nick.size() >= 3
        && request.resource.data.nick.size() <= 16
        && request.resource.data.skor is int
        && request.resource.data.skor >= 0
        && request.resource.data.skor <= 200000
        && request.resource.data.bolum is int
        && request.resource.data.bolum >= 1
        && request.resource.data.bolum <= 241
        && request.resource.data.guncelleme is timestamp;
    }

    // Başka hiçbir şeye izin yok
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```

**Bu sayılar nereden geliyor?**
- `skor <= 200000`: Puan her bölüm yalnızca ilk kez bitirilince verilir. Bir bölümün en yüksek puanı "taban × 2 + bonus kelime × 20"dir
  (formül `src/game.js` içinde `levelScore` işlevinin yanında yazılı). 240 bölümün hepsi en hızlı, ipucusuz ve bütün bonus kelimelerle
  bitirilse toplam yaklaşık **185 240** eder; 200 000 bunun biraz üstünde güvenli bir sınırdır. Bölümler değişirse bu sayıyı
  `MAX_SCORE` (`src/game.js`) ile birlikte güncelle.
- `bolum <= 241`: 240 bölüm var; hepsi bitince oyun "241. bölüm" der.
- Takma ad 3–16 karakter: oyun da aynı kuralı denetler.

## 5. apiKey ve projectId'yi oyuna yaz

1. Firebase konsolunda sol üstteki **dişli çark → Proje ayarları**'na gir.
2. **Genel** sekmesinde **Uygulamalarınız** bölümünde **Web** (`</>`) simgesine bas, bir ad ver (ör. `kelime-avi-web`), **Kaydet**.
   (Firebase Hosting'i işaretlemene gerek yok.)
3. Ekranda bir `firebaseConfig` kodu çıkar. Oradaki iki değeri kopyala: `apiKey` ve `projectId`.
4. Projede `src/online-config.js` dosyasını aç ve şöyle doldur:

```js
window.KELIMEAVI_ONLINE = window.KELIMEAVI_ONLINE || { apiKey: 'AIza...BURAYA', projectId: 'kelime-avi-1a2b3' };
```

5. Oyunu yeniden derle: `node tools/build.mjs` (ya da GitHub'daki otomatik derlemenin çalışmasını bekle) ve yeni sürümü yükle.

> **apiKey gizli bir şifre mi?** Hayır. Firebase'in web API anahtarı uygulamanın içinde herkesin görebileceği bir kimliktir;
> verini koruyan şey 4. adımdaki **güvenlik kurallarıdır**. Yine de istersen Google Cloud Console'da bu anahtarı yalnızca
> "Identity Toolkit API", "Token Service API" ve "Cloud Firestore API" ile sınırlayabilirsin (**doğrulanmadı**: menü adları farklı olabilir).

## 6. Dene

1. Oyunu aç → ana ekranda kupa simgeli puan düğmesine bas → **Sıralama** penceresi açılır.
2. Bir takma ad yaz, **KATIL**'a bas. Birkaç saniye sonra listede kendi adını sarı satırda görmelisin.
3. Firebase konsolunda **Firestore Database → Veri** sekmesinde `skorlar` koleksiyonunu ve senin belgeni görebilirsin.
4. **Sıralamadan çık**'a bas: belgenin konsoldan da kaybolması gerekir.

Liste boş kalıyor ya da "yüklenemedi" diyorsa: 2. adımda Anonim girişi açtığından, 4. adımda kuralları **yayınladığından**
ve `online-config.js`'deki iki değerin doğru kopyalandığından emin ol.

## Uygunsuz takma adlar

Oyunda basit bir Türkçe küfür süzgeci var ama her şeyi yakalayamaz. Uygunsuz bir ad görürsen Firebase konsolunda
**Firestore Database → Veri → skorlar** içinde o belgeyi bulup sil.

## Dürüst bir uyarı: puanlar hileye açık

Puan oyuncunun telefonunda hesaplanır ve oradan gönderilir. Güvenlik kuralları yalnızca "kendi belgeni yaz" ve
"puan 0 ile 200 000 arasında olsun" gibi kabaca denetimler yapar; **puanın gerçekten oynanarak kazanıldığını doğrulayamaz.**
Bilgili biri sahte bir puan gönderebilir. Bunu tam önlemek için puanı bir sunucuda doğrulamak gerekir (ör. Cloud Functions;
bu ücretli Blaze planı isteyebilir, **doğrulanmadı**). Küçük bir oyunda, şüpheli kayıtları konsoldan silmek çoğu zaman yeterlidir.

## Ücretsiz kotalar

Spark planının günlük okuma/yazma ve anonim kullanıcı sınırları vardır. Güncel sayıları Firebase'in fiyatlandırma sayfasında
kontrol et (<https://firebase.google.com/pricing>); bu belgede sayı verilmedi. Oyun sıralamayı yalnızca pencere açılınca okur
(en çok 50 kayıt + 1 sayım) ve yalnızca takma adlı oyuncular için bölüm sonunda bir kez yazar.

## Gizlilik

Sıralama açıldığında gizlilik politikası (`docs/gizlilik.html`) ve Play Console'daki **Veri güvenliği** formu buna göre
güncellenmiş olmalı (bkz. `PLAY-STORE-YUKLEME.md`, 6b).
