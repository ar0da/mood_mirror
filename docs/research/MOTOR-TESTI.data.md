<!-- otomatik üretilen veri bölümü: scripts/motor-test.ts -->
## Üç ölçüm
| Ölçüm | Sonuç |
|---|---|
| 1. İşlemlerin endeksle eşleşmesi (14.08.2024+) | %89 (929/1044) işlem; %87 (729/842) alım/satım bacağı |
| 2. Alınan token'larda günlük OHLCV | %98 (84/86) |
| — pump.fun ("pump" ile biten) | %98 (50/51) |
| — diğer | %97 (34/35) |
| — ölü (çekilen aralık bitmeden 7+ gün önce mumlar kesilmiş) | 0 token (0 pump.fun) |
| — yalnızca satılan token'lar | %66 (19/29) |
| — işlem gören tüm token'lar | %90 (103/115) (OHLCV yok nedenleri: {"boş ohlcv_list":3,"HTTP 404":9}) |
| — getiri_30g hesaplanabilen alım | %30 (131/441) (OHLCV yok: 6, 30 gün dolmadı: 304, hedef günde mum yok ve 7+ gün bayat: 0) |

### 3. Maliyet (cüzdan başına)
| Cüzdan | Durum | Süre | Ağ çağrısı: trades | Ağ çağrısı: OHLCV | Mantıksal istek: trades / OHLCV | Soğuk OHLCV* | İşlem | Token |
|---|---|---|---|---|---|---|---|---|
| `8VFi…BbP9` | ok | 1.9s | 2 | 0 | 30 / 69 | 69 | 613 | 68 |
| `EEAW…243Z` | bot_excluded | 0.3s | 1 | 0 | 29 / 0 | 0 | 160 | — |
| `9Uuh…mHea` | too_thin | 0.4s | 1 | 0 | 29 / 0 | 0 | 38 | — |
| `6jtA…N8Ci` | bot_excluded | 0.3s | 1 | 0 | 29 / 0 | 0 | 197 | — |
| `Ait7…hYtn` | ok | 0.3s | 1 | 0 | 29 / 43 | 44 | 413 | 11 |
| `FU6i…uid8` | too_thin | 0.3s | 1 | 0 | 29 / 0 | 0 | 3 | — |
| `EMCP…JanD` | ok | 0.4s | 1 | 0 | 29 / 10 | 13 | 18 | 11 |
| `7B3h…VMtF` | too_thin | 0.3s | 1 | 0 | 29 / 0 | 0 | 0 | — |
| `Duyc…2aCn` | too_thin | 0.3s | 1 | 0 | 29 / 0 | 0 | 22 | — |

\* Soğuk OHLCV: cüzdanın token'ları için yapılan tüm OHLCV çağrıları (başka cüzdan önce çekmiş olsa bile) — önbellek boşken bu cüzdanın tek başına maliyeti.
Toplam: 10 ağ çağrısı / 122 bütçe, 397 önbellek isabeti, 4.7s. Keşif: 0 çağrı.

## Cüzdan `8VFi…BbP9`
Kaynak: A: trending token son işlemleri. PnL (tüm zamanlar): 612 alım / 612 satış, 75 token. Çekilen işlem: 613 (2026-11-30 → 2026-12-04). Bot kontrolü: tx 591, <60 sn aralık 106 (%18).

Sınıflandırma: 298 alım, 295 satış bacağı; 591 tx'in 19'i multi-hop (17 birleştirildi, 0 döngüsel); baz↔baz yok sayılan 1; `kind` uyuşmazlığı 2/594.

| Bölge | Alım n | getiri_7g n | Medyan getiri_7g | getiri_30g n | Medyan getiri_30g | 30g kârda oranı |
|---|---|---|---|---|---|---|
| Aşırı korku (<25) | 242 | 0 | — | 0 | — | — |
| Korku (25–45) | 0 | 0 | — | 0 | — | — |
| Nötr (45–55) | 0 | 0 | — | 0 | — | — |
| Açgözlülük (55–75) | 0 | 0 | — | 0 | — | — |
| Aşırı açgözlülük (>75) | 0 | 0 | — | 0 | — | — |
| **Tüm alımlar** | 298 | 0 | — | 0 | — | — |

| Pump ekseni | Alım n | getiri_30g n | Medyan getiri_30g | 30g zararda oranı |
|---|---|---|---|---|
| Pump sonrası (pump_24s > +%50) | 53 | 0 | — | — |
| Pump değil | 239 | 0 | — | — |

