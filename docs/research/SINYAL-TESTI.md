# Sinyal Testi — kullanıcının kendi ortalamasından ayrışan davranış sinyalleri

**Tarih:** 5 Aralık 2026 (UTC 4 Aralık 22:05–22:30)
**Kod:** `scripts/sinyal-test.ts` + `engine/` (yeni modüller: `signals.ts`, `stats.ts`, `pools.ts`, `hourly.ts`; baz listesi: `scripts/build-bases.ts` → `engine/bases.json`)
**Ham veri:** `sinyal-test-result.json` (tüm alımlar dahil) · otomatik tablolar: `SINYAL-TESTI.data.md`
**API:** bu adımda ~692 / 1500 ağ çağrısı (ilk çalıştırma 664, baz doğrulama 1, kalanı önbellekli tekrar çalıştırmalar). Saat dilimi: Europe/Istanbul. Permütasyon testi: 2000 karıştırma, tohumlu RNG.

## Kısaca sonuç

1. **Tutarlı çıkan tek sinyal ailesi pump.** Son 24 saatte +%20'den fazla yükselmiş token'a yapılan alım, kullanıcının diğer alımlarından medyanda **~32 puan daha kötü**. Aynı token'a art arda yapılan alımlar ayıklandığında da (tekil veri) ve 17 test için çoklu test düzeltmesinden sonra da (BH q = 0,025) bu sonuç geçerli kalıyor. Saatlik mum, günlük mumdan belirgin şekilde daha iyi ayrıştırıyor.
2. **Yeni pool (<24 saat) havuzda güçlü** (−36 puan, q = 0,033), ama yönü kişiye göre değişiyor. HKqe'de −44 puan, 1y3V'de +355 puan; 1y3V erken giriş yapan başarılı bir trader. Yani genel bir uyarı olarak değil, kişisel bir sinyal olarak kullanılmalı. Ayrıca güçlü bir hayatta kalma yanlılığı var (bkz. Sınırlar).
3. **Revenge, gece, seri alım ve endeks sinyalleri ayrışmıyor.** Tüm alımlarla bakıldığında görünen etkiler, token+gün başına ilk alım alınınca kayboluyor ya da işaret değiştiriyor. Örneğin endeks-korku +28'den −8'e dönüyor. Bu etkiler aynı token'a art arda yapılan alımlardan geliyordu.
4. **"6 boş pencerede dur" kuralı kullanılmamalı.** Ait7'nin işlemlerinin %91'ini kaçırdı ve sadece 10 çağrı tasarruf etti.

## 1. Sınıflandırma düzeltmesi

Baz listesini çıkarma kuralı: önbellekteki PnL `token_stats`, OHLCV `meta` ve `included` verilerinde hedef sembollerle görülen mint'ler aday olarak alındı. Bunlar `/onchain/networks/solana/tokens/multi` ile tek çağrıda doğrulandı ve sadece `coingecko_coin_id` alanı dolu olanlar kabul edildi. Liste `engine/bases.json` dosyasında, üreten script `scripts/build-bases.ts`.

| Tür | Kabul edilenler (19) |
|---|---|
| native | SOL `So111…1112` |
| stabil | USDC `EPjF…Dt1v`, USDT `Es9v…NYB`, USD1 `USD1…muB`, USDS `USDS…cwA`, USDG `2u1t…GjWH`, JupUSD `Jupr…5USD` |
| LST | JitoSOL `J1to…GCPn`, mSOL `mSoL…m7So`, JupSOL `jupS…x93v`, bSOL `bSo1…piy1`, stSOL `7dHb…7ARj`, hSOL `he1i…tn9A`, dSOL `Dso1…gnPQ`, INF `5oVN…VusJm`, bonkSOL `BonK…htTs`, strongSOL `strn…ktWA`, vSOL `vSoL…kei7`, LST `LSTx…xFp` |

