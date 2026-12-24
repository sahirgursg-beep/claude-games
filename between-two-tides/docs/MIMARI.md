# Between Two Tides · mimari ve sözleşme

Konteyner limanı yönetim simülasyonu. Tarayıcıda çalışır (WebGL2, three.js r186, derleme adımı yok, düz ES modülleri).
Dış dosya yok: bütün modeller, dokular, sesler kodla üretilir. Hedef: Mac'te 60 fps, telefonda 30+ fps.

## Tasarım dili: "maket"
Eğik odaklı (tilt-shift) fotoğraflanmış, usta elinden çıkmış gerçekçi bir liman maketi.
- **Gerçekçi oran, zengin ayrıntı.** Low-poly / kristal / üçgen görünüm YOK. Gövdeler yumuşak eğrili, büyük parçaların kenarı pahlı (ışık yakalar), kafes kirişler gerçekten kafes. Korkuluk, merdiven, lamba, halat, boru, antika gibi küçük parçalar maketi inandırıcı yapar.
- **Net, ayrı renkler.** Turuncu, sarı, mor, yeşil, kırmızı, lacivert, beyaz, turkuaz (LINES). Renk geçişi, kahverengi zemin, neon mor yok. Zeminler sıcak açık beton ve asfalt.
- **Uluslararası işaret sancakları** oyunun simge dili: B kırmızı = tehlikeli yük, G sarı-mavi dikey çizgiler = kılavuz istiyorum, H beyaz|kırmızı = kılavuz gemide, P mavi çerçeve içinde beyaz = kalkıyorum, Q sarı = giriş izni istiyorum, L sarı-siyah kareler = dur.
- Işık: sıcak, alçak güneş; altın saat; gece projektörler, pencereler, gemi ışıkları, deniz feneri.
- Limanın kendi rengi PAL.brand (turuncu): vinçler ve çekiciler.

## Kurallar (her modül)
1. Ölçü ve renkleri `src/specs.js` dosyasından al. Bu dosyayı, `src/kit.js`'i ve başkasının modülünü DEĞİŞTİRME; eksik varsa kendi modülünün içinde çöz ve raporunda yaz.
2. Modelleri `kit.js` içindeki `Builder` ile kur: tek geometri, `stdMat()` ile tek çizim çağrısı. Hareketli parça ayrı mesh. Aynı modelin geometrisi modül içinde önbelleğe alınır (ikinci örnek yeniden üretmez).
3. Pencere ışıması `paint(hex,{e:.6..1.6})`, lamba `{e:3..8}`; `U.uNight` ile kendiliğinden yanar. Gerçek PointLight/SpotLight EKLEME (telefonda pahalı). Lamba altı ışık havuzu için toplamalı (additive) saydam düzlem kullan, saydamlığını `U.uNight` ile bağla.
4. Yalnız `three` modülünü içe aktar (importmap ile `../vendor/three.module.js`); three/addons yok. Ağdan bir şey yüklenmez.
5. `update()` içinde nesne/dizi yaratma (çöp toplayıcı takılmasın).
6. Kod Türkçe kısa açıklamalı, okunur, sıkıştırılmamış.
7. Önizleme: `dev/<modül>.html` + `node dev/shot.mjs "dev/<modül>.html?..." /home/claude/tmp/<ad>.png W H`. `dev/kit.html` örnektir. GPU yok (yazılımla çizim) ve makinede 2 çekirdek var, başka ajanlar da çalışıyor: 1280x720'yi geçme, aynı anda tek tarayıcı aç, sonsuz çizim döngüsü bırakma.
8. Görüntüyü Read ile AÇ ve acımasızca bak: gerçek fotoğraflardaki limanla kıyasla, düzelt, tekrar bak. En az 3 tur. "Çalışıyor" yetmez, güzel olmalı.
9. Git işlemi yapma (commit/push ana akışta). Çıktın yalnız kendi dosyaların.