Korkuda (<45) satış: n=239, 30 gün sonrası hesaplanan n=0, medyan değişim —, "erken/panik satış" adayı (+%50 üstü) 0.

Ayrıştırma: bölge ekseni farkı — (n≥5 olan iki bölge yok); pump ekseni farkı — (n<5).

**Trader tipi taslağı:** Yetersiz veri — getiri_30g hesaplanabilen alım n=0

**Panel cümlesi:** üretilmedi (n ≥ 5 olan istatistik yok (bölge asiri_korku: n=0, pump sonrası: n=0))

## Cüzdan `EEAW…243Z`
Kaynak: B: WIF top_traders (20–1500 WIF işlemi). PnL (tüm zamanlar): 160 alım / 160 satış, 5 token. Çekilen işlem: 160 (2025-01-18 → 2025-01-19). Bot kontrolü: tx 159, <60 sn aralık 146 (%92).

**Durum: bot_excluded** — bot belirtisi: 146 işlem 60 sn'den kısa aralıkla (%92)

## Cüzdan `9Uuh…mHea`
Kaynak: A: trending token son işlemleri. PnL (tüm zamanlar): 34 alım / 34 satış, 10 token. Çekilen işlem: 38 (2026-11-21 → 2026-12-04). Bot kontrolü: tx 27, <60 sn aralık 0 (%0).

**Durum: too_thin** — 14.08.2024 sonrasında yalnızca 1 alım (< 10); yedekle değiştirildi, OHLCV çekilmedi

## Cüzdan `6jtA…N8Ci`
Kaynak: B: WIF top_traders (20–1500 WIF işlemi). PnL (tüm zamanlar): 404 alım / 404 satış, 23 token. Çekilen işlem: 197 (2024-08-20 → 2025-06-10). Bot kontrolü: tx 95, <60 sn aralık 76 (%81).

**Durum: bot_excluded** — bot belirtisi: 76 işlem 60 sn'den kısa aralıkla (%81)

## Cüzdan `Ait7…hYtn`
Kaynak: B: WIF top_traders (20–1500 WIF işlemi). PnL (tüm zamanlar): 569 alım / 569 satış, 57 token. Çekilen işlem: 413 (2024-10-02 → 2026-07-12). Bot kontrolü: tx 214, <60 sn aralık 75 (%35).

Sınıflandırma: 131 alım, 106 satış bacağı; 214 tx'in 143'i multi-hop (82 birleştirildi, 0 döngüsel); baz↔baz yok sayılan 3; `kind` uyuşmazlığı 1/347.

| Bölge | Alım n | getiri_7g n | Medyan getiri_7g | getiri_30g n | Medyan getiri_30g | 30g kârda oranı |
|---|---|---|---|---|---|---|
| Aşırı korku (<25) | 3 | 2 | −%4 | 2 | +%2 | %100 |
| Korku (25–45) | 3 | 3 | +%22 | 3 | +%135 | %100 |
| Nötr (45–55) | 57 | 53 | −%43 | 53 | −%87 | %15 |
| Açgözlülük (55–75) | 67 | 66 | −%40 | 66 | −%50 | %15 |
| Aşırı açgözlülük (>75) | 1 | 1 | −%10 | 1 | −%40 | %0 |
| **Tüm alımlar** | 131 | 125 | −%33 | 125 | −%52 | %18 |

| Pump ekseni | Alım n | getiri_30g n | Medyan getiri_30g | 30g zararda oranı |
|---|---|---|---|---|
| Pump sonrası (pump_24s > +%50) | 12 | 12 | −%90 | %100 |
| Pump değil | 112 | 112 | −%51 | %79 |

Korkuda (<45) satış: n=31, 30 gün sonrası hesaplanan n=22, medyan değişim −%1, "erken/panik satış" adayı (+%50 üstü) 5.

Ayrıştırma: bölge ekseni farkı +%37 puan (Nötr vs Açgözlülük); pump ekseni farkı +%39 puan.

**Trader tipi taslağı:** FOMO Buyer — alımların %52'i açgözlülükte, medyan getiri_30g −%50 (n=67)

**Panel cümlesi:** "Endeks 12. Korku dönemlerinde yaptığın 5 alımın 30 gün sonraki medyan getirisi +%132 (n=5). 24 saatte +%50'den fazla yükselmiş token'larda yaptığın alımların %100'i 30 gün sonra zararda (n=12)."

