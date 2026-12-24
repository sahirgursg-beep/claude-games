// Oyun kuralları: fiyatlar, seviyeler, hatlar, görevler. Denge ayarı yalnız bu dosyadan yapılır.
import { SHIPS } from './specs.js';

export let LANG = 'tr';
export const setLang = (l) => { LANG = l; };
export const L = (tr, en) => (LANG === 'en' ? en : tr);

export const DAY = 480;          // bir oyun günü (saniye, 1x hızda)
export const TIDE_PERIOD = 240;  // iki yüksek su arası

// Liman seviyesi: elleçlenen toplam kutu eşikleri
export const XP = [0, 22, 75, 165, 320, 580, 960, 1500, 2300, 3400];
export const xpFor = (lv) => (lv < XP.length ? XP[lv] : XP[XP.length - 1] + (lv - XP.length + 1) * 2600); // lv seviyesinden sonrakine geçiş eşiği
export const RANKS = [
  ['Balıkçı İskelesi', 'Fishing Pier'], ['Küçük Liman', 'Small Harbour'], ['Koster Limanı', 'Coaster Port'], ['Besleme Limanı', 'Feeder Port'], ['Bölge Limanı', 'Regional Port'],
  ['Panamax Limanı', 'Panamax Port'], ['Ana Liman', 'Main Port'], ['Aktarma Merkezi', 'Transhipment Hub'], ['Derin Deniz Limanı', 'Deep-Sea Port'], ['Mega Liman', 'Mega Port'],
];
export const rank = (lv) => RANKS[Math.min(RANKS.length, lv) - 1];

// Kanal derinliği (tarama seviyesi 0..4). Gemi girer/çıkar ancak: su çekimi + 0.3 <= derinlik + gelgit
export const DEPTH = [8.6, 10.9, 13, 15.4, 17.5];
export const DREDGE = [null, { cost: 8000, lv: 3 }, { cost: 44000, lv: 5 }, { cost: 170000, lv: 7 }, { cost: 420000, lv: 9 }];

// Rıhtım vinci: çevrim süresi (sn), kademe (erişim) ve güç
export const CRANE = {
  base: 4500, grow: 1.42, max: 6,
  cycle: [0, 4.2, 3.7, 3.2, 2.75, 2.4, 2.1],
  tier: [0, 1, 1, 2, 2, 3, 3],
  power: [0, 0, 0, 1, 1, 2, 2],
  up: [0, 0, 5500, 17000, 42000, 105000, 210000],
  lv: [0, 1, 2, 4, 5, 7, 8],
  reachBeam: [0, 22, 35, 99],     // kademenin çalışabildiği en geniş gemi
};
export const maxCranes = (quayLen) => Math.min(14, Math.floor(quayLen / 42));