## Koordinat
+X doğu, +Y yukarı, +Z güney/deniz. Rıhtım kenarı z=0, beton üstü y=QUAY_Y (4). Oyun kamerası genelde güneydoğudan, denizden karaya bakar (az≈35°, el≈30°, dar açı 26-30°), 80 m ile 1500 m arası uzaklık.

## Modül sözleşmeleri

### src/ships.js (gemiler)
```js
export function createShip(cls, lineId, name, seed) // → Ship
// Ship: { group, lay, cls,
//   update(dt, t, env),          // env: {night 0..1, wind 0..1}; radar döner, sancak dalgalanır, seyir ışıkları
//   setFlags(['G','H','P','Q','B','L']),  // direkteki işaret sancakları
//   setMoving(v),                // 0..1 hız: baş dalgası/pervane köpüğü için bayrak (köpüğü deniz modülü çizer)
//   dispose() }
export function createTug(color) , createPilotBoat(), createFishingBoat(seed), createSailboat(seed), createDredger()
// → { group, len, beam, update(dt,t,env) }
```
Yerel eksen: +X baş, y=0 su hattı, merkez gemi ortası. Yük yuvaları `shipLayout(cls)` / `shipSlot()` ile birebir uyumlu (kutuları bu modül ÇİZMEZ, ama güverte kapakları, lashing köprüleri, hücre kılavuzları kutuların arasına/altına oturmalı; kutular üst yapıya ya da teknenin dışına girmemeli).

### src/equipment.js (vinç, araç, tren) ve src/boxes.js (konteyner)
```js
// boxes.js
export function createBoxBatch(capacity) // → { mesh, set(i,x,y,z,ry,type,line,seed), setMatrix(i,m4,type,line,seed), hide(i), count, commit() }
//   type 0 kuru, 1 soğutuculu, 2 tehlikeli; line = LINES indeksi. mesh = InstancedMesh (gölge atar/alır)
// equipment.js
export function createSTS(tier 1..3)  // → { group, reach, setBoom(0..1), setTrolley(z), setHoist(y), spreader(Object3D: kutunun üst merkezi), setLocked(bool), cabin(Object3D: operatör kamerası), update(dt,t,env) }
export function createRTG(tier 1..3, kind)  // blok üstü vinç → { group, setGantry(x), setTrolley(z), setHoist(y), spreader, update }
export function createRailCrane()     // → aynı arayüz
export function createVehicleBatch(kind, capacity) // kind: 'tractor' | 'truck' | 'loco' | 'wagon' | 'car' | 'van'
//   → { mesh(ler) içeren group, set(i,x,y,z,ry,hexColor), hide(i), commit(), boxY (kutu tabanının yüksekliği), len }
export function createWorker...  isteğe bağlı
```
### src/land.js (kara, şehir, köprü)
```js
export function createLand(scene) // → { group, heightAt(x,z), setParcel(id, k 0..1), setCity(level 1..10, animate), setBridge(stage 0..5, k 0..1), roads:[{pts:[[x,y,z]...], w}], update(dt,t,env) }
```
### src/env.js (deniz, gökyüzü, ışık, hava, son işlem)
```js
export function createEnv(renderer, scene, camera, {quality})
// → { state:{hour 0..24, tide, wind 0..1, rain 0..1, fog 0..1, storm 0..1}, sun, seaY, waveAt(x,z,t), addWake(id,{x,z,ry,len,beam,speed}), removeWake(id), setFocus(vec3, dist), setQuality(q), resize(w,h), update(dt,t), render() }
```
### src/buildings.js (liman yapıları)
```js
export function createBuilding(kind, level) // → { group, update(dt,t,env) }  kind: FOOT anahtarları + 'gate' , 'railterm', 'mast'
export function createBlockGround(kind, level) // blok zemini: istif çizgileri, RTG yolu, reefer kafesi, tehlikeli yük havuzu
```
### src/audio.js
```js
export function createAudio() // → { unlock(), setVolume({master,music,sfx}), play(name,{pan,vol,rate}), update(dt,{night,rain,wind,activity 0..1,zoom 0..1,shipNear}) , suspend(), resume() }
```
