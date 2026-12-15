/* Kelime Avı – çevrim içi sıralama ayarı (Firebase).
   İkisi de boşsa sıralama kapalıdır: oyun "Sıralama yakında" der ve yalnızca kendi puanını gösterir.
   Doldurmak için docs/SIRALAMA-KURULUM.md dosyasındaki adımları izle.
   Not: Firebase web API anahtarı gizli bir şifre değildir; güvenliği Firestore güvenlik kuralları sağlar. */
window.KELIMEAVI_ONLINE = window.KELIMEAVI_ONLINE || { apiKey: '', projectId: '' };