// Yapılar. cost[seviye-1], lv: açıldığı liman seviyesi, power: enerji ihtiyacı (seviye başına)
export const BUILD = {
  block:    { cat: 'yard',  cost: [1600, 3200, 9000, 26000, 68000], lv: 1, power: [0, 0, 0, 1, 1], cycle: [1.9, 1.65, 1.4, 1.2, 1],
              tr: 'Konteyner sahası', en: 'Container yard', dtr: 'Kuru yük kutuları burada istiflenir. Rıhtıma yakın olursa kamyonlar daha az yol gider.', den: 'Stacks dry boxes. Closer to the quay means shorter truck trips.' },
  reefer:   { cat: 'yard',  cost: [5200, 11000, 27000, 62000, 130000], lv: 3, power: [2, 2, 3, 3, 4], cycle: [1.9, 1.65, 1.4, 1.2, 1],
              tr: 'Soğutuculu saha', en: 'Reefer yard', dtr: 'Meyve, balık, ilaç: fişe takılı kalmalı. Enerji ister, daha çok kazandırır.', den: 'Fruit, fish, medicine: kept plugged in. Needs power, pays more.' },
  hazmat:   { cat: 'yard',  cost: [11000, 22000, 48000, 95000, 180000], lv: 5, power: [0, 0, 1, 1, 1], cycle: [2.1, 1.85, 1.6, 1.35, 1.15],
              tr: 'Tehlikeli yük sahası', en: 'Hazardous yard', dtr: 'Havuzlu ve ayrılmış alan. Kutu başına en yüksek ücret.', den: 'Bunded and segregated. Highest fee per box.' },
  garage:   { cat: 'move',  cost: [2600, 5200, 14000, 36000, 80000], lv: 1, power: [0, 0, 1, 1, 2], trucks: [5, 8, 11, 14, 18],
              tr: 'Çekici garajı', en: 'Tractor garage', dtr: 'Kutuları rıhtım ile saha arasında taşıyan çekiciler burada durur.', den: 'Home of the tractors that carry boxes between quay and yard.' },
  tower:    { cat: 'run',   cost: [6000, 14000, 34000, 80000, 160000], lv: 3, power: [0, 0, 1, 1, 1], max: 1,
              tr: 'Kontrol kulesi', en: 'Control tower', dtr: 'Aynı anda daha çok manevra, siste güvenli seyir. Seviye 3: gemiler kendiliğinden yanaşır.', den: 'More simultaneous manoeuvres, safe sailing in fog. Level 3: ships berth on their own.' },
  customs:  { cat: 'run',   cost: [7000, 15000, 36000, 78000, 150000], lv: 4, power: [0, 0, 0, 1, 1], max: 1, bonus: [.04, .08, .12, .17, .22],
              tr: 'Gümrük', en: 'Customs', dtr: 'Tarama hızlanır, kutu başına ücret artar.', den: 'Faster scanning, higher fee per box.' },
  workshop: { cat: 'run',   cost: [9000, 20000, 46000, 98000, 190000], lv: 4, power: [0, 1, 1, 1, 2], max: 1, speed: [.05, .1, .15, .2, .25],
              tr: 'Bakım atölyesi', en: 'Workshop', dtr: 'Vinçler daha hızlı çalışır, fırtına hasarı çabuk onarılır.', den: 'Cranes run faster and storm damage is repaired sooner.' },
  cfs:      { cat: 'yard',  cost: [16000, 34000, 70000, 140000, 260000], lv: 6, power: [1, 1, 2, 2, 3], rate: [9, 7, 5.5, 4.2, 3.2], cap: [6, 9, 12, 16, 20],
              tr: 'Dağıtım deposu', en: 'Freight station', dtr: 'İthal kutuları açar, malı ayırıp dağıtır: kutu başına ek gelir.', den: 'Unpacks import boxes and distributes the goods: extra income per box.' },
  wind:     { cat: 'run',   cost: [4500, 10000, 22000, 48000, 95000], lv: 3, power: [-4, -6, -9, -13, -18],
              tr: 'Rüzgar türbini', en: 'Wind turbine', dtr: 'Soğutucular ve büyük vinçler için enerji üretir.', den: 'Produces power for reefers and big cranes.' },
  park:     { cat: 'deco',  cost: [900, 1800, 4000, 9000, 20000], lv: 2, power: [0, 0, 0, 0, 0], tr: 'Liman bahçesi', en: 'Harbour garden', dtr: 'Hatların sadakati biraz daha hızlı artar.', den: 'Line loyalty grows a little faster.' },
  lighthouse:{ cat: 'deco', cost: [12000, 24000, 50000, 90000, 150000], lv: 5, power: [0, 0, 0, 0, 0], max: 1, tr: 'Deniz feneri', en: 'Lighthouse', dtr: 'Gemiler siste yavaşlamaz, demirde daha sabırlı bekler.', den: 'Ships keep speed in fog and wait more patiently at anchor.' },
};
export const POWER_BASE = 6;

