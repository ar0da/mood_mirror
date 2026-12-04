# Motor Testi — Mood Mirror profil motoru v0, gerçek Solana cüzdanları

**Tarih:** 4–5 Aralık 2026 (UTC 4 Aralık 21:44–22:00)
**Kod:** `engine/` (cg, trades, classify, sentiment, prices, metrics, profile) + `scripts/motor-test.ts`
**Ham veri:** `motor-test-result.json` · otomatik veri bölümü: `MOTOR-TESTI.data.md`
**API kullanımı:** 4 çalıştırmada toplam **488 / 600** ağ çağrısı. Tekrar çalıştırmalarda istekler `.cache/`'ten geliyor; ağa sadece her cüzdanın "şimdi"de biten son penceresi gidiyor.

## Kısaca sonuç

1. **Veri katmanı çalışıyor.** Endeks eşleşmesi pratikte %100 (eşleşmeyen tek gün endeksin henüz yayınlanmadığı bugün). Alınan token'ların %98'inde günlük OHLCV var, pump.fun token'larında da öyle.
2. **Ürünün varsayımı, test edilen gerçek cüzdanlarda henüz kanıtlanamıyor.** Asıl sorun API değil, örneklem. Otomatik keşifle işlenen 9 adayın sadece **1'i** (Ait7) anlamlı bir profil üretti. 2'si bot çıktı, 4'ünün 14.08.2024 sonrasında 10'dan az alımı vardı, 2'si ise genç ya da seyrek cüzdanlar.
3. **Pump ekseni, endeks ekseninden daha güvenilir ayrıştırıyor.** İki eksende fark aynı büyüklükte (~38–44 puan). Ama pump ekseni beklenen yönde ve tutarlı: pump sonrası 15 alımın 15'i 30 gün sonra zararda. Endeks ekseni ise ters yönde çıktı: Ait7'nin açgözlülükte yaptığı alımlar, nötr dönemde yaptıklarından *daha iyi* sonuç verdi.
4. **Son 12 ayda "aşırı açgözlülük" günü hiç yok, "açgözlülük" günü sadece 6 tane.** Ürün örneğindeki "Endeks 81, aşırı açgözlülükte yaptığın alımlar…" cümlesi, son 12 ayın verisiyle hiçbir kullanıcı için üretilemez.

## Test edilen cüzdanlar ve seçim

Komut satırından adres verilmedi. Otomatik keşif iki kaynaktan yapıldı:

