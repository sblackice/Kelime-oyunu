#!/usr/bin/env bash
# Kelime Avı – Android emülatöründe duman testi (GitHub Actions içinde çalışır).
# Uygulamayı kurar, açar, çökmediğini doğrular ve ekran görüntüleri alır.
# Kullanım: emulator-test.sh <debug-apk> <çıktı-klasörü>
set -u
APK="$1"; OUT="$2"; PKG=sblackice.studio.kelimeavi
mkdir -p "$OUT"
fail=0

shot() { adb exec-out screencap -p > "$OUT/$1.png"; echo "ekran görüntüsü: $1"; }
# Oyuna küçük bir JavaScript komutu gönderir (yalnızca debug derlemesinde çalışan kanca)
js() { adb shell am start -n "$PKG/.MainActivity" --es js64 "$(printf '%s' "$1" | base64 -w0)" > /dev/null; }
alive() { adb shell pidof "$PKG" > /dev/null; }
check() { if eval "$2"; then echo "  ✓ $1"; else echo "  ✗ $1"; fail=1; fi; }

adb logcat -c
adb install -r "$APK" || { echo "kurulum başarısız"; exit 1; }
adb shell am start -W -n "$PKG/.MainActivity"
sleep 25
shot 01-acilis
check "uygulama açıldı ve çalışıyor" alive

# Kaydı 7. bölüme al (reklam şeridi 3. bölümden sonra görünür) ve yeniden yükle
js "localStorage.setItem('kelime-avi:v1', JSON.stringify({v:1,level:7,completed:6,gems:0,tut:{first:true,hintShown:true,hintGiven:true,shuffle:true},cards:[],daily:{day:(function(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})(),streak:1}})); location.reload();"
sleep 15
shot 02-ana-ekran-reklam-seridi
js "console.log('KA-SURUM ' + __kelimeAvi.version + ' ' + document.querySelector('#home-ver').textContent);"
sleep 2
js "console.log('KA-DURUM ' + JSON.stringify({ekran: __kelimeAvi.screen(), bolum: __kelimeAvi.state().level, reklamAcik: __kelimeAvi.ads.enabled, bolumSayisi: LEVELS.length, en: innerWidth, boy: innerHeight}));"
sleep 2
js "document.querySelector('#btn-play').click();"
sleep 6
shot 03-oyun
check "oyun ekranı açıkken uygulama çalışıyor" alive

# Elmas 0: ipucu → 'Elmasın bitti' penceresi → REKLAM İZLE
js "document.querySelector('#btn-hint').click();"
sleep 3
shot 04-elmas-penceresi
js "console.log('KA-ODULLU hazir=' + __kelimeAvi.ads.rewardedReady()); var b=document.querySelector('#gem-ad'); if(b) b.click();"
# Deneme ödüllü reklamının süresi değişebilir: elmas gelene (reklam bitene) kadar en çok ~45 sn bekle
sleep 8
for k in $(seq 1 12); do adb logcat -d | grep -aq "KA-ODUL-BITTI" && break; js "if(__kelimeAvi.state().gems>0&&!document.querySelector('#ad-full'))console.log('KA-ODUL-BITTI')"; sleep 3; done
shot 05-odullu-reklam
js "console.log('KA-GERI-ONCE ' + 'modal=' + !document.querySelector('#modal').hidden + ' reklam=' + !!document.querySelector('#ad-full') + ' ekran=' + __kelimeAvi.screen() + ' elmas=' + __kelimeAvi.state().gems);"
sleep 2
adb shell input keyevent KEYCODE_BACK
sleep 4
js "console.log('KA-GERI-SONRA ' + 'modal=' + !document.querySelector('#modal').hidden + ' reklam=' + !!document.querySelector('#ad-full') + ' ekran=' + __kelimeAvi.screen() + ' elmas=' + __kelimeAvi.state().gems);"
sleep 2
shot 06-geri-tusu-sonrasi
check "reklam denemesinden sonra uygulama çalışıyor" alive