export const GATE_LV = { cost: [0, 4000, 14000, 40000, 100000], lv: [1, 2, 4, 6, 8], trucks: [14, 20, 28, 38, 52], every: [2.6, 1.9, 1.35, 1, .72] };
export const RAIL_LV = { cost: [24000, 44000, 90000, 170000, 300000], lv: [4, 5, 6, 8, 9], wagons: [6, 8, 10, 12, 14], cycle: [3.4, 2.9, 2.4, 2, 1.6], every: [95, 85, 75, 65, 55], power: [1, 1, 2, 2, 2] };
export const PARCEL = [null, { cost: 9500, lv: 2 }, { cost: 38000, lv: 4 }, { cost: 120000, lv: 6 }, { cost: 260000, lv: 8 }];
export const BRIDGE_ST = [null, { cost: 120000, lv: 7 }, { cost: 200000, lv: 7 }, { cost: 260000, lv: 8 }, { cost: 360000, lv: 8 }, { cost: 480000, lv: 9 }];

// Hat anlaşmaları. mix: [kuru, soğutuculu, tehlikeli]; every: iki sefer arası (sn); fee: kutu ücreti çarpanı
export const CONTRACTS = [
  { line: 0, lv: 1, cls: ['feeder', 'handy', 'panamax'],  mix: [1, 0, 0],      every: 75,  fee: 1,    im: .6,  need: null,
    tr: 'Kıyı kıyı dolaşan eski dost. Küçük, düzenli, sabırlı.', en: 'An old friend hugging the coast. Small, regular, patient.', port: ['Mersin', 'Pire', 'İskenderiye'] },
  { line: 1, lv: 2, cls: ['feeder', 'handy', 'post'],     mix: [1, 0, 0],      every: 95,  fee: 1.08, im: .72, need: null,
    tr: 'Çoğu ithal yük: saha çabuk dolar, kapıyı hazır tut.', en: 'Mostly imports: the yard fills fast, keep the gate ready.', port: ['Barselona', 'Valensiya', 'Tanca'] },
  { line: 3, lv: 3, cls: ['handy', 'handy', 'panamax'],   mix: [.6, .4, 0],    every: 120, fee: 1.15, im: .5,  need: 'reefer',
    tr: 'Muz, çiçek, balık. Soğutuculu saha ister, beklemeyi sevmez.', en: 'Bananas, flowers, fish. Needs reefer yard, hates waiting.', port: ['Lagos', 'Abidjan', 'Dakar'] },
  { line: 2, lv: 4, cls: ['handy', 'panamax', 'post'],    mix: [.9, .1, 0],    every: 125, fee: 1.2,  im: .35, need: null,
    tr: 'İhracatçı: gemi gelmeden yükü sahada ister.', en: 'Exporter: wants cargo in the yard before the ship.', port: ['Hamburg', 'Anvers', 'Rotterdam'] },
  { line: 4, lv: 5, cls: ['handy', 'panamax', 'post'],    mix: [.65, .05, .3], every: 140, fee: 1.4,  im: .5,  need: 'hazmat',
    tr: 'Kimya ve boya. Az gemi, yüksek ücret, sıkı kural.', en: 'Chemicals and paint. Few ships, high fees, strict rules.', port: ['Cidde', 'Dubai', 'Karaçi'] },
  { line: 7, lv: 6, cls: ['panamax', 'panamax', 'post'],  mix: [.75, .2, .05], every: 145, fee: 1.35, im: .5,  need: 'reefer', rush: .7,
    tr: 'Dakik hat. Süresi kısa, erken bitene cömert.', en: 'The punctual line. Tight schedule, generous if you finish early.', port: ['Osaka', 'Busan', 'Kaohsiung'] },
  { line: 5, lv: 7, cls: ['panamax', 'post', 'ultra'],    mix: [.8, .1, .1],   every: 165, fee: 1.45, im: .55, need: 'hazmat',
    tr: 'Kuzeyin devleri. Derin su ve ikinci kademe vinç şart.', en: 'Giants of the north. Deep water and tier-two cranes needed.', port: ['Göteborg', 'Bergen', 'Gdansk'] },
  { line: 6, lv: 9, cls: ['post', 'ultra', 'ultra'],      mix: [.7, .2, .1],   every: 185, fee: 1.65, im: .5,  need: 'reefer',
    tr: 'Dünyanın en büyük gemileri. Bütün liman onlara çalışır.', en: 'The largest ships in the world. The whole port works for them.', port: ['Singapur', 'Şanghay', 'Ningbo'] },
];