## Cüzdan `FU6i…uid8`
Kaynak: B: WIF top_traders (20–1500 WIF işlemi). PnL (tüm zamanlar): 180 alım / 180 satış, 15 token. Çekilen işlem: 3 (2025-01-24 → 2025-01-24). Bot kontrolü: tx 2, <60 sn aralık 1 (%100).

**Durum: too_thin** — 14.08.2024 sonrasında yalnızca 0 alım (< 10); yedekle değiştirildi, OHLCV çekilmedi

## Cüzdan `EMCP…JanD`
Kaynak: A: trending token son işlemleri. PnL (tüm zamanlar): 17 alım / 17 satış, 13 token. Çekilen işlem: 18 (2026-06-11 → 2026-12-04). Bot kontrolü: tx 12, <60 sn aralık 0 (%0).

Sınıflandırma: 12 alım, 0 satış bacağı; 12 tx'in 5'i multi-hop (5 birleştirildi, 0 döngüsel); baz↔baz yok sayılan 0; `kind` uyuşmazlığı 0/13.

| Bölge | Alım n | getiri_7g n | Medyan getiri_7g | getiri_30g n | Medyan getiri_30g | 30g kârda oranı |
|---|---|---|---|---|---|---|
| Aşırı korku (<25) | 5 | 1 | −%46 | 1 | −%63 | %0 |
| Korku (25–45) | 4 | 4 | −%83 | 4 | −%95 | %0 |
| Nötr (45–55) | 2 | 2 | −%27 | 1 | −%96 | %0 |
| Açgözlülük (55–75) | 0 | 0 | — | 0 | — | — |
| Aşırı açgözlülük (>75) | 0 | 0 | — | 0 | — | — |
| **Tüm alımlar** | 12 | 7 | −%73 | 6 | −%95 | %0 |

| Pump ekseni | Alım n | getiri_30g n | Medyan getiri_30g | 30g zararda oranı |
|---|---|---|---|---|
| Pump sonrası (pump_24s > +%50) | 4 | 3 | −%94 | %100 |
| Pump değil | 6 | 3 | −%95 | %100 |

Korkuda (<45) satış: n=0, 30 gün sonrası hesaplanan n=0, medyan değişim —, "erken/panik satış" adayı (+%50 üstü) 0.

Ayrıştırma: bölge ekseni farkı — (n≥5 olan iki bölge yok); pump ekseni farkı — (n<5).

**Trader tipi taslağı:** Yetersiz veri — getiri_30g hesaplanabilen alım n=6

**Panel cümlesi:** "Endeks 12. Korku dönemlerinde yaptığın 5 alımın 30 gün sonraki medyan getirisi −%95 (n=5)."

## Cüzdan `7B3h…VMtF`
Kaynak: B: WIF top_traders (20–1500 WIF işlemi). PnL (tüm zamanlar): 112 alım / 112 satış, 8 token. Çekilen işlem: 0 (— → —). Bot kontrolü: tx 0, <60 sn aralık 0 (%0).

**Durum: too_thin** — 14.08.2024 sonrasında yalnızca 0 alım (< 10); yedekle değiştirildi, OHLCV çekilmedi

## Cüzdan `Duyc…2aCn`
Kaynak: B: WIF top_traders (20–1500 WIF işlemi). PnL (tüm zamanlar): 246 alım / 246 satış, 30 token. Çekilen işlem: 22 (2024-10-18 → 2024-11-19). Bot kontrolü: tx 20, <60 sn aralık 6 (%32).

**Durum: too_thin** — 14.08.2024 sonrasında yalnızca 1 alım (< 10); yedekle değiştirildi, OHLCV çekilmedi

## Havuzlanmış (tüm profillenen cüzdanlar)
| Bölge | Alım n | getiri_7g n | Medyan getiri_7g | getiri_30g n | Medyan getiri_30g | 30g kârda oranı |
|---|---|---|---|---|---|---|
| Aşırı korku (<25) | 250 | 3 | −%8 | 3 | +%0 | %67 |
| Korku (25–45) | 7 | 7 | −%11 | 7 | −%94 | %43 |
| Nötr (45–55) | 59 | 55 | −%43 | 54 | −%88 | %15 |
| Açgözlülük (55–75) | 67 | 66 | −%40 | 66 | −%50 | %15 |
| Aşırı açgözlülük (>75) | 1 | 1 | −%10 | 1 | −%40 | %0 |
| Pump sonrası | 69 | 15 | −%57 | 15 | −%90 | %0 |
| Pump değil | 357 | 116 | −%30 | 115 | −%52 | %20 |

Havuz ayrıştırma: bölge +%44 puan (korku vs acgozluluk); pump +%38 puan.