- **A — güncel kullanıcılar:** `trending_pools` içinden likiditesi 100k–20M $ olan pump.fun token'ı **Pois/SOL** (likidite $123k) seçildi. Son 300 işleminden 134 farklı cüzdan toplandı. 300'lük örnekte 10 kezden fazla görünen adresler bot şüphesiyle elendi.
- **B — eski geçmişi olan kullanıcılar:** WIF'in `top_traders` listesindeki 50 cüzdandan, WIF'te 20–1500 işlemi olan 13'ü alındı. (Bu kaynağı A'nın adayları çok genç çıktığı için ekledim; görevde belirtilmemişti.)
- **İnsan benzeri filtresi (PnL, 19 aday kontrol edildi):** alım+satım 20–1500 arası, en az 5 token, en fazla 300 token. Profil sırasında iki ek eleme uygulandı: bot kuralı (tx aralıklarının ≥30'u ve %50'den fazlası 60 saniyenin altında, ya da ≥100'ü ve %30'dan fazlası) ve "yetersiz geçmiş" kuralı (14.08.2024 sonrasında 10'dan az alım).

| Cüzdan | Kaynak | Durum | 14.08.2024+ işlem | Dönem | Not |
|---|---|---|---|---|---|
| `Ait7…hYtn` | B | ✅ profillendi | 413 | 2024-10 → 2026-07 | tek "dolu" profil |
| `8VFi…BbP9` | A | ✅ profillendi | 613 | 2026-11-30 → bugün | **5 günlük cüzdan**: 298 alımın hiçbirinde 30 gün dolmadı |
| `EMCP…JanD` | A | ✅ profillendi | 18 | 2026-06 → bugün | 12 alım, ince |
| `EEAW…243Z` | B | ✗ bot | 160 | 2 gün | tx aralıklarının %92'si 60 saniyenin altında |
| `6jtA…N8Ci` | B | ✗ bot | 197 | | tx aralıklarının %81'i 60 saniyenin altında |
| `9Uuh…mHea` | A | ✗ ince | 38 | | 1 alım |
| `FU6i…uid8` | B | ✗ ince | 3 | | WIF'i 2024'ten önce trade etmiş |
| `7B3h…VMtF` | B | ✗ ince | 0 | | aynı durum |
| `Duyc…2aCn` | B | ✗ ince | 22 | | 1 alım |

Üç cüzdanla sınırlı kaldık: B kaynağının yedekleri bitti. Kalan ~110 çağrıyı senin ekleyeceğin cüzdanlar için ayırdım: `npx tsx scripts/motor-test.ts <adres…> --no-discover`.

## Üç ölçüm

### 1. Endeks eşleşmesi

| | Sonuç |
|---|---|
| İşlemler (14.08.2024+) | **%89** (929/1044) |
| Alım/satım bacakları | %87 (729/842) |
| Eşleşmeyen günler | **sadece bugün (2026-12-04)**. F&G verisi 2026-12-03'te bitiyor, o günün değeri ertesi gün ~03:00 UTC'de yayınlanıyor |

Yayınlanmış günler için eşleşme %100. Eşleşmeyen %11'in tamamı 8VFi'nin bugünkü işlemleri. Ürün o anki değeri zaten canlı olarak `/global`'dan alacak; geçmiş eşleşmede bu bir sorun değil.

API'nin `sentiment` etiketiyle bizim eşiklerimiz 842 günün **95'inde** farklı bölgeye düşüyor. Örnek: endeks 45 olduğunda API "fear" diyor, biz "nötr" diyoruz; 71–75 aralığında API "extreme_greed" diyor, biz "açgözlülük". API'nin eşikleri: 0–30 / 31–45 / 46–55 / 56–70 / 71–100.

### 2. OHLCV kapsamı

| | Sonuç |
|---|---|
| Alınan token'lar | **%98** (84/86) |
| — pump.fun ("pump" ile biten) | %98 (50/51) |
| — diğer | %97 (34/35) |
| Sadece satılan token'lar | %66 (19/29). 9'u HTTP 404, 1'i boş liste |
| İşlem gören tüm token'lar | %90 (103/115) |
| 30 günlük getirisi hesaplanabilen alım | **%30** (131/441). 304 alımda 30 gün henüz dolmadı (çoğu 8VFi), 6 alımda OHLCV yok |

**Ölü token'larda ne oluyor:** 135 OHLCV yanıtında toplam 11.611 mum var ve **hiçbirinin hacmi sıfır değil**. API boş gün için mum üretmiyor. İncelenen aralıklarda hiçbir token'ın mumları kesilmedi (0 "ölü"). Memecoin'ler veriden kaybolmuyor; fiyatları −%90'ları görecek kadar çöküyor ama düşük hacimle işlem görmeye devam ediyor. Hiç verisi olmayan token'lar ise iki şekilde dönüyor: `404 Not found` ya da boş `ohlcv_list`. Token'ın doğumundan önceki bir aralık istendiğinde de 404 geliyor. Lansman günü yapılan alımlarda motor artık bu boş sayfayı istemiyor.

> İlk sürümde "ölü = son mum 30 günden eski" tanımını kullanmıştım ve 15 token ölü görünüyordu, WIF dahil. Bu yanlıştı: sadece gereken aralığı çektiğimiz için "son mum" aralığın sonunu gösteriyordu, token'ın değil. Tanım düzeltildi.

### 3. Maliyet (önbellek boşken)

| Cüzdan | Trades çağrısı | OHLCV çağrısı | Toplam | Süre | Trades / OHLCV oranı |
|---|---|---|---|---|---|
| `Ait7…hYtn` (11 alınan token) | 29 | 44 | 73 | **32,6 sn** (ölçüldü) | %40 / %60 |
| `8VFi…BbP9` (68 token) | 30 | 69 | 99 | ~45 sn (tahmini*) | %30 / %70 |
| `EMCP…JanD` (11 token) | 29 | 13 | 42 | ~16 sn (ilk turda ölçüldü) | %69 / %31 |
| İnce veya boş cüzdan | 29 | 0 | 29 | 14–16 sn | %100 / 0 |

\* Çağrı başına ~0,45 sn (150 ms bekleme + API yanıt süresi).

- **Trades maliyeti sabit:** 14.08.2024'ten bugüne 29 tane 30 günlük pencere var ve cüzdan boş olsa bile hepsi sorgulanıyor. 300'den fazla işlemi olan pencereler cursor ile ek sayfa istiyor (8VFi'de 1 ek sayfa).
- **OHLCV maliyeti token sayısına bağlı:** token başına ~1 çağrı, 6 aydan uzun tutulan token'larda daha fazla. Cüzdanlar arasında paylaşılan token'lar ikinci kez çekilmiyor.
- Hiçbir pencerede 408 ya da 429 alınmadı; 7 günlük pencereye bölme hiç tetiklenmedi.

## Cüzdan profilleri

### `Ait7…hYtn`: tek dolu profil (131 alım, 125'inin 30 günlük getirisi var)

| Bölge | Alım n | getiri_7g n | Medyan getiri_7g | getiri_30g n | Medyan getiri_30g | 30g kârda |
|---|---|---|---|---|---|---|
| Aşırı korku (<25) | 3 | 2 | −%4 | 2 | +%2 | %100 |
| Korku (25–45) | 3 | 3 | +%22 | 3 | +%135 | %100 |
| Nötr (45–55) | 57 | 53 | −%43 | 53 | −%87 | %15 |
| Açgözlülük (55–75) | 67 | 66 | −%40 | 66 | −%50 | %15 |
| Aşırı açgözlülük (>75) | 1 | 1 | −%10 | 1 | −%40 | %0 |
| **Tümü** | 131 | 125 | −%33 | 125 | −%52 | %18 |

| Pump ekseni | n | getiri_30g n | Medyan getiri_30g | 30g zararda |
|---|---|---|---|---|
| Pump sonrası (24 saatte > +%50) | 12 | 12 | **−%90** | **%100** |
| Pump değil | 112 | 112 | −%51 | %79 |

- Korkuda yapılan satışlar: n=31. 30 gün sonrası hesaplanabilen 22 satışın medyan değişimi −%1. 5 tanesi "erken satış" adayı (satıştan sonra +%50'nin üzerinde yükselmiş).
- **Trader tipi:** FOMO Buyer. Alımlarının %52'si açgözlülük döneminde ve bu alımların medyan getirisi −%50 (n=67).
- **Panel cümlesi:** *"Endeks 12. Korku dönemlerinde yaptığın 5 alımın 30 gün sonraki medyan getirisi +%132 (n=5). 24 saatte +%50'den fazla yükselmiş token'larda yaptığın alımların %100'ü 30 gün sonra zararda (n=12)."*

### `8VFi…BbP9`: 5 günlük, çok aktif cüzdan

298 alımı var, 242'si aşırı korku bölgesinde ve 53'ü pump sonrası. Ama hiçbirinde 30 gün dolmadı, 7 gün de dolmadı. **Trader tipi:** Yetersiz veri. **Panel:** üretilmedi. PnL'deki tüm zaman sayıları (612 alım ve satış, 75 token), bu cüzdanın tüm geçmişinin bu 5 güne sığdığını doğruluyor. Memecoin trader'ları sık sık yeni cüzdan açıyor; ürün açısından bunun anlamı, tek bir cüzdanın profili çoğu zaman boş kalacağı.

### `EMCP…JanD`: ince profil (12 alım, 6'sının 30 günlük getirisi var)

| Bölge | n | getiri_30g n | Medyan getiri_30g |
|---|---|---|---|
| Aşırı korku | 5 | 1 | −%63 |
| Korku | 4 | 4 | −%95 |
| Nötr | 2 | 1 | −%96 |
| Pump sonrası / değil | 4 / 6 | 3 / 3 | −%94 / −%95 |

**Trader tipi:** Yetersiz veri (getiri_30g hesaplanabilen alım n=6). **Panel:** *"Endeks 12. Korku dönemlerinde yaptığın 5 alımın 30 gün sonraki medyan getirisi −%95 (n=5)."* Bu cümle yalnızca korku ve aşırı korku birleştirilince n=5'e ulaşıyor.

### Trader tipi kuralları (taslak)

| Tip | Kural |
|---|---|
| Yetersiz veri | 30 günlük getirisi hesaplanabilen alım sayısı < 10 |
| FOMO Buyer | Endeksli alımların %50'den fazlası açgözlülük veya aşırı açgözlülükte, VE bu alımların medyan getiri_30g < 0 (n ≥ 5) |
| Pump Chaser | Alımların %25'i veya fazlası pump sonrası, VE bu alımların medyan getiri_30g < 0 (n ≥ 5) |
| Panic Seller | Korkuda (endeks < 45) yapılan satışlardan 30 gün sonra medyan değişim > +%10 (n ≥ 5) |
| Contrarian | Endeksli alımların %50'den fazlası korku veya aşırı korkuda, VE bu alımların medyan getiri_30g > 0 (n ≥ 5) |
| Belirgin örüntü yok | Yukarıdakilerden hiçbiri tutmuyorsa |

## Sonuçlar gerçek kullanıcılarda anlamlı mı?

**Henüz değil. n'ler çoğu bölgede 5'in altında kalıyor.**

- 3 profilin 15 bölge hücresinden sadece **2'sinde** getiri_30g n ≥ 5 (ikisi de Ait7'de: nötr 53, açgözlülük 66). Ait7'nin bile 5 bölgesinden 3'ü n<5.
- 9 adaydan sadece 1'i (%11) hem insan benzeri hem de yeterli geçmişe sahip çıktı. Keşif yöntemi (trending token alıcıları ya da top trader'lar) bu tür kullanıcıları seçmekte zayıf; gerçek kullanıcılarla durum farklı olabilir. Asıl test senin cüzdanlarınla yapılmalı.
- **Endeksin kendi dağılımı da n'yi kısıtlıyor:** 842 günün sadece 76'sı aşırı açgözlülük. **Son 12 ayda ise 0 gün aşırı açgözlülük ve 6 gün açgözlülük var.** Bölge dağılımı: 129 aşırı korku, 176 korku, 53 nötr. Son bir yılın verisiyle "açgözlülükte alım" istatistiği hiçbir kullanıcı için oluşamaz.
- **Taban oran sorunu:** Memecoin alımlarının neredeyse hepsi 30 günde değer kaybediyor. Ait7'nin medyanı −%52, havuzun medyanı −%52. Bu yüzden "bu bölgedeki medyan < 0" kuralı neredeyse herkes için doğru çıkıyor ve FOMO Buyer etiketi çok kolay tetikleniyor. Karşılaştırma mutlak sıfıra göre değil, kullanıcının kendi genel medyanına göre yapılmalı.

## Endeks ekseni mi, pump ekseni mi?

| | Endeks ekseni (n ≥ 5 bölgeler arasındaki en büyük medyan farkı) | Pump ekseni (pump değil − pump sonrası) |
|---|---|---|
| Ait7 | **37 puan**: nötr −%87 (n=53) ile açgözlülük −%50 (n=66) arasında | **39 puan**: −%51 (n=112) ile −%90 (n=12) arasında |
| Havuz (3 cüzdan) | 44 puan: korku −%94 (n=7, çoğu EMCP) ile açgözlülük −%50 (n=66) arasında | 38 puan: −%52 (n=115) ile −%90 (n=15) arasında |
| Yön hipotezle uyumlu mu? | **Hayır.** Açgözlülükteki alımlar nötrdekilerden daha iyi; korkudakiler en kötü (havuzda) ya da en iyi (Ait7, n=3) | **Evet, her yerde.** Pump sonrası 15 alımın 15'i zararda; pump olmayanlarda bu oran %80 |
| Kararlılık | Fark tek bir cüzdanın tek bir dönemine bağlı. Bölgeler aynı zamanda piyasa dönemlerini temsil ettiği için, ölçülen şey kullanıcının davranışından çok piyasanın zamanlaması olabilir | Token'a özgü ve zamandan bağımsız. Her alımda canlı olarak hesaplanabiliyor |

**Pump ekseni daha güçlü.** Farkın büyüklüğü aynı, ama pump ekseninin yönü tutarlı ve n'si daha erken birikiyor. Endeks ekseni bu örneklemde hem az veriye dayanıyor hem de ters yönde.

## Karşılaşılan hatalar ve veri sorunları

1. **Benim hatam, düzeltildi:** Son trades penceresinin `to` değeri yarının 00:00'ıydı. API `400 "Invalid range: to/from cannot be in the future."` döndürdü ve en yeni işlemler ilk turda gelmedi. Pencere sonu artık "şimdi − 1 dakika".
2. **OHLCV 404 `Not found`:** Verisi olmayan token'larda ve token'ın doğumundan önceki aralıklarda dönüyor. 3 token'da da boş `ohlcv_list` geldi.
3. **PnL sayıları çift sayılıyor:** `token_stats` içinde SOL ve USDC de token olarak yer aldığı için her swap bir alım ve bir satış olarak sayılıyor. Toplam alım sayısı her cüzdanda toplam satış sayısına eşit (612/612, 17/17). Keşifteki "20–1500 işlem" filtresi gerçekte 10–750 swap anlamına geliyor.
4. **`kind` tutarsızlığı:** ~1.000 işlemin 3'ünde. Hepsi baz listesinde olmayan stablecoin veya LST'lerden kaynaklanıyor: SOL→**USD1** "USD1 alımı" sayıldı, **JitoSOL**→USDC "JitoSOL satışı" sayıldı. Bu dışında `kind`, bizim sınıflandırmamızla tutarlı.
5. **Multi-hop route'lar:** Ait7'nin 214 tx'inden 143'ü çok adımlı. 82'si net akışa göre tek swap'a indirgenebildi, 61'inde birden fazla giren veya çıkan token vardı ve trade bazında bacaklara bölündü. Bu birleştirme yapılmasaydı her route sahte bir "ara token alımı ve satımı" üretecekti.
6. **Endeks etiketi ile bizim bölgelerimiz** 95 günde farklı (bkz. Ölçüm 1).
7. Bu testte hiç 408 ya da 429 alınmadı.

## Öneriler

**Kapsam:**
- **"Sadece son 12 ay" kısıtlamasını yapma.** Son 12 ayda açgözlülük günü neredeyse yok; bu kısıtlama endeks eksenini tamamen ortadan kaldırır. 14.08.2024'ten itibaren tüm geçmişi kullan.
- **Sadece OHLCV'si olan token'larla çalış.** Alınan token'ların %98'inde var; geri kalanları dışarıda bırakmak çok az kayıp demek.
- **Bölgeleri 5'ten 3'e indir** (korku <45 / nötr / açgözlülük >55), ya da API'nin eşiklerini kullan. 5 bölgeyle n çok dağılıyor.
- **Baz token listesini genişlet:** USD1, PYUSD, JitoSOL, mSOL, jupSOL, bSOL gibi stablecoin ve LST'ler eklenmeli.
- **Birden fazla cüzdan bağlanabilsin.** 8VFi gibi kullanıcılar birkaç günde bir yeni cüzdan açıyor; tek cüzdanın profili çoğu zaman boş kalacak.

**Panelde gösterilecekler (öncelik sırasıyla):**
1. **Pump istatistiği:** "24 saatte +%50'den fazla yükselmiş token'larda yaptığın alımların %X'i 30 günde zararda (n=…)." En tutarlı sinyal bu ve her token için canlı hesaplanabiliyor.
2. **Endeks istatistiği, kişisel tabana göre:** "Korku dönemlerinde yaptığın alımlar, senin ortalamandan X puan daha iyi/kötü (n=…)." Sadece n ≥ 5 ise gösterilmeli; ayrıca 3 bölgeye birleştirilmiş olmalı.
3. **getiri_7g'yi yedek olarak kullan.** Yeni cüzdanlarda 7 gün çok daha erken doluyor; mesela EMCP'de 7 alımda 7 günlük getiri var, 30 günlük getiri 6 alımda.
4. "Kârda kapandı" şu an "30 gün sonra alış fiyatının üstünde" anlamında bir yaklaşım. Gerçekten satışla kapanan pozisyonlar için PnL endpoint'inin token bazında `realized_pnl_usd` alanı kullanılabilir.

**Maliyet:** Dolu bir cüzdan önbellek boşken 70–100 çağrı ve 30–45 saniye tutuyor. Boş bir cüzdan bile 29 çağrı tutuyor. Eklenti için bu profil sunucu tarafında bir kez hesaplanmalı ve önbelleğe alınmalı; sonra sadece yeni pencere çekilmeli (1 trades + yeni token başına 1 OHLCV çağrısı). İlk profili hızlandırmak için önce son 3 ay çekilip gösterilebilir, eski pencereler arka planda doldurulabilir.
