// Ortak ölçüler ve sabitler. Her modül buradan okur; sayı tekrarı yoktur.
// Eksenler: +X doğu, +Y yukarı, +Z güney (açık deniz). Birim: metre (oyuncak ölçeğine sıkıştırılmış).
// Rıhtım kenarı z = 0. Kara z < 0, deniz z > 0. Ortalama deniz seviyesi y = 0.

export const QUAY_Y = 4;          // rıhtım ve saha betonunun üst kotu
export const TIDE_AMP = 1.5;      // gelgit genliği (su -1.5 .. +1.5)
export const CELL = 14;           // inşa ızgarası hücresi (kare)
export const APRON = 42;          // rıhtım apronu derinliği (inşa edilemez): z -42..0
export const ROWS = 10;           // inşa satırı sayısı: r=0 rıhtıma en yakın; z = -42 - r*14
export const YARD_Z0 = -APRON;                 // -42
export const YARD_Z1 = -APRON - ROWS * CELL;   // -182
export const NROAD_Z = -189;      // kuzey servis yolu ekseni (genişlik 14: -182..-196)
export const RAIL_Z0 = -196;      // demiryolu şeridi güney kenarı
export const RAIL_Z1 = -232;      // demiryolu şeridi kuzey kenarı (parsel levhalarının arka kenarı)
export const RAIL_TRACKS = [-205, -211];       // iki hattın ekseni
export const RAIL_X0 = -21;       // rayın batı ucu (tampon); doğuya x = +1700'e kadar gider
export const HIGHWAY_Z = -252;    // sahil yolu ekseni (doğu-batı, x -1500..1500)
export const GATE = { x: -70, z: -214, w: 70, d: 36 };  // giriş kapısı alanı merkezi (rayın batısında)

// Saha parselleri. 0 baştan var; diğerleri denizin doldurulmasıyla açılır.
export const PARCELS = [
  { id: 0, x0: -112, x1: 112 },
  { id: 1, x0: 112, x1: 224 },
  { id: 2, x0: -224, x1: -112 },
  { id: 3, x0: 224, x1: 336 },
  { id: 4, x0: -336, x1: -224 },
];
export const QUAY_X0 = -336, QUAY_X1 = 336;

// Rıhtım vinci (STS) rayları
export const STS_RAIL_SEA = -4, STS_RAIL_LAND = -28;
export const STS_LANE_Z = -16;    // vinç altındaki kamyon şeridi
export const APRON_ROAD_Z = -35;  // apron ana yolu ekseni

// Demirleme alanı ve seyir hattı
export const ANCHORAGE = { x0: 60, x1: 620, z0: 230, z1: 520 };

// Konteyner
export const BOX = { l: 12.2, w: 2.44, h: 2.6 };
export const BAY = 14, ROW = 2.6, TIER = 2.62;  // istif adımları (gemi ve saha aynı)

// Gemi sınıfları. bays: konteyner sıraları baştan kıça; islands: üst yapının bulunduğu "bay" araları.
// deckY: su hattından (y=0, yüklü) güverte kapağının üstü. bayX(i) = x0 + i*BAY(+ada boşlukları)
export const SHIPS = {
  feeder:  { tr: 'Koster',         en: 'Coaster',      len: 92,  beam: 16, draft: 6,    deckY: 5.5,  bays: 4,  rows: 5,  tiers: 3, house: [{ after: -1, w: 14 }] },
  handy:   { tr: 'Besleme',        en: 'Feeder',       len: 134, beam: 21, draft: 8.5,  deckY: 7,    bays: 6,  rows: 7,  tiers: 4, house: [{ after: -1, w: 16 }] },
  panamax: { tr: 'Panamax',        en: 'Panamax',      len: 190, beam: 26, draft: 11,   deckY: 9,    bays: 9,  rows: 9,  tiers: 5, house: [{ after: 1, w: 16 }] },
  post:    { tr: 'Post-Panamax',   en: 'Post-Panamax', len: 246, beam: 34, draft: 13,   deckY: 11,   bays: 12, rows: 12, tiers: 6, house: [{ after: 3, w: 18 }] },
  ultra:   { tr: 'Dev Ana Gemi',   en: 'Ultra Large',  len: 330, beam: 44, draft: 15.5, deckY: 13,   bays: 16, rows: 16, tiers: 8, house: [{ after: 3, w: 16 }, { after: 11, w: 18 }] },
};
// after: i → üst yapı i. bay'den sonra gelir (kıçtan sayılır; bay 0 en kıçta). -1 → bütün bay'lerin kıçında.
// Yerel x ekseni: +X baş (pruva). Bütün yerleşim buradan hesaplanır:
export function shipLayout(cls) {
  const s = SHIPS[cls];
  const total = s.bays * BAY + s.house.reduce((a, h) => a + h.w, 0);
  let x = -total / 2 - s.len * 0.035;            // yük alanı hafifçe kıça kayık (başta bak üstü payı)
  const bayX = [], houseX = [];
  const put = (i) => s.house.forEach((h) => { if (h.after === i) { houseX.push({ x: x + h.w / 2, w: h.w }); x += h.w; } });
  put(-1);
  for (let i = 0; i < s.bays; i++) { bayX.push(x + BAY / 2); x += BAY; put(i); }
  return { ...s, bayX, houseX, cargoX0: -total / 2 - s.len * 0.035, cargoX1: x };
}
// Gemideki bir yuvanın yerel konumu (kutunun merkezi)
export function shipSlot(cls, lay, bay, row, tier, out) {
  out.x = lay.bayX[bay];
  out.y = lay.deckY + 0.35 + (tier + 0.5) * TIER;
  out.z = (row - (lay.rows - 1) / 2) * ROW;
  return out;
}