# Bölümü bitir (her kelimeden sonra harf animasyonunun bitmesi beklenir; yavaş emülatörde
# sabit aralıkla yazmak kelimelerin oyun "meşgul"ken gönderilip yok sayılmasına yol açıyordu),
# sonraki bölüme geçerken tam ekran (geçiş) reklamı dene.
# Önceki adımda pencere açık kaldıysa (ör. ödüllü reklam yüklenemediyse) önce kapat; yukarıdaki
# KA-GERI satırları geri tuşunun ne yaptığını ayrıca kaydeder.
js "if(!document.querySelector('#modal').hidden){console.log('KA-UYARI pencere hâlâ açıktı, kapatılıyor');document.querySelector('#modal [data-close]')&&document.querySelector('#modal [data-close]').click()}"
sleep 2
js "(function(){var w=__kelimeAvi.level().words.map(function(x){return x.w}),i=0,t=0;function bos(){return !document.querySelector('.flyer')&&__kelimeAvi.screen()==='game'}(function next(){if(i>=w.length||++t>200)return;if(!bos())return setTimeout(next,250);var s=__kelimeAvi.state();if(s.cur&&s.cur.found.indexOf(w[i])>=0){i++;return setTimeout(next,250)}Array.from(w[i]).forEach(function(c){document.dispatchEvent(new KeyboardEvent('keydown',{key:c}))});document.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));setTimeout(next,600)})()})();"
for k in $(seq 1 30); do sleep 2; adb logcat -d | grep -aq "KA-BITTI" && break; js "if(__kelimeAvi.screen()==='complete')console.log('KA-BITTI')"; done
sleep 3
shot 07-tebrikler
js "__kelimeAvi.ads.testClock(200000); console.log('KA-GECIS ekran=' + __kelimeAvi.screen() + ' tamamlanan=' + __kelimeAvi.state().completed); document.querySelector('#btn-next').click();"
sleep 8
shot 08-gecis-reklami
adb shell input keyevent KEYCODE_BACK
sleep 5
js "console.log('KA-SONRA ekran=' + __kelimeAvi.screen() + ' bolum=' + __kelimeAvi.state().level);"
sleep 2
shot 09-sonraki-bolum
check "geçiş reklamı denemesinden sonra uygulama çalışıyor" alive

adb logcat -d > "$OUT/logcat.txt"
grep -aE "KA-[A-Z-]+ |KelimeAviAds" "$OUT/logcat.txt" | sed 's/^/  günlük: /' | tail -30
if [ -n "${SURUM:-}" ]; then
  ANDROID_SURUM=$(adb shell dumpsys package "$PKG" | grep -m1 -o 'versionName=[^ ]*' | cut -d= -f2 | tr -d '\r')
  echo "  bilgi: Android sürüm adı=$ANDROID_SURUM, beklenen=$SURUM"
  check "Android uygulama bilgisinde sürüm $SURUM" "[ '$ANDROID_SURUM' = '$SURUM' ]"
  check "oyunun ana ekranında sürüm $SURUM yazıyor" "grep -aq 'KA-SURUM $SURUM sürüm $SURUM' '$OUT/logcat.txt'"
fi
check "çökme (FATAL EXCEPTION) yok" "! grep -a -A3 'FATAL EXCEPTION' '$OUT/logcat.txt' | grep -q '$PKG'"
check "oyun durumu okundu (7. bölüm, reklam köprüsü açık)" "grep -aq 'KA-DURUM.*\"bolum\":7,\"reklamAcik\":true' '$OUT/logcat.txt'"
check "geri tuşu açık pencereyi kapattı" "grep -aq \"KA-GERI-SONRA modal=false\" '$OUT/logcat.txt'"
check "bölüm bitti ve tebrik ekranı açıldı" "grep -aq 'KA-GECIS ekran=complete tamamlanan=7' '$OUT/logcat.txt'"
check "reklamdan sonra 8. bölüm açıldı" "grep -aq 'KA-SONRA ekran=game bolum=8' '$OUT/logcat.txt'"
exit $fail