export const FEE = [90, 148, 215];       // tür başına kutu ücreti
export const FEE_CLS = { feeder: 1, handy: 1.12, panamax: 1.28, post: 1.45, ultra: 1.7 };
// Bir uğrakta elleçlenecek kutu [en az, en çok]
export const MOVES = { feeder: [14, 24], handy: [30, 48], panamax: [62, 96], post: [120, 170], ultra: [220, 300] };
export const CLS_LV = { feeder: 1, handy: 2, panamax: 4, post: 6, ultra: 8 };
export const CLS_ORDER = ['feeder', 'handy', 'panamax', 'post', 'ultra'];
export const TURN = { feeder: 1.15, handy: 1.55, panamax: 2.4, post: 3.8, ultra: 5.8 };  // söz verilen süre, bu kadar vinç çalışacak varsayımıyla hesaplanır

export const NAMES = ['Ayvalık', 'Lodos', 'Poyraz', 'Karayel', 'Mavi Kanat', 'Sefa', 'Gündoğdu', 'Kısmet', 'Yakamoz', 'Asya', 'Meltem', 'Deniz Kızı', 'Kuzey Işığı', 'Umut', 'Pusula', 'Zeytin Dalı', 'Akdeniz', 'Kaptan Nuri', 'Yedi Deniz', 'Turna', 'Albatros', 'Bora', 'İmbat', 'Selin', 'Defne', 'Atlas', 'Marina', 'Sirius', 'Vega', 'Altın Boynuz', 'Lale', 'Ege Yıldızı', 'Serdümen', 'Nazlı', 'Güney Haçı', 'Ufuk'];