**Reddedilen 8 aday:** aynı sembolü taşıyan taklit token'lar. 4 sahte "USDC" (biri "UpSideDownCat", biri pump.fun mint'i), 2 sahte "USDT", 1 sahte "SOL" ve Compass SOL (CoinGecko'da listeli değil).

**Bulunamayanlar:** PYUSD, USDe, FDUSD, EURC, JSOL, bbSOL. Bunlar önbellekte hiç görülmediği için listeye eklenmedi; mint tahmin etmedim. Gerekirse aynı script'e eklenebilirler; bir sonraki çalıştırmada önbellekte görülürlerse doğrulanıp eklenirler.

**`kind` tutarsızlığı:** 1.488 işlemin **2'sinde** kaldı (önceki testte 3/~1.000 idi). İkisi de sarılı BTC token'larından geliyor: SOL ↔ `3NZ9…qmJh` (WBTC) ve SOL ↔ `cbbt…iMij` (cbBTC). Bu iki token'ın da baz listesine eklenmesi önerilir.

## 2–3. Sinyal sıralaması

Okuma kılavuzu:
- **Fark:** "evet" grubunun medyan getirisi eksi "hayır" grubunun medyan getirisi, puan olarak (getiri_30g; 5 cüzdanın hepsinde 30 günlük getiri en az 10 alımda dolu olduğu için 7 günlüğe düşmek gerekmedi).
- **Havuz:** her alımın getirisinden o cüzdanın kendi medyanı çıkarıldı (kullanıcının kendi ortalamasına göre). Etiketler sadece aynı cüzdan içinde karıştırıldı.
- **Tekil:** token+gün başına sadece ilk alım kullanıldı. Asıl güvenilmesi gereken sütun bu.
- **q:** 17 sinyal varyantı için Benjamini-Hochberg düzeltmesi uygulanmış p değeri.

| # | Sinyal | Cüzdan: aynı yön & p<0,1 (tüm alımlar) | Havuz fark (tüm alımlar) | Tekil: cüzdan p<0,1 & aynı yön / yeterli | **Tekil havuz fark** | **Tekil p (q)** | Tekil n evet/hayır |
|---|---|---|---|---|---|---|---|
| 1 | pump saatlik >+%20 | 3 / 4 | −39 | 1 / 3 | **−32** | 0,002 (**0,025**) | 50/102 |
| 2 | pump saatlik >+%50 | 2 / 4 | −41 | 1 / 2 | **−31** | 0,005 (**0,033**) | 34/118 |
| 3 | yeni pool <24 sa | 2 / 4 | −35 | 1 / 3 | **−36** | 0,010 (**0,033**) | 25/132 |
| 4 | pump saatlik >+%100 | 2 / 3 | −40 | 1 / 2 | −33 | 0,012 (0,033) | 25/127 |
| 5 | pump günlük >+%20 | 1 / 4 | −37 | 1 / 4 | −27 | 0,009 (0,033) | 45/114 |
| 6 | yeni pool <6 sa | 1 / 2 | −50 | 0 / 0 | −54 | 0,012 (0,033) | 11/146 |
| 7 | pump günlük >+%100 | 2 / 3 | −35 | 1 / 2 | −29 | 0,053 (0,123) | 20/139 |
| 8 | yeni pool <1 sa | 1 / 1 | −53 | 0 / 0 | −55 | 0,058 (0,123) | 6/151 |
| 9 | pump günlük >+%50 | 2 / 3 | −32 | 0 / 2 | −21 | 0,123 (0,232) | 26/133 |
| 10 | açgözlülük (>55) | 1 / 4 | 0 | 0 / 3 | +7 | 0,33 (0,51) | 85/86 |
| 11 | gece en sessiz 6 sa | 0 / 1 | −17 | 0 / 0 | −18 | 0,35 (0,51) | 10/161 |
| 12 | korku (<45) | 1 / 3 | **+28** | 1 / 3 | **−8** ⚠ | 0,42 (0,51) | 36/135 |
| 13 | seri alım (15 dk'da 3.+) | 1 / 3 | +6 | 0 / 0 | +15 | 0,42 (0,51) | 11/160 |
| 14 | revenge 60 dk | 0 / 3 | 0 | 0 / 1 | +12 | 0,42 (0,51) | 16/155 |
| 15 | revenge 30 dk | 0 / 3 | 0 | 0 / 1 | +12 | 0,46 (0,52) | 14/157 |
| 16 | gece 00–06 (İstanbul) | 2 / 4 | −8 | 0 / 4 | +4 | 0,77 (0,82) | 60/111 |
| 17 | revenge 4 sa | 1 / 3 | −7 | 0 / 1 | +2 | 0,89 (0,89) | 19/152 |

Sıralama tekil veriye göre (q, sonra p). Görevdeki ölçüte göre (p<0,1 ve aynı yönde olan cüzdan sayısı) yapılan sıralama ve cüzdan bazında tüm hücreler `SINYAL-TESTI.data.md` dosyasında. O sıralamada da ilk 3 aynı: pump saatlik +%20, pump saatlik +%50, yeni pool <24 sa.

⚠ Endeks-korku sinyali tüm alımlarla +28 puan (p<0,001), tekil veriyle −8 puan. HKqe'de de aynı şekilde +28'den −28'e dönüyor. Etki birkaç token'a art arda yapılan alımlardan geliyordu.

### Cüzdan bazında (tekil, p<0,1)

| Cüzdan | Anlamlı sinyaller (tekil fark, p, n evet/hayır) |
|---|---|
| `HKqe…sZPS` | pump saatlik >+%100 **−32** (0,024; 15/43) · pump saatlik >+%50 −23 (0,077) · pump günlük >+%100 −27 (0,10) · yeni pool <24 sa **−44** (0,025; 9/51) · korku −28 (0,027) |
| `Ait7…hYtn` | pump günlük >+%20 **−56** (0,009; 7/31) |
| `1y3V…Uy9w` | pump saatlik >+%20 **−101** (0,007; 14/19) · yeni pool <24 sa **+355** (0,006; 7/25) · pump günlük >+%50 +95 (0,064) |
| `DcgV…9thc` | hiçbiri: 13 alım, hiçbir sinyalin "evet" grubu 5'e ulaşmıyor |
| `FBEm…bvz9` | hiçbiri: 194 alımın 157'sinde getiri hesaplanamadı (OHLCV yok, bkz. Sınırlar) |

## Eşik karşılaştırması

| Aile | Eşik | Tekil fark | Tekil p (q) | n evet | Değerlendirme |
|---|---|---|---|---|---|
| **pump (saatlik, tam 24 sa)** | >+%20 | −32 | 0,002 (0,025) | 50 | **en iyi**: en büyük n, en düşük q |
| | >+%50 | −31 | 0,005 (0,033) | 34 | neredeyse aynı etki, daha az n |
| | >+%100 | −33 | 0,012 (0,033) | 25 | aynı etki, n daha da az |
| pump (günlük mum) | >+%20 | −27 | 0,009 (0,033) | 45 | saatlikten zayıf |
| | >+%50 | −21 | 0,12 (0,23) | 26 | tekil veride kayboluyor |
| | >+%100 | −29 | 0,053 (0,12) | 20 | sınırda |
| revenge | 30 dk | +12 | 0,46 | 14 | ayrışmıyor |
| | 60 dk | +12 | 0,42 | 16 | ayrışmıyor |
| | 4 sa | +2 | 0,89 | 19 | ayrışmıyor (tüm alımlarda −7, p=0,10; Ait7'de −35, p=0,001 ama tekil veride kayboluyor) |
| **yeni pool** | <1 sa | −55 | 0,058 (0,12) | 6 | etki büyük, n çok küçük |
| | <6 sa | −54 | 0,012 (0,033) | 11 | |
| | **<24 sa** | −36 | 0,010 (0,033) | 25 | **en iyi denge**: yeterli n |

**Pump için günlük mum mu, saatlik mum mu?** Günlük versiyon "önceki günün kapanışından bu yana" değişimi ölçüyor, yani 0–24 saat arası değişen bir pencere. Saatlik versiyon tam olarak 24 saat geriye bakıyor. İki versiyon kararların %86 (>+%20), %92 (>+%50) ve %94'ünde (>+%100) aynı sonucu veriyor. Ama saatlik versiyon her eşikte daha fazla pump yakalıyor (örneğin >+%50 eşiğinde 73'e karşı 50) ve tekil veride daha iyi ayrıştırıyor. **Maliyeti:** 548 alım için 196 çağrı. FBEm hariç tutulursa 92 çağrıyla 289 alım hesaplanabildi, yani alım başına yaklaşık 0,3 çağrı. Bu, günlük OHLCV ile aynı mertebede ve kabul edilebilir. **Saatlik mumda kal.**

## Panel için önerilen sinyaller

1. **Pump (saatlik, son 24 saatte >+%20).** Tutarlı tek sinyal bu. 3 cüzdanın 3'ünde en az bir pump varyantı tekil veride anlamlı ve negatif çıktı. Bir istisna var: 1y3V'de günlük >+%50 varyantı ters yönde çıktı (+95, p=0,064), yani tek bir cüzdan içinde bile varyantlar her zaman aynı yönü göstermiyor. Havuzda −32 puan, q = 0,025. Alım anında canlı olarak hesaplanabiliyor, çünkü eklenti token'ın son 24 saatlik değişimini zaten biliyor.
2. **Yeni pool (<24 saat), sadece kişisel sinyal olarak.** Havuzda güçlü (−36 puan, q = 0,033), ama 1y3V'de ters yönde (+355 puan). Panel bu sinyali sadece kullanıcının kendi verisinde anlamlıysa ve kendi yönüyle göstermeli; genel bir uyarı olarak kullanılmamalı. Ayrıca bu sinyal hayatta kalma yanlılığından en çok etkilenen sinyal (bkz. Sınırlar).
3. **Üçüncü bir sinyal önermiyorum.** Revenge, gece ve seri alım tekil veride hiçbir cüzdanda ayrışmadı. Endeks, ürünün yeni yönüyle uyumlu olarak sadece bağlam satırında kalmalı ("Endeks 12 — aşırı korku"); bir performans iddiasıyla birlikte gösterilmemeli.

## Örnek panel cümleleri

Kural: hem tüm alımlarda hem tekil veride n≥5, iki veride aynı yön ve tekil p<0,1. Rakamlar tekil veriden alınıyor. Farklı ailelerden en fazla 2 cümle.

- **`HKqe…sZPS`** (kendi medyanı −%49):
  - "Son 24 saatte 2 katına çıkmış token'lara yaptığın alımlar, diğer alımlarından 32 puan daha kötü sonuç verdi (n=15)."
  - "24 saatten genç pool'lardaki alımların, diğer alımlarından 44 puan daha kötü sonuç verdi (n=9)."
- **`Ait7…hYtn`** (kendi medyanı −%53):
  - "Önceki güne göre +%20'den fazla yükselmiş token'lara yaptığın alımlar, diğer alımlarından 56 puan daha kötü sonuç verdi (n=7)."
- **`1y3V…Uy9w`** (kendi medyanı +%25):
  - "Son 24 saatte +%20'den fazla yükselmiş token'lara yaptığın alımlar, diğer alımlarından 101 puan daha kötü sonuç verdi (n=14)."
  - "24 saatten genç pool'lardaki alımların, diğer alımlarından 355 puan daha iyi sonuç verdi (n=7)." Bu bir uyarı değil, kullanıcının güçlü yanı; panel bunu da gösterebilir.
- **`DcgV…9thc`, `FBEm…bvz9`:** kurala uyan cümle yok.

> İlk sürümde panel cümleleri sadece "tüm alımlar" verisinden seçiliyordu. 1y3V için "pump sonrası alımların 228 puan daha iyi" diye bir cümle üretmişti; bu sonuç aynı token'a yapılan 3–9 art arda alımdan kaynaklanıyordu (`CNvitv` ve `eL5fUx`). Seçim kuralını tekil veriye bağladım.

## Cüzdanlar ve keşif

- **Kaynak:** WIF, BONK ve POPCAT'in `top_traders` listeleri. Mint adresleri `/coins/{id}` yanıtındaki `platforms.solana` alanından alındı. **BONK `top_traders` 404 döndü**; endpoint sadece Eylül 2023'ten sonra oluşturulmuş token'ları destekliyor, BONK daha eski. WIF'te 13, POPCAT'te 9 trader 20–1500 işlem aralığındaydı. 22 aday PnL ile kontrol edildi, 17'si token çeşitliliği kuralına (5–300 token) uydu.
- **İşlenen adaylar:** 9. Bunlardan 4'ü bot kuralına takıldı (dakika altı aralık oranları %35–%92), 5'i analiz edildi. Hepsinin ilk işlemi Haziran 2025'ten eski.

| Cüzdan | Kaynak | İşlem | Dönem | Alım | 30 günlük getirisi olan | Kendi medyanı | En sessiz dilim (UTC) | Zararlı satış / satış (maliyeti bilinmeyen) |
|---|---|---|---|---|---|---|---|---|
| `DcgV…9thc` | WIF | 40 | 2024-08 → 2026-01 | 13 | 10 | −%19 | 21–03 | 7/17 (8) |
| `1y3V…Uy9w` | POPCAT | 261 | 2024-08 → 2026-07 | 63 | 49 | **+%25** | 07–13 | 22/75 (25) |
| `HKqe…sZPS` | POPCAT | 524 | 2024-09 → 2026-11 | 149 | 136 | −%49 | 04–10 | 77/131 (24) |
| `Ait7…hYtn` | WIF | 413 | 2024-10 → 2026-07 | 129 | 124 | −%53 | 10–16 | 32/106 (58) |
| `FBEm…bvz9` | POPCAT | 575 | 2024-08 → 2026-12 | 194 | **37** | −%17 | 06–12 | 99/193 (45) |

## Maliyet

Önbellek boşken geçerli olacak mantıksal istek sayıları. Süre, ilk çalıştırmanın ortalamasından (çağrı başına 0,46 sn) tahmin edildi.

| Cüzdan | trades | OHLCV (gün) | OHLCV (saat) | pools/multi | **Toplam** | ~Süre |
|---|---|---|---|---|---|---|
| `DcgV…9thc` (13 alım) | 29 | 19 | 12 | 1 | **61** | ~28 sn |
| `1y3V…Uy9w` (63) | 29 | 34 | 27 | 2 | **92** | ~42 sn |
| `Ait7…hYtn` (129) | 29 | 34 | 11 | 1 | **75** | ~35 sn |
| `HKqe…sZPS` (149) | 29 | 66 | 42 | 2 | **139** | ~64 sn |
| `FBEm…bvz9` (194, sniper benzeri) | 29 | 145 | 104 | 4 | **282** | ~130 sn |
| Bot olarak elenenler (4) | 29–33 | — | — | — | 29–33 | ~14 sn |

Keşif 28 çağrı tuttu, endeks verisi 1 çağrı. Ek notlar:
- `pools/multi` çağrı başına 30 adresle sorunsuz çalıştı. 225 pool'un hepsi bulundu, alım başına 0,05 çağrıdan az; maliyeti önemsiz.
- Saatlik OHLCV'nin pahalılaştığı tek durum sniper tipi cüzdanlar. FBEm'de 104 çağrının sadece 35'i sonuç verdi, çünkü token'ların çoğunun hiç verisi yok.

**"6 boş pencerede dur" kuralı** (yeniden eskiye tarama, işlem görüldükten sonra art arda k boş pencerede durma). Simülasyon, tam taramanın pencere günlüğü üzerinde yapıldı:

| Cüzdan | k=3: tasarruf / kaçan işlem | **k=6: tasarruf / kaçan işlem** | k=9 / k=12 |
|---|---|---|---|
| `Ait7…hYtn` | 18 çağrı / 398 / 413 | **10 çağrı / 376 / 413 (%91)** | 0 / 0 |
| `HKqe…sZPS` | 18 / 453 / 524 | 0 / 0 | 0 / 0 |
| `1y3V…Uy9w` | 19 / 229 / 261 | 0 / 0 | 0 / 0 |
| `DcgV…9thc` | 14 / 38 / 40 | 0 / 0 | 0 / 0 |
| `FBEm…bvz9` | 0 / 0 | 0 / 0 | 0 / 0 |
| `5M6h…FwpM` (bot) | 19 / 1138 / 1776 | 11 / 1133 / 1776 | 0 / 0 |
| `6jtA…N8Ci` (bot) | 6 / 192 / 197 | 3 / 192 / 197 | 0 / 0 |

k=6, 5 insan cüzdanından birinde (Ait7) verinin %91'ini kaybettiriyor; karşılığında sadece 10 çağrı (~5 sn) tasarruf ediyor. Bu tasarruf, kaybedilen veriyi haklı çıkarmıyor. k=9 ve k=12 bu örneklemde hiç işlem kaybettirmiyor ama hiç tasarruf da sağlamıyor. **Öneri: pencere sayısına dayalı erken durma kullanma.** 29 trades çağrısı (~13 sn) sabit ve kabul edilebilir bir maliyet. Asıl tasarruf, profili bir kez çıkarıp sonra sadece yeni pencereyi çekmekten gelir.

## Dürüst sınırlar

- **Örneklem çok küçük.** 5 cüzdanın sadece 3'ünde anlamlı karşılaştırma var. "3 cüzdanın 3'ünde tutarlı" ifadesi istatistiksel olarak zayıf bir genelleme. Ayrıca cüzdanlar memecoin top trader'larından seçildi; ortalama bir jup.ag kullanıcısını temsil etmiyorlar.
- **Çoklu test riski.** 17 sinyal varyantı × 5 cüzdan × 2 veri seti test edildi. Tesadüfen p<0,1 çıkması beklenen sonuç sayısı az değil. Bu yüzden havuz sonuçlarına BH düzeltmesi uyguladım. Tekil veride q<0,05 eşiğini geçenler sadece pump varyantları ve yeni pool <6/<24 saat. Cüzdan bazındaki p değerleri düzeltilmemiş; tek başına bir cüzdanın p<0,1 sonucu kanıt sayılmamalı.
- **Bağımsızlık varsayımı.** Permütasyon testi alımların birbirinden bağımsız olduğunu varsayıyor. Aynı token'a art arda yapılan alımlar bu varsayımı bozuyor ve "tüm alımlar" p değerlerini olduğundan küçük gösteriyor. Tekil veri bu sorunu kısmen gideriyor. Revenge, gece, seri ve endeks sinyallerinin kaybolması bu düzeltmeden geliyor.
- **Hayatta kalma yanlılığı.** Getiri hesaplanamayan alımların oranı pool yaşına göre çok farklı: **<1 saatlik pool'larda %90 (92/102), 1–24 saatlik pool'larda %56, ≥24 saatlik pool'larda %5.** Bu token'ların çoğu bonding curve'de ölmüş pump.fun token'ları ve günlük OHLCV isteği 404 dönüyor. En kötü sonuçlanan alımlar ölçümden düştüğü için yeni pool sinyalinin "evet" grubu sadece hayatta kalanlardan oluşuyor. Gerçek etki büyük ihtimalle ölçülenden daha kötü. FBEm'in 194 alımından sadece 37'si bu yüzden ölçülebildi.
- **"Zararlı satış" tanımı** sadece bu dönemde alınmış pozisyonlar için hesaplanabiliyor. Satışların %4–55'inin maliyeti bilinmiyor (14.08.2024'ten önce alınmış token'lar). Bu, revenge sinyalinin n'sini düşürüyor.
- **"Zararla kapanma oranı" bir yaklaşım:** 30 gün sonraki fiyatın alış fiyatının altında olması. Gerçekleşmiş PnL değil.
- **Sınıflandırma:** sarılı BTC token'ları (WBTC, cbBTC) hâlâ baz listesinde değil ve 2 `kind` tutarsızlığının kaynağı bunlar.
