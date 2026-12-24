# Between Two Tides

Tarayıcıda çalışan 3B konteyner limanı yönetim simülasyonu. Küçük bir iskeleyi mega limana dönüştürürsün; gemiler gelgite göre girer, her kutu gerçekten taşınır, istersen vinci kendin kullanırsın.

Bütün modeller, dokular, sesler ve müzik kodla üretilir; dışarıdan görsel ya da ses dosyası yoktur. Derleme adımı yoktur.

## Çalıştırma

```
cd between-two-tides
python3 -m http.server 8000
```

Sonra tarayıcıda `http://localhost:8000`. (Dosyayı çift tıklayarak açmak çalışmaz: tarayıcı modülleri yalnız sunucudan yükler.)

## Dosyalar

| Dosya | Görevi |
|---|---|
| `src/rules.js` | Fiyatlar, seviyeler, hatlar, görevler. Denge ayarı yalnız burada. |
| `src/sim.js` | Limanın simülasyonu: gemi, vinç, kamyon, saha, kapı, tren, hava, ekonomi. Çizimden bağımsız, Node'da da çalışır. |
| `src/view.js`, `src/cam.js` | Simülasyonu sahneye taşır; kamera |
| `src/ui.js`, `src/signs.js`, `style.css` | Arayüz, işaret sancakları, tr/en metinler |
| `src/cabin.js` | Vinç kabini |
| `src/env*.js` | Deniz, gökyüzü, hava, ışık, son işlem |
| `src/land*.js` | Kıyı, liman platformu, büyüyen kent, asma köprü |
| `src/ships.js`, `src/equipment.js`, `src/boxes.js`, `src/buildings.js` | Gemiler, vinçler ve araçlar, konteynerler, yapılar |
| `src/audio.js` | Sentezlenen sesler ve müzik |
| `src/cloud.js` | claude.ai üzerinde açılınca kaydı cihazlar arasında taşır |
| `src/specs.js`, `src/kit.js` | Ortak ölçüler ve model kiti |
| `showcase.json` | Açılış ekranındaki örnek liman (`node dev/showcase.mjs` üretir) |

## Geliştirme araçları

- `node dev/bot.mjs 60` : oyunu bir oyuncu gibi oynar, seviye sürelerini ve darboğazları yazar.
- `node dev/play.mjs senaryo.mjs 1280 720` : oyunu gerçek tarayıcıda adım adım oynatır, görüntü alır.
- `dev/ships.html`, `dev/equipment.html`, `dev/buildings.html`, `dev/land.html`, `dev/env.html`, `dev/audio.html` : parça önizlemeleri.

Tasarım dili ve modüller arası sözleşme: `docs/MIMARI.md`.

three.js r186 `vendor/` içindedir (MIT).