// Görev defteri. test(s) → [şimdi, hedef]; ödül $ olarak.
export const GOALS = [
  { id: 'g1', tr: 'İlk gemiyi rıhtıma yanaştır', en: 'Berth your first ship', test: (s) => [s.stat.berthed, 1], pay: 800, tut: 'berth' },
  { id: 'g2', tr: '10 kutu elleçle', en: 'Handle 10 boxes', test: (s) => [s.stat.boxes, 10], pay: 900, tut: 'watch' },
  { id: 'g3', tr: 'İkinci bir konteyner sahası kur', en: 'Build a second container yard', test: (s) => [s.count('block'), 2], pay: 700, tut: 'build:block' },
  { id: 'g4', tr: 'Vinç kabinine geç, 3 kutuyu elle indir', en: 'Enter the crane cabin and move 3 boxes by hand', test: (s) => [s.stat.manual, 3], pay: 2500, tut: 'cabin' },
  { id: 'g5', tr: 'İkinci rıhtım vincini al', en: 'Buy a second quay crane', test: (s) => [s.cranes.length, 2], pay: 1500, tut: 'crane' },
  { id: 'g6', tr: 'SARIKUM hattıyla anlaş', en: 'Sign with the SARIKUM line', test: (s) => [s.lines[1].on ? 1 : 0, 1], pay: 1500, tut: 'lines' },
  { id: 'g7', tr: 'Garajı 2. seviyeye çıkar', en: 'Upgrade the garage to level 2', test: (s) => [s.maxLevel('garage'), 2], pay: 1200 },
  { id: 'g8', tr: 'Bir gemiyi süresinden önce uğurla', en: 'Send off a ship ahead of schedule', test: (s) => [s.stat.early, 1], pay: 1500 },
  { id: 'g9', tr: 'Doğudaki denizi doldur, sahayı büyüt', en: 'Reclaim land to the east', test: (s) => [s.parcels[1] ? 1 : 0, 1], pay: 4000 },
  { id: 'g10', tr: 'Kanalı tara: 10,9 metre', en: 'Dredge the channel to 10.9 m', test: (s) => [s.dredge, 1], pay: 3000 },
  { id: 'g11', tr: 'Rüzgar türbini kur', en: 'Build a wind turbine', test: (s) => [s.count('wind'), 1], pay: 2000 },
  { id: 'g12', tr: 'Soğutuculu saha kur, YEŞİLADA ile anlaş', en: 'Build a reefer yard and sign YEŞİLADA', test: (s) => [(s.count('reefer') ? 1 : 0) + (s.lines[3].on ? 1 : 0), 2], pay: 5000 },
  { id: 'g13', tr: 'Aynı anda 2 gemiyi rıhtımda çalıştır', en: 'Work 2 ships at the quay at once', test: (s) => [s.ships.filter((x) => x.st === 'berth').length, 2], pay: 3500 },
  { id: 'g14', tr: 'Demiryolu terminalini aç', en: 'Open the rail terminal', test: (s) => [s.rail, 1], pay: 9000 },
  { id: 'g15', tr: 'Bir vinci 3. seviyeye çıkar (Panamax erişimi)', en: 'Upgrade a crane to level 3 (Panamax reach)', test: (s) => [Math.max(...s.cranes.map((c) => c.level)), 3], pay: 8000 },
  { id: 'g16', tr: 'Kontrol kulesini kur', en: 'Build the control tower', test: (s) => [s.count('tower'), 1], pay: 6000 },
  { id: 'g17', tr: 'Fırtınayı hasarsız atlat', en: 'Ride out a storm without damage', test: (s) => [s.stat.storms, 1], pay: 6000 },
  { id: 'g18', tr: 'İlk Panamax gemisini uğurla', en: 'Send off your first Panamax', test: (s) => [s.stat.cls.panamax || 0, 1], pay: 15000 },
  { id: 'g19', tr: '500 kutu elleçle', en: 'Handle 500 boxes', test: (s) => [s.stat.boxes, 500], pay: 15000 },
  { id: 'g20', tr: 'KORAL ile anlaş', en: 'Sign with KORAL', test: (s) => [s.lines[4].on ? 1 : 0, 1], pay: 14000 },
  { id: 'g21', tr: 'Bir hattın sadakatini 3 yıldıza çıkar', en: 'Reach 3 stars with a line', test: (s) => [Math.max(...s.lines.map((l) => s.stars(l))), 3], pay: 18000 },
  { id: 'g22', tr: 'Dağıtım deposu kur', en: 'Build a freight station', test: (s) => [s.count('cfs'), 1], pay: 16000 },
  { id: 'g23', tr: 'Kanalı 13 metreye tara', en: 'Dredge the channel to 13 m', test: (s) => [s.dredge, 2], pay: 25000 },
  { id: 'g24', tr: 'Elle vinçte 5 kusursuz seri yap', en: 'Make a streak of 5 perfect drops by hand', test: (s) => [s.stat.streak, 5], pay: 20000 },
  { id: 'g25', tr: '6 rıhtım vinci çalıştır', en: 'Run 6 quay cranes', test: (s) => [s.cranes.length, 6], pay: 30000 },
  { id: 'g26', tr: 'Boğaz köprüsünün temelini at', en: 'Lay the foundations of the strait bridge', test: (s) => [s.bridge, 1], pay: 40000 },
  { id: 'g27', tr: '2.000 kutu elleçle', en: 'Handle 2,000 boxes', test: (s) => [s.stat.boxes, 2000], pay: 60000 },
  { id: 'g28', tr: 'İlk dev ana gemiyi ağırla', en: 'Welcome your first ultra-large ship', test: (s) => [s.stat.cls.ultra || 0, 1], pay: 100000 },
  { id: 'g29', tr: 'Boğaz köprüsünü tamamla', en: 'Complete the strait bridge', test: (s) => [s.bridge, 5], pay: 200000 },
  { id: 'g30', tr: 'Sekiz hattın hepsiyle anlaş', en: 'Sign all eight lines', test: (s) => [s.lines.filter((l) => l.on).length, 8], pay: 150000 },
  { id: 'g31', tr: 'Mega Liman ol', en: 'Become a Mega Port', test: (s) => [s.level, 10], pay: 300000 },
];
export const clsName = (c) => L(SHIPS[c].tr, SHIPS[c].en);