// Armatörler (hepsi kurgu). Renkler birbirinden ayrı ve net; geçişli renk yok.
export const LINES = [
  { id: 0, name: 'NARA',     code: 'NARU', hex: '#F0781E', ink: '#FFFFFF' },
  { id: 1, name: 'SARIKUM',  code: 'SRKU', hex: '#F4B619', ink: '#1B2328' },
  { id: 2, name: 'MAVERA',   code: 'MVRU', hex: '#6C3FA6', ink: '#FFFFFF' },
  { id: 3, name: 'YEŞİLADA', code: 'YSLU', hex: '#2C9A57', ink: '#FFFFFF' },
  { id: 4, name: 'KORAL',    code: 'KRLU', hex: '#D8362F', ink: '#FFFFFF' },
  { id: 5, name: 'NORDVIK',  code: 'NDVU', hex: '#17365C', ink: '#FFFFFF' },
  { id: 6, name: 'PERLA',    code: 'PRLU', hex: '#E9ECEA', ink: '#D8362F' },
  { id: 7, name: 'OYA',      code: 'OYAU', hex: '#149AA0', ink: '#FFFFFF' },
];
export const BOX_TYPES = ['dry', 'reefer', 'haz'];   // 0 kuru yük, 1 soğutuculu, 2 tehlikeli

// Saha istif blokları: yerel merkez (0,0), uzunluk X ekseninde. Kamyon şeridi yerel +z tarafındadır.
// Rot 180 olduğunda şerit kuzeye döner. Köprü vinç (RTG) bacakları yerel z = -12.4 ve +12.6.
export const BLOCKS = {
  block:  { w: 4, d: 2, bays: 4, rows: 7, tiers: [2, 3, 4, 5, 6] },   // seviye 1..5
  reefer: { w: 3, d: 2, bays: 3, rows: 6, tiers: [2, 2, 3, 3, 4] },
  hazmat: { w: 2, d: 2, bays: 2, rows: 5, tiers: [1, 2, 2, 3, 3] },
};
export const BLOCK_LANE_Z = 9.6;                  // blok içi kamyon şeridi (yerel z)
export function blockSlot(kind, bay, row, tier, out) {
  const b = BLOCKS[kind];
  out.x = (bay - (b.bays - 1) / 2) * BAY;
  out.y = 0.12 + (tier + 0.5) * TIER;             // blok zemininden (QUAY_Y üstü yerel 0)
  out.z = -11 + ROW / 2 + row * ROW + (7 - b.rows) * ROW * 0.5;
  return out;
}

// Yapıların hücre ölçüleri
export const FOOT = {
  block: [4, 2], reefer: [3, 2], hazmat: [2, 2], garage: [2, 2], tower: [1, 1], customs: [2, 1],
  cfs: [3, 2], wind: [1, 1], workshop: [2, 2], office: [2, 2], park: [1, 1], lighthouse: [1, 1],
};

// Asma köprü (mega proje): batı boğazı, kuzey-güney doğrultusunda. Gemiler altından geçer.
export const BRIDGE = { x: -640, z0: -210, z1: 430, deckY: 62, towerZ: [-20, 260], towerH: 150 };

// Tasarım dili: "maket" — eğik odaklı fotoğraflanmış, elle boyanmış hissi veren gerçekçi liman maketi.
export const PAL = {
  concrete: '#CFCBC0', concreteDark: '#A9A69C', asphalt: '#54595C', asphaltDark: '#3E4346',
  paintWhite: '#F4F3EE', paintYellow: '#F2B417', steel: '#8C959A', steelDark: '#4B5459',
  glass: '#1E3238', rust: '#8E4A2A', antifoul: '#A8332B', boot: '#20282C',
  brand: '#F0781E',          // limanın kendi rengi: vinçler, çekiciler
  brandDark: '#C95A0E', safety: '#E33B2E', lamp: '#FFD79A', lampCool: '#DDEBFF',
  sand: '#E4D3A2', grass: '#7FA650', grassDark: '#4E7D3C', rock: '#8F8D84', roof: '#C9573B',
  wallCream: '#F1E7D3', wallWhite: '#F7F5EF', ink: '#14212A',
};
