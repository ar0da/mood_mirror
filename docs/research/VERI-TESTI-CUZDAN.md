# Veri Testi — Solana Cüzdan Verisi (CoinGecko Analyst API)

**Tarih:** 3 Aralık 2026
**Proje:** Duygu Aynası
**Toplam API çağrısı:** 55 / 100 (istekler arası ≥150 ms)
**Ham sonuçlar:** `wallet-test-result.json`

## Test edilen cüzdanlar

Adres verilmediği için `top_traders` (JUP, `traders=50`) yanıtındaki ilk 3 cüzdan seçildi. Seçimde en aktif olanlar öne alındı.

| Cüzdan | JUP alım / satım (tüm zamanlar) | Not |
|---|---|---|
| `BEmU…La6E` | 661.195 / 788.352 | bot / market maker profili |
| `JD6r…AfsG` | 353.201 / 442.687 | bot / market maker profili |
| `BBqy…3mYM` | 329.656 / 333.828 | bot / market maker profili |

> JUP'un realized PnL'e göre ilk 50 trader'ının hepsi bu tipte. Bu cüzdanlar API'nin teknik olarak çalıştığını gösteriyor, ama gerçek kullanıcıyı temsil etmiyorlar. Ekibin kendi cüzdanlarıyla tekrar test etmek için: `node wallet-test.mjs <adres1> <adres2>`

## Sonuç tablosu

| Test | Sonuç | Detay |
|---|---|---|
| `/onchain/networks` içinde `solana` | ✅ | 1. sayfada var (100 ağ/sayfa) |
| `top_traders` (Solana, JUP) | ✅ | 50 trader, adres alanı `address` |
| Wallet trades (Solana) | ✅ | 36 dilim isteğinden 35'i HTTP 200, 1'i HTTP 408 |
| 3 aydan eski geçmiş | ✅ | **Şubat 2024'e kadar** veri geliyor (JUP lansmanı; daha eskisi test edilmedi) |
| Wallet PnL (`networks=solana`) | ✅ | 3/3 HTTP 200, token_stats dolu |
| Korku-Açgözlülük `days=365` | ✅ | 365 günlük nokta, 03.12.2025 → 02.12.2026 |
| Korku-Açgözlülük `days=max` | ✅ | 841 nokta, **14.08.2024**'ten başlıyor |

### Trades: 12 ay × 30 günlük tarama (filtresiz)

| Cüzdan | Dolu dilim | `next_cursor` olan dilim | Görülen trade |
|---|---|---|---|
| `BEmU…La6E` | 1/12 | 0 | 26 (tümü 11.06.2026) |
| `JD6r…AfsG` | 5/12 | 4 | 1.203 |
| `BBqy…3mYM` | 2/12 | 0 | 3 |

İlk taramada en eski kayıt 210 gün önceye çıktı ve bu bir "geçmiş sınırı" gibi göründü. Bunu ayırt etmek için `history-probe.mjs` ile eski pencereler `token=JUP` filtresiyle sorgulandı (12 çağrı):

| Cüzdan | 2024-02 | 2024-09 | 2025-04 | 2025-10 |
|---|---|---|---|---|
| `BEmU…La6E` | 300+ | 300+ | 0 | 0 |
| `JD6r…AfsG` | 0 | 0 | 300+ | 0 |
| `BBqy…3mYM` | 300+ | 300+ | 300+ | 300+ |

**Sonuç:** Geçmiş için bir sınır yok. Boş dilimler, cüzdanların o dönemde işlem yapmamasından kaynaklanıyor.

## Gerçekten dolu gelen alanlar

**Trade kayıtları (1.232 kayıt):** Aşağıdaki alanların hepsi %100 dolu geldi.
`pool_address, pool_dex, block_number, block_timestamp (ISO), tx_hash, tx_from_address, kind (buy/sell), from_token_address, to_token_address, from_token_amount, to_token_amount, price_from_in_usd, price_to_in_usd, price_from_in_currency_token, price_to_in_currency_token, volume_in_usd, is_anomalous`
Sayısal değerler string olarak geliyor. `is_anomalous=true` olan kayıt yoktu (varsayılan olarak filtreleniyor).

**PnL `token_stats` (300 kayıt):** Tüm alanlar dolu geldi, tek istisna `unrealized_pnl_usd`: yalnızca 27/300 kayıtta dolu, kalanında `null`. Bunlar büyük ihtimalle kapanmış pozisyonlar.
`network, address, name, symbol, decimals, realized_pnl_usd, unrealized_pnl_usd*, average_buy_price_usd, average_sell_price_usd, total_buy_count, total_sell_count, total_buy_token_amount, total_sell_token_amount, total_buy_usd, total_sell_usd`
Üst seviye alanlar: `wallet_address, total_realized_pnl_usd, total_unrealized_pnl_usd, total_tokens, networks[], token_stats[]`

**top_traders:** Dokümanda geçen `name`, `label` ve `type` alanları yanıtta hiç yoktu (`include_address_label` gönderilmedi).

**Korku-Açgözlülük:** `{ "fear_and_greed": [[timestamp_ms, değer, "sentiment"], ...] }`, günlük.

## Karşılaşılan hatalar

1. **HTTP 408**: `/onchain/networks/solana/wallets/JD6r…AfsG/trades?from=2026-07-06T20:21&to=2026-08-05T20:21&per_page=300`
   Yanıt: `{"status":{"error_code":408,"error_message":"Request timed out"}}`
   Çok yoğun cüzdanda 30 günlük pencere zaman aşımına uğradı. Script'e 408 için yeniden deneme eklendi.
2. 4xx/5xx yanıt veren başka çağrı olmadı.

## Uygulamaya etkileri

- **Sayfalama şart.** Trades yanıtı en yeni kayıttan geriye doğru sıralı geliyor ve sayfa başına en fazla 300 kayıt dönüyor. Yoğun bir cüzdanda tek sayfa bir pencerenin sadece son birkaç dakikasını kapsıyor. Tam geçmiş için `meta.next_cursor` takip edilmeli. Normal bir kullanıcıda bu birkaç çağrı demek, bot cüzdanlarda ise binlerce.
- **PnL de sayfalı.** Varsayılan 100 token dönüyor (`total_tokens` 2.246'ya kadar çıktı). `per_page=300` ve `page` kullanılmalı.
- **Korku-Açgözlülük eşlemesi 14.08.2024'ten önce yapılamıyor.** Trades daha eskiye gitse de profilin duygu analizi bu tarihten başlar.
- 408'e karşı daha kısa pencere (örn. 7 gün) ve yeniden deneme mantığı ekle.

## Öneri

**Plan A: işlem geçmişi tamamen CoinGecko'dan gelir.** Solana trades, PnL ve Korku-Açgözlülük endpoint'lerinin hepsi çalışıyor. Trades geçmişi en az Şubat 2024'e kadar uzanıyor. Profilin pratik sınırı Korku-Açgözlülük verisinin başladığı tarih: **14.08.2024 → bugün (~28 ay)**. Helius'a ihtiyaç yok.

Kalan risk: Test botlarla yapıldı. Lansmandan önce 2–3 gerçek kullanıcı cüzdanıyla `wallet-test.mjs` tekrar çalıştırılmalı.
