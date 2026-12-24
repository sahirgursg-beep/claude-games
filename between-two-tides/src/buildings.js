// Liman yapıları: idare binası, kule, garaj, atölye, gümrük, depo, rüzgâr türbini, park, fener, kapı,
// demiryolu ucu, projektör direği ve istif bloklarının zemini.
//
// createBuilding(kind, level)    → { group, update(dt,t,env), kind, level, triangles, + ek arayüz }
//   gate, customs : barriers (adet), setBarrier(i, 0..1 | -1 kendi çevrimi)
//   gate          : lanes [{x, dir}]  (dir +1 giriş, güneye; -1 çıkış, kuzeye); gateLanes(level) aynı listeyi verir
//   railterm      : RAILTERM_ORIGIN dünya konumuna yerleştirilir; +x doğu, hatlar yerel z = ±3
// createBlockGround(kind, level) → { group, update, kind, level, triangles }  (kutu tabanı y = 0.12, bkz. blockSlot)
// Yerel başlangıç noktası: ayak izinin merkezi, y = 0 zemin; ön cephe +z (deniz ve kamera tarafı).
//
// Çizim bütçesi (yapı başına en çok 4 çağrı):
//   1 gövde  : bütün sabit geometri, tek malzeme (kit malzemesi + yüzey desenleri)
//   2 tabela : ortak yazı atlası; tabelalar, zemin yazıları, dalgalanan bayraklar
//   3 ışık   : toplamalı (additive) ışık havuzları, lamba haleleri, fener huzmesi
//   4 hareket: radar, rotor, bariyer, vinç, asansör ...
import * as THREE from 'three';
import { Builder, U, kitMaterial, rng, clamp, lerp } from './kit.js';
import { PAL, CELL, BAY, ROW, TIER, BLOCKS, BLOCK_LANE_Z, GATE, RAIL_X0, RAIL_TRACKS, RAIL_Z0, RAIL_Z1 } from './specs.js';

const TAU = Math.PI * 2;
const uWind = { value: 0.35 }; // bayrak dalgası; update() içinde env.wind'den yazılır

// ───────────────────────────────────────────────────────────── yüzey desenleri
// Köşe başına (desen, u, v) taşınır; oluklu sac, kiremit, cam giydirme, parke gibi ince doku gölgelendiricide çizilir.
// Böylece az üçgenle gerçek ölçekte ayrıntı elde edilir ve uzakta kendiliğinden yumuşar.
const P = {
  YOK: 0,
  OLUK: 1,
  KIREMIT: 2,
  PANO: 3,
  TAS: 4,
  KEPENK: 5,
  CAM: 6,
  GUNES: 7,
  YESIL: 8,
  IKAZ: 9,
  IZGARA: 10,
  AHSAP: 11,
  SU: 12,
  SERIT: 13,
  IC: 14,
  VITRIN: 15,
  CICEK: 16,
};

const DESEN_GLSL = /* glsl */ `
float bH(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float bN(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(bH(i),bH(i+vec2(1,0)),f.x),mix(bH(i+vec2(0,1)),bH(i+vec2(1,1)),f.x),f.y); }
// Hücre kenarında w kalınlıkta çizgi; uzakta ortalama değere iner (hare yapmaz)
float bL(float x,float w,float fw){ float d=min(fract(x),1.-fract(x)); return mix(1.-smoothstep(w-fw*.6,w+fw*.6,d), 2.*w, smoothstep(.35,.9,fw)); }
`;

const DESEN_ANA = /* glsl */ `
float roughnessFactor = mix(vMat.x, vMat.x*.45, uWet);
float bMetal = vMat.y; vec2 bBump = vec2(0.); vec3 bEmi = vec3(0.); float bKitEmi = 1.;
{
  int pid = int(vDet.x+.5); vec2 q = vDet.yz; vec2 fw = fwidth(q); float mf = max(fw.x,fw.y);
  vec3 ham = vColor.rgb;
  // duvar dibi: sıçrama kiri, zemine oturma hissi
  if(abs(vNo.y)<.5) diffuseColor.rgb *= mix(.80,1.,smoothstep(0.,1.5,vKPos.y));
  if(pid==1){ // oluklu sac
    float f=1.-smoothstep(.22,.6,fw.x), s=sin(q.x*6.2832); bBump.x = s*.55*f; diffuseColor.rgb *= 1.-.13*f*smoothstep(.2,1.,cos(q.x*6.2832)); diffuseColor.rgb *= .965+.07*bH(vec2(floor(q.x*.125),3.));
  } else if(pid==2){ // kiremit
    vec2 c=vec2(floor(q.x),floor(q.y)), g=fract(q); float f=1.-smoothstep(.25,.7,mf);
    bBump.x = -cos(g.x*3.1416)*.8*f; bBump.y = -.25*f; float h=bH(c);
    diffuseColor.rgb *= mix(1., (.80+.34*h)*(1.-.42*smoothstep(.80,1.,g.y))*(1.-.35*smoothstep(.36,.5,abs(g.x-.5))), f);
    diffuseColor.rgb *= .92+.16*bN(q*.09);
  } else if(pid==3){ // büyük pano / beton derzi
    float j=max(bL(q.x,.012,fw.x),bL(q.y,.02,fw.y)); diffuseColor.rgb *= (1.-.42*j)*(.955+.09*bH(floor(q)));
  } else if(pid==4){ // şaşırtmalı taş / parke
    float sh=mod(floor(q.y),2.)*.5; vec2 p2=vec2(q.x+sh,q.y); float f=1.-smoothstep(.4,1.,mf);
    float j=max(bL(p2.x,.03,fw.x),bL(p2.y,.04,fw.y)); diffuseColor.rgb *= (1.-.34*j)*mix(1.,.87+.24*bH(floor(p2)),f);
  } else if(pid==5){ // yatay kepenk / panjur
    float f=1.-smoothstep(.22,.6,fw.y); bBump.y = sin(q.y*6.2832)*.75*f; diffuseColor.rgb *= 1.-.28*f*smoothstep(.1,1.,-cos(q.y*6.2832));
  } else if(pid==6){ // cam giydirme: u,v hücre birimi; renk = doğrama rengi, vMat.z = ışıma, vMat.w = yanma oranı
    vec2 c=floor(q), g=fract(q); float h=bH(c+.37), h2=bH(c+7.7), h3=bH(c+19.1);
    float fr=max(bL(q.x,.045,fw.x),bL(q.y,.035,fw.y)); float near_=1.-smoothstep(.5,1.6,mf);
    float blind=step(.62,h3)*(.18+.5*h2)*step(vMat.w,.94); float bl=smoothstep(1.-blind-.01,1.-blind+.01,g.y)*near_;
    vec3 cam=mix(vec3(.21,.33,.38),vec3(.31,.44,.48),h2);
    vec3 cd=mix(cam, vec3(.50,.49,.45), bl*.75); cd *= 1.-.45*smoothstep(.80,.97,g.y)*near_;
    float nn=smoothstep(.12,.75,uNight); cd=mix(cd, cd*.35, nn);
    float lit=mix(step(h,vMat.w), vMat.w, smoothstep(.8,2.,mf)); float ac=smoothstep(.10+.5*h2,.22+.5*h2,uNight);
    vec3 sic=mix(vec3(1.,.67,.36), vec3(1.,.86,.66), step(.55,h3)); sic=mix(sic, vec3(.80,.92,1.), step(.90,h2));
    bEmi = sic*lit*ac*vMat.z*(.42+.75*g.y)*(.65+.6*h2)*(1.-.45*bl)*(1.-fr);
    diffuseColor.rgb = mix(cd, ham, fr); bMetal = mix(mix(.66,.2,bl*.75), 0., fr); roughnessFactor = mix(mix(.07,.3,bl), .5, fr);
    bBump = (vec2(h,h2)-.5)*.035*(1.-fr)*near_; bKitEmi=0.;
  } else if(pid==7){ // güneş paneli
    float k=max(bL(q.x,.03,fw.x),bL(q.y,.02,fw.y)); float s=max(bL(q.x*4.,.03,fw.x*4.),bL(q.y*6.,.03,fw.y*6.))*.35;
    diffuseColor.rgb=mix(vec3(.018,.035,.085)*(.8+.5*bH(floor(q))), vec3(.52,.55,.57), clamp(k+s*.3,0.,1.)); bMetal=.55*(1.-k); roughnessFactor=mix(.14,.45,k);
  } else if(pid==8){ // çim, yaprak, yeşil çatı
    float yk=1.-smoothstep(.05,.30,length(fwidth(vKPos))); float duz=step(.95,abs(vNo.y)); // duz: çimen yüzü
    float n1=kNoise(vKPos*.55), n2=kNoise(vKPos*2.7+7.), n3=kNoise(vKPos*vec3(7.5)), n4=kNoise(vKPos*vec3(7.5)+vec3(.35,.2,.3));
    if(duz>.5) diffuseColor.rgb *= .80+.16*n1+.12*n2+mix(.07,.14*n3,yk); else diffuseColor.rgb *= .58+.22*n1+.24*n2+mix(.20,.62*n3*n3+.03,yk);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(1.14,1.04,.76), n1*.4); bBump=(vec2(n4,n2)-vec2(n3,.5))*mix(2.2,.5,duz)*yk;
  } else if(pid==16){ // çiçek öbeği: yeşil yaprak arasında renkli noktalar
    float yk=1.-smoothstep(.05,.30,length(fwidth(vKPos))); float n3=kNoise(vKPos*vec3(9.)); float c=mix(.62, smoothstep(.40,.52,n3), yk);
    diffuseColor.rgb = mix(vec3(.07,.16,.04), ham, c)*(.72+.5*kNoise(vKPos*3.)); bBump=vec2(n3-.5)*1.2*yk;
  } else if(pid==9){ // sarı-siyah ikaz şeridi
    float t=q.x+q.y, ft=fwidth(t); float s=smoothstep(.5-ft,.5+ft,fract(t))*(1.-smoothstep(1.-ft,1.,fract(t))); diffuseColor.rgb=mix(ham, vec3(.012,.016,.02), mix(s,.5,smoothstep(.4,1.,ft)));
  } else if(pid==10){ // ızgara döşeme
    float k=max(bL(q.x,.16,fw.x),bL(q.y,.10,fw.y)); diffuseColor.rgb *= mix(.30,1.,k);
  } else if(pid==11){ // ahşap kaplama
    float k=bL(q.y,.05,fw.y); diffuseColor.rgb *= (1.-.5*k)*(.84+.3*bH(vec2(floor(q.y),floor(q.x*.35+bH(vec2(floor(q.y),1.))*4.))));
  } else if(pid==12){ // su
    vec2 p1=vKPos.xz*1.7+uTime*vec2(.35,.22), p2=vKPos.zx*2.9-uTime*vec2(.28,.4); bBump=vec2(bN(p1)-bN(p1+.35), bN(p2)-bN(p2+.35))*.55; roughnessFactor=.07; bMetal=.25;
  } else if(pid==13){ // iki renkli bant: v tek/çift; ikinci renk beyaz
    float s=step(.5,fract(q.y*.5)); diffuseColor.rgb=mix(diffuseColor.rgb, vec3(.90,.89,.86)*(diffuseColor.rgb/max(ham,vec3(.002))), s);
  } else if(pid==14){ // açık kapıdan görünen iç mekân: u metre, v 0..1. Raflar, tezgâhlar, tavan lambaları
    float kol=floor(q.x*.9), bh=bH(vec2(kol,2.)), dolu=step(q.y, .16+.34*bh)*step(.10,fract(q.x*.9))*step(.18,bH(vec2(kol,5.))); float raf=step(.86,fract(q.y*11.))*dolu;
    float lam=exp(-pow((q.y-.93)*16.,2.))*(.35+.65*smoothstep(.25,.0,abs(fract(q.x*.34)-.5))); float zem=1.-smoothstep(.0,.10,q.y);
    vec3 ic=ham*(.30+.42*smoothstep(0.,1.,q.y)); ic=mix(ic, ham*mix(vec3(.10,.08,.07), vec3(.30,.16,.07), bH(vec2(kol,9.)))*1.6, dolu*(1.-raf)*.85); ic+=ham*lam*1.3+ham*zem*.16;
    bEmi=ic*smoothstep(.12,.75,uNight)*vMat.z; bKitEmi=0.; diffuseColor.rgb=mix(vec3(.030,.034,.036), ic*.16, .55); bMetal=0.; roughnessFactor=.9;
  } else if(pid==15){ // vitrin içi: gündüz kendi rengi, gece içeriden aydınlık
    diffuseColor.rgb=ham*.86;
  }
}`;

let _yapiMat;
/** Yapı malzemesi: kitMaterial'in aynısı + yukarıdaki desenler. Bütün yapılar bunu paylaşır. */
function yapiMat() {
  if (_yapiMat) return _yapiMat;
  const m = kitMaterial({ wear: 0.8 }),
    kit = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    kit(s, r);
    s.vertexShader = s.vertexShader
      .replace('varying vec3 vKPos;', 'varying vec3 vKPos; attribute vec3 aDet; varying vec3 vDet; varying vec3 vTg; varying vec3 vNo;')
      .replace(
        'vKPos = position;',
        `vKPos = position; vDet = aDet; vNo = normal;
        vTg = normalMatrix * (abs(normal.y) > .985 ? vec3(1.,0.,0.) : normalize(vec3(normal.z,0.,-normal.x)));`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('varying vec3 vKPos;', 'varying vec3 vKPos; varying vec3 vDet; varying vec3 vTg; varying vec3 vNo;')
      .replace('#include <map_pars_fragment>', DESEN_GLSL + '\n#include <map_pars_fragment>')
      .replace('float roughnessFactor = mix(vMat.x, vMat.x*.45, uWet);', DESEN_ANA)
      .replace('float metalnessFactor = vMat.y;', 'float metalnessFactor = bMetal;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if (dot(bBump,bBump) > 1e-9) { vec3 bt = vTg - normal*dot(vTg,normal); float bl = length(bt); if (bl > 1e-3) { bt /= bl; normal = normalize(normal + bt*bBump.x + cross(normal,bt)*bBump.y); } }`,
      )
      .replace(
        'totalEmissiveRadiance += vColor.rgb * vMat.z * smoothstep(.12,.75,uNight);',
        'totalEmissiveRadiance += vColor.rgb * vMat.z * bKitEmi * smoothstep(.12,.75,uNight) + bEmi;',
      );
  };
  m.customProgramCacheKey = () => 'kit-yapi';
  return (_yapiMat = m);
}

// Hazır yüzeyler: [renk, {r,m,e,k}, [desen, adımU, adımV]]
const YUZEY = {
  sivaKrem: [PAL.wallCream, { r: 0.88 }],
  sivaBeyaz: [PAL.wallWhite, { r: 0.82 }],
  beyaz: ['#F2F1EC', { r: 0.42 }],
  beyazMetal: ['#EDEEEB', { r: 0.34, m: 0.12 }],
  tas: ['#D8CDB6', { r: 0.9 }, [P.TAS, 1.1, 0.5]],
  tasGri: ['#B9B4A6', { r: 0.92 }, [P.TAS, 1.3, 0.6]],
  beton: [PAL.concrete, { r: 0.88 }, [P.PANO, 3, 2.4]],
  betonKoyu: [PAL.concreteDark, { r: 0.9 }, [P.PANO, 4, 2.4]],
  betonDuz: [PAL.concrete, { r: 0.88 }],
  bordur: ['#D9D6CC', { r: 0.85 }],
  parke: ['#CBC2AF', { r: 0.9 }, [P.TAS, 0.9, 0.6]],
  parkeAcik: ['#DAD4C6', { r: 0.88 }, [P.PANO, 1.2, 1.2]],
  asfalt: [PAL.asphalt, { r: 0.95 }],
  asfaltKoyu: [PAL.asphaltDark, { r: 0.95 }],
  sahaBeton: ['#C4C0B4', { r: 0.92 }, [P.PANO, 6, 5]],
  kiremit: [PAL.roof, { r: 0.78 }, [P.KIREMIT, 0.42, 0.62]],
  sac: ['#C9D0D2', { r: 0.46, m: 0.35 }, [P.OLUK, 0.55]],
  sacBeyaz: ['#E9EAE6', { r: 0.45, m: 0.15 }, [P.OLUK, 0.55]],
  sacKoyu: ['#56626A', { r: 0.5, m: 0.3 }, [P.OLUK, 0.55]],
  pano: ['#E9E8E2', { r: 0.4, m: 0.1 }, [P.PANO, 3, 1.25]],
  panoKoyu: ['#38454C', { r: 0.42, m: 0.25 }, [P.PANO, 3, 1.25]],
  kepenk: ['#B9C1C4', { r: 0.45, m: 0.35 }, [P.KEPENK, 0.3]],
  panjur: ['#7C878C', { r: 0.55, m: 0.3 }, [P.KEPENK, 0.28]],
  celik: [PAL.steel, { r: 0.42, m: 0.65 }],
  celikKoyu: [PAL.steelDark, { r: 0.5, m: 0.5 }],
  galvaniz: ['#AEB6B9', { r: 0.4, m: 0.7 }],
  sari: [PAL.paintYellow, { r: 0.5 }],
  beyazBoya: [PAL.paintWhite, { r: 0.8 }],
  marka: [PAL.brand, { r: 0.42 }],
  kirmizi: [PAL.safety, { r: 0.45 }],
  siyah: ['#1C2226', { r: 0.7 }],
  gunes: ['#16243F', { r: 0.15, m: 0.5 }, [P.GUNES, 1.05, 1.75]],
  cim: [PAL.grass, { r: 1 }, [P.YESIL]],
  cati: ['#7E8C57', { r: 1 }, [P.YESIL]],
  toprak: ['#7B6A50', { r: 1 }],
  ikaz: [PAL.paintYellow, { r: 0.6 }, [P.IKAZ, 0.9]],
  izgara: ['#8F999D', { r: 0.55, m: 0.5 }, [P.IZGARA, 0.35, 0.6]],
  ahsap: ['#B98B57', { r: 0.8 }, [P.AHSAP, 1, 0.22]],
  su: ['#1F6E78', { r: 0.07 }, [P.SU]],
  membran: ['#BDBDB5', { r: 0.93 }, [P.PANO, 5, 1.6]],
  cakil: ['#A8A294', { r: 1 }, [P.YESIL]],
  pirinc: ['#C99A3C', { r: 0.35, m: 0.85 }],
  bronz: ['#8A6A3A', { r: 0.45, m: 0.8 }],
  dokme: ['#2B3439', { r: 0.55, m: 0.55 }],
};

// ───────────────────────────────────────────────────────────── geometri kurucu
const _nv = new THREE.Vector3();
/** Kit kurucusuna desen kanalı (aDet) ve yapı parçaları ekler. */
export class Yapi extends Builder {
  constructor() {
    super();
    this.d = [];
    this.pt = [0, 1, 1];
  }
  paint(hex, o) {
    super.paint(hex, o);
    this.pt = [0, 1, 1];
    return this;
  }
  pat(id, su = 1, sv = su) {
    this.pt = [id, 1 / su, 1 / sv];
    return this;
  }
  /** Hazır yüzey seç; renk değiştirilebilir */
  sk(ad, hex) {
    const s = YUZEY[ad];
    this.paint(hex ?? s[0], s[1]);
    if (s[2]) this.pat(...s[2]);
    return this;
  }
  _uv(px, py, pz, nx, ny, nz) {
    // yüze göre metre cinsinden (u,v)
    if (Math.abs(ny) > 0.985) {
      this.d.push(this.pt[0], px * this.pt[1], -pz * this.pt[2]);
      return;
    }
    const l = Math.hypot(nx, nz),
      tx = nz / l,
      tz = -nx / l; // T = Y × n ; V = n × T
    const vx = ny * tz,
      vy = nz * tx - nx * tz,
      vz = -ny * tx;
    this.d.push(this.pt[0], (px * tx + pz * tz) * this.pt[1], (px * vx + py * vy + pz * vz) * this.pt[2]);
  }
  tri(a, b, c, na, nb, nc, uv) {
    const e = this.top().elements,
      flip = this.top().determinant() < 0;
    const T = (q) => [
      e[0] * q[0] + e[4] * q[1] + e[8] * q[2] + e[12],
      e[1] * q[0] + e[5] * q[1] + e[9] * q[2] + e[13],
      e[2] * q[0] + e[6] * q[1] + e[10] * q[2] + e[14],
    ];
    const Q = [T(a), T(b), T(c)],
      ux = Q[1][0] - Q[0][0],
      uy = Q[1][1] - Q[0][1],
      uz = Q[1][2] - Q[0][2],
      wx = Q[2][0] - Q[0][0],
      wy = Q[2][1] - Q[0][1],
      wz = Q[2][2] - Q[0][2];
    let fx = uy * wz - uz * wy,
      fy = uz * wx - ux * wz,
      fz = ux * wy - uy * wx;
    const fl = Math.hypot(fx, fy, fz);
    if (fl < 1e-9) return this;
    const s = (flip ? -1 : 1) / fl;
    fx *= s;
    fy *= s;
    fz *= s;
    let N = null;
    if (na) {
      const nm = new THREE.Matrix3().getNormalMatrix(this.top());
      N = [na, nb, nc].map((n) => {
        _nv.set(n[0], n[1], n[2]).applyMatrix3(nm).normalize();
        return [_nv.x, _nv.y, _nv.z];
      });
    }
    for (const i of flip ? [0, 2, 1] : [0, 1, 2]) {
      const p = Q[i],
        n = N ? N[i] : [fx, fy, fz];
      this.p.push(p[0], p[1], p[2]);
      this.n.push(n[0], n[1], n[2]);
      this.c.push(this.col[0], this.col[1], this.col[2]);
      this.a.push(this.mat[0], this.mat[1], this.mat[2], this.mat[3]);
      if (uv) this.d.push(this.pt[0], uv[i][0], uv[i][1]);
      else this._uv(p[0], p[1], p[2], fx, fy, fz);
    }
    return this;
  }
  geo(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
    const G = g.index ? g.toNonIndexed() : g,
      ps = G.attributes.position,
      ns = G.attributes.normal,
      v = (at, i) => [at.getX(i), at.getY(i), at.getZ(i)];
    this.push(x, y, z, rx, ry, rz, s);
    for (let i = 0; i < ps.count; i += 3) this.tri(v(ps, i), v(ps, i + 1), v(ps, i + 2), v(ns, i), v(ns, i + 1), v(ns, i + 2));
    this.pop();
    return this;
  }
  quadUV(a, b, c, d, ua, ub, uc, ud, na, nb, nc, nd) {
    return this.tri(a, b, c, na, nb, nc, [ua, ub, uc]).tri(a, c, d, na, nc, nd, [ua, uc, ud]);
  }
  /** Hazır parçayı dönüştürüp ekle (ağaç, araba, lamba gibi yinelenenler) */
  koy(o, x = 0, y = 0, z = 0, ry = 0, s = 1) {
    const t = new THREE.Matrix4().makeRotationY(ry);
    if (s !== 1) t.scale(new THREE.Vector3(s, s, s));
    t.setPosition(x, y, z);
    const M = this.top().clone().multiply(t),
      e = M.elements;
    for (let i = 0; i < o.p.length; i += 3) {
      const a = o.p[i],
        b = o.p[i + 1],
        c = o.p[i + 2];
      this.p.push(e[0] * a + e[4] * b + e[8] * c + e[12], e[1] * a + e[5] * b + e[9] * c + e[13], e[2] * a + e[6] * b + e[10] * c + e[14]);
      const p = o.n[i],
        q = o.n[i + 1],
        r = o.n[i + 2],
        nx = e[0] * p + e[4] * q + e[8] * r,
        ny = e[1] * p + e[5] * q + e[9] * r,
        nz = e[2] * p + e[6] * q + e[10] * r,
        l = Math.hypot(nx, ny, nz) || 1;
      this.n.push(nx / l, ny / l, nz / l);
    }
    for (const k of ['c', 'a', 'd']) {
      const S = o[k],
        D = this[k];
      for (let i = 0; i < S.length; i++) D.push(S[i]);
    }
    return this;
  }
  add(o) {
    return this.koy(o);
  }
  build() {
    const g = super.build();
    g.setAttribute('aDet', new THREE.Float32BufferAttribute(this.d, 3));
    return g;
  }

  /** Yatay boya/zemin dörtgeni */
  yer(w, d, x, y, z, ry = 0) {
    this.push(x, y, z, 0, ry, 0);
    this.quad([-w / 2, 0, d / 2], [w / 2, 0, d / 2], [w / 2, 0, -d / 2], [-w / 2, 0, -d / 2]);
    this.pop();
    return this;
  }
  /** Dikey yüz: merkez (x,y,z), +z'ye bakar, ry ile döner. n verilirse uv hücre birimindedir (cam, pano) */
  yuz(w, h, x, y, z, ry = 0, nx = 0, ny = 1, rx = 0) {
    this.push(x, y, z, 0, ry, 0);
    if (rx) this.push(0, 0, 0, rx, 0, 0);
    const X = w / 2,
      Y = h / 2,
      A = [-X, -Y, 0],
      B = [X, -Y, 0],
      C = [X, Y, 0],
      D = [-X, Y, 0];
    if (nx) {
      const o = Math.round(Math.abs(x * 7.3 + z * 3.1 + y * 5.7 + ry * 11)) + 3;
      this.quadUV(A, B, C, D, [o, o], [o + nx, o], [o + nx, o + ny], [o, o + ny]);
    } else this.quad(A, B, C, D);
    if (rx) this.pop();
    this.pop();
    return this;
  }
  /** Arkası açık kutu: cepheye yapışan söve, denizlik, pano. z = duvar yüzü */
  cikma(w, h, d, x, y, z, ry = 0) {
    this.push(x, y, z, 0, ry, 0);
    const X = w / 2,
      Y = h / 2;
    this.quad([-X, -Y, d], [X, -Y, d], [X, Y, d], [-X, Y, d]);
    this.quad([-X, Y, d], [X, Y, d], [X, Y, 0], [-X, Y, 0]);
    this.quad([X, -Y, d], [X, -Y, 0], [X, Y, 0], [X, Y, d]);
    this.quad([-X, -Y, 0], [-X, -Y, d], [-X, Y, d], [-X, Y, 0]);
    this.quad([-X, -Y, 0], [X, -Y, 0], [X, -Y, d], [-X, -Y, d]);
    this.pop();
    return this;
  }
  /** Uçları açık ince çubuk (8 üçgen): korkuluk, kablo, çerçeve */
  cubuk(a, b, t = 0.1, t2 = t) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      dz = b[2] - a[2],
      L = Math.hypot(dx, dy, dz);
    if (L < 1e-4) return this;
    const D = [dx / L, dy / L, dz / L];
    let S = Math.abs(D[1]) > 0.99 ? [1, 0, 0] : [D[2], 0, -D[0]];
    const sl = Math.hypot(...S);
    S = S.map((v) => v / sl);
    const W = [D[1] * S[2] - D[2] * S[1], D[2] * S[0] - D[0] * S[2], D[0] * S[1] - D[1] * S[0]],
      k = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ];
    const at = (o, i) => [
      o[0] + (S[0] * k[i][0] * t) / 2 + (W[0] * k[i][1] * t2) / 2,
      o[1] + (S[1] * k[i][0] * t) / 2 + (W[1] * k[i][1] * t2) / 2,
      o[2] + (S[2] * k[i][0] * t) / 2 + (W[2] * k[i][1] * t2) / 2,
    ];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad(at(a, j), at(a, i), at(b, i), at(b, j));
    }
    return this;
  }
  /** Hafif korkuluk */
  korkuluk(pts, h = 1.1, step = 2.4, t = 0.09) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i],
        b = pts[i + 1],
        n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / step));
      this.cubuk([a[0], a[1] + h, a[2]], [b[0], b[1] + h, b[2]], t);
      this.cubuk([a[0], a[1] + h * 0.52, a[2]], [b[0], b[1] + h * 0.52, b[2]], t * 0.7);
      for (let k = i ? 1 : 0; k <= n; k++) {
        const f = k / n,
          x = lerp(a[0], b[0], f),
          y = lerp(a[1], b[1], f),
          z = lerp(a[2], b[2], f);
        this.cubuk([x, y, z], [x, y + h, z], t);
      }
    }
    return this;
  }
  /** Çokgen gövde: poly [[x,z]...], y0→y1; bev üst kenarı yuvarlatır; yaylar yumuşak gölgelenir */
  prizma(poly, y0, y1, { bev = 0, ust = true, alt = false, yan = true, ustYuzey = null, hucre = 0, kat = 1 } = {}) {
    let A = 0;
    const n0 = poly.length;
    for (let i = 0; i < n0; i++) {
      const p = poly[i],
        q = poly[(i + 1) % n0];
      A += p[0] * q[1] - q[0] * p[1];
    }
    const Q = A > 0 ? poly.slice().reverse() : poly,
      n = Q.length,
      N = [];
    for (let i = 0; i < n; i++) {
      const p = Q[i],
        q = Q[(i + 1) % n],
        dx = q[0] - p[0],
        dz = q[1] - p[1],
        l = Math.hypot(dx, dz) || 1;
      N.push([-dz / l, dx / l]);
    }
    const V = Q.map((p, i) => {
      const a = N[(i + n - 1) % n],
        b = N[i],
        dt = a[0] * b[0] + a[1] * b[1],
        sm = dt > 0.62,
        k = 1 / (1 + Math.max(dt, -0.5));
      const mx = (a[0] + b[0]) * k,
        mz = (a[1] + b[1]) * k,
        ml = Math.hypot(mx, mz) || 1;
      return { p, sm, m: [mx, mz], u: [mx / ml, mz / ml] };
    });
    let len = 0;
    const S = [0];
    for (let i = 0; i < n; i++) {
      const p = Q[i],
        q = Q[(i + 1) % n];
      len += Math.hypot(q[0] - p[0], q[1] - p[1]);
      S.push(len);
    }
    const yb = y1 - bev;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n,
        a = V[i],
        b = V[j],
        na = a.sm ? [a.u[0], 0, a.u[1]] : [N[i][0], 0, N[i][1]],
        nb = b.sm ? [b.u[0], 0, b.u[1]] : [N[i][0], 0, N[i][1]];
      const a0 = [a.p[0], y0, a.p[1]],
        b0 = [b.p[0], y0, b.p[1]],
        a1 = [a.p[0], yb, a.p[1]],
        b1 = [b.p[0], yb, b.p[1]];
      if (yan) {
        if (hucre) {
          const ua = (S[i] / len) * hucre + 5,
            ub = (S[i + 1] / len) * hucre + 5,
            o = Math.round(y0 * 3);
          this.quadUV(a0, b0, b1, a1, [ua, o], [ub, o], [ub, o + kat], [ua, o + kat], na, nb, nb, na);
        } else {
          this.tri(a0, b0, b1, na, nb, nb);
          this.tri(a0, b1, a1, na, nb, na);
        }
      }
      if (bev) {
        const a2 = [a.p[0] - a.m[0] * bev, y1, a.p[1] - a.m[1] * bev],
          b2 = [b.p[0] - b.m[0] * bev, y1, b.p[1] - b.m[1] * bev],
          up = [0, 1, 0];
        this.tri(a1, b1, b2, na, nb, up);
        this.tri(a1, b2, a2, na, up, up);
      }
    }
    if (ust || alt) {
      const C = V.map((v) => new THREE.Vector2(v.p[0] - v.m[0] * bev, v.p[1] - v.m[1] * bev)),
        F = THREE.ShapeUtils.triangulateShape(C, []);
      const yaz = (y, up, B) => {
        for (const f of F) {
          let [i, j, k] = f;
          const cr = (B[j].y - B[i].y) * (B[k].x - B[i].x) - (B[j].x - B[i].x) * (B[k].y - B[i].y);
          if (cr > 0 !== up) [j, k] = [k, j];
          this.tri([B[i].x, y, B[i].y], [B[j].x, y, B[j].y], [B[k].x, y, B[k].y]);
        }
      };
      if (alt)
        yaz(
          y0,
          false,
          Q.map((p) => new THREE.Vector2(p[0], p[1])),
        );
      if (ust) {
        if (ustYuzey) this.sk(...[].concat(ustYuzey));
        yaz(y1, true, C);
      }
    }
    return this;
  }
  /** Kesiti (z,y) olan profili x boyunca uzat: çatı, hangar, saçak */
  uzat(prof, x0, x1, o = {}) {
    this.stack.push(
      this.top()
        .clone()
        .multiply(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0))),
    );
    this.prizma(prof, x0, x1, { alt: true, ...o });
    this.stack.pop();
    return this;
  }
  /** Nokta ızgarasından yüzey G[i][j]; i ilerleme, j çevre. Yumuşak normal; yuzey(j,i) ile şerit şerit renk */
  izgara(G, { kapali = false, ters = false, yuzey = null, u = null, v = null } = {}) {
    const R = G.length,
      C = G[0].length,
      nr = (i, j) => {
        const J = (k) => (kapali ? (k + C) % C : clamp(k, 0, C - 1)),
          a = G[i][J(j + 1)],
          b = G[i][J(j - 1)],
          c = G[Math.min(R - 1, i + 1)][J(j)],
          d = G[Math.max(0, i - 1)][J(j)];
        const ux = a[0] - b[0],
          uy = a[1] - b[1],
          uz = a[2] - b[2],
          vx = c[0] - d[0],
          vy = c[1] - d[1],
          vz = c[2] - d[2],
          s = ters ? -1 : 1;
        const n = [s * (uy * vz - uz * vy), s * (uz * vx - ux * vz), s * (ux * vy - uy * vx)],
          l = Math.hypot(...n);
        return l > 1e-9 ? n.map((q) => q / l) : [0, 1, 0];
      };
    const NN = G.map((r, i) => r.map((_, j) => nr(i, j)));
    for (let j = 0; j < C - (kapali ? 0 : 1); j++)
      for (let i = 0; i < R - 1; i++) {
        if (yuzey) yuzey(j, i);
        const k = (j + 1) % C,
          A = G[i][j],
          B = G[i][k],
          D = G[i + 1][j],
          E = G[i + 1][k],
          a = NN[i][j],
          b = NN[i][k],
          d = NN[i + 1][j],
          e = NN[i + 1][k];
        if (u || v) {
          const uu = (q) => (u ? u(q) : q),
            vv = (q) => (v ? v(q) : q);
          const ua = [uu(j), vv(i)],
            ub = [uu(j + 1), vv(i)],
            ud = [uu(j), vv(i + 1)],
            ue = [uu(j + 1), vv(i + 1)];
          ters ? this.quadUV(A, D, E, B, ua, ud, ue, ub, a, d, e, b) : this.quadUV(A, B, E, D, ua, ub, ue, ud, a, b, e, d);
        } else ters ? (this.tri(A, D, E, a, d, e), this.tri(A, E, B, a, e, b)) : (this.tri(A, B, E, a, b, e), this.tri(A, E, D, a, e, d));
      }
    return this;
  }
  /** Döndürme gövdesi: prof [[r,y]...] aşağıdan yukarı; keskin köşelerde kırılır, ötesinde yumuşak. cu: çevredeki hücre sayısı, sv: v adımı */
  torna(prof, x = 0, y = 0, z = 0, seg = 16, { cu = 0, sv = 1, kapak = true } = {}) {
    this.push(x, y, z);
    const parca = [[prof[0]]];
    for (let i = 1; i < prof.length; i++) {
      const p = parca[parca.length - 1];
      p.push(prof[i]);
      if (i < prof.length - 1) {
        const a = Math.atan2(prof[i][1] - prof[i - 1][1], prof[i][0] - prof[i - 1][0]),
          b = Math.atan2(prof[i + 1][1] - prof[i][1], prof[i + 1][0] - prof[i][0]);
        let d = Math.abs(a - b);
        if (d > Math.PI) d = TAU - d;
        if (d > 0.62) parca.push([prof[i]]);
      }
    }
    for (const p of parca) {
      const nr = p.map((_, i) => {
        const a = p[Math.max(0, i - 1)],
          b = p[Math.min(p.length - 1, i + 1)],
          dr = b[0] - a[0],
          dy = b[1] - a[1],
          l = Math.hypot(dr, dy) || 1;
        return [dy / l, -dr / l];
      });
      for (let j = 0; j < seg; j++) {
        const A = (j / seg) * TAU,
          B = ((j + 1) / seg) * TAU,
          ca = Math.cos(A),
          sa = Math.sin(A),
          cb = Math.cos(B),
          sb = Math.sin(B);
        for (let i = 0; i < p.length - 1; i++) {
          const [r0, y0] = p[i],
            [r1, y1] = p[i + 1],
            n0 = nr[i],
            n1 = nr[i + 1];
          const a = [cb * r0, y0, sb * r0],
            b = [ca * r0, y0, sa * r0],
            c = [ca * r1, y1, sa * r1],
            d = [cb * r1, y1, sb * r1],
            na = [cb * n0[0], n0[1], sb * n0[0]],
            nb = [ca * n0[0], n0[1], sa * n0[0]],
            nc = [ca * n1[0], n1[1], sa * n1[0]],
            nd = [cb * n1[0], n1[1], sb * n1[0]];
          const cc = cu || seg,
            u0 = ((seg - j - 1) / seg) * cc,
            u1 = ((seg - j) / seg) * cc;
          this.quadUV(a, b, c, d, [u0, y0 / sv], [u1, y0 / sv], [u1, y1 / sv], [u0, y1 / sv], na, nb, nc, nd);
        }
      }
    }
    const son = prof[prof.length - 1];
    if (kapak && son[0] > 0)
      for (let j = 0; j < seg; j++) {
        const A = (j / seg) * TAU,
          B = ((j + 1) / seg) * TAU;
        this.tri([0, son[1], 0], [Math.cos(B) * son[0], son[1], Math.sin(B) * son[0]], [Math.cos(A) * son[0], son[1], Math.sin(A) * son[0]]);
      }
    this.pop();
    return this;
  }
}

/** Köşeleri yuvarlatılmış dikdörtgen: [[x,z]...] */
function yd(w, d, r = 1, n = 4, cx = 0, cz = 0) {
  r = Math.min(r, w / 2 - 0.01, d / 2 - 0.01);
  const o = [],
    X = w / 2 - r,
    Z = d / 2 - r;
  if (r <= 0.01)
    return [
      [cx - w / 2, cz - d / 2],
      [cx + w / 2, cz - d / 2],
      [cx + w / 2, cz + d / 2],
      [cx - w / 2, cz + d / 2],
    ];
  [
    [X, Z, 0],
    [-X, Z, 1],
    [-X, -Z, 2],
    [X, -Z, 3],
  ].forEach(([x, z, k]) => {
    for (let i = 0; i <= n; i++) {
      const a = ((k + i / n) * Math.PI) / 2;
      o.push([cx + x + Math.cos(a) * r, cz + z + Math.sin(a) * r]);
    }
  });
  return o;
}
const daire = (r, n = 20, cx = 0, cz = 0, rz = r) =>
  Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * TAU) * r, cz + Math.sin((i / n) * TAU) * rz]);
/** Çokgen çevresinde eşit aralıklı noktalar: {x,z,nx,nz,s} */
function cevre(poly, n) {
  let A = 0;
  const m = poly.length;
  for (let i = 0; i < m; i++) {
    const p = poly[i],
      q = poly[(i + 1) % m];
    A += p[0] * q[1] - q[0] * p[1];
  }
  const Q = A > 0 ? poly.slice().reverse() : poly,
    S = [0];
  for (let i = 0; i < m; i++) S.push(S[i] + Math.hypot(Q[(i + 1) % m][0] - Q[i][0], Q[(i + 1) % m][1] - Q[i][1]));
  const L = S[m],
    out = [];
  let i = 0;
  for (let k = 0; k < n; k++) {
    const s = (L * k) / n;
    while (S[i + 1] <= s) i++;
    const f = (s - S[i]) / (S[i + 1] - S[i]),
      p = Q[i],
      q = Q[(i + 1) % m],
      dx = q[0] - p[0],
      dz = q[1] - p[1],
      l = Math.hypot(dx, dz);
    out.push({ x: p[0] + dx * f, z: p[1] + dz * f, nx: -dz / l, nz: dx / l, s: s / L });
  }
  return out;
}

// ───────────────────────────────────────────────────────────── ışık katmanı (additive)
const ISIK_V = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
attribute vec2 aOff; attribute vec3 aAx; attribute vec4 aG; attribute vec3 aCol; varying vec4 vG; varying vec3 vC;
void main(){ vG=aG; vC=aCol; vec4 mvPosition = modelViewMatrix*vec4(position,1.); float sc=length(modelViewMatrix[0].xyz);
  if(aG.z>.5 && aG.z<2.5){ mvPosition.xyz += normalize(-mvPosition.xyz)*abs(aOff.x)*sc*.5; mvPosition.xy += aOff*sc; }
  else if(aG.z>2.5 && aG.z<3.5){ vec3 ax=normalize((modelViewMatrix*vec4(aAx,0.)).xyz); mvPosition.xyz += normalize(cross(ax,mvPosition.xyz))*aOff.x*sc; }
  gl_Position = projectionMatrix*mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}`;
const ISIK_F = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
uniform float uNight; uniform float uTime; uniform float uLane[8]; varying vec4 vG; varying vec3 vC;
void main(){
  #include <logdepthbuf_fragment>
  float n=smoothstep(.12,.75,uNight), a=0.; vec2 p=vG.xy; float m=vG.z;
  if(m<.5){ float d=dot(p,p); a=pow(max(0.,1.-d),2.2)*n; }                                   // zemin havuzu
  else if(m<1.5){ float r=length(p); a=(exp(-r*r*26.)*1.3+pow(max(0.,1.-r),3.)*.30)*mix(vG.w,1.,n); } // hale
  else if(m<2.5){ float r=length(p); float k=smoothstep(.55,.62,fract(uTime*.5+vG.w))*(1.-smoothstep(.86,.95,fract(uTime*.5+vG.w))); a=(exp(-r*r*26.)*1.6+pow(max(0.,1.-r),3.)*.35)*(.15+.85*k)*mix(.25,1.,n); } // yanıp sönen ikaz
  else if(m<3.5){ float q=p.x/max(vG.w,1e-3), x=1.-q*q; a=pow(max(0.,x),1.6)*pow(1.-p.y,1.35)*(1.+2.*exp(-p.y*14.))*n; }        // fener huzmesi
  else if(m<4.5){ int i=int(vG.w+.5); float on=uLane[i/2]; a=mix(.08,1.25,(i%2==0)?on:1.-on); }           // şerit ışığı (çift: yeşil, tek: kırmızı)
  else { a=pow(max(0.,1.-p.x*p.x),1.2)*pow(max(0.,1.-p.y),1.7)*smoothstep(0.,.16,p.y)*n; }                                      // duvar yıkama
  gl_FragColor=vec4(vC*a,1.);
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      gl_FragColor.rgb *= exp(-fogDensity*fogDensity*vFogDepth*vFogDepth);
    #else
      gl_FragColor.rgb *= 1.-smoothstep(fogNear,fogFar,vFogDepth);
    #endif
  #endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
let _isikMat;
function isikMat(yeni = false) {
  if (_isikMat && !yeni) return _isikMat;
  const m = new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uLane: { value: new Float32Array(8) } },
    vertexShader: ISIK_V,
    fragmentShader: ISIK_F,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  m.uniforms.uNight = U.uNight;
  m.uniforms.uTime = U.uTime;
  if (!yeni) _isikMat = m;
  return m;
}
const _rk = new THREE.Color();
class Isik {
  constructor() {
    this.p = [];
    this.o = [];
    this.x = [];
    this.g = [];
    this.c = [];
  }
  _q(P4, off, G4, hex, I, ax = [1, 0, 0]) {
    _rk.set(hex);
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.p.push(...P4[i]);
      this.o.push(...off[i]);
      this.g.push(...G4[i]);
      this.x.push(...ax);
      this.c.push(_rk.r * I, _rk.g * I, _rk.b * I);
    }
    return this;
  }
  /** Yerde ışık havuzu */
  havuz(x, y, z, r, hex = PAL.lamp, I = 0.42, rz = r) {
    const o = [0, 0],
      g = (a, b) => [a, b, 0, 0];
    return this._q(
      [
        [x - r, y, z + rz],
        [x + r, y, z + rz],
        [x + r, y, z - rz],
        [x - r, y, z - rz],
      ],
      [o, o, o, o],
      [g(-1, 1), g(1, 1), g(1, -1), g(-1, -1)],
      hex,
      I,
    );
  }
  /** Lamba halesi: kameraya döner */
  hale(x, y, z, s, hex = PAL.lamp, I = 1, gun = 0, tur = 1) {
    const p = [x, y, z],
      g = (a, b) => [a, b, tur, gun],
      h = s / 2;
    return this._q(
      [p, p, p, p],
      [
        [-h, -h],
        [h, -h],
        [h, h],
        [-h, h],
      ],
      [g(-1, -1), g(1, -1), g(1, 1), g(-1, 1)],
      hex,
      I,
    );
  }
  /** Yanıp sönen uçak ikaz lambası */
  ikaz(x, y, z, s = 3, faz = 0, hex = '#FF2A1C') {
    return this.hale(x, y, z, s, hex, 1.5, faz, 2);
  }
  /** Duvarı aşağıdan ya da yukarıdan yıkayan ışık; (x,y,z) kaynağın olduğu kenar */
  yikama(w, h, x, y, z, ry, hex = PAL.lamp, I = 0.5, asagi = false) {
    const c = Math.cos(ry),
      s = Math.sin(ry),
      k = asagi ? -1 : 1,
      P = (a, b) => [x + c * a, y + k * b, z - s * a],
      o = [0, 0],
      g = (a, b) => [a, b, 5, 0];
    return this._q([P(-w / 2, 0), P(w / 2, 0), P(w / 2, h), P(-w / 2, h)], [o, o, o, o], [g(-1, 0), g(1, 0), g(1, 1), g(-1, 1)], hex, I);
  }
  /** Fener huzmesi: a noktasından yön boyunca L uzunluk, uçta r genişlik */
  huzme(a, yon, L, r0, r1, hex, I) {
    const b = [a[0] + yon[0] * L, a[1] + yon[1] * L, a[2] + yon[2] * L],
      g = (q, w, r) => [q * r, w, 3, r];
    return this._q(
      [a, a, b, b],
      [
        [-r0, 0],
        [r0, 0],
        [r1, 0],
        [-r1, 0],
      ],
      [g(-1, 0, r0), g(1, 0, r0), g(1, 1, r1), g(-1, 1, r1)],
      hex,
      I,
      yon,
    );
  }
  /** Yuvarlak gövdeyi saran yıkama ışığı: halkalar aşağıdan yukarı, ışık yukarı doğru söner */
  kabuk(G, hex, I) {
    const o = [0, 0],
      n = G.length - 1;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < G[i].length; j++) {
        const k = (j + 1) % G[i].length,
          g = (v) => [0, v, 5, 0];
        this._q([G[i][j], G[i][k], G[i + 1][k], G[i + 1][j]], [o, o, o, o], [g(i / n), g(i / n), g((i + 1) / n), g((i + 1) / n)], hex, I);
      }
    return this;
  }
  /** Şerit ışığı merceği (gündüz de görünür) */
  mercek(x, y, z, s, sira, kirmizi, ry = 0) {
    const c = (Math.cos(ry) * s) / 2,
      k = (Math.sin(ry) * s) / 2,
      h = s / 2,
      o = [0, 0],
      g = [0, 0, 4, sira * 2 + (kirmizi ? 1 : 0)];
    return this._q(
      [
        [x - c, y - h, z + k],
        [x + c, y - h, z - k],
        [x + c, y + h, z - k],
        [x - c, y + h, z + k],
      ],
      [o, o, o, o],
      [g, g, g, g],
      kirmizi ? '#FF2D1E' : '#35F07A',
      1,
    );
  }
  get bos() {
    return !this.p.length;
  }
  build() {
    const g = new THREE.BufferGeometry(),
      F = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
    F('position', this.p, 3);
    F('aOff', this.o, 2);
    F('aAx', this.x, 3);
    F('aG', this.g, 4);
    F('aCol', this.c, 3);
    g.computeBoundingSphere();
    g.boundingSphere.radius += 12;
    return g;
  }
}

// ───────────────────────────────────────────────────────────── tabela atlası
const AT_W = 2048,
  AT_H = 1024,
  YAZI = '"Archivo","Arial Narrow",Arial,"Liberation Sans",sans-serif';
const atlas = { cv: null, cx: null, tex: null, raf: new Map(), yer: new Map(), dolu: 0 };
/** Atlasta bir bölge: aynı anahtar yeniden çizilmez. h: 32 | 64 | 128 | 256 */
function bolge(key, w, h, draw) {
  const v = atlas.yer.get(key);
  if (v) return v;
  if (!atlas.cv) {
    atlas.cv = document.createElement('canvas');
    atlas.cv.width = AT_W;
    atlas.cv.height = AT_H;
    atlas.cx = atlas.cv.getContext('2d');
    const t = new THREE.CanvasTexture(atlas.cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    atlas.tex = t;
  }
  w = Math.min(AT_W, Math.ceil(w / 8) * 8 + 8);
  let r = (atlas.raf.get(h) || []).find((s) => s.x + w <= AT_W);
  if (!r) {
    r = { x: 0, y: atlas.dolu };
    atlas.dolu += h;
    if (atlas.dolu > AT_H) console.warn('tabela atlası doldu', key);
    atlas.raf.set(h, [...(atlas.raf.get(h) || []), r]);
  }
  const c = atlas.cx;
  c.save();
  c.beginPath();
  c.rect(r.x, r.y, w, h);
  c.clip();
  c.translate(r.x, r.y);
  draw(c, w, h);
  c.restore();
  atlas.tex.needsUpdate = true;
  const o = { u0: (r.x + 3) / AT_W, u1: (r.x + w - 3) / AT_W, v0: 1 - (r.y + h - 3) / AT_H, v1: 1 - (r.y + 3) / AT_H, or: (w - 6) / (h - 6) };
  r.x += w;
  atlas.yer.set(key, o);
  return o;
}
let _tabMat;
function tabelaMat() {
  if (_tabMat) return _tabMat;
  const m = new THREE.MeshStandardMaterial({
    map: atlas.tex,
    transparent: true,
    roughness: 0.55,
    metalness: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = U.uNight;
    s.uniforms.uTime = U.uTime;
    s.uniforms.uWind = uWind;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 aTab; varying float vIs; varying float vGol; uniform float uTime; uniform float uWind;',
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = position; vIs = aTab.x; vGol = 1.;
        if(aTab.y>0.){ float d=aTab.y, w=.25+.75*uWind, f=d*1.9-uTime*(2.6+4.*uWind)+aTab.z; // bayrak: gönderden uzaklaştıkça dalga büyür
          transformed += normal*sin(f)*.20*min(d,2.6)*w; transformed.y -= d*d*.055*(1.-w)*3. ; vGol = 1.+.26*cos(f)*min(d,1.); }`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vIs; varying float vGol; uniform float uNight;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= vGol;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vIs * smoothstep(.12,.75,uNight);');
  };
  return (_tabMat = m);
}
const fnt = (h, k = 800) => `${k} ${Math.round(h)}px ${YAZI}`;
let _olc;
const olcu = (t, f) => {
  _olc ??= document.createElement('canvas').getContext('2d');
  _olc.font = f;
  return _olc.measureText(t).width;
};
class Tabela {
  constructor() {
    this.p = [];
    this.n = [];
    this.u = [];
    this.t = [];
  }
  _dort(P4, N, r, is, D = [0, 0, 0, 0], faz = 0, U4 = null) {
    const uv = U4 || [
      [r.u0, r.v0],
      [r.u1, r.v0],
      [r.u1, r.v1],
      [r.u0, r.v1],
    ];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.p.push(...P4[i]);
      this.n.push(...N);
      this.u.push(...uv[i]);
      this.t.push(is, D[i], faz, 0);
    }
  }
  /** Dikey levha; (x,y,z) merkez, ry yön */
  levha(r, w, h, x, y, z, ry = 0, is = 0.9) {
    const c = Math.cos(ry),
      s = Math.sin(ry),
      P = (a, b) => [x + c * a, y + b, z - s * a];
    this._dort([P(-w / 2, -h / 2), P(w / 2, -h / 2), P(w / 2, h / 2), P(-w / 2, h / 2)], [s, 0, c], r, is);
    return this;
  }
  /** Yazılı tabela. bg yoksa harfler doğrudan duvarda durur. Genişlik yazıdan hesaplanır, w verilirse sığdırılır */
  yazi(text, h, x, y, z, ry = 0, { fg = '#FFFFFF', bg = null, is = 0.9, k = 800, w = 0, px = 64, ara = 0 } = {}) {
    const f = fnt(px * 0.72, k),
      tw = olcu(text, f) + ara * text.length,
      pw = Math.ceil(tw + px * (bg ? 0.55 : 0.12));
    const r = bolge(`y|${text}|${fg}|${bg}|${k}|${px}|${ara}`, pw, px, (c, W, H) => {
      if (bg) {
        c.fillStyle = bg;
        c.fillRect(0, 0, W, H);
      }
      c.fillStyle = fg;
      c.font = f;
      try {
        c.letterSpacing = ara + 'px';
      } catch {
        /* eski tarayıcı */
      }
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, W / 2 + ara / 2, H * 0.55);
    });
    const W = w || h * r.or;
    this.levha(r, W, h, x, y, z, ry, is);
    return W;
  }
  /** Zemine boyanmış yazı; ry=0 iken +z'den bakana düz okunur */
  yerYazi(text, h, x, y, z, ry = 0, fg = PAL.paintWhite, k = 800) {
    const px = 64,
      f = fnt(px * 0.8, k),
      r = bolge(`z|${text}|${fg}|${k}`, Math.ceil(olcu(text, f) + 8), px, (c, W, H) => {
        c.fillStyle = fg;
        c.font = f;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(text, W / 2, H * 0.55);
      });
    return this.yerLevha(r, h * r.or, h, x, y, z, ry);
  }
  yerLevha(r, w, h, x, y, z, ry = 0) {
    const c = Math.cos(ry),
      s = Math.sin(ry),
      P = (a, b) => [x + c * a + s * b, y, z - s * a + c * b];
    this._dort([P(-w / 2, h / 2), P(w / 2, h / 2), P(w / 2, -h / 2), P(-w / 2, -h / 2)], [0, 1, 0], r, 0);
    return this;
  }
  /** Zemin oku (ry=0: +x yönünü gösterir) */
  ok(L, x, y, z, ry = 0, fg = PAL.paintWhite) {
    return this.yerLevha(
      bolge('ok|' + fg, 128, 64, (c, W, H) => {
        c.fillStyle = fg;
        c.beginPath();
        c.moveTo(6, H * 0.42);
        c.lineTo(W * 0.58, H * 0.42);
        c.lineTo(W * 0.58, H * 0.12);
        c.lineTo(W - 6, H * 0.5);
        c.lineTo(W * 0.58, H * 0.88);
        c.lineTo(W * 0.58, H * 0.58);
        c.lineTo(6, H * 0.58);
        c.fill();
      }),
      L,
      L * 0.46,
      x,
      y,
      z,
      ry,
    );
  }
  /** Dalgalanan bayrak: (x,y,z) göndere bağlı üst köşe; ry yönünde uçar */
  bayrak(ad, w, h, x, y, z, ry = 0, faz = 0, n = 6) {
    const r = bolge('b|' + ad, (128 * w) / h, 128, BAYRAK[ad]),
      c = Math.cos(ry),
      s = Math.sin(ry),
      P = (a, b) => [x + c * a, y - b, z - s * a];
    for (let i = 0; i < n; i++) {
      const a = (w * i) / n,
        b = (w * (i + 1)) / n,
        ua = lerp(r.u0, r.u1, i / n),
        ub = lerp(r.u0, r.u1, (i + 1) / n),
        D = [Math.max(a, 0.01), b, b, Math.max(a, 0.01)],
        uv = [
          [ua, r.v0],
          [ub, r.v0],
          [ub, r.v1],
          [ua, r.v1],
        ],
        Q = [P(a, h), P(b, h), P(b, 0), P(a, 0)];
      this._dort(Q, [s, 0, c], r, 0.12, D, faz, uv); // arka yüz: aynı dalga, ters sarım
      for (const k of [0, 2, 1, 0, 3, 2]) {
        this.p.push(...Q[k]);
        this.n.push(s, 0, c);
        this.u.push(...uv[k]);
        this.t.push(0.12, D[k], faz, 0);
      }
    }
    return this;
  }
  get bos() {
    return !this.p.length;
  }
  build() {
    const g = new THREE.BufferGeometry(),
      F = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
    F('position', this.p, 3);
    F('normal', this.n, 3);
    F('uv', this.u, 2);
    F('aTab', this.t, 4);
    g.computeBoundingSphere();
    g.boundingSphere.radius += 1;
    return g;
  }
}

// Bayraklar: ulusal bayrak, liman flaması ve uluslararası işaret sancakları
const cizArma = (c, x, y, r, a, b) => {
  // liman arması: çapa ve iki gelgit dalgası
  c.save();
  c.translate(x, y);
  c.scale(r / 50, r / 50);
  c.strokeStyle = a;
  c.fillStyle = a;
  c.lineCap = 'round';
  c.lineWidth = 8;
  c.beginPath();
  c.arc(0, -33, 8, 0, TAU);
  c.stroke();
  c.beginPath();
  c.moveTo(0, -24);
  c.lineTo(0, 30);
  c.moveTo(-17, -12);
  c.lineTo(17, -12);
  c.stroke();
  c.beginPath();
  c.arc(0, 2, 29, 0.16 * Math.PI, 0.84 * Math.PI);
  c.stroke();
  c.lineWidth = 6;
  c.strokeStyle = b;
  for (const k of [40, 53]) {
    c.beginPath();
    for (let i = -46; i <= 46; i += 2) {
      const yy = k + Math.sin((i / 46) * TAU) * 4.5;
      i === -46 ? c.moveTo(i, yy) : c.lineTo(i, yy);
    }
    c.stroke();
  }
  c.restore();
};
const BAYRAK = {
  tr: (c, W, H) => {
    c.fillStyle = '#E30A17';
    c.fillRect(0, 0, W, H);
    const G = H,
      k = W / (1.5 * G);
    c.scale(k, 1);
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(0.5 * G, H / 2, 0.25 * G, 0, TAU);
    c.fill();
    c.fillStyle = '#E30A17';
    c.beginPath();
    c.arc(0.5625 * G, H / 2, 0.2 * G, 0, TAU);
    c.fill();
    c.fillStyle = '#fff';
    c.beginPath();
    const X = 0.5625 * G - 0.2 * G + G / 3 + 0.125 * G,
      R = 0.125 * G;
    for (let i = 0; i < 10; i++) {
      const a = Math.PI + (i * Math.PI) / 5,
        q = i % 2 ? R * 0.382 : R;
      c.lineTo(X + Math.cos(a) * q, H / 2 + Math.sin(a) * q);
    }
    c.fill();
  },
  liman: (c, W, H) => {
    c.fillStyle = PAL.brand;
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#fff';
    c.fillRect(0, H * 0.82, W, H * 0.08);
    cizArma(c, W * 0.46, H * 0.4, H * 0.32, '#fff', '#fff');
  },
  Q: (c, W, H) => {
    c.fillStyle = '#F4C21A';
    c.fillRect(0, 0, W, H);
  },
  H: (c, W, H) => {
    c.fillStyle = '#fff';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#D8362F';
    c.fillRect(W / 2, 0, W, H);
  },
  G: (c, W, H) => {
    for (let i = 0; i < 6; i++) {
      c.fillStyle = i % 2 ? '#1D4E9E' : '#F4C21A';
      c.fillRect((W * i) / 6, 0, W / 6 + 1, H);
    }
  },
  P: (c, W, H) => {
    c.fillStyle = '#1D4E9E';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#fff';
    c.fillRect(W * 0.27, H * 0.27, W * 0.46, H * 0.46);
  },
  B: (c, W, H) => {
    c.fillStyle = '#D8362F';
    c.fillRect(0, 0, W, H);
  },
  L: (c, W, H) => {
    c.fillStyle = '#F4C21A';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#14212A';
    c.fillRect(W / 2, 0, W, H / 2);
    c.fillRect(0, H / 2, W / 2, H);
  },
};

// ───────────────────────────────────────────────────────────── yinelenen küçük parçalar
const _parca = new Map();
const parca = (key, fn) => {
  let b = _parca.get(key);
  if (!b) {
    b = new Yapi();
    fn(b);
    _parca.set(key, b);
  }
  return b;
};

const _ico = {}; // yaprak kümesi için birim küre kabuğu (d: bölünme)
const icoNokta = (d) => {
  if (!_ico[d]) {
    const g = new THREE.IcosahedronGeometry(1, d),
      p = g.attributes.position;
    _ico[d] = [];
    for (let i = 0; i < p.count; i++) _ico[d].push([p.getX(i), p.getY(i), p.getZ(i)]);
  }
  return _ico[d];
};
const _yr = new THREE.Color();
/** Maket ağacı yaprağı: pürüzlü süngersi küme + yüzeyde küçük yaprak tutamları */
function kume(b, x, y, z, rx, ry, rz, hex, seed, tutam = 14, desen = P.YESIL) {
  const R = rng(seed),
    I = icoNokta(Math.max(rx, rz) > 1.6 ? 2 : 1),
    f1 = 1.7 + R() * 0.6,
    f2 = R() * 9,
    M = [1, 0, 0, 0],
    e = b.top().elements;
  const sap = (p) => 1 + 0.09 * Math.sin(p[0] * f1 * 2.3 + f2) * Math.cos(p[2] * f1 * 2.1 - f2) + 0.05 * Math.sin(p[1] * 5.3 + f2 + p[0] * 3.7);
  _yr.set(hex);
  const cr = _yr.r,
    cg = _yr.g,
    cb = _yr.b;
  const nokta = (px, py, pz, nx, ny, nz, k) => {
    const wx = e[0] * px + e[4] * py + e[8] * pz + e[12],
      wy = e[1] * px + e[5] * py + e[9] * pz + e[13],
      wz = e[2] * px + e[6] * py + e[10] * pz + e[14];
    b.p.push(wx, wy, wz);
    b.n.push(nx, ny, nz);
    b.c.push(cr * k, cg * k, cb * k);
    b.a.push(...M);
    b.d.push(desen, wx, wz);
  };
  for (const p of I) {
    const s = sap(p),
      nx = p[0] / rx,
      ny = p[1] / ry,
      nz = p[2] / rz,
      l = Math.hypot(nx, ny, nz);
    nokta(x + p[0] * s * rx, y + p[1] * s * ry, z + p[2] * s * rz, nx / l, ny / l, nz / l, 0.62 + 0.48 * (p[1] * 0.5 + 0.5));
  }
  const t = Math.min(rx, ry, rz, 1.1) * 0.21;
  tutam = Math.round(tutam * 1.45);
  for (let i = 0; i < tutam; i++) {
    const a = R() * TAU,
      u = R() * 1.7 - 0.7,
      q = Math.sqrt(Math.max(0, 1 - u * u)),
      n = [Math.cos(a) * q, u, Math.sin(a) * q],
      s = sap(n) * 1.03,
      c = [x + n[0] * s * rx, y + n[1] * s * ry, z + n[2] * s * rz],
      k = (0.7 + 0.5 * (u * 0.5 + 0.5)) * (0.85 + R() * 0.4);
    const T = [-n[2], 0.3 * (R() - 0.5), n[0]],
      B = [n[1] * T[2] - n[2] * T[1], n[2] * T[0] - n[0] * T[2], n[0] * T[1] - n[1] * T[0]];
    for (const [g, h] of [
      [-1, -0.5],
      [1, -0.5],
      [0, 1],
    ]) {
      const o = t * (0.7 + R() * 0.6),
        d = t * 0.35 * R();
      nokta(
        c[0] + (T[0] * g + B[0] * h) * o + n[0] * d,
        c[1] + (T[1] * g + B[1] * h) * o + n[1] * d,
        c[2] + (T[2] * g + B[2] * h) * o + n[2] * d,
        n[0],
        n[1],
        n[2],
        k,
      );
    }
  }
  return b;
}
const YAPRAK = ['#73924F', '#617F45', '#83995A', '#557545'];
/** Ağaçlar: 'cinar' geniş yuvarlak, 'servi' ince uzun, 'cam' fıstık çamı (şemsiye), 'zeytin' küçük gümüşi */
function agacParca(tur, v) {
  return parca('agac' + tur + v, (b) => {
    const R = rng(v * 71 + tur.length * 13 + 5);
    b.paint('#6B5743', { r: 1 });
    if (tur === 'servi') {
      b.cyl(0.16, 0.12, 1, 0, 0, 0, 5, false);
      kume(b, 0, 2.4, 0, 0.78, 1.9, 0.78, '#456F39', v + 3, 12);
      kume(b, 0.04, 4.7, 0, 0.6, 2.0, 0.6, '#4B783C', v + 9, 12);
      kume(b, 0, 6.6, 0, 0.32, 1.35, 0.32, '#507F40', v + 21, 6);
    } else if (tur === 'cam') {
      b.cubuk([0, 0, 0], [0.25, 3.2, 0.1], 0.34);
      b.cubuk([0.25, 3.2, 0.1], [0.05, 5.2, 0], 0.27);
      b.cubuk([0.2, 3.6, 0.1], [1.5, 5.3, 0.4], 0.16);
      b.cubuk([0.2, 3.9, 0.1], [-1.2, 5.3, -0.5], 0.16);
      kume(b, 0, 6.0, 0, 2.3, 0.95, 2.1, '#5A8840', v + 1, 18);
      kume(b, 1.4, 5.7, 0.5, 1.5, 0.7, 1.3, '#507C3B', v + 2, 9);
      kume(b, -1.3, 5.6, -0.5, 1.4, 0.7, 1.4, '#648F45', v + 5, 9);
    } else if (tur === 'zeytin') {
      b.cubuk([0, 0, 0], [0.1, 1.3, 0], 0.26);
      kume(b, 0.1, 2.2, 0, 1.25, 1.0, 1.2, '#8FA070', v + 1, 14);
      kume(b, 0.75, 1.9, 0.5, 0.8, 0.65, 0.7, '#7F9264', v + 2, 7);
    } else {
      b.cyl(0.2, 0.14, 2.3, 0, 0, 0, 6, false);
      b.cubuk([0, 1.9, 0], [0.9, 3, 0.3], 0.13);
      b.cubuk([0, 1.9, 0], [-0.7, 3, -0.4], 0.13);
      const g = YAPRAK[v % 4];
      kume(b, 0, 4.3, 0, 1.75, 1.6, 1.7, g, v + 1, 16);
      kume(b, 1.15, 3.5, 0.5, 1.15, 1.0, 1.1, YAPRAK[(v + 1) % 4], v + 2, 9);
      kume(b, -1.0, 3.55, -0.65, 1.2, 1.05, 1.15, g, v + 5, 9);
      if (R() > 0.3) kume(b, -0.3, 3.3, 1.1, 1.0, 0.85, 0.95, YAPRAK[(v + 2) % 4], v + 7, 7);
    }
  });
}
const agac = (c, x, z, s = 1, tur = 'cinar', y = 0.2) => {
  const v = Math.abs(Math.round(x * 3.7 + z * 5.3)) % 3;
  c.b.koy(agacParca(tur, v), x, y, z, (x * 2.7 + z * 1.3) % TAU, s);
};
/** Çalı ve çiçek öbeği */
const cali = (c, x, z, r = 0.6, hex = '#5C8B3C', y = 0.25) => {
  const ck = !['#5C8B3C', '#8FA070'].includes(hex);
  kume(c.b, x, y + r * 0.4, z, r * 1.12, r * 0.62, r, hex, Math.round(x * 13 + z * 29) & 255, ck ? 5 : 8, ck ? P.CICEK : P.YESIL);
};
/** Budanmış çit */
function cit(c, x0, z0, x1, z1, w = 0.8, h = 0.8, y = 0.2) {
  const L = Math.hypot(x1 - x0, z1 - z0);
  c.b.paint('#557F3B', { r: 1 }).pat(P.YESIL);
  c.b.push((x0 + x1) / 2, y, (z0 + z1) / 2, 0, -Math.atan2(z1 - z0, x1 - x0), 0);
  c.b.prizma(yd(L, w, w * 0.4, 2), 0, h, { bev: 0.16 });
  c.b.pop();
}

/** Tekerlek: dış yüzü kapalı kısa silindir; s = +1/-1 dış taraf */
const teker = (b, x, z, r, w, n = 8) => {
  const s = Math.sign(z);
  b.push(x, r, z, (s * Math.PI) / 2, 0, 0);
  b.paint('#1A1D1F', { r: 0.85 }).torna(
    [
      [r, -w / 2],
      [r, w / 2],
    ],
    0,
    0,
    0,
    n,
  );
  b.paint('#A9AFB1', { r: 0.4, m: 0.5 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU,
      e = ((i + 1) / 6) * TAU,
      q = r * 0.55,
      y = w / 2 + 0.012;
    b.tri([0, y, 0], [Math.cos(e) * q, y, Math.sin(e) * q], [Math.cos(a) * q, y, Math.sin(a) * q]);
  }
  b.pop();
};
/** Otomobil: +x ileri */
const araba = (hex) =>
  parca('araba' + hex, (b) => {
    b.paint(hex, { r: 0.28, m: 0.2 }).box(4.25, 0.52, 1.76, 0, 0.62, 0, 0.17);
    const A = [
        [-1.62, 0.84, 0.8],
        [1.12, 0.84, 0.8],
      ],
      T = [
        [-1.12, 1.4, 0.62],
        [0.36, 1.4, 0.62],
      ],
      p = (q, s) => [q[0], q[1], q[2] * s];
    b.paint('#22313A', { r: 0.12, m: 0.5 });
    b.quad(p(A[0], 1), p(A[1], 1), p(T[1], 1), p(T[0], 1));
    b.quad(p(A[1], -1), p(A[0], -1), p(T[0], -1), p(T[1], -1));
    b.quad(p(A[1], 1), p(A[1], -1), p(T[1], -1), p(T[1], 1));
    b.quad(p(A[0], -1), p(A[0], 1), p(T[0], 1), p(T[0], -1));
    b.paint(hex, { r: 0.28, m: 0.2 }).box(1.52, 0.08, 1.28, -0.38, 1.41, 0, 0.035);
    for (const x of [-1.32, 1.34]) for (const s of [1, -1]) teker(b, x, s * 0.82, 0.33, 0.2, 8);
    b.paint('#F4F0E0', { r: 0.3 })
      .yuz(0.22, 0.16, 2.128, 0.7, 0.58, Math.PI / 2)
      .yuz(0.22, 0.16, 2.128, 0.7, -0.58, Math.PI / 2);
    b.paint('#B32A22', { r: 0.3 })
      .yuz(0.24, 0.16, -2.128, 0.72, 0.58, -Math.PI / 2)
      .yuz(0.24, 0.16, -2.128, 0.72, -0.58, -Math.PI / 2);
  });
const ARABA_RENK = ['#E8E9E6', '#2B4C74', '#B7BCBE', '#A5302A', '#33393D', '#E3B23A'];
/** Terminal çekicisi: +x ileri, liman turuncusu */
const cekici = (hex = PAL.brand) =>
  parca('cekici' + hex, (b) => {
    b.sk('celikKoyu').box(5.6, 0.35, 1.1, -0.2, 0.92, 0, 0.06);
    b.paint(hex, { r: 0.4 }).box(1.7, 0.8, 2.3, 1.75, 1.15, 0, 0.14);
    b.box(1.5, 0.28, 1.35, 1.7, 2.9, 0.4, 0.1);
    b.box(1.45, 0.5, 1.3, 1.7, 1.75, 0.4, 0.06);
    b.paint('#20323A', { r: 0.1, m: 0.5 }).box(1.4, 0.85, 1.26, 1.7, 2.35, 0.4, 0.05);
    b.sk('celikKoyu').cyl(0.75, 0.75, 0.14, -1.5, 1.12, 0, 10);
    b.cyl(0.08, 0.08, 1.5, 0.85, 1.5, -0.7, 6);
    b.sk('sari').cyl(0.1, 0.08, 0.2, 1.7, 3.04, 0.4, 6);
    for (const [x, w] of [
      [1.8, 0.35],
      [-1.6, 0.6],
    ])
      for (const s of [1, -1]) teker(b, x, s * 0.95, 0.52, w, 10);
    b.paint('#F6F1DA', { r: 0.3, e: 2.6 })
      .yuz(0.25, 0.2, 2.606, 1.2, 0.8, Math.PI / 2)
      .yuz(0.25, 0.2, 2.606, 1.2, -0.8, Math.PI / 2);
  });
/** Forklift: +x çatal yönü */
const forklift = (hex = PAL.paintYellow) =>
  parca('fork' + hex, (b) => {
    b.paint(hex, { r: 0.42 }).box(1.9, 0.7, 1.15, -0.1, 0.72, 0, 0.12).box(0.6, 0.75, 1.1, -0.85, 0.95, 0, 0.16);
    b.sk('siyah').box(0.5, 0.4, 0.55, -0.2, 1.2, 0, 0.08);
    for (const x of [-0.75, 0.65]) for (const z of [-0.48, 0.48]) b.cubuk([x, 1, z], [x * 0.8, 2.1, z], 0.07);
    b.sk('celikKoyu').box(1.35, 0.07, 1.1, -0.05, 2.12, 0, 0.02);
    for (const z of [-0.32, 0.32]) {
      b.cubuk([0.95, 0.1, z], [0.95, 2.9, z], 0.12);
      b.box(1.15, 0.06, 0.14, 1.55, 0.32, z);
    }
    b.box(0.08, 0.5, 0.95, 1.02, 0.55, 0);
    for (const x of [-0.65, 0.6]) for (const s of [1, -1]) teker(b, x, s * 0.5, 0.28, 0.22, 8);
  });
/** İnsan figürü (1.75 m): turuncu yelek, beyaz baret */
const insan = (yelek = PAL.brand) =>
  parca('insan' + yelek, (b) => {
    b.paint('#26384A', { r: 0.9 }).cyl(0.15, 0.17, 0.85, 0, 0, 0, 6, false);
    b.paint(yelek, { r: 0.8 }).cyl(0.2, 0.24, 0.6, 0, 0.82, 0, 6);
    b.paint('#C99874', { r: 0.8 }).cyl(0.1, 0.1, 0.16, 0, 1.42, 0, 5, false);
    b.paint('#F4F3EE', { r: 0.5 }).torna(
      [
        [0.15, 1.55],
        [0.14, 1.66],
        [0.07, 1.75],
        [0.001, 1.76],
      ],
      0,
      0,
      0,
      6,
    );
  });
/** Palet yükü */
const palet = (i) =>
  parca('palet' + i, (b) => {
    const R = rng(i * 31 + 7),
      H = 0.7 + R() * 0.8;
    b.sk('ahsap').box(1.2, 0.14, 1, 0, 0.07, 0);
    b.paint(['#C9A46A', '#E7E4DA', '#B98F58', '#4F7FA0', '#D9D5C8', '#C07A3A'][i % 6], { r: 0.75 }).box(1.12, H, 0.92, 0, 0.15 + H / 2, 0, 0.05);
    if (i % 2) b.paint('#D8B98A', { r: 0.8 }).box(0.7, 0.4, 0.6, 0.1, 0.35 + H, 0, 0.04);
  });
/** Çatı klima santrali */
const santral = (w = 2.4, d = 1.6, h = 1.4) =>
  parca(`hvac${w}|${d}|${h}`, (b) => {
    b.sk('panjur', '#C7CCCB').slab(w, h, d, 0, 0.15, 0);
    b.sk('galvaniz').slab(w + 0.16, 0.12, d + 0.16, 0, h + 0.15, 0);
    b.sk('siyah');
    const n = w > 2 ? 2 : 1;
    for (let i = 0; i < n; i++) b.cyl(d * 0.3, d * 0.3, 0.16, (i - (n - 1) / 2) * w * 0.5, h + 0.26, 0, 10);
  });

/** Aydınlatma direği: yön(ler) boyunca konsol, altında ışık havuzu */
function lamba(c, x, z, h = 7, yon = [0], { r = 7, y = 0.2, I = 0.4, hex = PAL.lamp, renk = '#59646A' } = {}) {
  const b = c.b;
  b.paint(renk, { r: 0.5, m: 0.4 }).cyl(0.11, 0.06, h, x, y, z, 6, false);
  b.cyl(0.2, 0.16, 0.35, x, y, z, 6);
  for (const a of [].concat(yon)) {
    const L = Math.min(1.5, h * 0.22),
      dx = Math.cos(a) * L,
      dz = -Math.sin(a) * L;
    b.paint(renk, { r: 0.5, m: 0.4 }).cubuk([x, y + h - 0.1, z], [x + dx, y + h + 0.12, z + dz], 0.09);
    b.box(0.75, 0.1, 0.3, x + dx, y + h + 0.12, z + dz, 0, a);
    b.paint(hex, { r: 0.4, e: 6 }).box(0.6, 0.05, 0.22, x + dx, y + h + 0.05, z + dz, 0, a);
    c.g.hale(x + dx, y + h, z + dz, 3.2, hex, 0.75);
    c.g.havuz(x + dx, y + 0.14, z + dz, r, hex, I);
  }
}
/** Alçak bahçe/yaya lambası */
function babaLamba(c, x, z, y = 0.2) {
  c.b.paint('#4B5459', { r: 0.5, m: 0.4 }).cyl(0.09, 0.09, 0.85, x, y, z, 6, false);
  c.b.paint(PAL.lamp, { r: 0.4, e: 5 }).cyl(0.1, 0.1, 0.16, x, y + 0.85, z, 6);
  c.g.havuz(x, y + 0.12, z, 2.2, PAL.lamp, 0.35);
  c.g.hale(x, y + 0.95, z, 1.1, PAL.lamp, 0.5);
}
/** Duvar apliği */
function aplik(c, x, y, z, ry = 0, w = 3.4, h = 4.4, hex = PAL.lamp) {
  const s = Math.sin(ry),
    k = Math.cos(ry);
  c.b.paint('#3C474C', { r: 0.5 }).box(0.34, 0.16, 0.3, x + s * 0.15, y, z + k * 0.15, 0, ry);
  c.b.paint(hex, { r: 0.4, e: 5 }).box(0.28, 0.04, 0.22, x + s * 0.15, y - 0.1, z + k * 0.15, 0, ry);
  c.g.yikama(w, h, x + s * 0.07, y, z + k * 0.07, ry, hex, 0.5, true);
  c.g.hale(x + s * 0.25, y - 0.12, z + k * 0.25, 1.5, hex, 0.5);
}
/** Bayrak direği; bayrak +x yönünde (batı rüzgârı) dalgalanır */
function gonder(c, x, z, h, bayraklar = ['tr'], y = 0.2, w = 2.7) {
  c.b.sk('beyazMetal').cyl(0.11, 0.055, h, x, y, z, 8, false);
  c.b.sk('pirinc').torna(
    [
      [0.001, -0.12],
      [0.12, 0],
      [0.001, 0.12],
    ],
    x,
    y + h + 0.1,
    z,
    6,
  );
  c.b.sk('bordur').prizma(daire(0.5, 10, x, z), y - 0.02, y + 0.22, { bev: 0.06 });
  bayraklar.forEach((f, i) => c.s.bayrak(f, w, w / 1.5, x + 0.06, y + h - 0.15 - i * (w / 1.5 + 0.3), z, -0.12, x + i));
}
/** Boya çizgisi (zemin) */
const cizgi = (b, x0, z0, x1, z1, w = 0.14, y = 0.3) => {
  const L = Math.hypot(x1 - x0, z1 - z0);
  b.yer(L, w, (x0 + x1) / 2, y, (z0 + z1) / 2, -Math.atan2(z1 - z0, x1 - x0));
};
/** Ön tarafı +z'ye açık park cepleri; arabalar isteğe bağlı */
function park(c, x, z, n, { w = 2.6, d = 5, y = 0.3, arac = [], ry = 0 } = {}) {
  const b = c.b;
  b.push(x, 0, z, 0, ry, 0);
  b.sk('beyazBoya');
  for (let i = 0; i <= n; i++) cizgi(b, (i - n / 2) * w, -d / 2, (i - n / 2) * w, d / 2, 0.13, y);
  cizgi(b, (-n / 2) * w, -d / 2, (n / 2) * w, -d / 2, 0.13, y);
  arac.forEach((k, i) => {
    if (k >= 0) b.koy(araba(ARABA_RENK[k]), (i - (n - 1) / 2) * w, y - 0.05, 0.15 * (i % 2), i % 3 ? -Math.PI / 2 : Math.PI / 2);
  });
  b.pop();
}
/** Basamaklar: ön kenar (x,z), geriye doğru yükselir */
function basamak(b, w, n, x, y, z, ry = 0, rise = 0.17, run = 0.32) {
  b.push(x, y, z, 0, ry, 0);
  for (let i = 0; i < n; i++) b.cikma(w, rise * (i + 1), run, 0, (rise * (i + 1)) / 2, -run * (i + 1));
  b.pop();
}
/** Duvar merdiveni (kedi merdiveni) */
function kedi(b, x, y0, y1, z, ry = 0, kafes = true) {
  b.push(x, 0, z, 0, ry, 0);
  b.sk('galvaniz');
  for (const s of [-0.24, 0.24]) b.cubuk([s, y0, 0.22], [s, y1 + 1, 0.22], 0.06);
  const n = Math.round((y1 - y0) / 0.6);
  for (let i = 1; i <= n; i++) b.cubuk([-0.24, y0 + i * 0.6, 0.22], [0.24, y0 + i * 0.6, 0.22], 0.045);
  if (kafes)
    for (let q = y0 + 2.2; q < y1 + 0.8; q += 1.2) {
      b.cubuk([-0.36, q, 0.25], [-0.36, q, 0.85], 0.05);
      b.cubuk([0.36, q, 0.25], [0.36, q, 0.85], 0.05);
      b.cubuk([-0.36, q, 0.85], [0.36, q, 0.85], 0.05);
    }
  b.pop();
}
/** Dış yangın merdiveni: iki kollu, +z yüzüne paralel */
function yanginMerdiven(b, x, z, h, ry = 0, kat = 3) {
  b.push(x, 0, z, 0, ry, 0);
  const n = Math.round(h / kat);
  for (let i = 0; i < n; i++) {
    const s = i % 2 ? -1 : 1,
      y = i * kat;
    b.sk('celikKoyu').cubuk([-s * 1.5, y, 0.75], [s * 1.5, y + kat, 0.75], 0.12, 0.8);
    b.sk('izgara').slab(1, 0.1, 1.6, s * 2, y + kat - 0.1, 0.8);
    b.sk('galvaniz').cubuk([-s * 1.5, y + 1, 1.2], [s * 1.5, y + kat + 1, 1.2], 0.07);
    b.korkuluk(
      [
        [s * 1.5, y + kat, 1.55],
        [s * 2.5, y + kat, 1.55],
        [s * 2.5, y + kat, 0.05],
      ],
      1,
      1.2,
      0.06,
    );
  }
  b.sk('celikKoyu');
  for (const s of [-1, 1]) for (const q of [0.1, 1.5]) b.cubuk([s * 2.45, 0, q], [s * 2.45, h, q], 0.13);
  b.pop();
}

/** Pencere: söve + cam + denizlik. nx,ny göz sayısı, oran gece yanan göz oranı */
function pencere(
  b,
  w,
  h,
  x,
  y,
  z,
  ry = 0,
  { nx = 2, ny = 2, sove = null, cerceve = '#F4F3EE', oran = 0.55, e = 1.1, denizlik = true, kepenk = null, pay = 0.16 } = {},
) {
  const s = Math.sin(ry),
    k = Math.cos(ry),
    at = (a, d) => [x + k * a + s * d, z - s * a + k * d];
  if (sove) {
    b.paint(sove, { r: 0.8 });
    b.cikma(w + pay * 2, h + pay * 2, 0.07, x, y, z, ry);
  }
  const [gx, gz] = at(0, sove ? 0.078 : 0.03);
  b.paint(cerceve, { r: 0.5, e, k: oran }).pat(P.CAM);
  b.yuz(w, h, gx, y, gz, ry, nx, ny);
  if (denizlik) {
    b.paint(sove ?? '#D9D4C6', { r: 0.8 });
    b.cikma(w + 0.4, 0.13, 0.22, x, y - h / 2 - 0.1, z, ry);
  }
  if (kepenk)
    for (const q of [-1, 1]) {
      const [px, pz] = at(q * (w / 2 + w * 0.27), 0.02);
      b.paint(kepenk, { r: 0.7 }).pat(P.KEPENK, 0.24);
      b.cikma(w * 0.46, h + 0.06, 0.08, px, y, pz, ry);
    }
}
/** Sarmal kapı (garaj/depo): kasa, kepenk, ikaz dikmesi, numara. acik 0..1: altından ışıklı iç mekân görünür */
function sarmal(c, w, h, x, y, z, ry = 0, { hex = null, no = '', acik = 0, dikme = true, kasa = '#4B5459', lamp = true, tavan = 99 } = {}) {
  const b = c.b,
    s = Math.sin(ry),
    k = Math.cos(ry),
    at = (a, d) => [x + k * a + s * d, z - s * a + k * d];
  b.paint(kasa, { r: 0.5, m: 0.2 });
  for (const q of [-1, 1]) {
    const [px, pz] = at(q * (w / 2 + 0.14), 0);
    b.cikma(0.28, h + 0.15, 0.22, px, y + (h + 0.15) / 2, pz, ry);
  }
  b.cikma(w + 0.56, 0.42, 0.34, x, y + h + 0.3, z, ry);
  const hk = h * (1 - acik),
    [dx, dz] = at(0, 0.08);
  hex ? b.sk('kepenk', hex) : b.sk('kepenk');
  b.yuz(w, hk, dx, y + h - hk / 2, dz, ry);
  b.sk('siyah');
  if (!acik) b.yuz(w, 0.14, at(0, 0.1)[0], y + 0.07, at(0, 0.1)[1], ry);
  if (acik) {
    const [ex, ez] = at(0, 0.05);
    icMekan(b, w, h - hk, ex, y, ez, ry);
  }
  if (dikme) {
    b.sk('ikaz');
    for (const q of [-1, 1]) {
      const [px, pz] = at(q * (w / 2 + 0.42), 0.55);
      b.cyl(0.12, 0.12, 1.1, px, y, pz, 7);
    }
  }
  if (no) {
    const [tx, tz] = at(-w * 0.5 + 0.5, 0.36);
    c.s.yazi(no, 0.42, tx, y + h + 0.3, tz, ry, { bg: PAL.paintYellow, fg: PAL.ink, is: 0.8 });
  }
  if (lamp) {
    const [lx, lz] = at(0, 0.02);
    aplik(c, lx, Math.min(y + h + 1.5, tavan), lz, ry, w * 1.1, h + 1);
  }
}
/** Açık kapıdan görünen aydınlık iç mekân */
function icMekan(b, w, h, x, y, z, ry = 0, e = 1) {
  b.paint('#FFCF8E', { r: 0.9, e }).pat(P.IC);
  const s = Math.sin(ry),
    k = Math.cos(ry),
    X = w / 2,
    o = Math.abs(Math.round(x * 3 + z * 7));
  const A = [x - k * X, y, z + s * X],
    B = [x + k * X, y, z - s * X],
    C = [B[0], y + h, B[2]],
    D = [A[0], y + h, A[2]];
  b.quadUV(A, B, C, D, [o, 0], [o + w, 0], [o + w, 1], [o, 1]);
}
/** Personel kapısı */
function kapi(b, x, y, z, ry = 0, hex = '#3C5A68', w = 1.1, h = 2.2, cam = false) {
  b.paint('#E9E6DC', { r: 0.7 }).cikma(w + 0.26, h + 0.13, 0.08, x, y + (h + 0.13) / 2, z, ry);
  const s = Math.sin(ry),
    k = Math.cos(ry);
  if (cam)
    b.paint(hex, { r: 0.5, e: 1.1, k: 0.9 })
      .pat(P.CAM)
      .yuz(w, h, x + s * 0.09, y + h / 2, z + k * 0.09, ry, w > 1.5 ? 2 : 1, 1);
  else b.paint(hex, { r: 0.5 }).yuz(w, h, x + s * 0.09, y + h / 2, z + k * 0.09, ry);
}
/** Kırma çatı (kiremit): merkez, saçak kotu y */
function kirmaCati(b, w, d, h, x, y, z, ry = 0, yuzey = 'kiremit') {
  b.push(x, y, z, 0, ry, 0);
  const X = w / 2,
    Z = d / 2,
    r = X - Z;
  b.sk('sivaBeyaz').box(w - 0.1, 0.22, d - 0.1, 0, -0.08, 0);
  b.sk(yuzey);
  b.quad([-X, 0, Z], [X, 0, Z], [r, h, 0], [-r, h, 0]);
  b.quad([X, 0, -Z], [-X, 0, -Z], [-r, h, 0], [r, h, 0]);
  b.tri([X, 0, Z], [X, 0, -Z], [r, h, 0]);
  b.tri([-X, 0, -Z], [-X, 0, Z], [-r, h, 0]);
  b.paint('#B24A33', { r: 0.8 });
  b.cubuk([-r, h + 0.03, 0], [r, h + 0.03, 0], 0.26);
  for (const s of [1, -1]) for (const q of [1, -1]) b.cubuk([s * r, h + 0.02, 0], [s * X, 0.04, q * Z], 0.2);
  b.pop();
}
/** Yapı arsası: yuvarlak köşeli kaldırım plağı */
function arsa(c, w, d, yuzey = 'parke', r = 0.9, x = 0, z = 0) {
  c.b.sk('bordur').prizma(yd(w, d, r, 3, x, z), 0, 0.15, { bev: 0.05 });
  c.b.sk(yuzey).prizma(yd(w - 0.6, d - 0.6, r - 0.2, 3, x, z), 0.12, 0.2, {});
}
const taban = (c, yuzey, w, d, x, z, h = 0.25, r = 0.5) => c.b.sk(yuzey).prizma(yd(w, d, r, 3, x, z), 0.1, h, {});
/** Kenar taşlı çim/çiçek adası */
function tarh(c, w, d, x, z, r = 0.6, yuzey = 'cim', h = 0.36) {
  c.b.sk('bordur').prizma(yd(w, d, r, 3, x, z), 0.1, h, { bev: 0.05 });
  c.b.sk(yuzey).prizma(yd(w - 0.36, d - 0.36, Math.max(0.05, r - 0.15), 3, x, z), h - 0.05, h + 0.05, { yan: false });
}

/** Sanayi holü. Uzun kenar x; ön cephe +z. cati: 'besik' | 'yay' | 'sundurma' | 'testere' | 'duz' */
function hol(
  c,
  {
    x = 0,
    z = 0,
    w,
    d,
    h,
    y = 0.2,
    yuk = 1.6,
    cati = 'besik',
    duvar = 'sac',
    duvarHex,
    catiYuzey = 'sac',
    catiHex,
    sacak = 0.45,
    supurgelik = 0.9,
    kose = '#E9E8E2',
    dis = 4,
    camOran = 0.5,
  },
) {
  const b = c.b,
    x0 = x - w / 2,
    x1 = x + w / 2,
    Z = d / 2,
    H = y + h;
  b.push(0, 0, z);
  const K = (nm, hx) => (hx ? b.sk(nm, hx) : b.sk(nm));
  const tepe =
    {
      besik: [
        [-Z, H],
        [0, H + yuk],
        [Z, H],
      ],
      sundurma: [
        [-Z, H + yuk],
        [Z, H],
      ],
      duz: [
        [-Z, H],
        [Z, H],
      ],
      testere: [
        [-Z, H],
        [Z, H],
      ],
    }[cati] ||
    Array.from({ length: 11 }, (_, i) => {
      const t = (i / 10) * 2 - 1;
      return [t * Z, H + yuk * (1 - t * t)];
    });
  K(duvar, duvarHex);
  b.uzat([[Z, y], ...tepe.slice().reverse(), [-Z, y]], x0, x1, {});
  if (cati === 'testere') {
    // kuzey ışıklı testere çatı: camlı dik yüz +x'e bakar
    const L = w / dis;
    for (let i = 0; i < dis; i++) {
      const a = x0 + i * L,
        e = a + L;
      b.push(0, 0, 0);
      K(catiYuzey, catiHex);
      b.quad([a, H + 0.05, Z + sacak], [e, H + yuk, Z + sacak], [e, H + yuk, -Z - sacak], [a, H + 0.05, -Z - sacak]);
      K(duvar, duvarHex);
      b.tri([a, H, Z], [e, H, Z], [e, H + yuk, Z]);
      b.tri([e, H, -Z], [a, H, -Z], [e, H + yuk, -Z]);
      b.paint('#EDEBE4', { r: 0.5 });
      b.cubuk([a, H + 0.02, Z + sacak], [e, H + yuk, Z + sacak], 0.28);
      b.cubuk([e, H + yuk + 0.02, Z + sacak], [e, H + yuk + 0.02, -Z - sacak], 0.3);
      b.paint('#EDEBE4', { r: 0.5, e: 1.15, k: 0.8 }).pat(P.CAM);
      b.yuz(d, yuk - 0.15, e + 0.02, H + yuk / 2, 0, Math.PI / 2, Math.round(d / 1.3), 1);
      b.pop();
    }
  } else if (cati !== 'duz') {
    // sac örtü: ince kabuk + alın
    const n = tepe.length,
      ust = tepe.map(([q, r], i) => [q, r + 0.1]),
      al = tepe.map(([q, r]) => [q, r - 0.1]);
    const m0 = (ust[1][1] - ust[0][1]) / (ust[1][0] - ust[0][0]),
      m1 = (ust[n - 1][1] - ust[n - 2][1]) / (ust[n - 1][0] - ust[n - 2][0]);
    ust[0] = [ust[0][0] - sacak, ust[0][1] - sacak * m0];
    al[0] = [al[0][0] - sacak, al[0][1] - sacak * m0];
    ust[n - 1] = [ust[n - 1][0] + sacak, ust[n - 1][1] + sacak * m1];
    al[n - 1] = [al[n - 1][0] + sacak, al[n - 1][1] + sacak * m1];
    K(catiYuzey, catiHex);
    b.uzat([...al, ...ust.slice().reverse()], x0 - sacak, x1 + sacak, {});
    b.paint('#D5D9D8', { r: 0.45, m: 0.3 });
    b.cubuk([x0 - sacak, ust[n - 1][1], ust[n - 1][0] + 0.08], [x1 + sacak, ust[n - 1][1], ust[n - 1][0] + 0.08], 0.24);
  } else {
    b.sk('membran').prizma(yd(w - 0.5, d - 0.5, 0.1, 1, x, 0), H, H + 0.06, { yan: false });
    b.paint(kose, { r: 0.5 });
    for (const s of [1, -1]) {
      b.box(w + 0.3, 0.8, 0.3, x, H + 0.2, s * Z, 0.06);
      b.box(0.3, 0.8, d + 0.3, x + (s * w) / 2, H + 0.2, 0, 0.06);
    }
  }
  if (supurgelik) {
    b.sk('betonDuz').cikma(w + 0.1, supurgelik, 0.06, x, y + supurgelik / 2, Z, 0);
    b.cikma(d + 0.1, supurgelik, 0.06, x1, y + supurgelik / 2, 0, Math.PI / 2);
    b.cikma(d + 0.1, supurgelik, 0.06, x0, y + supurgelik / 2, 0, -Math.PI / 2);
  }
  if (kose) {
    b.paint(kose, { r: 0.5 });
    for (const s of [1, -1]) for (const q of [1, -1]) b.slab(0.34, h, 0.34, x + (s * w) / 2, y, q * Z);
    b.paint('#C9CFCF', { r: 0.45, m: 0.4 });
    for (const s of [1, -1]) b.cubuk([x + s * (w / 2 - 1), y, Z + 0.14], [x + s * (w / 2 - 1), H, Z + 0.14], 0.14);
  }
  b.pop();
  return { H, x0, x1, zf: z + Z, zb: z - Z };
}
/** Çatı üstü güneş paneli dizisi: eğim rx ile yatay düzlemde sıralar */
function panel(b, w, d, x, y, z, ry = 0, egim = 0.22) {
  b.push(x, y, z, 0, ry, 0);
  const h = Math.sin(egim) * d,
    q = Math.cos(egim) * d;
  b.sk('gunes').quad([-w / 2, 0.25, q / 2], [w / 2, 0.25, q / 2], [w / 2, 0.25 + h, -q / 2], [-w / 2, 0.25 + h, -q / 2]);
  b.sk('galvaniz');
  b.quad([w / 2, 0.25 + h, -q / 2], [w / 2, 0, -q / 2], [-w / 2, 0, -q / 2], [-w / 2, 0.25 + h, -q / 2]);
  b.tri([w / 2, 0.2, q / 2], [w / 2, 0, -q / 2], [w / 2, 0.25 + h, -q / 2]);
  b.tri([-w / 2, 0, -q / 2], [-w / 2, 0.2, q / 2], [-w / 2, 0.25 + h, -q / 2]);
  b.pop();
}

// ═════════════════════════════════════════════════════════════ LİMAN İDARESİ (office)
// Hikâye: 1. seviyedeki krem renkli gümrük evi hiç yıkılmaz; şirket büyüdükçe arkasında kanat, blok, kule yükselir.
function gumrukEvi(c, X, Z) {
  const { b, s, g } = c,
    W = 12,
    D = 7.6,
    y0 = 0.2,
    H = 7.4,
    zf = Z + D / 2,
    xr = X + W / 2;
  const KEP = '#2F6F6E',
    TAS = '#E2D8C2';
  b.sk('tas').prizma(yd(W + 0.5, D + 0.5, 0.1, 1, X, Z), 0, 0.95, { bev: 0.05 });
  b.sk('sivaKrem').prizma(yd(W, D, 0.05, 1, X, Z), 0.9, y0 + H, { ust: false });
  b.prizma(yd(3.7, 0.7, 0.05, 1, X, zf + 0.2), 0.2, y0 + H + 0.4, {}); // orta çıkma
  b.paint(TAS, { r: 0.85 });
  b.prizma(yd(W + 0.3, D + 0.3, 0.1, 1, X, Z), 4.15, 4.42, { ust: true });
  b.prizma(yd(W + 0.5, D + 0.5, 0.1, 1, X, Z), y0 + H - 0.3, y0 + H, { bev: 0.08 });
  b.sk('tas', TAS);
  for (const sx of [1, -1]) {
    b.cikma(0.62, H - 0.3, 0.1, X + sx * (W / 2 - 0.28), y0 + H / 2, zf, 0);
    b.cikma(0.62, H - 0.3, 0.1, X + (sx * W) / 2, y0 + H / 2, zf - 0.28, (sx * Math.PI) / 2);
    b.cikma(0.5, H - 0.1, 0.1, X + sx * 1.65, y0 + H / 2, zf + 0.55, 0);
  }
  b.cikma(0.62, H - 0.3, 0.1, xr, y0 + H / 2, Z - D / 2 + 0.28, Math.PI / 2);
  const pn = { nx: 2, ny: 3, sove: TAS, kepenk: KEP, oran: 0.7 };
  for (const q of [-4.45, -2.75, 2.75, 4.45]) {
    pencere(b, 0.92, 1.75, X + q, 2.45, zf, 0, pn);
    pencere(b, 0.92, 1.7, X + q, 5.8, zf, 0, pn);
  }
  for (const q of [-2.2, 0, 2.2]) {
    pencere(b, 0.92, 1.75, xr, 2.45, Z + q, Math.PI / 2, pn);
    pencere(b, 0.92, 1.7, xr, 5.8, Z + q, Math.PI / 2, pn);
    pencere(b, 0.92, 1.7, X - W / 2, 5.8, Z + q, -Math.PI / 2, { ...pn, kepenk: null });
  }
  for (const q of [-4, -1.4, 1.4, 4]) pencere(b, 0.92, 1.7, X + q, 5.8, Z - D / 2, Math.PI, { ...pn, kepenk: null });
  // kapı, basamak, balkon, alınlık
  const zk = zf + 0.55;
  b.paint(TAS, { r: 0.85 }).cikma(2.1, 3.1, 0.12, X, 2.35, zk);
  b.paint('#5B3A26', { r: 0.55 }).cikma(1.5, 2.35, 0.04, X, 2.05, zk + 0.12);
  b.paint('#3A2418', { r: 0.6 }).cikma(0.05, 2.3, 0.03, X, 2.05, zk + 0.16);
  b.paint('#F4F3EE', { r: 0.5, e: 1.4, k: 1 })
    .pat(P.CAM)
    .yuz(1.5, 0.55, X, 3.52, zk + 0.13, 0, 3, 1);
  b.sk('betonDuz', '#DDD6C6');
  basamak(b, 3.2, 4, X, y0, zk + 1.4, 0, 0.18, 0.34);
  b.paint(TAS, { r: 0.8 }).box(3.3, 0.2, 1.15, X, 4.42, zk + 0.5, 0.05);
  for (const q of [-1.3, 1.3]) b.box(0.22, 0.45, 0.7, X + q, 4.12, zk + 0.32, 0.04);
  b.sk('dokme').korkuluk(
    [
      [X - 1.55, 4.5, zk],
      [X - 1.55, 4.5, zk + 1],
      [X + 1.55, 4.5, zk + 1],
      [X + 1.55, 4.5, zk],
    ],
    0.95,
    0.5,
    0.055,
  );
  pencere(b, 1.1, 2.1, X, 5.75, zk, 0, { nx: 2, ny: 3, sove: TAS, denizlik: false, oran: 1, e: 1.3 });
  b.sk('sivaKrem').uzat(
    [
      [zk - 1.2, y0 + H],
      [zk, y0 + H],
      [zk, y0 + H + 0.5],
      [zk - 1.2, y0 + H + 0.5],
    ],
    X - 1.85,
    X + 1.85,
  ); // alınlık gövdesi
  b.sk('sivaKrem').tri([X - 2.2, y0 + H + 0.5, zk + 0.02], [X + 2.2, y0 + H + 0.5, zk + 0.02], [X, y0 + H + 2, zk + 0.02]);
  b.sk('kiremit');
  b.quad([X, y0 + H + 2.12, zk + 0.3], [X + 2.5, y0 + H + 0.42, zk + 0.3], [X + 2.5, y0 + H + 0.42, zk - 2.4], [X, y0 + H + 2.12, zk - 2.4]);
  b.quad([X - 2.5, y0 + H + 0.42, zk + 0.3], [X, y0 + H + 2.12, zk + 0.3], [X, y0 + H + 2.12, zk - 2.4], [X - 2.5, y0 + H + 0.42, zk - 2.4]);
  b.paint(TAS, { r: 0.8 });
  b.cubuk([X - 2.55, y0 + H + 0.4, zk + 0.2], [X, y0 + H + 2.12, zk + 0.2], 0.24, 0.3);
  b.cubuk([X, y0 + H + 2.12, zk + 0.2], [X + 2.55, y0 + H + 0.4, zk + 0.2], 0.24, 0.3);
  b.cubuk([X - 2.5, y0 + H + 0.42, zk + 0.15], [X + 2.5, y0 + H + 0.42, zk + 0.15], 0.22, 0.3);
  const saat = bolge('saat', 128, 128, (x) => {
    x.translate(67, 64);
    x.fillStyle = '#F7F5EF';
    x.beginPath();
    x.arc(0, 0, 58, 0, TAU);
    x.fill();
    x.lineWidth = 7;
    x.strokeStyle = '#2B3439';
    x.stroke();
    for (let i = 0; i < 12; i++) {
      x.save();
      x.rotate((i * TAU) / 12);
      x.fillStyle = '#14212A';
      x.fillRect(-2.5, -50, 5, i % 3 ? 9 : 14);
      x.restore();
    }
    x.lineCap = 'round';
    x.lineWidth = 7;
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(-22, -17);
    x.stroke();
    x.lineWidth = 5;
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(24, -34);
    x.stroke();
  });
  s.levha(saat, 1.2, 1.12, X, y0 + H + 1.02, zk + 0.05, 0, 1.1);
  kirmaCati(b, W + 1.5, D + 1.5, 2.7, X, y0 + H + 0.1, Z);
  b.sk('sivaKrem')
    .slab(0.8, 2.3, 0.6, X + 3.4, y0 + H + 1.1, Z - 1.5, 0.04)
    .slab(0.8, 2.3, 0.6, X - 3.4, y0 + H + 1.1, Z - 1.5, 0.04);
  b.paint('#B24A33', { r: 0.8 })
    .slab(1, 0.18, 0.8, X + 3.4, y0 + H + 3.4, Z - 1.5, 0.04)
    .slab(1, 0.18, 0.8, X - 3.4, y0 + H + 3.4, Z - 1.5, 0.04);
  b.paint('#C9CFCF', { r: 0.45, m: 0.4 });
  for (const q of [-1, 1]) b.cubuk([X + q * (W / 2 - 0.75), 0.9, zf + 0.16], [X + q * (W / 2 - 0.75), y0 + H, zf + 0.16], 0.12);
  s.yazi('LİMAN İDARESİ', 0.56, X, 4.03, zk + 1.09, 0, { fg: '#F4F3EE', bg: '#1F4E56', w: 3.1, is: 1.1 });
  for (const q of [-1.45, 1.45]) {
    b.sk('dokme').box(0.2, 0.34, 0.24, X + q, 2.9, zk + 0.2);
    b.paint(PAL.lamp, { r: 0.4, e: 5 }).box(0.15, 0.26, 0.19, X + q, 2.88, zk + 0.23);
    g.hale(X + q, 2.9, zk + 0.4, 1.4, PAL.lamp, 0.6);
  }
  g.havuz(X, y0 + 0.14, zk + 2.4, 4.2, PAL.lamp, 0.5);
  g.yikama(4.4, 4, X, 4.2, zk + 0.05, 0, PAL.lamp, 0.4, true);
}
/** Teras bahçesi: kenarda çit, saksıda ağaçlar */
function terasBahce(c, w, d, x, y, z, agacN = 2, korkuluk = true) {
  const { b } = c;
  b.sk('ahsap', '#C9A376').prizma(yd(w, d, 0.3, 2, x, z), y, y + 0.08, { yan: false });
  b.sk('cati', '#7F9A4C').prizma(yd(w - 0.5, d * 0.42, 0.4, 2, x, z - d * 0.22), y, y + 0.4, {});
  for (let i = 0; i < agacN; i++)
    agac(c, x + (agacN > 1 ? (i / (agacN - 1) - 0.5) * (w - 2.2) : 0), z - d * 0.2, 0.5, i % 2 ? 'zeytin' : 'cinar', y + 0.3);
  cit(c, x - w * 0.36, z + d * 0.28, x + w * 0.36, z + d * 0.28, 0.5, 0.55, y + 0.05);
  if (korkuluk) {
    b.paint('#DDE7E8', { r: 0.15, m: 0.4 });
    b.cubuk([x - w / 2, y + 1.05, z + d / 2], [x + w / 2, y + 1.05, z + d / 2], 0.07);
    b.cubuk([x + w / 2, y + 1.05, z + d / 2], [x + w / 2, y + 1.05, z - d / 2], 0.07);
  }
}
function ofis(c, L) {
  const { b, s, g } = c;
  arsa(c, 26, 26, 'parke', 1.2);
  gumrukEvi(c, -5.6, 5.9);
  // ön bahçe
  tarh(c, 3.7, 1.9, -9.9, 11.55, 0.5);
  tarh(c, 3.7, 1.9, -1.3, 11.55, 0.5);
  cit(c, -11.4, 12.1, -8.4, 12.1, 0.5, 0.55, 0.35);
  cit(c, -2.8, 12.1, 0.2, 12.1, 0.5, 0.55, 0.35);
  for (const [x, r, h] of [
    [-10.9, 0.42, '#D8433B'],
    [-9.9, 0.4, '#F2B417'],
    [-8.9, 0.42, '#D8433B'],
    [-2.3, 0.42, '#8A4FB5'],
    [-1.3, 0.4, '#F4F3EE'],
    [-0.3, 0.42, '#8A4FB5'],
  ])
    cali(c, x, 11.1, r, h, 0.3);
  gonder(c, 2.7, 11.2, L > 3 ? 13 : 11, ['tr']);
  if (L > 1) gonder(c, 5.6, 11.2, L > 3 ? 13 : 11, ['liman']);
  if (L > 2) {
    // işaret direği: serenden inen iki sıra uluslararası sancak
    const y = L > 3 ? 7.6 : 6.4;
    b.sk('beyazMetal').cubuk([3.9, y, 11.2], [7.3, y, 11.2], 0.09);
    [
      ['Q', 'G', 'P'],
      ['H', 'B', 'L'],
    ].forEach((dizi, k) => {
      const x = k ? 6.6 : 4.0;
      b.paint('#E7E4DA', { r: 0.8 }).cubuk([x, y, 11.2], [x, 0.6, 11.2], 0.03);
      dizi.forEach((ad, i) => s.bayrak(ad, 1.05, 0.8, x + 0.02, y - 0.1 - i * 0.95, 11.2, -0.12, i + k * 2, 3));
    });
  }
  if (L === 1) {
    // küçük başlangıç: arka bahçe, ek depo, telsiz direği, otopark
    b.sk('tasGri').prizma(yd(9, 4.6, 0.05, 1, -7, -8.6), 0, 3.1);
    b.sk('kiremit').quad([-11.9, 2.9, -5.9], [-2.1, 2.9, -5.9], [-2.1, 4.3, -11.3], [-11.9, 4.3, -11.3]);
    b.sk('tasGri').tri([-2.5, 3.1, -6.3], [-2.5, 3.1, -10.9], [-2.5, 4.2, -10.9]);
    kapi(b, -8.6, 0.2, -6.3, 0, '#2F6F6E', 1.8, 2.3);
    pencere(b, 1.2, 1, -5, 1.9, -6.3, 0, { sove: '#E2D8C2' });
    tarh(c, 9.5, 8.5, 7.3, -7.6, 1.6);
    agac(c, 5.3, -9.3, 1.25, 'cam', 0.35);
    agac(c, 10.2, -7.6, 1.0, 'servi', 0.35);
    agac(c, 8.2, -5.2, 0.75, 'zeytin', 0.35);
    agac(c, 10.6, -10.6, 1.05, 'servi', 0.35);
    taban(c, 'asfalt', 9.6, 10.4, 7.6, 3.6, 0.24, 0.4);
    park(c, 7.6, 1.1, 3, { arac: [1, 0, -1] });
    lamba(c, 12.1, 4.2, 6.5, [Math.PI]);
    b.sk('celikKoyu');
    b.cubuk([-1.4, 3.6, -9.6], [-1.4, 12.5, -9.6], 0.16);
    for (const q of [8, 10, 11.5]) b.cubuk([-2.3, q, -9.6], [-0.5, q, -9.6], 0.06);
    g.ikaz(-1.4, 12.7, -9.6, 1.6);
    cit(c, 3.1, 8.9, 12, 8.9, 0.6, 0.7);
    agac(c, -11.9, 0.6, 0.9, 'cinar');
  }
  if (L === 2) {
    // kanat: üç katlı beyaz ofis, ince şerit pencereler, çatı terası
    const W = 21,
      D = 10,
      x = 1.6,
      z = -7.3,
      y = 0.2,
      H = 11.4;
    b.sk('sivaBeyaz').prizma(yd(W, D, 0.12, 1, x, z), 0, y + H, { bev: 0.06, ustYuzey: 'membran' });
    for (let k = 0; k < 3; k++) {
      const yy = y + 2.15 + k * 3.7;
      b.paint('#38454C', { r: 0.5, e: 1.1, k: 0.55 })
        .pat(P.CAM)
        .yuz(W - 1.2, 1.75, x, yy, z + D / 2 + 0.03, 0, 15, 1)
        .yuz(D - 1.6, 1.75, x + W / 2 + 0.03, yy, z, Math.PI / 2, 6, 1);
      b.paint('#C9CFCF', { r: 0.5 })
        .cikma(W - 0.8, 0.16, 0.5, x, yy + 1.05, z + D / 2)
        .cikma(W - 0.8, 0.12, 0.16, x, yy - 0.96, z + D / 2)
        .cikma(D - 1.2, 0.16, 0.35, x + W / 2, yy + 1.05, z, Math.PI / 2);
    }
    b.paint('#1F4E56', { r: 0.6 })
      .pat(P.PANO, 1.4, 3.7)
      .prizma(yd(3.4, 1.4, 0.05, 1, 8.6, -2.3 + 0.3), 0, y + H + 1.9, { bev: 0.06 });
    b.paint('#EDEDE8', { r: 0.5, e: 1.3, k: 0.85 }).pat(P.CAM).yuz(1.7, 9.6, 8.6, 5.9, -1.28, 0, 1, 6);
    kapi(b, 5.2, 0.2, -2.3, 0, '#F4F3EE', 2.2, 2.4, true);
    b.sk('beyaz').box(3.4, 0.16, 1.7, 5.2, 3, -1.5, 0.06);
    g.havuz(5.2, 0.36, -0.4, 3.6);
    b.sk('beyaz').korkuluk(
      [
        [x - W / 2 + 0.3, y + H, z + D / 2 - 0.3],
        [x + W / 2 - 0.3, y + H, z + D / 2 - 0.3],
        [x + W / 2 - 0.3, y + H, z - D / 2 + 0.3],
      ],
      1,
      2.4,
    );
    b.koy(santral(), -4.5, y + H, -9.5);
    b.koy(santral(1.6, 1.4, 1.2), -1, y + H, -9.4);
    b.sk('celikKoyu').cubuk([10.6, y + H, -10.5], [10.6, y + H + 7, -10.5], 0.18);
    for (const q of [4, 5.5, 6.6]) b.cubuk([9.8, y + H + q, -10.5], [11.4, y + H + q, -10.5], 0.06);
    b.sk('beyaz').torna(
      [
        [0.001, 0],
        [0.55, 0.1],
        [0.75, 0.35],
      ],
      7.5,
      y + H + 0.9,
      -9.5,
      12,
      { kapak: false },
    );
    b.cubuk([7.5, y + H, -9.5], [7.5, y + H + 1, -9.5], 0.12);
    g.ikaz(10.6, y + H + 7.2, -10.5, 1.8);
    b.sk('beyaz').box(8.4, 1.25, 0.16, -1.4, y + H + 0.72, z + D / 2 - 0.05, 0.05);
    s.yazi('LİMAN İDARESİ', 1, -1.4, y + H + 0.74, z + D / 2 + 0.05, 0, { fg: PAL.brandDark, is: 1.5 });
    b.sk('cati').prizma(yd(7, 4, 0.5, 2, 3.4, -9), y + H, y + H + 0.25, {});
    taban(c, 'asfalt', 9.4, 7.4, 7.8, 5.4, 0.24, 0.4);
    park(c, 7.8, 4, 3, { arac: [1, 4, 0] });
    lamba(c, 12.2, 1.2, 6.5, [Math.PI]);
    agac(c, 12, 11.4, 0.7, 'zeytin');
    agac(c, -12, -0.4, 0.8, 'servi');
  }
  if (L >= 3) ofisKule(c, L);
}
/** 3..5. seviye: podyum + kule. Kat tablasının biçimi ve cephe dili seviyeyle değişir */
function ofisKule(c, L) {
  const { b, s, g } = c,
    FH = 3.75,
    y0 = 0.2,
    zb = -12.3;
  const cx = 4.3;
  const S = {
    3: { k: [[2, 7, 15.4, 12.4, 0.5]], fin: 0 },
    4: {
      k: [
        [2, 7, 15, 13, 2.2],
        [7, 10, 15, 10.6, 2.2],
      ],
      fin: 1.5,
    },
    5: {
      k: [
        [2, 6, 15.6, 13.2, 3],
        [6, 10, 14.8, 11, 3],
        [10, 13, 13.6, 8.8, 3],
      ],
      fin: 1.55,
    },
  }[L];
  // podyum: iki kat, denize bakan camlı lobi
  const pw = 24.6,
    pd = 13.6,
    pz = zb + pd / 2 - 0.1,
    pc = L === 3 ? '#E9E4D8' : '#F4F3EE',
    pyT = y0 + 2 * FH;
  const pp = (o) => yd(pw + o, pd + o, L === 3 ? 0.4 : 1.6, 4, 0, pz);
  b.paint('#38454C', { r: 0.5, e: 1.25, k: 0.75 })
    .pat(P.CAM)
    .prizma(pp(-0.8), y0, pyT, { ust: false, hucre: Math.round(((pw + pd) * 2) / 1.55), kat: 2 });
  for (const q of [1, 2])
    b.paint(pc, { r: 0.5 }).prizma(pp(q === 2 ? 0.5 : 0), y0 + q * FH - 0.5, y0 + q * FH + (q === 2 ? 0.25 : 0), {
      bev: 0.12,
      alt: true,
      ustYuzey: 'parkeAcik',
    });
  if (L > 3)
    for (const p of cevre(pp(-0.3), 46))
      if (p.nz > -0.5) {
        b.paint('#F4F3EE', { r: 0.5 }).cubuk([p.x, y0, p.z], [p.x, pyT - 0.3, p.z], 0.14, 0.14);
      }
  // podyum çatısı: bahçe terası (gümrük evinin arkasında)
  const yT = pyT + 0.25;
  terasBahce(c, 7.4, 11, -8, yT, pz, 3);
  if (L === 5) {
    b.sk('su').prizma(yd(4.4, 1.3, 0.3, 3, -8, pz + 3.9), yT + 0.1, yT + 0.22, {});
  }
  // kule katları
  const F0 = 2;
  let son;
  S.k.forEach(([f0, f1, w, d, r], bi) => {
    const z = zb + d / 2 - 0.1,
      P0 = (o) => yd(w + o, d + o, r + o * 0.3, 5, cx, z),
      N = L === 3 ? 36 : Math.round(((w + d) * 2) / S.fin / 2) * 2,
      ya = y0 + f0 * FH + 0.25,
      yb = y0 + f1 * FH;
    b.paint(L === 3 ? '#4A575D' : '#3B474D', { r: 0.45, e: 1.2, k: L === 5 ? 0.62 : 0.58 })
      .pat(P.CAM)
      .prizma(P0(-0.7), ya, yb, { ust: false, hucre: N, kat: f1 - f0 });
    for (let f = f0 + 1; f <= f1; f++) {
      const y = y0 + f * FH;
      if (L === 3) {
        b.paint('#EFEBE0', { r: 0.6 })
          .pat(P.PANO, 2.6, 5)
          .prizma(P0(0), y - 1.05, y + 0.55, { bev: 0.06, alt: true, ust: f === f1, ustYuzey: 'membran' });
      } else
        b.paint('#F6F5F0', { r: 0.45 }).prizma(P0(0.25), y - 0.32, y + (f === f1 ? 0.3 : 0.06), {
          bev: 0.08,
          alt: true,
          ustYuzey: f === f1 ? 'parkeAcik' : null,
        });
    }
    if (L === 3) b.paint('#EFEBE0', { r: 0.6 }).prizma(P0(0), ya - 0.25, ya + 0.75, { bev: 0.06, ust: false });
    if (L > 3)
      cevre(P0(-0.35), N).forEach((p, i) => {
        // düşey beyaz lameller; 5. seviyede derinlikleri dalga gibi akar
        if (p.nz < -0.8 && i % 2) return;
        for (let f = f0; f < f1; f++) {
          const dal = (q) => (L === 5 ? 0.14 + (p.nx > 0.8 ? 0.3 : 0.5) * (0.5 + 0.5 * Math.sin(i * 0.5 + q * 0.95 + bi * 1.3)) ** 1.5 : 0.3),
            d0 = dal(f),
            d1 = dal(f + 1),
            u = f === f0 ? ya : y0 + f * FH,
            v = y0 + (f + 1) * FH,
            tx = -p.nz * 0.07,
            tz = p.nx * 0.07,
            A = (k, dd, yy, e) => [p.x + tx * k + p.nx * (dd * e), yy, p.z + tz * k + p.nz * (dd * e)];
          b.paint('#FAF9F5', { r: 0.45 });
          b.quad(A(1, d0, u, 1), A(-1, d0, u, 1), A(-1, d1, v, 1), A(1, d1, v, 1));
          b.quad(A(-1, d0, u, 1), A(-1, d0, u, 0), A(-1, d1, v, 0), A(-1, d1, v, 1));
          b.quad(A(1, d0, u, 0), A(1, d0, u, 1), A(1, d1, v, 1), A(1, d1, v, 0));
        }
      });
    // geri çekilmenin önünde teras
    const nx = S.k[bi + 1];
    if (nx) terasBahce(c, w - 2, d - nx[3] - 0.5, cx, yb + 0.3, zb + nx[3] + (d - nx[3]) / 2, 3);
    son = { w, d, z, y: yb, r, N };
  });
  // taç
  const yR = son.y + (L === 3 ? 0.55 : 0.3);
  const TP = (o) => yd(son.w + o, son.d + o, son.r + o * 0.3, 5, cx, son.z);
  if (L === 3) {
    b.sk('panoKoyu').prizma(yd(7, 5.4, 0.2, 2, cx + 1.5, son.z - 1), yR, yR + 3, { bev: 0.08, ustYuzey: 'membran' });
    b.sk('panjur').yuz(4.5, 1.6, cx + 1.5, yR + 1.6, son.z - 1 + 2.72);
    for (const q of [-5.4, -2.6]) b.koy(santral(), cx + q, yR, son.z + 2.5);
    b.koy(santral(), cx - 5, yR, son.z - 2.5);
    b.sk('beyaz').korkuluk(
      [
        [cx - son.w / 2 + 0.3, yR, son.z + son.d / 2 - 0.3],
        [cx + son.w / 2 - 0.3, yR, son.z + son.d / 2 - 0.3],
        [cx + son.w / 2 - 0.3, yR, son.z - son.d / 2 + 0.3],
      ],
      1,
      2.4,
    );
    b.sk('celikKoyu').cubuk([cx + 3.4, yR + 3, son.z - 2], [cx + 3.4, yR + 11, son.z - 2], 0.2);
    for (const q of [6, 8, 9.5]) b.cubuk([cx + 2.4, yR + q, son.z - 2], [cx + 4.4, yR + q, son.z - 2], 0.07);
    g.ikaz(cx + 3.4, yR + 11.2, son.z - 2, 2.2);
    s.yazi('LİMAN İDARESİ', 1.25, cx, son.y - 0.28, son.z + son.d / 2 + 0.05, 0, { fg: '#1F4E56', is: 0.5 });
    s.yazi('LİMAN İDARESİ', 1.25, cx + son.w / 2 + 0.05, son.y - 0.28, son.z, Math.PI / 2, { fg: '#1F4E56', is: 0.5 });
  } else {
    // lamellerin üstte birleştiği saydam taç; 5. seviyede yelken gibi arkaya doğru yükselir
    const zf = son.z + son.d / 2,
      tepe = (z) => yR + (L === 5 ? 3.4 + 5.6 * clamp((zf - z) / son.d) ** 1.25 : 3.2),
      band = L === 5 ? 1.9 : 1.7,
      D3 = TP(0.2),
      I3 = TP(-0.5),
      hal = (P, f) => [...P, P[0]].map(([x, z]) => [x, f(z), z]);
    cevre(TP(-0.1), son.N).forEach((p) => {
      b.paint('#FAF9F5', { r: 0.45 }).cubuk([p.x, yR - 0.2, p.z], [p.x, tepe(p.z) - 0.3, p.z], 0.15, 0.34);
    });
    b.paint('#FAF9F5', { r: 0.45 });
    const du = (z) => tepe(z) - band,
      dt = (z) => tepe(z);
    b.izgara([hal(D3, du), hal(D3, dt)], { ters: true });
    b.izgara([hal(D3, dt), hal(I3, dt)], { ters: true });
    b.izgara([hal(I3, dt), hal(I3, du)], { ters: true });
    b.sk('pano').prizma(yd(son.w * 0.5, son.d * 0.46, 0.6, 3, cx, son.z - 0.8), yR, yR + 2.8, { bev: 0.1, ustYuzey: 'membran' });
    const ym = tepe(son.z - son.d / 2) + (L === 5 ? 5 : 6);
    b.sk('beyazMetal').cyl(0.17, 0.05, ym - yR - 2.8, cx, yR + 2.8, son.z - 1.2, 8, false);
    g.ikaz(cx, ym + 0.2, son.z - 1.2, 2.6);
    for (const q of [-1, 1]) for (const r of [-0.22, 0.12]) panel(b, 2.6, 1.8, cx + q * son.w * 0.36, yR, son.z + r * son.d);
    s.yazi('LİMAN İDARESİ', 1.35, cx, tepe(zf) - band / 2, zf + 0.14, 0, { fg: PAL.brandDark, is: 1.6 });
    const r = bolge('arma', 128, 128, (x, W, H) => cizArma(x, W / 2, H / 2 - 6, 52, PAL.brand, PAL.brand));
    s.levha(r, 2.6, 2.6, cx + son.w / 2 + 0.14, tepe(son.z) - band / 2 - 0.1, son.z, Math.PI / 2, 1.5);
    const sar = (P, y, h, I) => g.kabuk([P.map(([x, z]) => [x, y, z]), P.map(([x, z]) => [x, y + h, z])], '#FFDDA8', I);
    sar(TP(0.5), yR - 0.3, 5.5, 0.32);
    S.k.forEach(([f0, , w, d, r]) => sar(yd(w + 0.7, d + 0.7, r + 0.2, 3, cx, zb + d / 2 - 0.1), y0 + f0 * FH + 0.3, 9, 0.26));
  }
  // panoramik asansör (4+): kabin hareketli parça
  if (L > 3) {
    const x = cx - S.k[0][2] / 2 - 1.05,
      z = zb + 9.2,
      h = y0 + S.k[S.k.length - 1][0] * FH + 2.8;
    b.paint('#EDEEEB', { r: 0.4, e: 0.9, k: 0.25 })
      .pat(P.CAM)
      .yuz(2, h - yT, x, (h + yT) / 2, z - 1, 0, 2, Math.round((h - yT) / FH))
      .yuz(2, h - yT, x - 1, (h + yT) / 2, z, Math.PI / 2, 2, Math.round((h - yT) / FH));
    b.sk('beyazMetal');
    for (const [q, r] of [
      [-1, 1],
      [1, 1],
      [-1, -1],
    ])
      b.cubuk([x + q, yT, z + r], [x + q, h, z + r], 0.24);
    for (let y = yT + FH; y < h; y += FH) {
      b.cubuk([x - 1, y, z + 1], [x + 1, y, z + 1], 0.1);
      b.cubuk([x - 1, y, z - 1], [x - 1, y, z + 1], 0.1);
    }
    b.prizma(yd(2.5, 2.5, 0.3, 2, x, z), h, h + 0.3, { bev: 0.08, alt: true });
    c.h = new Yapi();
    c.h
      .paint('#F4F3EE', { r: 0.4, e: 2.2, k: 1 })
      .pat(P.CAM)
      .prizma(yd(1.6, 1.6, 0.3, 2), 0, 2.3, { ust: false, hucre: 8, kat: 1 });
    c.h
      .sk('marka')
      .prizma(yd(1.7, 1.7, 0.3, 2), 2.3, 2.5, { bev: 0.05 })
      .prizma(yd(1.7, 1.7, 0.3, 2), -0.15, 0, { ust: false, alt: true });
    c.m.lift = { x, z, y0: yT, y1: h - 2.8 };
  }
  // giriş meydanı
  const ex = 7.2;
  b.paint('#F4F3EE', { r: 0.45 }).prizma(yd(7.4, 3.8, 1.2, 4, ex, 2.3), 3.55, 3.95, { bev: 0.1, alt: true });
  for (const q of [-2.8, 2.8]) b.cyl(0.14, 0.14, 3.4, ex + q, 0.2, 3.4, 8, false);
  kapi(b, ex, 0.2, 1.02, 0, '#F4F3EE', 3.6, 2.8, true);
  g.havuz(ex, 0.36, 3.6, 5.6, '#FFE0B0', 0.5);
  g.hale(ex, 3.5, 3.2, 5, '#FFE0B0', 0.35);
  taban(c, 'parkeAcik', 10.6, 9.6, 7.2, 7.6, 0.23, 0.6);
  if (L === 3) {
    agac(c, 12, 11.6, 0.75, 'zeytin');
    agac(c, 11.8, 6.4, 0.8, 'cinar');
    tarh(c, 6, 1.6, 9.4, 8.7, 0.6);
    cit(c, 7, 8.7, 11.8, 8.7, 0.6, 0.6, 0.35);
  } else {
    // yansıma havuzu ve sıra ağaçlar
    b.sk('bordur', '#EDEBE4').prizma(yd(6.8, 2.6, 0.5, 3, 8.8, 8.3), 0.1, 0.5, { bev: 0.06 });
    b.sk('su').prizma(yd(6.2, 2, 0.3, 3, 8.8, 8.3), 0.4, 0.53, { yan: false });
    g.havuz(8.8, 0.62, 8.3, 3.4, '#9FE4E8', 0.35, 1.6);
    for (const q of [7.9, 10, 12.1]) agac(c, q, 11.4, 0.72, 'zeytin');
    agac(c, 12.1, 5.2, 0.75, 'servi');
    if (L === 5) {
      b.sk('bronz');
      b.push(8.8, 0.5, 8.3, 0, 0.5, 0);
      b.izgara(
        [0, 1, 2, 3, 4, 5, 6].map((i) =>
          Array.from({ length: 7 }, (_, j) => {
            const t = i / 6,
              a = (j / 6) * TAU,
              r = 0.34 * Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.06));
            return [Math.sin(t * 2.6) * 1.2 - 0.5 + Math.cos(a) * r, 0.1 + t * 3.6, Math.cos(t * 2.6) * 0.5 + Math.sin(a) * r * 0.6];
          }),
        ),
        {},
      );
      b.pop();
    }
  }
  babaLamba(c, 3.6, 9.4);
  babaLamba(c, 5.2, 5);
  babaLamba(c, 11.6, 9.9);
  lamba(c, -12.2, 2.2, 6, [0], { r: 5 });
  b.koy(insan('#2B4C74'), 6.2, 0.23, 5.6, 1);
  b.koy(insan('#A5302A'), 6.9, 0.23, 6, 2.6);
  b.koy(insan('#E3B23A'), 4.6, 0.23, 9.8, 1);
}
const cOfis = {
  kur: ofis,
  canli: (o) => {
    const m = o.meta.lift;
    if (!m) return null;
    o.hareket.position.set(m.x, m.y0, m.z);
    return (dt, t) => {
      const f = 0.5 - 0.5 * Math.cos(clamp(((t * 0.035) % 1) * 2.6 - 0.3, 0, 1) * Math.PI),
        g = 0.5 - 0.5 * Math.cos(clamp(((t * 0.035) % 1) * 2.6 - 1.5, 0, 1) * Math.PI);
      o.hareket.position.y = lerp(m.y0, m.y1, f - g);
    };
  },
};

// ═════════════════════════════════════════════════════════════ GEMİ TRAFİK KULESİ (tower)
/** Camlı seyir kabini: dışa eğik cam, saçaklı yuvarlak çatı, çevre balkonu */
function kabin(c, y, r0, r1, h, seg, { balkon = 0, sac = 0.55, renk = '#F2F1EC', bant = PAL.brand, oran = 0.95, e = 0.9 } = {}) {
  const { b, g } = c;
  b.paint(renk, { r: 0.45 }).torna(
    [
      [r0 * 0.72, -1.1],
      [r0 + 0.1, -0.25],
      [r0 + 0.15, 0.1],
      [r0 + 0.15, 0.85],
    ],
    0,
    y,
    0,
    seg,
    { kapak: false },
  );
  b.paint('#E9ECEA', { r: 0.4, e, k: oran })
    .pat(P.CAM)
    .torna(
      [
        [r0 + 0.1, 0],
        [r1, h],
      ],
      0,
      y + 0.85,
      0,
      seg,
      { cu: seg, sv: h, kapak: false },
    );
  b.paint('#2B3439', { r: 0.6 }).torna(
    [
      [r1 - 0.05, 0],
      [r1 + sac - 0.05, 0.06],
    ],
    0,
    y + 0.85 + h,
    0,
    seg,
    { kapak: false },
  ); // saçak altı
  b.paint(bant, { r: 0.42 }).torna(
    [
      [r1 + sac, 0.05],
      [r1 + sac, 0.34],
    ],
    0,
    y + 0.85 + h,
    0,
    seg * 2,
    { kapak: false },
  );
  b.paint(renk, { r: 0.5 }).torna(
    [
      [r1 + sac, 0.34],
      [r1 + sac - 0.15, 0.52],
      [r1 * 0.5, 0.8],
      [0.01, 0.9],
    ],
    0,
    y + 0.85 + h,
    0,
    seg * 2,
    { kapak: false },
  );
  if (balkon) {
    const R = r0 + balkon;
    b.sk('izgara', '#A9B2B5').torna(
      [
        [R, -0.12],
        [R, 0],
        [r0, 0],
      ],
      0,
      y + 0.1,
      0,
      seg,
      { kapak: false },
    );
    b.paint('#5A666B', { r: 0.7 }).torna(
      [
        [r0 * 0.7, -0.8],
        [R, -0.12],
      ],
      0,
      y + 0.1,
      0,
      seg,
      { kapak: false },
    );
    const pts = Array.from({ length: seg + 1 }, (_, i) => [Math.cos((i / seg) * TAU) * (R - 0.08), y + 0.1, Math.sin((i / seg) * TAU) * (R - 0.08)]);
    b.sk('beyaz').korkuluk(pts, 1.05, 1.6, 0.07);
  }
  g.hale(0, y + 1.4 + h * 0.5, 0, r1 * 5.4, '#FFD9A0', 0.13);
  return y + 0.85 + h + 0.9;
}
/** Döner radar anteni (hareketli parça): x boyunca kiriş */
const radarAnten = (h, w, kaf = false) => {
  if (kaf) {
    h.paint('#E9ECEA', { r: 0.4 });
    for (let i = 0; i < 7; i++) {
      const x = (i / 6 - 0.5) * w,
        z = -0.35 * Math.cos((i / 6) * Math.PI - Math.PI / 2) + 0.35;
      h.cubuk([x, 0.2, z], [x, 1.35, z + 0.12], 0.07);
      if (i < 6) {
        const X = ((i + 1) / 6 - 0.5) * w,
          Z = -0.35 * Math.cos(((i + 1) / 6) * Math.PI - Math.PI / 2) + 0.35;
        for (const q of [0, 0.4, 0.8, 1.15]) h.cubuk([x, 0.2 + q, z + q * 0.1], [X, 0.2 + q, Z + q * 0.1], 0.05);
      }
    }
    h.cubuk([0, 0.1, 0], [0, 0.8, 0.9], 0.09);
    h.sk('marka').box(0.5, 0.3, 0.3, 0, 0.85, 0.95, 0.05);
    h.sk('celikKoyu').cyl(0.3, 0.22, 0.45, 0, -0.25, 0, 10);
  } else {
    h.paint('#F2F1EC', { r: 0.4 }).box(w, 0.34, 0.26, 0, 0.3, 0, 0.08);
    h.paint(PAL.brand, { r: 0.4 }).box(w * 0.98, 0.1, 0.27, 0, 0.3, 0.01);
    h.sk('celikKoyu').cyl(0.24, 0.18, 0.4, 0, -0.22, 0, 10);
  }
};
const canak = (b, x, y, z, r, ry) => {
  b.push(x, y, z, 0, ry, 0);
  b.push(0, 0, 0, Math.PI / 2, 0, 0);
  b.paint('#EDEEEB', { r: 0.4 }).torna(
    [
      [0.02, 0],
      [r * 0.6, r * 0.1],
      [r, r * 0.32],
    ],
    0,
    0,
    0,
    12,
    { kapak: false },
  );
  b.paint('#D7DBDA', { r: 0.5 }).torna(
    [
      [r, r * 0.32],
      [r * 0.55, r * 0.14],
      [0.01, r * 0.06],
    ],
    0,
    0,
    0,
    12,
    { kapak: false },
  );
  b.pop();
  b.sk('celikKoyu').cubuk([0, 0, r * 0.05], [0, 0, r * 0.55], 0.05);
  b.pop();
};
function kule(c, L) {
  const { b, s, g } = c;
  arsa(c, 12.6, 12.6, L > 3 ? 'parkeAcik' : 'parke', 0.8);
  const top = [12, 19, 28, 38, 48.5][L - 1];
  let y;
  c.h = new Yapi();
  // dip yapısı: teknik oda
  b.sk(L > 3 ? 'pano' : 'sivaKrem').prizma(yd(5.6, 3.4, L > 2 ? 0.5 : 0.1, 3, -2.6, -3.9), 0, 3.4, {
    bev: 0.08,
    ustYuzey: L > 2 ? 'cati' : 'membran',
  });
  b.sk('panjur').yuz(1.6, 1.4, -4.2, 1.9, -2.18);
  kapi(b, -1.4, 0.2, -2.2, 0, '#2F6F6E');
  aplik(c, -1.4, 3, -2.2, 0, 2.4, 2.8);
  b.koy(santral(1.6, 1.4, 1.1), -4, 3.4, -4.2);
  if (L === 1) {
    // kare beton gövde + dış merdiven
    b.sk('beton').prizma(yd(3.4, 3.4, 0.25, 2), 0, top, {});
    for (const q of [3.4, 6.6, 9.8]) pencere(b, 0.9, 1.3, 1.705, q, 0.5, Math.PI / 2, { nx: 1, sove: '#E9E6DC', oran: 0.9 });
    yanginMerdiven(b, 0, 1.72, 12, 0, 3);
    b.paint(PAL.brand, { r: 0.5 })
      .cikma(3.42, 0.7, 0.02, 0, top - 1.3, 1.7)
      .cikma(3.42, 0.7, 0.02, 1.7, top - 1.3, 0, Math.PI / 2);
    y = kabin(c, top, 2.7, 3.25, 2.1, 8, { balkon: 1.1, sac: 0.45 });
    radarAnten(c.h, 2.3);
    c.m.radar = { x: 0, y: y + 1.0, z: 0, w: 1.5 };
    b.sk('celikKoyu').cyl(0.12, 0.1, 1, 0, y - 0.1, 0, 8);
    b.cubuk([1.5, y - 0.3, -1], [1.5, y + 3.2, -1], 0.07);
    b.cubuk([-1.6, y - 0.3, -0.7], [-1.6, y + 2.4, -0.7], 0.06);
    g.ikaz(1.5, y + 3.3, -1, 1.7);
  }
  if (L === 2) {
    b.sk('beton', '#DAD6CB').torna(
      [
        [2.35, 0],
        [2.0, 1.2],
        [1.75, top - 2.2],
        [2.3, top - 0.7],
      ],
      0,
      0,
      0,
      20,
      { cu: 5, sv: 2.4, kapak: false },
    );
    for (const q of [3.6, 3.6 + 2.2])
      b.paint(PAL.brand, { r: 0.5 }).torna(
        [
          [1.745, 0],
          [1.73, 1.1],
        ],
        0,
        top - q,
        0,
        20,
        { kapak: false },
      );
    for (let i = 0; i < 5; i++) {
      const a = 0.35 + i * 0.0,
        q = 3 + i * 2.7;
      if (q < top - 5) {
        b.push(0, 0, 0, 0, a, 0);
        pencere(b, 0.5, 1.3, 0, q, 1.93 - i * 0.045, 0, { nx: 1, ny: 1, sove: '#E9E6DC', oran: 0.9, denizlik: false });
        b.pop();
      }
    }
    y = kabin(c, top, 2.9, 3.6, 2.2, 10, { balkon: 1.1, sac: 0.55 });
    radarAnten(c.h, 2.8);
    c.m.radar = { x: 0, y: y + 1.5, z: 0, w: 1.4 };
    b.sk('beyazMetal').cyl(0.28, 0.14, 1.5, 0, y - 0.1, 0, 8);
    b.cubuk([1.9, y - 0.4, -1.1], [1.9, y + 4, -1.1], 0.08);
    b.cubuk([-2, y - 0.4, -0.8], [-2, y + 3, -0.8], 0.07);
    canak(b, -1.2, y + 0.5, 1.5, 0.5, 0.4);
    g.ikaz(1.9, y + 4.1, -1.1, 2);
  }
  if (L === 3) {
    b.sk('beton', '#E3E0D6').torna(
      [
        [3.1, 0],
        [2.4, 2],
        [1.95, 9],
        [1.8, top - 6],
        [2.2, top - 3.2],
        [3.3, top - 0.8],
      ],
      0,
      0,
      0,
      24,
      { cu: 6, sv: 2.6, kapak: false },
    );
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.39,
        x = Math.cos(a),
        z = Math.sin(a),
        R = (q) => 1.9 + 1.5 * Math.max(0, 1 - q / 7) ** 2 + 2.0 * clamp((q - (top - 7)) / 6.4) ** 2;
      let p = 0;
      b.paint('#F6F4EE', { r: 0.5 });
      for (const q of [3, 7, 14, top - 7, top - 4.5, top - 2.5, top - 0.7]) {
        b.cubuk([x * R(p), p, z * R(p)], [x * R(q), q, z * R(q)], 0.26, 0.3);
        p = q;
      }
    }
    b.paint('#38454C', { r: 0.5, e: 1, k: 1 }).pat(P.CAM);
    for (let i = 0; i < 5; i++)
      b.push(0, 0, 0, 0, 0.39 + 0.39, 0)
        .yuz(0.7, 2.4, 0, 6 + i * 3.6, 2.06 - i * 0.05, 0, 1, 2)
        .pop();
    y = kabin(c, top, 3.6, 4.5, 2.6, 14, { balkon: 1.3, sac: 0.7 });
    radarAnten(c.h, 3.6);
    c.m.radar = { x: 0, y: y + 2.2, z: 0, w: 1.3 };
    b.sk('beyazMetal').cyl(0.45, 0.2, 2.2, 0, y - 0.1, 0, 10);
    b.sk('beyaz').torna(
      [
        [0.5, 0],
        [0.72, 0.5],
        [0.62, 1.05],
        [0.3, 1.36],
        [0.01, 1.42],
      ],
      2.3,
      y - 0.5,
      -1.6,
      12,
    );
    b.cubuk([-2.6, y - 0.4, -1.6], [-2.6, y + 5, -1.6], 0.1);
    for (const q of [3, 4]) b.cubuk([-3.1, y + q, -1.6], [-2.1, y + q, -1.6], 0.05);
    canak(b, -1.6, y + 0.5, 2, 0.6, 0.2);
    g.ikaz(-2.6, y + 5.2, -1.6, 2.4);
  }
  if (L === 4) {
    // iki kavisli beton kanat ve aralarında cam çekirdek
    const R = (q) => {
        const t = q / top;
        return 2.7 - 1.35 * Math.sin((Math.min(1, t * 1.25) * Math.PI) / 2) + 2.5 * clamp((t - 0.72) / 0.28) ** 1.8;
      },
      N = 14;
    b.paint('#3B474D', { r: 0.45, e: 1.1, k: 0.8 })
      .pat(P.CAM)
      .prizma(yd(2.1, 2.5, 0.3, 3), 0, top, { hucre: 8, kat: 12, ust: false });
    for (const k of [1, -1]) {
      const G = Array.from({ length: N + 1 }, (_, i) => {
        const q = (top * i) / N,
          r = R(q),
          w = 1.9 + 1.1 * (r - 1.35) * 0.8,
          a = k * r,
          e = k * (r - 0.7),
          P4 = [
            [a, w * 0.55],
            [a * 1.0 - k * 0.12, w * 0.8],
            [e, w],
            [e, -w],
            [a * 1.0 - k * 0.12, -w * 0.8],
            [a, -w * 0.55],
          ];
        return (k > 0 ? P4 : P4.map(([x, z]) => [x, -z])).map(([x, z]) => [x, q, z]);
      });
      b.sk('beton', '#F4F2EB');
      b.pat(P.PANO, 9, 3.2);
      b.izgara(G, { kapali: true, ters: true });
    }
    y = kabin(c, top, 4.0, 5.1, 2.8, 18, { balkon: 1.3, sac: 0.75 });
    radarAnten(c.h, 3.8, true);
    c.m.radar = { x: 0, y: y + 2.4, z: 0, w: 1.1 };
    b.sk('beyazMetal').cyl(0.6, 0.3, 2.3, 0, y - 0.2, 0, 12);
    b.sk('beyaz').torna(
      [
        [0.6, 0],
        [0.95, 0.6],
        [0.85, 1.3],
        [0.42, 1.75],
        [0.01, 1.85],
      ],
      2.7,
      y - 0.6,
      -1.8,
      14,
    );
    b.cubuk([-2.9, y - 0.4, -2], [-2.9, y + 5.6, -2], 0.11);
    for (const q of [3.2, 4.4]) b.cubuk([-3.5, y + q, -2], [-2.3, y + q, -2], 0.06);
    canak(b, -2.2, y + 0.3, 2.1, 0.7, 0.1);
    g.ikaz(-2.9, y + 5.8, -2, 2.6);
  }
  if (L === 5) {
    // heykelsi gövde: eliptik kesit yükselirken burkulur, cam şeritler sarmal çizer
    const N = 26,
      M = 40,
      G = Array.from({ length: N + 1 }, (_, i) => {
        const t = i / N,
          bel = 1 - Math.sin((clamp(t / 0.62) * Math.PI) / 2) * 0.47,
          ac = clamp((t - 0.62) / 0.38) ** 1.9,
          a = lerp(4.1 * bel, 4.7, ac),
          k = lerp(2.55 * bel + 0.15, 4.7, ac),
          tw = t * 2.55;
        return Array.from({ length: M }, (_, j) => {
          const q = (j / M) * TAU,
            x = Math.cos(q) * a,
            z = Math.sin(q) * k;
          return [x * Math.cos(tw) - z * Math.sin(tw), t * top, x * Math.sin(tw) + z * Math.cos(tw)];
        });
      });
    b.izgara(G, {
      kapali: true,
      ters: true,
      u: (j) => j,
      v: (i) => i,
      yuzey: (j) => {
        const q = j % (M / 2);
        if (q >= 8 && q <= 11) b.paint('#EDEBE4', { r: 0.45, e: 1.25, k: 0.85 }).pat(P.CAM);
        else b.paint('#F5F3EC', { r: 0.5 });
      },
    });
    for (const q of [8, 12, 28, 32])
      for (let i = 0; i < N; i++) {
        const A = G[i][q],
          B = G[i + 1][q],
          u = (p) => {
            const l = Math.hypot(p[0], p[2]);
            return [p[0] * (1 + 0.1 / l), p[1], p[2] * (1 + 0.1 / l)];
          };
        b.paint('#FFFFFF', { r: 0.4 }).cubuk(u(A), u(B), 0.22, 0.3);
      }
    // iki katlı kabin: altta seyir balkonu, üstte trafik salonu
    b.paint('#E9ECEA', { r: 0.4, e: 1.1, k: 0.8 })
      .pat(P.CAM)
      .torna(
        [
          [4.75, 0],
          [5.0, 2.7],
        ],
        0,
        top,
        0,
        24,
        { cu: 24, sv: 2.7, kapak: false },
      );
    b.paint('#F6F5F0', { r: 0.42 }).torna(
      [
        [4.6, -0.5],
        [5.35, -0.35],
        [5.45, -0.05],
        [5.3, 0.12],
        [4.7, 0.12],
      ],
      0,
      top,
      0,
      36,
      { kapak: false },
    );
    y = kabin(c, top + 3.5, 4.9, 6.1, 3.0, 24, { sac: 0.55 });
    radarAnten(c.h, 4.4, true);
    c.m.radar = { x: 0, y: y + 2.8, z: 0, w: 1.0 };
    b.sk('beyazMetal').cyl(0.9, 0.35, 2.8, 0, y - 0.3, 0, 14);
    b.sk('beyaz').torna(
      [
        [0.8, 0],
        [1.25, 0.8],
        [1.12, 1.75],
        [0.55, 2.35],
        [0.01, 2.5],
      ],
      3.1,
      y - 0.7,
      -2,
      16,
    );
    b.torna(
      [
        [0.5, 0],
        [0.75, 0.5],
        [0.65, 1],
        [0.3, 1.35],
        [0.01, 1.4],
      ],
      -3.2,
      y - 0.5,
      1.5,
      12,
    );
    b.cubuk([-3.2, y - 0.4, -2.3], [-3.2, y + 6.4, -2.3], 0.12);
    for (const q of [3.6, 5]) b.cubuk([-3.9, y + q, -2.3], [-2.5, y + q, -2.3], 0.06);
    for (const q of [
      [2.4, 2.6],
      [0.6, 3.7],
    ])
      b.cubuk([q[0], y - 0.5, q[1]], [q[0], y + 2.6, q[1]], 0.06);
    g.ikaz(-3.2, y + 6.6, -2.3, 2.8);
    const gen = (q, o) =>
      q.map(([x, y, z]) => {
        const l = Math.hypot(x, z) || 1;
        return [x * (1 + o / l), y, z * (1 + o / l)];
      });
    g.kabuk(
      [0, 3, 6, 9, 12].map((i) => gen(G[i], 0.13).filter((_, j) => j % 2 === 0)),
      '#FFDDA8',
      0.34,
    );
    g.kabuk(
      [25, 22, 19].map((i) => gen(G[i], 0.13).filter((_, j) => j % 2 === 0)),
      '#FFDDA8',
      0.3,
    );
  }
  if (L > 1 && L < 5)
    g.kabuk(
      [
        [2.6, 0.4],
        [2.05, 5],
        [1.9, 11],
      ].map(([q, h]) => daire(L === 3 ? q + 0.75 - h * 0.03 : L === 4 ? q + 0.9 : q, 16).map(([x, z]) => [x, h, z])),
      '#FFDDA8',
      0.22,
    );
  // çevre: çit, park, ağaç, tabela
  s.yazi(L > 2 ? 'GEMİ TRAFİK KULESİ' : 'KULE', 0.5, L > 2 ? 3.2 : 3.6, 1.0, 5.36, 0, { fg: '#FFFFFF', bg: '#1F4E56' });
  b.sk('bordur').slab(L > 2 ? 5.4 : 2.4, 1.35, 0.22, L > 2 ? 3.2 : 3.6, 0.2, 5.2, 0.06);
  tarh(c, 3.6, 2.6, -4.1, 4.4, 0.7);
  agac(c, -4.6, 4.2, 0.72, L > 3 ? 'zeytin' : 'servi', 0.35);
  if (L > 1) agac(c, -3.2, 4.8, 0.62, 'zeytin', 0.35);
  tarh(c, 2, 5.2, 4.9, -3.2, 0.6);
  agac(c, 4.9, -4.7, 0.78, 'servi', 0.35);
  if (L > 2) {
    agac(c, 4.9, -2.2, 0.74, 'servi', 0.35);
    cit(c, 4.9, -1.2, 4.9, -0.9, 0.9, 0.7, 0.35);
  }
  cali(c, 4.8, -3.2, 0.5, '#8A4FB5', 0.35);
  cali(c, -3, 3.8, 0.4, '#D8433B', 0.35);
  if (L < 4) b.koy(araba(ARABA_RENK[L]), 4.2, 0.2, 2.2, Math.PI / 2 + 0.02);
  else {
    b.koy(insan('#2B4C74'), 2.2, 0.2, 4.2);
    b.koy(insan(), 2.8, 0.2, 4.4, 2);
  }
  lamba(c, 5.7, 5.6, 5.5, [Math.PI * 0.75], { r: 4.6 });
  babaLamba(c, -1.2, 5.6);
  g.havuz(0, 0.36, 3.2, 4, PAL.lamp, 0.35);
}
const cKule = {
  kur: kule,
  canli: (o) => {
    const r = o.meta.radar;
    o.hareket.position.set(r.x, r.y, r.z);
    return (dt, t) => {
      o.hareket.rotation.y = -(t * r.w * 1.6) % TAU;
    };
  },
};

// ═════════════════════════════════════════════════════════════ DENİZ FENERİ (lighthouse)
function fener(c, L) {
  const { b, s, g } = c,
    H = [11, 16.5, 23, 30, 37][L - 1],
    R0 = [2.1, 2.5, 2.9, 3.3, 3.6][L - 1],
    R1 = R0 * 0.56; // gövde yüksekliği ve yarıçapları
  // taş rıhtım ve kayalar
  b.sk('tasGri').prizma(yd(12.4, 12.4, 3.4, 6), 0, 0.55, { bev: 0.12, ustYuzey: 'parke' });
  const Rn = rng(7);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + 0.3,
      r = 6.15 + Rn() * 0.35,
      u = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))),
      rk = r * (1 + (0.18 * (1 - u)) / 0.3);
    b.paint(i % 2 ? '#8F8D84' : '#A09D92', { r: 0.95 }).pat(P.YESIL);
    const k = 0.5 + Rn() * 0.3;
    for (const [dx, dy, q] of [
      [0, 0.22, 1],
      [0.55, 0.12, 0.7],
    ]) {
      b.push(Math.cos(a) * rk * 0.985 + dx * Math.sin(a), dy, Math.sin(a) * rk * 0.985 - dx * Math.cos(a), Rn(), Rn() * 6, Rn());
      b.box(k * 1.4 * q, k * 1.1 * q, k * 1.2 * q, 0, 0, 0, k * 0.34 * q);
      b.pop();
    }
  }
  b.sk('tas').torna(
    [
      [R0 + 0.75, 0.5],
      [R0 + 0.7, 1.1],
      [R0 + 0.35, 1.35],
      [R0 + 0.3, 1.5],
    ],
    0,
    0,
    0,
    28,
    { cu: 20, sv: 0.6 },
  );
  // gövde: içbükey konik, kırmızı-beyaz kuşaklar
  const rr = (t) => R1 + (R0 - R1) * (1 - t) ** 1.55,
    bant = [1, 3, 5, 5, 7][L - 1],
    y0 = 1.4;
  const ren = (i) => (L === 1 ? '#F5F2E8' : i % 2 ? '#C8372D' : '#F5F2E8');
  for (let i = 0; i < bant; i++) {
    const n = Math.max(2, Math.round(10 / bant)),
      pr = Array.from({ length: n + 1 }, (_, k) => {
        const t = (i + k / n) / bant;
        return [rr(t), y0 + t * H];
      });
    b.paint(ren(i), { r: 0.6 }).torna(pr, 0, 0, 0, 32, { kapak: false });
  }
  const yT = y0 + H;
  b.paint(L > 1 ? '#F5F2E8' : '#C8372D', { r: 0.55 }); // galeri: konsollar, tabla, korkuluk
  const Rg = R1 + 1.05;
  b.torna(
    [
      [R1, -0.9],
      [R1 + 0.18, -0.7],
      [R1 + 0.45, -0.25],
      [Rg - 0.1, -0.12],
      [Rg, 0],
      [Rg, 0.2],
      [Rg - 0.08, 0.28],
      [R1 * 0.8, 0.28],
    ],
    0,
    yT,
    0,
    32,
    { kapak: false },
  );
  b.sk('dokme');
  const kr = Array.from({ length: 17 }, (_, i) => [Math.cos((i / 16) * TAU) * (Rg - 0.12), yT + 0.28, Math.sin((i / 16) * TAU) * (Rg - 0.12)]);
  b.korkuluk(kr, 1, 0.9, 0.06);
  // fener odası: alt kuşak, cam, mercek, kubbe
  const r = R1 * 0.82,
    hc = 1.5 + L * 0.22,
    yl = yT + 0.28;
  b.paint('#C8372D', { r: 0.45 }).torna(
    [
      [r, 0],
      [r, 0.8],
      [r + 0.08, 0.85],
    ],
    0,
    yl,
    0,
    16,
    { kapak: false },
  );
  b.paint('#F3D98C', { r: 0.12, m: 0.3, e: 2.4 })
    .pat(P.VITRIN)
    .cyl(r * 0.45, r * 0.45, hc - 0.1, 0, yl + 0.85, 0, 12); // mercek
  b.paint('#2B3439', { r: 0.5, m: 0.4 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU,
      q = ((i + 1) / 12) * TAU,
      A = [Math.cos(a) * r, yl + 0.85, Math.sin(a) * r],
      B = [Math.cos(q) * r, yl + 0.85, Math.sin(q) * r],
      up = (p, h) => [p[0], p[1] + h, p[2]];
    b.cubuk(A, up(A, hc), 0.07);
    b.cubuk(up(A, hc * 0.5), up(B, hc * 0.5), 0.05);
  }
  const kb = L > 3 ? '#B9862E' : '#B5342A';
  b.paint(kb, { r: 0.38, m: L > 3 ? 0.75 : 0.1 }).torna(
    [
      [r + 0.32, 0],
      [r + 0.34, 0.14],
      [r * 0.95, 0.42],
      [r * 0.72, 0.85],
      [r * 0.4, 1.2],
      [0.2, 1.36],
      [0.16, 1.62],
    ],
    0,
    yl + 0.85 + hc,
    0,
    24,
    { kapak: false },
  );
  b.paint(kb, { r: 0.4, m: 0.6 }).torna(
    [
      [0.05, 1.5],
      [0.24, 1.72],
      [0.24, 1.9],
      [0.02, 2.1],
    ],
    0,
    yl + 0.85 + hc,
    0,
    12,
  );
  b.sk('dokme').cubuk([0, yl + 2.9 + hc, 0], [0, yl + 4.3 + hc, 0], 0.06);
  b.cubuk([-0.55, yl + 3.7 + hc, 0], [0.55, yl + 3.7 + hc, 0], 0.05);
  b.tri([0.55, yl + 3.5 + hc, 0], [0.95, yl + 3.7 + hc, 0], [0.55, yl + 3.9 + hc, 0]).tri(
    [0.55, yl + 3.5 + hc, 0],
    [0.55, yl + 3.9 + hc, 0],
    [0.95, yl + 3.7 + hc, 0],
  );
  const yI = yl + 0.85 + hc / 2;
  c.m.y = yI;
  g.hale(0, yI, 0, 16, '#FFE2A8', 1.3);
  g.hale(0, yI, 0, 5, '#FFF3D6', 1.2);
  // kapı ve pencereler (sarmal merdiveni izler)
  b.sk('tas').cikma(1.7, 2.9, 0.5, 0, 1.45, R0 + 0.0);
  b.paint('#1F5C63', { r: 0.5 }).cikma(1.05, 2.15, 0.06, 0, 1.6, R0 + 0.5);
  b.sk('betonDuz');
  basamak(b, 2.2, 3, 0, 0.55, R0 + 1.4, 0, 0.16, 0.3);
  g.havuz(0, 0.7, R0 + 1.9, 3.2, PAL.lamp, 0.5);
  g.hale(0, 3.05, R0 + 0.75, 1.6, PAL.lamp, 0.6);
  b.paint(PAL.lamp, { r: 0.4, e: 5 }).box(0.22, 0.22, 0.2, 0, 3.05, R0 + 0.6);
  const np = 2 + L;
  for (let i = 0; i < np; i++) {
    const t = (i + 0.9) / (np + 0.4),
      a = 0.15 + i * 0.62,
      R = rr(t);
    b.push(0, 0, 0, 0, a, 0);
    pencere(b, 0.62, 1.05, 0, y0 + t * H, R - 0.02, 0, { nx: 2, ny: 2, sove: '#E2D8C2', pay: 0.14, oran: 0.9, e: 1.3 });
    b.pop();
  }
  g.kabuk(
    [0, 0.25, 0.5, 0.8].map((t) => daire(rr(t) + 0.06, 18).map(([x, z]) => [x, y0 + t * H, z])),
    '#FFE0B0',
    0.42,
  );
  g.kabuk(
    [
      [R1 + 0.06, yT - 2.6],
      [R1 + 0.06, yT - 1],
    ]
      .reverse()
      .map(([q, y]) => daire(q, 18).map(([x, z]) => [x, y, z])),
    '#FFE0B0',
    0.3,
  );
  // fenerci evi, bahçe
  if (L > 1) {
    const X = -3.7,
      Z = -3.2;
    b.sk('sivaBeyaz').prizma(yd(3.9, 4.6, 0.05, 1, X, Z), 0.4, 3.3, { ust: false });
    b.push(X, 3.2, Z, 0, Math.PI / 2, 0);
    kirmaCati(b, 5.3, 4.6, 1.5, 0, 0, 0);
    b.pop();
    pencere(b, 0.8, 1.15, X - 0.9, 2.1, Z + 2.3, 0, { sove: '#E2D8C2', kepenk: '#1F5C63', oran: 1 });
    kapi(b, X + 0.75, 0.55, Z + 2.3, 0, '#1F5C63', 0.9, 2);
    b.slab(0.55, 1.3, 0.55, X - 0.9, 4, Z - 0.8, 0.04);
  }
  if (L > 2) {
    agac(c, 4.1, -3.7, 0.62, 'cam', 0.55);
    cali(c, -4.6, 1.2, 0.5, '#5C8B3C', 0.5);
    cali(c, -4.1, 2.1, 0.42, '#D8433B', 0.5);
  }
  if (L > 3) {
    agac(c, 4.6, 2.9, 0.5, 'zeytin', 0.55);
    s.yazi('DENİZ FENERİ', 0.42, 3.1, 1.25, 4.72, 0.35, { fg: '#FFFFFF', bg: '#1F4E56' });
    b.push(3.1, 0.5, 4.6, 0, 0.35, 0);
    b.sk('tasGri').slab(2.9, 1.1, 0.2, 0, 0, 0);
    b.pop();
  }
  gonder(c, 3.6, 3.9 - (L > 3 ? 1.6 : 0), 6.5, ['tr'], 0.55, 1.7);
  babaLamba(c, -1.8, 5.2, 0.55);
  if (L > 4) {
    b.sk('beyaz').korkuluk(
      Array.from({ length: 13 }, (_, i) => {
        const a = -0.5 + (i / 12) * 4.2;
        return [Math.cos(a) * 5.7, 0.55, Math.sin(a) * 5.7];
      }),
      0.9,
      2.4,
      0.07,
    );
    b.koy(insan('#2B4C74'), 1.9, 0.55, 4.4, 1);
    b.koy(insan('#E3B23A'), 2.6, 0.55, 5, 2);
  }
  // dönen huzme: karşılıklı iki koni, hafif aşağı
  c.gh = new Isik();
  const D = [70, 85, 100, 118, 135][L - 1];
  for (const k of [1, -1]) {
    c.gh.huzme([0, 0, 0], [k * 0.9994, -0.034, 0], D, 0.5, D * 0.075, '#FFE7B5', 0.2);
    c.gh.huzme([0, 0, 0], [k * 0.9994, -0.034, 0], D * 0.5, 0.4, D * 0.02, '#FFF6DE', 0.3);
  }
}
const cFener = {
  kur: fener,
  canli: (o) => {
    o.isikHareket.position.y = o.meta.y;
    o.isikHareket.frustumCulled = false;
    return (dt, t, env) => {
      o.isikHareket.rotation.y = -(t * 0.52) % TAU;
      o.isikHareket.visible = !env || env.night > 0.1;
    };
  },
};

// ═════════════════════════════════════════════════════════════ RÜZGÂR TÜRBİNİ (wind)
/** Gerçek kanat: NACA kesiti, uca doğru incelen veter, burulma ve öne eğim */
function kanat(b, R, ist = 15) {
  const K = 9,
    prof = (m, q) => {
      const x = 0.5 - 0.5 * Math.cos(q * Math.PI),
        y = 5 * m * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
      return [x, y];
    };
  const G = [];
  for (let i = 0; i <= ist; i++) {
    const t = i / ist,
      tt = t ** 1.15,
      kok = clamp(1 - t / 0.16),
      vet = R * lerp(lerp(0.098, 0.022, clamp((t - 0.16) / 0.84) ** 0.85), 0.052, kok ** 1.4) * (t > 0.97 ? 0.45 : 1),
      kal = lerp(lerp(0.3, 0.13, clamp((t - 0.12) / 0.5)), 1, kok ** 1.5),
      tw = lerp(0.36, -0.02, clamp(t / 0.9) ** 0.55),
      y = R * (0.045 + 0.955 * tt),
      on = R * 0.035 * t * t,
      s = []; // kök dairesel, sonra kanat kesiti
    for (let k = 0; k < K * 2; k++) {
      const ust = k <= K,
        q = ust ? 1 - k / K : (k - K) / K;
      let [x, yy] = prof((kal * 0.5) / 0.5, q);
      if (kok > 0) {
        const a = Math.PI * (ust ? k / K : 1 + (k - K) / K);
        x = lerp(x, 0.5 + 0.5 * Math.cos(a), kok);
        yy = lerp(yy, 0.5 * Math.sin(a) * (ust ? 1 : -1), kok);
      }
      const cx = (x - 0.3) * vet,
        cy = (ust ? yy : -yy) * vet;
      s.push([cx * Math.cos(tw) - cy * Math.sin(tw), y, on + cx * Math.sin(tw) + cy * Math.cos(tw)]);
    }
    G.push(s);
  }
  b.izgara(G, { kapali: true, ters: true });
}
function turbin(c, L) {
  const { b, s, g } = c,
    H = [32, 40, 50, 59, 68][L - 1],
    R = [13, 17, 21, 24, 27][L - 1],
    r0 = 1.05 + L * 0.18,
    r1 = r0 * 0.56,
    zN = 1.5 + L * 0.22;
  c.h = new Yapi();
  arsa(c, 12.4, 12.4, L > 2 ? 'cakil' : 'parke', 2.4);
  b.sk('betonDuz').prizma(daire(r0 + 1.3, 28), 0.1, 0.55, { bev: 0.1 });
  const N = 6;
  for (let i = 0; i < N; i++) {
    const f = (t) => lerp(r0, r1, t ** 0.9),
      a = i / N,
      e = (i + 1) / N;
    b.paint('#F3F3EF', { r: 0.38 }).torna(
      [
        [f(a), a * H],
        [f(e), e * H - 0.06],
      ],
      0,
      0.5,
      0,
      28,
      { kapak: false },
    );
    b.paint('#D3D6D5', { r: 0.5, m: 0.2 }).torna(
      [
        [f(e) + 0.035, e * H - 0.1],
        [f(e) + 0.035, e * H + 0.04],
      ],
      0,
      0.5,
      0,
      28,
      { kapak: false },
    );
  }
  for (const [q, col] of L > 2
    ? [
        [0.9, PAL.brand],
        [2.0, PAL.brand],
      ]
    : [[0.9, PAL.brand]]) {
    const t = q / H;
    b.paint(col, { r: 0.45 }).torna(
      [
        [lerp(r0, r1, t ** 0.9) + 0.025, 0],
        [lerp(r0, r1, ((q + 0.5) / H) ** 0.9) + 0.025, 0.5],
      ],
      0,
      0.5 + q + 3.2,
      0,
      28,
      { kapak: false },
    );
  }
  // kapı, merdiven, trafo
  b.paint('#D9DCDB', { r: 0.5 }).cikma(1.15, 2.4, 0.25, 0, 2.6, r0 - 0.12);
  b.paint('#2F6F6E', { r: 0.5 }).cikma(0.8, 1.95, 0.04, 0, 2.5, r0 + 0.13);
  b.sk('izgara').slab(1.6, 0.1, 1.1, 0, 1.35, r0 + 0.6);
  b.push(0, 0, 0);
  for (let i = 0; i < 5; i++) b.sk('izgara').slab(1.1, 0.06, 0.28, 0, 0.35 + i * 0.2, r0 + 2.4 - i * 0.28);
  b.sk('sari')
    .korkuluk(
      [
        [-0.8, 1.45, r0 + 0.1],
        [-0.8, 1.45, r0 + 1.15],
      ],
      1,
      1,
    )
    .korkuluk(
      [
        [0.8, 1.45, r0 + 0.1],
        [0.8, 1.45, r0 + 1.15],
      ],
      1,
      1,
    );
  b.sk('sari')
    .cubuk([0.55, 2.4, r0 + 1.15], [0.55, 1.35, r0 + 2.6], 0.07)
    .cubuk([-0.55, 2.4, r0 + 1.15], [-0.55, 1.35, r0 + 2.6], 0.07);
  b.pop();
  b.sk('beton').slab(3.2, 0.2, 2.4, -3.9, 0.2, -3.4, 0.05);
  b.sk('panjur', '#6E8B74').slab(2.5, 2, 1.7, -3.9, 0.4, -3.4, 0.08);
  b.paint('#5D7863', { r: 0.5 }).slab(2.7, 0.18, 1.9, -3.9, 2.4, -3.4, 0.05);
  b.paint(PAL.paintYellow, { r: 0.5 }).tri([-4.3, 1.2, -2.53], [-3.5, 1.2, -2.53], [-3.9, 1.95, -2.53]);
  aplik(c, 0, 4.35, r0 - 0.03, 0, 2.6, 3.6);
  if (L > 1) {
    b.sk('sac').slab(2.4, 2.3, 1.8, 3.9, 0.2, -3.6, 0.08);
    kapi(b, 3.9, 0.2, -2.7, 0, '#56626A');
  }
  if (L > 2) {
    tarh(c, 3.4, 2.2, -4, 3.9, 0.8);
    agac(c, -4.4, 3.8, 0.55, 'zeytin', 0.35);
    cali(c, -3.1, 4.2, 0.45, '#8FA070', 0.35);
    cali(c, -3.6, 3.3, 0.4, '#8A4FB5', 0.35);
  }
  if (L > 3) {
    tarh(c, 2.2, 2.2, 4.2, 4, 0.8);
    agac(c, 4.2, 4, 0.6, 'servi', 0.35);
  }
  b.sk('galvaniz').korkuluk(
    [
      [-5.6, 0.2, -1.6],
      [-5.6, 0.2, -5.6],
      [5.6, 0.2, -5.6],
      [5.6, 0.2, -1.6],
    ],
    1.6,
    2.4,
    0.06,
  );
  b.sk('ikaz');
  for (const q of [-1.3, 1.3]) b.cyl(0.11, 0.11, 0.9, q, 0.2, r0 + 3.1, 7);
  // makine dairesi (nasel): yumuşak yumurta gövde
  const nl = [3.6, 4.6, 5.8, 6.6, 7.6][L - 1],
    nr = [0.95, 1.15, 1.4, 1.6, 1.85][L - 1],
    yH = H + 0.5 + nr * 0.82;
  const G = [];
  const nk = 12;
  for (let i = 0; i <= nk; i++) {
    const t = i / nk,
      z = zN - 0.1 - t * nl,
      f = L < 3 ? Math.min(1, 0.78 + t * 1.6) * (t > 0.92 ? 0.86 : 1) : Math.sin(Math.PI * clamp(0.24 + t * 0.7)) ** 0.62,
      w = nr * f,
      h = nr * f * 1.02;
    G.push(
      Array.from({ length: 20 }, (_, j) => {
        const a = (j / 20) * TAU,
          p = L < 3 ? 0.5 : 0.8,
          cx = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** p,
          sy = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** p;
        return [cx * w, yH + sy * h, z];
      }),
    );
  }
  b.paint('#F3F3EF', { r: 0.35 }).izgara(G, { kapali: true, ters: true });
  const e = G[nk];
  for (let j = 0; j < 20; j++) {
    const k = (j + 1) % 20;
    b.tri([0, yH, e[0][2] - 0.02], e[k], e[j]);
  }
  b.paint(PAL.brand, { r: 0.42 });
  for (const k of [1, -1])
    b.push(0, 0, 0)
      .yuz(nl * 0.5, 0.24, k * (nr * 1.0 + 0.015), yH - nr * 0.12, zN - nl * 0.52, (k * Math.PI) / 2)
      .pop();
  b.paint('#F3F3EF', { r: 0.4 }).torna(
    [
      [r1 + 0.02, 0],
      [r1 + 0.16, 0.35],
      [nr * 0.7, 0.9],
    ],
    0,
    H + 0.1,
    0,
    24,
    { kapak: false },
  );
  b.sk('celikKoyu').cubuk([0, yH + nr * 0.8, -nl * 0.55], [0, yH + nr + 1.4, -nl * 0.55], 0.07);
  b.cubuk([-0.4, yH + nr + 1.2, -nl * 0.55], [0.4, yH + nr + 1.2, -nl * 0.55], 0.05);
  if (L > 3)
    b.sk('sari').korkuluk(
      [
        [-nr * 0.6, yH + nr * 0.92, -nl * 0.3],
        [nr * 0.6, yH + nr * 0.92, -nl * 0.3],
        [nr * 0.6, yH + nr * 0.82, -nl * 0.62],
        [-nr * 0.6, yH + nr * 0.82, -nl * 0.62],
        [-nr * 0.6, yH + nr * 0.92, -nl * 0.3],
      ],
      0.9,
      1.3,
      0.06,
    );
  g.ikaz(0, yH + nr + 0.6, -nl * 0.3, 3.4, 0.2);
  s.yazi('R' + L, 0.9, 0, 5.8, r0 * 0.97 + 0.06, 0, { fg: '#56626A', is: 0 });
  // rotor
  const h = c.h,
    rb = nr * 0.62;
  h.paint('#F3F3EF', { r: 0.35 });
  h.push(0, 0, 0, Math.PI / 2, 0, 0);
  h.torna(
    [
      [rb, -0.1],
      [rb * 1.02, rb * 0.5],
      [rb * 0.82, rb * 1.15],
      [rb * 0.45, rb * 1.6],
      [0.01, rb * 1.75],
    ],
    0,
    0,
    0,
    24,
    { kapak: false },
  );
  h.pop();
  for (let i = 0; i < 3; i++) {
    h.push(0, 0, rb * 0.55, 0, 0, (i * TAU) / 3);
    h.paint('#F5F5F1', { r: 0.33 });
    kanat(h, R);
    h.pop();
  }
  c.m.rotor = { y: yH, z: zN, R };
  c.m.boy = yH + R;
}
const cTurbin = {
  kur: turbin,
  canli: (o) => {
    const m = o.meta.rotor,
      r = o.hareket;
    r.position.set(0, m.y, m.z);
    r.rotation.z = 0.35;
    let w = 0.3;
    return (dt, t, env) => {
      const hedef = ((0.12 + 1.5 * (env ? env.wind : 0.4)) * 15) / m.R;
      w += (hedef - w) * Math.min(1, dt * 0.5);
      r.rotation.z = (r.rotation.z - w * dt) % TAU;
    };
  },
};

// ═════════════════════════════════════════════════════════════ PROJEKTÖR DİREĞİ (mast)
function direk(c) {
  const { b, g } = c,
    H = 35;
  b.sk('betonDuz').prizma(yd(2, 2, 0.3, 3), 0, 0.75, { bev: 0.1 });
  b.sk('ikaz').prizma(yd(2.04, 2.04, 0.3, 3), 0.15, 0.5, { ust: false });
  b.paint('#C3CACC', { r: 0.4, m: 0.6 }).torna(
    [
      [0.42, 0],
      [0.33, 12],
      [0.25, 24],
      [0.17, H - 0.6],
    ],
    0,
    0.7,
    0,
    12,
    { kapak: false },
  );
  b.paint('#8C959A', { r: 0.5, m: 0.5 }).torna(
    [
      [0.6, 0],
      [0.6, 0.12],
      [0.42, 0.14],
    ],
    0,
    0.75,
    0,
    12,
    { kapak: false },
  );
  b.paint('#5A666B', { r: 0.5 }).cikma(0.34, 1.1, 0.1, 0, 1.9, 0.39);
  for (const q of [12, 24])
    b.torna(
      [
        [0.36 - q * 0.0045, 0],
        [0.36 - q * 0.0045, 0.3],
      ],
      0,
      0.7 + q,
      0,
      12,
      { kapak: false },
    );
  b.sk('galvaniz');
  const R = 1.8,
    y = H + 0.2,
    n = 10;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU,
      e = ((i + 1) / n) * TAU,
      ca = Math.cos(a),
      sa = Math.sin(a);
    b.cubuk([ca * R, y, sa * R], [Math.cos(e) * R, y, Math.sin(e) * R], 0.12);
    if (i % 2 === 0) b.cubuk([0, y + 0.15, 0], [ca * R, y, sa * R], 0.09);
    b.push(ca * R, y - 0.1, sa * R, 0, -a, 0);
    b.push(0.22, -0.12, 0, 0, 0, -0.62);
    b.paint('#56626A', { r: 0.45, m: 0.4 }).box(0.62, 0.16, 0.62, 0, 0.1, 0, 0.04);
    b.paint('#FFEBC8', { r: 0.3, e: 7 }).box(0.52, 0.05, 0.52, 0, 0, 0);
    b.pop();
    b.pop();
    g.hale(ca * (R + 0.35), y - 0.3, sa * (R + 0.35), 4.6, '#FFE6BE', 0.5);
  }
  b.paint('#8C959A', { r: 0.4, m: 0.6 }).torna(
    [
      [0.3, -0.5],
      [0.42, -0.1],
      [0.42, 0.3],
      [0.1, 0.7],
      [0.05, 2.2],
    ],
    0,
    y,
    0,
    10,
    { kapak: false },
  );
  g.ikaz(0, y + 2.4, 0, 2.2, 0.5);
  g.hale(0, y - 0.2, 0, 20, '#FFE0B0', 0.28);
  g.havuz(0, 0.16, 0, 40, '#FFDDAA', 0.42);
  g.havuz(0, 0.2, 0, 15, '#FFDDAA', 0.22);
}

// ═════════════════════════════════════════════════════════════ LİMAN BAHÇESİ (park)
/** Tarihî gemi çapası (amiral çapası) */
function capa(b, x, y, z, s, ry = 0) {
  b.push(x, y, z, 0, ry, 0, s);
  b.sk('dokme', '#2E3A40');
  b.cubuk([0, 0.4, 0], [0, 4.1, 0], 0.3, 0.26);
  const pts = Array.from({ length: 9 }, (_, i) => {
    const a = Math.PI * (1.12 + (i / 8) * 0.76);
    return [Math.cos(a) * 1.75, 2.15 + Math.sin(a) * 1.75, 0];
  });
  for (let i = 0; i < 8; i++) b.cubuk(pts[i], pts[i + 1], 0.3 - Math.abs(i - 3.5) * 0.03, 0.3);
  for (const k of [1, -1]) {
    const p = k > 0 ? pts[8] : pts[0];
    b.push(p[0], p[1], 0, 0, 0, k * -0.45);
    b.prizma(
      [
        [-0.42, -0.3],
        [0.42, -0.3],
        [0.0, 0.5],
      ],
      -0.12,
      0.12,
      {},
    );
    b.box(0.5, 0.7, 0.55, 0, 0.12, 0, 0.1);
    b.pop();
  }
  b.sk('ahsap', '#7B5636').cubuk([0, 3.6, -1.5], [0, 3.6, 1.5], 0.3);
  b.sk('dokme', '#2E3A40');
  for (const q of [-1.1, -0.5, 0.5, 1.1]) b.box(0.34, 0.34, 0.08, 0, 3.6, q);
  b.push(0, 4.42, 0);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU,
      e = ((i + 1) / 8) * TAU;
    b.cubuk([Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0], [Math.cos(e) * 0.36, Math.sin(e) * 0.36, 0], 0.12);
  }
  b.pop();
  b.pop();
}
const bank = (c, x, z, ry, y = 0.2) => {
  const b = c.b;
  b.push(x, y, z, 0, ry, 0);
  b.sk('dokme');
  for (const q of [-0.8, 0.8]) {
    b.box(0.08, 0.45, 0.5, q, 0.22, 0);
    b.cubuk([q, 0.45, -0.2], [q, 0.95, -0.32], 0.07);
  }
  b.sk('ahsap');
  b.box(2, 0.07, 0.5, 0, 0.47, 0.02);
  b.box(2, 0.36, 0.06, 0, 0.78, -0.27, 0, 0, 0, -0.18);
  b.pop();
};
function bahce(c, L) {
  const { b, s, g } = c;
  arsa(c, 12.6, 12.6, L > 1 ? 'parkeAcik' : 'parke', 1.4);
  const K = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ];
  // dört çeyrek çim ada, ortada yuvarlak meydan
  K.forEach(([sx, sz]) => {
    const R = L > 2 ? 3.1 : 2.4,
      yol = 0.75; // meydan yarıçapı, yarım yol genişliği
    const kenar = Array.from({ length: 7 }, (_, k) => {
      const a = ((k / 6) * Math.PI) / 2;
      return [sx * Math.max(yol, Math.cos(a) * R), sz * Math.max(yol, Math.sin(a) * R)];
    });
    const kose = Array.from({ length: 5 }, (_, k) => {
      const a = (Math.PI / 2) * (1 - k / 4);
      return [sx * (4.6 + Math.cos(a)), sz * (4.6 + Math.sin(a))];
    });
    const poly = [...kenar, [sx * yol, sz * 5.6], ...kose, [sx * 5.6, sz * yol]];
    b.sk('bordur').prizma(poly, 0.1, 0.36, { bev: 0.05 });
    b.sk('cim').prizma(
      poly.map(([x, z]) => [lerp(x, sx * 3.6, 0.06), lerp(z, sz * 3.6, 0.06)]),
      0.3,
      0.42,
      { yan: false },
    );
  });
  // merkez: çapa anıtı (1-2), fıskiye (3+), çapa öne alınır
  if (L < 3) {
    b.sk('tas').prizma(yd(2.6, 1.9, 0.2, 2), 0.15, 0.95, { bev: 0.1 });
    b.prizma(yd(2, 1.3, 0.15, 2), 0.9, 1.35, { bev: 0.08 });
    capa(b, 0, 1.25, 0, 0.74, 0.3);
    b.sk('pirinc').cikma(0.9, 0.4, 0.03, 0, 0.62, 0.95);
    g.havuz(0, 0.38, 0.9, 2.8, PAL.lamp, 0.4);
    g.yikama(2.6, 3.6, 0, 1.2, 0.5, 0, PAL.lamp, 0.25);
  } else {
    b.sk('tas').torna(
      [
        [2.3, 0],
        [2.3, 0.5],
        [2.2, 0.62],
        [1.95, 0.62],
        [1.92, 0.3],
      ],
      0,
      0.15,
      0,
      28,
      { cu: 20, sv: 0.5, kapak: false },
    );
    b.sk('su').torna(
      [
        [1.95, 0],
        [0.01, 0.001],
      ],
      0,
      0.6,
      0,
      28,
      { kapak: false },
    );
    b.sk('tas', '#E9E4D8').torna(
      [
        [0.55, 0],
        [0.3, 0.4],
        [0.24, 1.2],
        [0.4, 1.35],
        [1.05, 1.62],
        [1.1, 1.75],
        [0.95, 1.72],
        [0.3, 1.6],
      ],
      0,
      0.55,
      0,
      20,
      { kapak: false },
    );
    if (L > 3)
      b.torna(
        [
          [0.22, 1.6],
          [0.16, 2.2],
          [0.55, 2.45],
          [0.58, 2.55],
          [0.1, 2.5],
        ],
        0,
        0.55,
        0,
        16,
        { kapak: false },
      );
    b.sk('su', '#CFEFF2');
    const hy = L > 3 ? 3.0 : 2.2;
    for (const [n, r0, y0, yt, r1, y1] of [
      [10, 0.05, hy, 0.75, 1.0, L > 3 ? 2.4 : 2.2],
      [12, 0.95, 2.2, 0.1, 1.55, 0.62],
    ])
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU,
          ca = Math.cos(a),
          sa = Math.sin(a);
        let p = [ca * r0, y0, sa * r0];
        for (let k = 1; k <= 4; k++) {
          const t = k / 4,
            r = lerp(r0, r1, t),
            y = lerp(y0, y1, t) + 4 * yt * t * (1 - t),
            q = [ca * r, y, sa * r];
          b.cubuk(p, q, 0.06);
          p = q;
        }
      }
    g.havuz(0, 0.72, 0, 2.4, '#8FE3E8', 0.6);
    g.hale(0, 2, 0, 5, '#BDEFF2', 0.3);
    b.sk('tas').prizma(yd(2, 1.4, 0.15, 2, 0, 4.6), 0.15, 0.8, { bev: 0.08 });
    capa(b, 0, 0.72, 4.6, 0.56, 0.35);
    g.havuz(0, 0.36, 5, 2, PAL.lamp, 0.4);
  }
  // ağaç, çiçek, bank, lamba
  agac(c, -4, -3.9, 0.92, 'cinar', 0.4);
  agac(c, 4.1, -4.1, 1, 'cam', 0.4);
  agac(c, 4.5, 4.4, 0.52, 'zeytin', 0.4);
  if (L > 1) {
    agac(c, -4.6, 4.4, 0.6, 'servi', 0.4);
    agac(c, -1.7, -5, 0.66, 'servi', 0.4);
    agac(c, 1.7, -5, 0.66, 'servi', 0.4);
  }
  const CC = ['#D8433B', '#F2B417', '#8A4FB5', '#F4F3EE', '#F0781E'];
  for (let i = 0; i < 4 + L * 3; i++) {
    const [sx, sz] = K[i % 4],
      a = 0.35 + ((i * 0.618) % 1) * 0.85,
      R = (L > 2 ? 3.1 : 2.4) + 0.55;
    cali(c, sx * Math.cos(a) * R, sz * Math.sin(a) * R, 0.3 + (i % 3) * 0.05, CC[i % 5], 0.38);
  }
  for (const [x, z, r] of [
    [-2.6, 0.0, Math.PI / 2],
    [2.6, 0.0, -Math.PI / 2],
  ])
    L < 3 ? bank(c, x * 0.95, z, r) : bank(c, x * 1.75, z, -r * -1);
  if (L > 1) {
    cit(c, -5.6, -5.6, -1.2, -5.6, 0.5, 0.8, 0.35);
    cit(c, 1.2, -5.6, 5.6, -5.6, 0.5, 0.8, 0.35);
    cit(c, -5.6, -5.2, -5.6, -1.2, 0.5, 0.8, 0.35);
  }
  for (const [x, z] of L > 1
    ? [
        [1.15, 1.15],
        [-1.15, -1.15],
        [-1.15, 1.15],
        [1.15, -1.15],
      ]
    : [[1.5, 1.2]]) {
    const q = L > 2 ? 2.35 : 1.35;
    b.sk('dokme').cyl(0.07, 0.05, 3, x * q, 0.4, z * q, 6, false);
    b.cyl(0.15, 0.1, 0.4, x * q, 0.4, z * q, 6);
    b.paint('#FFE2B0', { r: 0.4, e: 4 }).torna(
      [
        [0.1, 0],
        [0.21, 0.16],
        [0.2, 0.34],
        [0.02, 0.46],
      ],
      x * q,
      3.4,
      z * q,
      8,
    );
    g.hale(x * q, 3.65, z * q, 2.4, PAL.lamp, 0.6);
    g.havuz(x * q, 0.5, z * q, 3.6, PAL.lamp, L > 1 ? 0.24 : 0.4);
  }
  if (L > 3) {
    // çardak: begonvil sarılı pergola
    b.sk('ahsap', '#EFE9DC');
    for (const x of [-2.6, 0, 2.6]) for (const z of [-5.0, -3.4]) b.slab(0.2, 2.7, 0.2, x, 0.2, z, 0.02);
    for (const z of [-5.0, -3.4]) b.box(6.4, 0.24, 0.16, 0, 2.95, z, 0.03);
    for (let i = 0; i < 11; i++) b.box(0.1, 0.18, 2.4, -3 + i * 0.6, 3.12, -4.2);
    for (const [x, z, r, h] of [
      [-2.4, -4.6, 0.8, '#A0439B'],
      [-1.2, -4.0, 0.75, '#5C8B3C'],
      [0.2, -4.5, 0.85, '#B14FA6'],
      [1.6, -4.1, 0.75, '#6E9A45'],
      [2.6, -4.6, 0.8, '#A0439B'],
      [-2.9, -3.5, 0.5, '#B14FA6'],
    ])
      kume(b, x, 3.25, z, r, 0.3, r * 0.8, h, Math.round(x * 9 + 40), 8, h[1] === '5' || h[1] === '6' ? P.YESIL : P.CICEK);
    bank(c, -1.2, -4.4, 0);
    bank(c, 1.3, -4.4, 0);
    g.havuz(0, 0.36, -4, 3.4, PAL.lamp, 0.35);
  }
  if (L > 4) {
    // rüzgâr gülü döşeme, çay köşkü, gölge yelkeni
    const gul = bolge('gul', 256, 256, (x) => {
      x.translate(130, 128);
      x.fillStyle = '#EDE7D8';
      x.beginPath();
      x.arc(0, 0, 122, 0, TAU);
      x.fill();
      x.lineWidth = 5;
      x.strokeStyle = '#1F4E56';
      x.stroke();
      x.beginPath();
      x.arc(0, 0, 100, 0, TAU);
      x.stroke();
      for (let i = 0; i < 16; i++) {
        x.save();
        x.rotate((i * TAU) / 16);
        const r = i % 4 === 0 ? 98 : i % 2 === 0 ? 78 : 56;
        for (const k of [1, -1]) {
          x.fillStyle = k > 0 ? (i % 4 ? '#1F4E56' : '#F0781E') : '#FFFFFF';
          x.beginPath();
          x.moveTo(0, 0);
          x.lineTo(k * r * 0.16, -r * 0.28);
          x.lineTo(0, -r);
          x.fill();
        }
        x.restore();
      }
    });
    s.yerLevha(gul, 6.1, 6.1, 0, 0.27, 0);
    const sk = '#F0781E';
    b.sk('beyazMetal');
    const T = [
      [4.9, 3.4, -0.6],
      [5.4, 2.5, 2.2],
      [3.1, 3.7, 1.6],
    ];
    T.forEach((p) => b.cubuk([p[0], 0.2, p[2]], [p[0], p[1] + 0.3, p[2]], 0.12));
    b.paint(sk, { r: 0.7 });
    const C = [4.35, 2.75, 1.05],
      ed = (p, q) => [((p[0] + q[0]) / 2) * 0.72 + C[0] * 0.28, ((p[1] + q[1]) / 2) * 0.72 + C[1] * 0.28, ((p[2] + q[2]) / 2) * 0.72 + C[2] * 0.28];
    for (let i = 0; i < 3; i++) {
      const p = T[i],
        q = T[(i + 1) % 3],
        m = ed(p, q);
      for (const [u, v] of [
        [p, m],
        [m, q],
      ]) {
        b.tri(C, u, v);
        b.tri(C, v, u);
      }
    }
    b.paint('#1F4E56', { r: 0.5 }).prizma(yd(1.9, 1.6, 0.25, 2, -4.7, 1.0), 0.2, 1.25, { ustYuzey: 'ahsap' });
    b.paint('#F4F3EE', { r: 0.5, e: 1.6, k: 1 })
      .pat(P.CAM)
      .prizma(yd(1.7, 1.4, 0.2, 2, -4.7, 1.0), 1.25, 2.3, { ust: false, hucre: 8 });
    b.paint(sk, { r: 0.5 }).prizma(yd(2.5, 2.1, 0.3, 3, -4.7, 1.0), 2.3, 2.55, { bev: 0.1, alt: true });
    s.yazi('ÇAY', 0.5, -4.7, 1.7, 2.12 - 0.2 + 0.02, 0, { fg: '#F4F3EE', bg: '#1F4E56', is: 1.2 });
    b.koy(insan('#2B4C74'), -3.6, 0.2, 1.6, 1);
    b.koy(insan('#A5302A'), 2.9, 0.2, 2.2, 3);
    b.koy(insan('#E3B23A'), 1.6, 0.2, 3.1, 2);
  }
}

// ═════════════════════════════════════════════════════════════ ÇEKİCİ GARAJI / ŞARJ MERKEZİ (garage)
/** Güneş panelli gölgelik: Y kolonlar, ince beyaz makas, altında ışık şeridi */
function golgelik(c, x, z, w, d, h, kol = 3, gunes = true) {
  const { b, g } = c,
    eg = 0.09;
  b.push(x, 0, z);
  const n = kol;
  for (let i = 0; i < n; i++) {
    const q = -w / 2 + (w * (i + 0.5)) / n;
    b.sk('beyazMetal');
    b.cubuk([q, 0.2, -d * 0.32], [q, h * 0.55, -d * 0.3], 0.26);
    b.cubuk([q, h * 0.52, -d * 0.3], [q, h + 0.1, -d * 0.46], 0.18);
    b.cubuk([q, h * 0.52, -d * 0.3], [q, h - 0.2, d * 0.42], 0.18);
    b.sk('bordur').prizma(yd(0.8, 0.8, 0.2, 2, q, -d * 0.32), 0.15, 0.5, { bev: 0.06 });
  }
  b.push(0, h, 0, eg, 0, 0);
  b.sk('beyazMetal').prizma(yd(w, d, 0.35, 3), 0, 0.22, { bev: 0.07, alt: true });
  if (gunes) b.sk('gunes').prizma(yd(w - 0.5, d - 0.5, 0.05, 1), 0.22, 0.28, {});
  b.paint('#FFE7C2', { r: 0.4, e: 4 }).box(w - 1, 0.04, 0.16, 0, -0.03, 0);
  b.pop();
  g.havuz(0, 0.4, 0, w * 0.56, '#FFE4BE', 0.42, d * 0.85);
  b.pop();
}
/** Hızlı şarj ünitesi */
const sarjUnit = (c, x, z, ry = 0) => {
  const b = c.b;
  b.push(x, 0.22, z, 0, ry, 0);
  b.sk('bordur').slab(1, 0.16, 0.8, 0, 0, 0, 0.04);
  b.sk('beyaz').slab(0.62, 1.9, 0.42, 0, 0.16, 0, 0.1);
  b.paint('#173038', { r: 0.2 }).yuz(0.42, 0.5, 0, 1.55, 0.215);
  b.paint('#4CE58F', { r: 0.4, e: 3 }).yuz(0.46, 0.06, 0, 1.18, 0.216);
  b.sk('siyah').cubuk([0.3, 1.3, 0.1], [0.5, 0.5, 0.5], 0.06).cubuk([0.5, 0.5, 0.5], [0.3, 0.35, 0.9], 0.06);
  b.pop();
  c.g.hale(x + Math.sin(ry) * 0.4, 1.45, z + Math.cos(ry) * 0.4, 1.5, '#5CF0A0', 0.5);
};
/** Yatay yakıt tankı */
function tank(b, x, z, L = 5, r = 1.1, ry = 0, hex = '#EDEEEB') {
  b.push(x, 0, z, 0, ry, 0);
  b.sk('betonDuz').slab(L + 1, 0.5, r * 2 + 1.2, 0, 0.15, 0, 0.08);
  b.sk('beton');
  for (const q of [-0.3, 0.3]) b.slab(0.4, 0.7, r * 1.6, q * L, 0.6, 0);
  b.push(-L / 2, 0.95 + r, 0, 0, 0, -Math.PI / 2);
  b.paint(hex, { r: 0.4, m: 0.15 }).torna(
    [
      [0.01, -0.35],
      [r * 0.6, -0.24],
      [r, 0.05],
      [r, L - 0.05],
      [r * 0.6, L + 0.24],
      [0.01, L + 0.35],
    ],
    0,
    0,
    0,
    18,
    { kapak: false },
  );
  b.paint(PAL.brand, { r: 0.4 }).torna(
    [
      [r + 0.02, L * 0.42],
      [r + 0.02, L * 0.58],
    ],
    0,
    0,
    0,
    18,
    { kapak: false },
  );
  b.pop();
  b.sk('galvaniz').korkuluk(
    [
      [-L * 0.2, 0.95 + r * 2, -0.3],
      [L * 0.2, 0.95 + r * 2, -0.3],
    ],
    0.8,
    1,
    0.05,
  );
  b.cubuk([L * 0.3, 0.95 + r * 2, 0], [L * 0.3, 1.7 + r * 2, 0], 0.1);
  b.pop();
}
/** Yay çatı üstüne oturan panel sıraları */
function yayPanel(b, x0, x1, zc, Z, H, yuk, sira) {
  b.sk('gunes');
  for (const [a, e] of sira) {
    const p = (t) => [zc + t * Z, H + yuk * (1 - t * t) + 0.28];
    const A = p(a),
      B = p(e);
    b.quad([x0, A[1], A[0]], [x0, B[1], B[0]], [x1, B[1], B[0]], [x1, A[1], A[0]]);
  }
}
function garaj(c, L) {
  const { b, s, g } = c;
  arsa(c, 26, 26, 'asfalt', 1);
  const H = [5.2, 5.6, 6.2, 6.4, 7.2][L - 1],
    W = [15, 20, 24.6, 24.6, 24.6][L - 1],
    D = [9, 10, 10.4, 11, 11.4][L - 1],
    x = [-4.6, -2.3, 0, 0, 0][L - 1],
    z = -12.4 + D / 2,
    zf = z + D / 2;
  const o = { x, z, w: W, d: D, h: H };
  let q;
  if (L === 1) q = hol(c, { ...o, yuk: 1.7, duvarHex: '#A9BBC0', catiHex: '#8E9A9E' });
  else if (L === 2) q = hol(c, { ...o, yuk: 1.9, duvarHex: '#C6D2D3', catiHex: '#5E6D74' });
  else if (L === 3) q = hol(c, { ...o, yuk: 1.6, cati: 'sundurma', duvar: 'pano', catiHex: '#C9D0D2', kose: PAL.brand });
  else if (L === 4) q = hol(c, { ...o, yuk: 2.1, cati: 'yay', duvar: 'pano', catiHex: '#DDE1DF', kose: '#38454C' });
  else q = hol(c, { ...o, cati: 'duz', duvar: 'panoKoyu', kose: null, supurgelik: 0.5 });
  const nK = [2, 3, 4, 4, 5][L - 1],
    wK = L > 4 ? 3.9 : 4.1,
    hK = L > 4 ? 4.7 : 4.3,
    ad = (W / nK) * (L > 2 ? 0.985 : 0.96);
  for (let i = 0; i < nK; i++) {
    const xx = x + (i - (nK - 1) / 2) * ad;
    if (L < 5)
      sarmal(c, wK, hK, xx, 0.2, zf, 0, { hex: L > 2 ? '#DCE0DF' : '#93A3A8', no: String(i + 1), acik: i === 1 ? 0.62 : 0, tavan: 0.2 + H - 0.42 });
    else {
      b.paint('#EDEEEB', { r: 0.4, e: 1.15, k: 0.85 })
        .pat(P.CAM)
        .yuz(wK, hK, xx, 0.2 + hK / 2, zf + 0.05, 0, 4, 5);
      b.paint('#EDEEEB', { r: 0.4 });
      b.cikma(wK + 0.5, 0.25, 0.3, xx, 0.2 + hK + 0.1, zf);
      for (const k of [-1, 1]) b.cikma(0.25, hK, 0.3, xx + k * (wK / 2 + 0.12), 0.2 + hK / 2, zf);
      s.yazi(String(i + 1), 0.8, xx, 5.75, zf + 0.06, 0, { fg: '#F4F3EE', is: 1.2 });
      g.havuz(xx, 0.4, zf + 1.6, 3, '#FFE4BE', 0.4, 2.6);
    }
  }
  if (L < 3) {
    kapi(b, q.x1 + 0.001, 0.2, z + 1.5, Math.PI / 2, '#C95A0E');
    pencere(b, 1.6, 1.1, q.x1, 2.6, z - 1.5, Math.PI / 2, { sove: '#E9E6DC' });
    for (const k of [-0.3, 0.15]) {
      b.sk('galvaniz').cyl(0.42, 0.42, 0.5, x + W * k, 0.2 + H + 1.1, z - 0.2, 10);
      b.torna(
        [
          [0.62, 0.5],
          [0.62, 0.62],
          [0.1, 0.95],
        ],
        x + W * k,
        0.2 + H + 1.1,
        z - 0.2,
        10,
      );
    }
  }
  if (L >= 3) for (const k of [-1.8, 1.8]) pencere(b, 2.2, 1.2, q.x1, 2.4, z + k, Math.PI / 2, { nx: 3, ny: 1, sove: '#38454C', oran: 0.8 });
  if (L === 2) {
    b.paint('#EFE7D2', { r: 0.6, e: 0.3 });
    for (const k of [-0.28, 0, 0.28]) {
      b.push(x + W * k, 0.2 + H + 1.02, z + D * 0.25, Math.atan2(1.9, D / 2), 0, 0);
      b.box(1.1, 0.1, 3, 0, 0.08, 0);
      b.pop();
    }
  }
  if (L === 3) {
    b.sk('gunes');
    const eg = Math.atan2(1.6, D);
    for (let i = 0; i < 3; i++) {
      b.push(x - 7.5 + i * 7.5, 0.2 + H + 0.85, z, eg, 0, 0);
      b.sk('gunes').box(6.3, 0.08, 5.2, 0, 0.18, 0);
      b.pop();
    }
    b.paint('#EDEEEB', { r: 0.4, e: 1.1, k: 0.8 })
      .pat(P.CAM)
      .yuz(W - 1.2, 0.85, x, 0.2 + H - 0.62, zf + 0.05, 0, 18, 1);
  }
  if (L === 4) {
    yayPanel(b, -11.4, -1.2, z, D / 2, 0.2 + H, 2.1, [
      [-0.75, -0.4],
      [-0.3, 0.05],
      [0.15, 0.5],
    ]);
    yayPanel(b, 1.2, 11.4, z, D / 2, 0.2 + H, 2.1, [
      [-0.75, -0.4],
      [-0.3, 0.05],
      [0.15, 0.5],
    ]);
    b.paint('#EDEEEB', { r: 0.4, e: 1.2, k: 0.85 })
      .pat(P.CAM)
      .yuz(6.4, 1.05, q.x1 + 0.03, 0.2 + H + 0.55, z, Math.PI / 2, 6, 1);
  }
  if (L === 5) {
    // yüzer çatı: beyaz saçak, yeşil çatı ve paneller, camlı köşe ofis
    b.paint('#F6F5F0', { r: 0.42 }).prizma(yd(W + 1.2, D + 2.2, 1.4, 5, x, z + 0.55), 0.2 + H + 0.1, 0.2 + H + 0.75, {
      bev: 0.16,
      alt: true,
      ustYuzey: 'membran',
    });
    b.sk('cati').prizma(yd(W - 0.4, D * 0.42, 0.8, 3, x, z + D * 0.26), 0.2 + H + 0.7, 0.2 + H + 1, {});
    for (let i = 0; i < 4; i++) for (let k = 0; k < 2; k++) panel(b, 5.2, 1.9, x - 9 + i * 6, 0.2 + H + 0.72, z - 1.8 - k * 2.1);
    b.paint('#FFE7C2', { r: 0.4, e: 3.4 }).box(W - 2, 0.05, 0.12, x, 0.2 + H + 0.08, zf + 1.1);
    g.yikama(W, 5, x, 0.2 + H, zf + 0.1, 0, '#FFDDA8', 0.22, true);
    b.paint('#EDEEEB', { r: 0.4, e: 1.2, k: 0.8 })
      .pat(P.CAM)
      .yuz(D - 1, 4.6, q.x1 + 0.06, 4.6, z, Math.PI / 2, 8, 2);
    b.sk('marka').cikma(W, 0.32, 0.08, x, 6.62, zf);
  }
  const ad_ = L < 3 ? 'GARAJ' : L === 3 ? 'ÇEKİCİ GARAJI' : 'ŞARJ MERKEZİ';
  if (L < 3) {
    b.paint(PAL.ink, { r: 0.6 }).cikma(4.4, 1.15, 0.1, x + (L === 1 ? 0 : 0), 0.2 + H + 0.52, zf + 0.02);
    s.yazi(ad_, 0.82, x, 0.2 + H + 0.54, zf + 0.14, 0, { fg: '#FFFFFF' });
  } else if (L < 5) {
    b.sk('beyaz').box(L === 3 ? 7.6 : 8.4, 1.25, 0.16, x, 0.2 + H + 0.7, zf + 0.55, 0.05);
    s.yazi(ad_, 0.95, x, 0.2 + H + 0.72, zf + 0.64, 0, { fg: PAL.brandDark, is: 1.5 });
  } else {
    b.sk('beyaz').box(9.4, 1.2, 0.16, -6.2, 0.2 + H + 1.35, zf + 1.2, 0.05);
    s.yazi(ad_, 0.95, -6.2, 0.2 + H + 1.36, zf + 1.29, 0, { fg: PAL.brandDark, is: 1.5 });
  }
  // ön saha: çekici cepleri
  const nB = [3, 4, 4, 5, 6][L - 1],
    bw = 3.5,
    bx = [-5.6, -4.2, -4.4, -2.6, -1.4][L - 1],
    bz = 8.6;
  b.sk('beyazBoya');
  for (let i = 0; i <= nB; i++) cizgi(b, bx + (i - nB / 2) * bw, bz - 3.4, bx + (i - nB / 2) * bw, bz + 3.4, 0.16, 0.27);
  cizgi(b, bx - (nB / 2) * bw, bz + 3.4, bx + (nB / 2) * bw, bz + 3.4, 0.16, 0.27);
  for (let i = 0; i < nB; i++) {
    const xx = bx + (i - (nB - 1) / 2) * bw;
    s.yerYazi('Ç' + (i + 1), 1, xx, 0.29, bz - 2.7);
    b.sk('sari').box(1.9, 0.16, 0.2, xx, 0.3, bz + 2.95, 0.04);
    if ([1, 3, 0, 4, 5].indexOf(i) < L && [1, 3, 0, 4, 5].indexOf(i) >= 0) b.koy(cekici(), xx, 0.22, bz - 0.1, -Math.PI / 2);
    if (L > 3) sarjUnit(c, xx + bw / 2 - 0.02, bz + 3.65, Math.PI);
    else if (L === 3 && i < 2) sarjUnit(c, xx + bw / 2, bz + 3.65, Math.PI);
  }
  b.sk('sari');
  cizgi(b, -12, 1.9 + zf * 0.3, 12.2, 1.9 + zf * 0.3, 0.18, 0.27);
  if (L >= 4) golgelik(c, bx, bz + 0.3, nB * bw + 0.6, 7.4, 5, L > 4 ? 4 : 3);
  // yakıt adası (1..3) → batarya kabinleri (4..5)
  if (L < 4) {
    const X = 8.9;
    b.sk('bordur').prizma(yd(1.5, 5.4, 0.7, 4, X, 7.4), 0.1, 0.42, { bev: 0.06 });
    for (const k of [-1.2, 1.2]) {
      b.sk('beyaz').slab(0.75, 1.75, 0.6, X, 0.42, 7.4 + k, 0.08);
      b.sk('marka').slab(0.78, 0.4, 0.63, X, 1.72, 7.4 + k, 0.05);
      b.paint('#173038', { r: 0.2 }).yuz(0.4, 0.3, X + 0.38, 1.55, 7.4 + k, Math.PI / 2);
      b.sk('siyah').cubuk([X + 0.4, 1.4, 7.6 + k], [X + 0.62, 0.7, 7.7 + k], 0.06);
    }
    for (const k of [-2.1, 2.1]) b.sk('celik').cubuk([X, 0.4, 7.4 + k], [X, 4.6, 7.4 + k], 0.24);
    b.sk('beyaz').prizma(yd(4.4, 6.4, 0.5, 3, X, 7.4), 4.6, 5.1, { bev: 0.08, alt: true });
    b.paint(PAL.brand, { r: 0.42 }).prizma(yd(4.44, 6.44, 0.5, 3, X, 7.4), 4.74, 4.94, { ust: false });
    s.yazi('YAKIT', 0.3, X, 4.86, 7.4 + 3.24, 0, { fg: '#fff' });
    b.paint('#FFE7C2', { r: 0.4, e: 4 }).box(0.3, 0.04, 3.4, X, 4.57, 7.4);
    g.havuz(X, 0.36, 7.4, 4.6, '#FFE4BE', 0.5);
    if (L < 3) tank(b, L === 1 ? 8.6 : 10.8, -7.6, L === 1 ? 5 : 6, 1.15, L === 1 ? 0 : Math.PI / 2);
    for (const k of [-3.3, 3.3]) {
      b.sk('ikaz').cyl(0.13, 0.13, 1, X, 0.2, 7.4 + k, 7);
    }
  } else {
    for (let i = 0; i < (L > 4 ? 2 : 2); i++) {
      const zz = 4.6 + i * 3.4;
      b.sk('betonDuz').slab(2.4, 0.2, 3, 11.2, 0.18, zz, 0.04);
      b.sk('pano', '#F2F1EC').slab(1.7, 2.3, 2.5, 11.2, 0.38, zz, 0.1);
      b.sk('panjur').yuz(1.9, 1.2, 12.06, 1.6, zz, Math.PI / 2);
      b.paint('#4CE58F', { r: 0.4, e: 2.8 }).yuz(1.1, 0.1, 11.2, 2.3, zz + 1.26);
    }
    tarh(c, 3, 1.8, 11, 11.5, 0.7);
    agac(c, 11, 11.5, 0.62, 'zeytin', 0.35);
  }
  if (L === 1) {
    for (const [X, Z, h] of [
      [5.4, -3, '#2B4C74'],
      [6.2, -3.1, '#A5302A'],
      [5.8, -3.8, '#2B4C74'],
    ]) {
      b.paint(h, { r: 0.5, m: 0.2 }).cyl(0.32, 0.32, 0.95, X, 0.22, Z, 10);
    }
    b.sk('siyah');
    for (let i = 0; i < 4; i++)
      b.torna(
        [
          [0.3, 0],
          [0.5, 0.06],
          [0.5, 0.26],
          [0.3, 0.32],
        ],
        4.4,
        0.22 + i * 0.32,
        -3.6,
        12,
      );
    b.koy(araba(ARABA_RENK[0]), 10.6, 0.22, -1.4, Math.PI / 2);
  }
  if (L === 2) {
    b.sk('siyah');
    for (let k = 0; k < 2; k++)
      for (let i = 0; i < 4; i++)
        b.torna(
          [
            [0.3, 0],
            [0.5, 0.06],
            [0.5, 0.26],
            [0.3, 0.32],
          ],
          8.7 + k * 1.1,
          0.22 + i * 0.32,
          -2.4,
          12,
        );
  }
  lamba(c, -12.2, 2.4, 7.5, [0], { r: 7 });
  lamba(c, 12.2, L < 4 ? 2 : 1.6, 7.5, [Math.PI], { r: 7 });
  b.koy(insan(), bx + 1.7, 0.22, 3.6, 0.6);
  if (L > 2) b.koy(insan('#F2B417'), bx + 8, 0.22, 4.2, 2);
  s.ok(2.4, -9.5, 0.29, 1.6 + zf * 0.3 - 1.5, 0);
  s.ok(2.4, 5.5, 0.29, 1.6 + zf * 0.3 - 1.5, 0);
}

// ═════════════════════════════════════════════════════════════ VİNÇ BAKIM ATÖLYESİ (workshop)
/** Yedek kaldırma çatalı (spreader): 12.2 m, sarı çerçeve */
function spreader(b, x, y, z, ry = 0, hex = PAL.paintYellow, L = 9) {
  b.push(x, y, z, 0, ry, 0);
  b.paint(hex, { r: 0.45 });
  for (const k of [-0.55, 0.55]) b.box(L, 0.32, 0.26, 0, 0.6, k, 0.04);
  for (const k of [-1, 1]) {
    b.box(0.4, 0.42, 2.44, (k * L) / 2, 0.55, 0, 0.06);
    b.sk('celikKoyu');
    for (const q of [-1.1, 1.1]) b.box(0.22, 0.3, 0.22, (k * L) / 2, 0.25, q);
    b.paint(hex, { r: 0.45 });
  }
  b.box(2, 0.5, 1.5, 0, 0.75, 0, 0.08);
  b.sk('celikKoyu').box(1.2, 0.5, 0.9, 0, 1.2, 0, 0.06);
  for (const k of [-0.4, 0.4]) b.cyl(0.28, 0.28, 0.16, k, 1.45, -0.08, 10, true, Math.PI / 2);
  b.sk('ahsap');
  for (const k of [-L * 0.3, L * 0.3]) b.box(0.3, 0.3, 2, k, 0.15, 0);
  b.pop();
}
/** Kablo makarası */
function makara(b, x, y, z, r = 1, ry = 0, hex = '#B98B57') {
  b.push(x, y + r, z, 0, ry, 0);
  b.push(0, 0, -0.5, Math.PI / 2, 0, 0);
  b.sk('ahsap', hex).torna(
    [
      [0.01, 0],
      [r, 0],
      [r, 0.12],
      [r * 0.6, 0.12],
    ],
    0,
    0,
    0,
    18,
    { kapak: false },
  );
  b.paint('#23292D', { r: 0.7 }).torna(
    [
      [r * 0.72, 0.12],
      [r * 0.72, 0.88],
    ],
    0,
    0,
    0,
    18,
    { kapak: false },
  );
  b.sk('ahsap', hex).torna(
    [
      [r * 0.6, 0.88],
      [r, 0.88],
      [r, 1],
    ],
    0,
    0,
    0,
    18,
  );
  b.pop();
  b.pop();
}
/** Boru istifi */
function boruIstif(b, x, y, z, L = 6, ry = 0, hex = '#6C7A80') {
  b.push(x, y, z, 0, ry, 0);
  b.sk('celikKoyu');
  for (const k of [-0.36, 0.36]) for (const q of [-0.95, 0.95]) b.cubuk([k * L, 0, q], [k * L, 1.5, q], 0.12);
  for (let r = 0; r < 3; r++)
    for (let i = 0; i < 4 - r; i++) {
      b.push(-L / 2, 0.25 + r * 0.42, (i - (3 - r) / 2) * 0.46, 0, 0, -Math.PI / 2);
      b.paint((r + i) % 3 ? hex : '#A9543A', { r: 0.5, m: 0.4 }).cyl(0.22, 0.22, L, 0, 0, 0, 8, true);
      b.pop();
    }
  b.pop();
}
function atolye(c, L) {
  const { b, s, g } = c;
  arsa(c, 26, 26, 'sahaBeton', 0.8);
  const W = [14, 18, 24.6, 24.6, 24.6][L - 1],
    D = [10, 11, 11.6, 12.2, 12.4][L - 1],
    H = [7, 7.6, 8.2, 9.2, 10.6][L - 1],
    x = [-5.2, -3.2, 0, 0, 0][L - 1],
    z = -12.4 + D / 2,
    zf = z + D / 2;
  const o = { x, z, w: W, d: D, h: H };
  if (L < 3)
    hol(c, {
      ...o,
      duvar: L === 1 ? 'tas' : 'sac',
      duvarHex: L === 1 ? '#B0624A' : '#8FA3A8',
      yuk: L === 1 ? 2.2 : 2.4,
      catiHex: '#727F84',
      kose: '#D8D3C4',
    });
  else
    hol(c, {
      ...o,
      duvar: L > 4 ? 'pano' : 'sac',
      duvarHex: [0, 0, '#D5DCDB', '#E4E7E3', '#F1F0EB'][L - 1],
      cati: 'testere',
      dis: L === 3 ? 3 : 4,
      yuk: L === 3 ? 2.6 : 2.8,
      catiHex: L > 4 ? '#D9DDDB' : '#6B7A80',
      kose: L > 4 ? '#38454C' : PAL.brand,
    });
  // büyük kapı: içeride köprülü vinç görünür
  const kw = [6, 7.5, 9, 10, 11][L - 1],
    kh = [5.4, 6, 6.6, 7.4, 8.4][L - 1],
    kx = x - (L < 3 ? W * 0.16 : 4.2);
  icMekan(b, kw, kh, kx, 0.2, zf + 0.03);
  b.paint('#4B5459', { r: 0.5, m: 0.2 }).cikma(kw + 0.7, 0.4, 0.4, kx, 0.4 + kh, zf);
  for (const k of [-1, 1]) b.cikma(0.34, kh, 0.4, kx + k * (kw / 2 + 0.17), 0.2 + kh / 2, zf);
  b.sk('sari').cikma(kw - 0.2, 0.55, 0.12, kx, 0.2 + kh * 0.84, zf + 0.03);
  b.sk('celikKoyu').cubuk([kx + 1, kh * 0.82, zf + 0.25], [kx + 1, kh * 0.55, zf + 0.25], 0.07);
  b.sk('marka').box(0.8, 0.5, 0.3, kx + 1, kh * 0.52, zf + 0.2, 0.05); // içerideki vinç
  b.sk(L > 4 ? 'pano' : 'kepenk', L > 4 ? '#38454C' : '#B9C1C4');
  b.cikma(kw * 0.46, kh + 0.2, 0.14, kx + kw * 0.5 + kw * 0.25, 0.2 + kh / 2, zf + 0.16);
  b.sk('sari').cubuk([kx - kw / 2, 0.45 + kh + 0.3, zf + 0.36], [kx + kw + 0.2, 0.45 + kh + 0.3, zf + 0.36], 0.12); // sürme kanat ve rayı
  b.paint('#4A5358', { r: 0.6, m: 0.3 });
  g.havuz(kx, 0.4, zf + 1.6, kw * 0.72, '#FFD9A0', 0.5, 4);
  g.yikama(kw, 3, kx, 0.2 + kh + 2.2, zf + 0.05, 0, PAL.lamp, 0.4, true);
  kapi(b, x + W / 2 - 1.6, 0.2, zf, 0, '#C95A0E');
  aplik(c, x + W / 2 - 1.6, 3.1, zf, 0, 2.6, 2.9);
  const wx = x + W / 2;
  for (const k of L < 3 ? [-2.6, 0, 2.6] : [-3.9, -1.3, 1.3, 3.9])
    pencere(b, 1.7, L < 3 ? 1.6 : 2.6, wx, L < 3 ? 3 : 4.6, z + k, Math.PI / 2, {
      nx: 3,
      ny: L < 3 ? 2 : 3,
      sove: L === 1 ? '#D8D3C4' : null,
      oran: 0.7,
      cerceve: L > 3 ? '#F4F3EE' : '#4B5459',
    });
  if (L > 2)
    b.paint('#EDEEEB', { r: 0.4, e: 1.1, k: 0.7 })
      .pat(P.CAM)
      .yuz(L > 4 ? 6.8 : 5.4, L > 4 ? 5.6 : 2.6, 7.6, L > 4 ? 4.6 : 5.2, zf + 0.05, 0, L > 4 ? 5 : 4, L > 4 ? 3 : 2);
  {
    const ty = L < 3 ? 0.2 + H + 0.62 : 0.2 + H - 0.82,
      tz = L < 3 ? zf + 0.5 : zf + 0.02,
      sx = L < 3 ? x + W * 0.1 : kx;
    b.sk('beyaz').box(L < 3 ? 5 : 5.6, 1.2, 0.14, sx, ty, tz + 0.07, 0.04);
    s.yazi('ATÖLYE', 0.95, sx, ty + 0.02, tz + 0.15, 0, { fg: PAL.brandDark, is: 1.5 });
    if (L < 3) {
      b.sk('celikKoyu');
      for (const q of [-2, 2]) b.cubuk([sx + q, ty - 0.3, tz], [sx + q, ty + 0.2, tz - 1], 0.08);
    }
  }
  // baca ve çatı donanımı
  const bx = x - W / 2 + 1.4,
    bH = H + [5, 5.5, 5.5, 5, 5][L - 1];
  if (L === 1) {
    b.sk('tas', '#A85A44').torna(
      [
        [0.75, 0],
        [0.55, bH - 0.4],
        [0.68, bH - 0.3],
        [0.68, bH],
      ],
      bx,
      0.2,
      z - D / 2 + 1.4,
      12,
      { cu: 8, sv: 0.5, kapak: false },
    );
    b.sk('siyah').cyl(0.5, 0.5, 0.05, bx, 0.2 + bH - 0.1, z - D / 2 + 1.4, 12);
  } else
    for (let i = 0; i < (L > 2 ? 3 : 2); i++) {
      const X = L > 2 ? 3 + i * 3.1 : bx + i * 1.3,
        Z = z - D / 2 + 1.3;
      b.sk('celik').torna(
        [
          [0.36, 0],
          [0.36, bH - 1 - i * 0.5],
        ],
        X,
        0.2,
        Z,
        12,
        { kapak: false },
      );
      b.paint(PAL.safety, { r: 0.45 }).torna(
        [
          [0.375, 0],
          [0.375, 0.7],
        ],
        X,
        bH - 2.3 - i * 0.5,
        Z,
        12,
        { kapak: false },
      );
      b.sk('celik').torna(
        [
          [0.5, 0],
          [0.5, 0.1],
          [0.06, 0.5],
        ],
        X,
        bH - 0.5 - i * 0.5,
        Z,
        12,
        { kapak: false },
      );
    }
  if (L < 3)
    for (const k of [-0.1, 0.2]) {
      b.sk('galvaniz').torna(
        [
          [0.45, 0],
          [0.45, 0.7],
          [0.68, 0.75],
          [0.68, 0.9],
          [0.1, 1.25],
        ],
        x + W * k + 1,
        0.2 + H + 1.9,
        z,
        12,
        { kapak: false },
      );
    }
  if (L > 4)
    for (let i = 0; i < 4; i++) {
      const T = W / 4;
      b.push(-W / 2 + (i + 0.46) * T, 0.2 + H + 2.8 * 0.46 + 0.12, z, 0, 0, Math.atan2(2.75, T));
      b.sk('gunes').box(T * 0.72, 0.08, D - 1.6, 0, 0.08, 0);
      b.pop();
    }
  // saha: parça alanı
  spreader(b, -6.2, 0.22, 9.4, 0, PAL.paintYellow, 9);
  if (L > 1) spreader(b, -6.2, 0.22, 6.2, 0, PAL.brand, 9);
  makara(b, 10.6, 0.22, 3.0, 1.25, 0.35);
  if (L > 1) makara(b, 11.2, 0.22, 5.8, 1.0, 0.1, '#8C959A');
  boruIstif(b, 9.3, 0.22, 10.6, 5.6, 0);
  b.sk('ikaz');
  for (const [q, r] of [
    [kx - kw / 2 - 0.6, zf + 1],
    [kx + kw / 2 + 0.6, zf + 1.1],
  ])
    b.cyl(0.14, 0.14, 1.1, q, 0.2, r, 7);
  b.sk('beyazBoya');
  for (const [q, r, w, d] of [
    [-6.2, 7.8, 11.6, 7.6],
    [9.6, 7.4, 6, 10],
  ]) {
    cizgi(b, q - w / 2, r - d / 2, q + w / 2, r - d / 2, 0.14, 0.26);
    cizgi(b, q - w / 2, r + d / 2, q + w / 2, r + d / 2, 0.14, 0.26);
    cizgi(b, q - w / 2, r - d / 2, q - w / 2, r + d / 2, 0.14, 0.26);
    cizgi(b, q + w / 2, r - d / 2, q + w / 2, r + d / 2, 0.14, 0.26);
  }
  if (L < 3) {
    b.koy(forklift(), 2.4, 0.22, 4.4, 2.4);
    b.paint('#5C6A70', { r: 0.6, m: 0.4 });
    for (let i = 0; i < 5; i++) b.box(3, 0.06, 1.6, 3.6 + i * 0.06, 0.28 + i * 0.09, 10.4 - i * 0.05);
    b.koy(araba(ARABA_RENK[3]), 11, 0.22, L === 1 ? -3 : -9.5, Math.PI / 2);
    if (L === 1) {
      tank(b, 8.8, -8.6, 4, 0.85, 0, '#C9D0D2');
    }
  } else {
    // dış köprülü vinç: iki ray kirişi, kolonlar, üstünde gezen köprü (hareketli)
    const y = 7.2,
      z0 = 2.2,
      z1 = 12,
      X = 12;
    b.sk('marka');
    for (const Z of [z0, z1]) {
      b.box(X * 2, 0.75, 0.42, 0, y, Z, 0.05);
      b.sk('celikKoyu').box(X * 2, 0.12, 0.16, 0, y + 0.43, Z);
      b.sk('marka');
      for (const q of [-1, -0.34, 0.34, 1]) {
        if (Z === z1 && Math.abs(q) < 0.5 && L === 3) {
          b.box(0.42, y - 0.5, 0.42, q * (X - 0.4), (y - 0.3) / 2 + 0.2, Z, 0.05);
        } else b.box(0.42, y - 0.5, 0.42, q * (X - 0.4), (y - 0.3) / 2 + 0.2, Z, 0.05);
        b.sk('betonDuz').slab(1, 0.35, 1, q * (X - 0.4), 0.18, Z, 0.06);
        b.sk('marka');
      }
    }
    const h = (c.h = new Yapi()),
      zc = (z0 + z1) / 2,
      Lz = z1 - z0;
    h.sk('sari');
    for (const k of [-0.75, 0.75]) h.box(0.5, 0.8, Lz + 0.9, k, 0.55, 0, 0.06);
    for (const k of [-1, 1]) {
      h.box(2.6, 0.5, 0.5, 0, 0.28, (k * Lz) / 2, 0.06);
      h.sk('celikKoyu');
      for (const q of [-0.9, 0.9]) h.cyl(0.22, 0.22, 0.2, q, 0.2, (k * Lz) / 2 - 0.1, 10, true, Math.PI / 2);
      h.sk('sari');
    }
    h.sk('beyaz').box(1.9, 0.8, 1.7, 0, 1.25, -1.4, 0.1);
    h.sk('celikKoyu').box(1.2, 0.5, 0.9, 0, 1.5, 0.1, 0.06);
    for (const k of [-0.3, 0.3]) h.cubuk([k, 0.8, -1.4], [k, -2.6, -1.4], 0.05);
    h.sk('marka').box(1, 0.6, 0.45, 0, -2.8, -1.4, 0.08);
    h.sk('celikKoyu').cubuk([0, -3.1, -1.4], [0, -3.6, -1.4], 0.16);
    h.sk('izgara').slab(0.7, 0.06, Lz, 1.4, 0.9, 0);
    h.sk('beyaz').korkuluk(
      [
        [1.75, 0.95, -Lz / 2],
        [1.75, 0.95, Lz / 2],
      ],
      1,
      2.4,
      0.06,
    );
    h.paint('#FFE7C2', { r: 0.4, e: 5 }).box(0.9, 0.05, 0.3, 0, 0.12, 2.6);
    c.m.vinc = { y: y + 0.45, z: zc, x: 8.4 };
    b.sk('beyaz');
    s.yazi('10 t', 0.5, -9.4, y, z1 + 0.22, 0, { fg: '#fff' });
    if (L > 3) {
      b.koy(forklift(), 3.2, 0.22, 3.4, 2.4);
      b.paint('#D8433B', { r: 0.45 }).box(1.4, 2.2, 1.1, 3.2, 1.3, 7, 0.12);
      b.sk('celik').box(3.6, 0.5, 1.1, 1.2, 0.55, 10, 0.08);
      b.koy(insan('#F2B417'), 4.4, 0.22, 5, 1);
    }
    if (L > 4) {
      b.sk('bronz');
      b.push(2.4, 1.5, 9.4, 0, 0.4, 0);
      b.push(0, 0, -0.35, Math.PI / 2, 0, 0);
      b.torna(
        [
          [0.42, 0],
          [0.36, 0.8],
          [0.1, 1],
        ],
        0,
        0,
        0,
        14,
        { kapak: false },
      );
      b.pop();
      for (let i = 0; i < 4; i++) {
        b.push(0, 0, 0, 0, 0, (i * Math.PI) / 2 + 0.4);
        const G = [0, 1, 2, 3, 4].map((k) => {
          const t = k / 4,
            r = 0.3 + t * 1.05,
            w = 0.55 * Math.sin(Math.PI * (0.2 + t * 0.72));
          return [
            [-w, r, -w * 0.6],
            [0, r + 0.04, 0.08],
            [w, r, w * 0.6],
          ];
        });
        b.izgara(G, {});
        b.izgara(G, { ters: true });
        b.pop();
      }
      b.pop();
      b.sk('ahsap').slab(2, 0.3, 1.2, 2.4, 0.2, 9.4);
    }
  }
  b.koy(insan(), kx + 1.6, 0.22, zf + 2.6, 1);
  lamba(c, -12.1, 1.4, 7.5, [0], { r: 6 });
  lamba(c, 12.2, L < 3 ? -0.6 : 0.6, 8, [Math.PI], { r: 7 });
}
const cAtolye = {
  kur: atolye,
  canli: (o) => {
    const m = o.meta.vinc;
    if (!m) return null;
    const h = o.hareket;
    h.position.set(m.x * 0.3, m.y, m.z);
    return (dt, t) => {
      const f = (t * 0.02) % 1,
        a = f < 0.4 ? f / 0.4 : f < 0.5 ? 1 : f < 0.9 ? 1 - (f - 0.5) / 0.4 : 0,
        k = a * a * (3 - 2 * a);
      h.position.x = lerp(-m.x, m.x, k);
    };
  },
};

// ═════════════════════════════════════════════════════════════ GÜMRÜK / TARAMA (customs)
const GUM_Z = 2.7; // tarama şeridi ekseni (x boyunca), genişlik 4.6
function gumruk(c, L) {
  const { b, s, g } = c;
  arsa(c, 26.4, 12.4, 'parke', 0.8);
  b.sk('asfalt').prizma(yd(26.4, 5, 0.1, 1, 0, GUM_Z), 0.15, 0.24, {});
  b.sk('sari');
  for (const k of [-2.3, 2.3]) cizgi(b, -13, GUM_Z + k, 13, GUM_Z + k, 0.14, 0.29);
  s.ok(2.6, -7.2, 0.3, GUM_Z, 0);
  s.ok(2.6, 9.4, 0.3, GUM_Z, 0);
  b.sk('beyazBoya').yer(0.35, 4.2, -10.0, 0.3, GUM_Z);
  const mavi = '#1D4E7E',
    xs = 2.6,
    SL = [3.2, 5, 7, 9, 10.5][L - 1],
    h = [5.6, 5.8, 6, 6.2, 6.4][L - 1];
  // tarama geçidi: L uzunlukta portal; yan perdeler, üst kasa, uyarı şeritleri
  const iz = 2.5,
    dz = L < 3 ? 0.55 : 0.8;
  for (const k of [-1, 1]) {
    b.sk(L > 2 ? 'pano' : 'beton', L > 2 ? '#F2F1EC' : null).prizma(yd(SL, dz, L > 2 ? 0.3 : 0.06, 3, xs, GUM_Z + k * (iz + dz / 2)), 0.15, h, {});
    b.sk('ikaz').prizma(yd(SL + 0.06, dz + 0.06, 0.3, 3, xs, GUM_Z + k * (iz + dz / 2)), 0.2, 1, { ust: false });
  }
  const pr =
    L > 2
      ? Array.from({ length: 11 }, (_, i) => {
          const a = (Math.PI * i) / 10;
          return [GUM_Z + Math.cos(a) * (iz + dz + 0.1), h + Math.sin(a) ** 0.8 * [0, 0, 1.0, 1.3, 1.6][L - 1]];
        })
      : [
          [GUM_Z + iz + dz + 0.1, h],
          [GUM_Z + iz + dz + 0.1, h + 0.9],
          [GUM_Z - iz - dz - 0.1, h + 0.9],
          [GUM_Z - iz - dz - 0.1, h],
        ];
  if (L > 2) {
    pr.push([GUM_Z - iz - dz - 0.1, h - 0.5], [GUM_Z + iz + dz + 0.1, h - 0.5]);
  }
  b.sk(L > 2 ? 'pano' : 'sacBeyaz', L > 2 ? '#F4F3EE' : null).uzat(pr, xs - SL / 2 - 0.25, xs + SL / 2 + 0.25);
  b.paint(mavi, { r: 0.45 });
  if (L > 2) {
    const p2 = pr.slice(0, 11).map(([q, r]) => [GUM_Z + (q - GUM_Z) * 1.012, r + 0.03]);
    for (const k of [-0.36, 0.36])
      for (let i = 0; i < 10; i++)
        b.quad(
          [xs + k * SL - 0.35, p2[i][1], p2[i][0]],
          [xs + k * SL + 0.35, p2[i][1], p2[i][0]],
          [xs + k * SL + 0.35, p2[i + 1][1], p2[i + 1][0]],
          [xs + k * SL - 0.35, p2[i + 1][1], p2[i + 1][0]],
        );
  } else b.cikma(SL + 0.52, 0.9, 0.03, xs, h + 0.45, GUM_Z + iz + dz + 0.1);
  b.paint('#1C2A33', { r: 0.9 }).yuz(iz * 2, h - 0.3, xs + SL / 2 - 0.3, h / 2, GUM_Z, Math.PI / 2);
  b.paint('#9FD9FF', { r: 0.5, e: 1.2 })
    .yuz(0.35, h - 1.2, xs + SL / 2 + 0.02, h / 2, GUM_Z - iz + 0.2, Math.PI / 2)
    .yuz(0.35, h - 1.2, xs + SL / 2 + 0.02, h / 2, GUM_Z + iz - 0.2, Math.PI / 2);
  g.hale(xs + SL / 2 + 0.5, h * 0.5, GUM_Z, 7, '#8CCBFF', 0.3);
  g.havuz(xs + SL / 2 + 1.6, 0.4, GUM_Z, 3.2, '#A9D8FF', 0.45);
  g.havuz(xs - SL / 2 - 1.6, 0.4, GUM_Z, 3.2, '#A9D8FF', 0.4);
  const uy = bolge('ray', 64, 64, (x) => {
    x.translate(35, 34);
    x.fillStyle = '#F2B417';
    x.beginPath();
    x.moveTo(0, -29);
    x.lineTo(30, 24);
    x.lineTo(-30, 24);
    x.fill();
    x.fillStyle = '#14212A';
    x.beginPath();
    x.arc(0, 6, 4, 0, TAU);
    x.fill();
    for (let i = 0; i < 3; i++) {
      x.beginPath();
      x.moveTo(0, 6);
      x.arc(0, 6, 15, (i * TAU) / 3 - Math.PI / 2 + Math.PI - 0.5, (i * TAU) / 3 - Math.PI / 2 + Math.PI + 0.5);
      x.fill();
    }
  });
  s.levha(uy, 1.1, 1.05, xs - SL * 0.2, 2.7, GUM_Z + iz + dz + 0.05, 0, 0.8);
  if (L > 2) b.paint(mavi, { r: 0.45 }).cikma(SL * 0.62, 1.5, 0.1, xs + SL * 0.02, 4.5, GUM_Z + iz + dz);
  s.yazi('GÜMRÜK', L > 2 ? 1.05 : 0.72, xs + (L > 2 ? SL * 0.02 : 0), L > 2 ? 4.52 : h + 0.46, GUM_Z + iz + dz + 0.16, 0, { fg: '#FFFFFF', is: 1.2 });
  s.yazi('X-RAY', 0.5, xs + SL * 0.27, 2.7, GUM_Z + iz + dz + 0.05, 0, { fg: mavi, is: 0.8 });
  for (const k of [-1, 1]) {
    b.sk('siyah').box(0.3, 0.75, 0.3, xs - k * (SL / 2 + 0.32), h - 1.1, GUM_Z + iz + dz / 2, 0.05);
    g.hale(xs - k * (SL / 2 + 0.32) + 0.02, h - 0.95, GUM_Z + iz + dz / 2 + 0.25, 1.4, '#FF4A30', 0.5, 0.5);
  }
  // ofis: arkada; seviye arttıkça iki kat, camlı köşe, şerit üstü köprü
  const W = [6, 9, 12, 14, 16][L - 1],
    D = 4.6,
    H = L < 3 ? 3.4 : 6.8,
    ox = -12.6 + W / 2,
    oz = -3.6,
    of = oz + D / 2;
  b.sk(L < 3 ? 'sivaKrem' : 'pano', L > 2 ? '#F4F3EE' : null).prizma(yd(W, D, L > 3 ? 0.7 : 0.08, 4, ox, oz), 0.1, 0.2 + H, {
    bev: 0.06,
    ustYuzey: L > 3 ? 'cati' : 'membran',
  });
  if (L < 3) {
    b.sk('kiremit').quad(
      [ox - W / 2 - 0.4, 0.2 + H, of + 0.7],
      [ox + W / 2 + 0.4, 0.2 + H, of + 0.7],
      [ox + W / 2 + 0.4, 1.5 + H, oz - D / 2 - 0.3],
      [ox - W / 2 - 0.4, 1.5 + H, oz - D / 2 - 0.3],
    );
    b.sk('sivaKrem').tri([ox + W / 2, 0.2 + H, of], [ox + W / 2, 0.2 + H, oz - D / 2], [ox + W / 2, 1.35 + H, oz - D / 2]);
    b.paint('#EFE9DC', { r: 0.7 }).box(W + 0.8, 0.2, 0.12, ox, 0.14 + H, of + 0.72);
    for (let i = 0; i < (L === 1 ? 2 : 3); i++) pencere(b, 1.3, 1.25, ox - W / 2 + 2.6 + i * 2.2, 2.0, of, 0, { sove: '#E2D8C2', oran: 0.8 });
    kapi(b, ox - W / 2 + 1.1, 0.2, of, 0, mavi);
    aplik(c, ox - W / 2 + 1.1, 3.0, of, 0, 2.6, 2.8);
    pencere(b, 1.3, 1.25, ox + W / 2, 2.0, oz, Math.PI / 2, { sove: '#E2D8C2', oran: 0.8 });
  } else {
    for (let k = 0; k < 2; k++) {
      b.paint('#38454C', { r: 0.5, e: 1.15, k: 0.7 })
        .pat(P.CAM)
        .yuz(W - 1.6, 1.8, ox, 2.0 + k * 3.4, of + 0.03, 0, Math.round(W / 1.4), 1)
        .yuz(D - 1.5, 1.8, ox + W / 2 + 0.03, 2.0 + k * 3.4, oz, Math.PI / 2, 3, 1);
    }
    kapi(b, ox - W / 2 + 2, 0.2, of + 0.04, 0, '#F4F3EE', 1.9, 2.4, true);
    b.paint(mavi, { r: 0.45 }).prizma(yd(3.2, 1.6, 0.3, 3, ox - W / 2 + 2, of + 0.6), 2.9, 3.15, { bev: 0.06, alt: true });
    g.havuz(ox - W / 2 + 2, 0.36, of + 1.2, 2.6);
    b.paint(mavi, { r: 0.45 }).cikma(W - 0.2, 0.3, 0.06, ox, 0.2 + H - 0.35, of);
    b.koy(santral(), ox - W / 2 + 2.4, 0.2 + H, oz - 0.6);
    b.koy(santral(1.6, 1.4, 1.1), ox - W / 2 + 5.2, 0.2 + H, oz - 0.7);
  }
  if (L > 3) {
    const kx = L > 4 ? -5.6 : -6;
    b.sk('pano', '#F4F3EE').prizma(yd(4.2, 8.6, 0.8, 4, kx, 1.9), 5.6, 6.0, { bev: 0.08, alt: true, ust: false });
    b.paint('#EDEEEB', { r: 0.4, e: 1.25, k: 0.95 })
      .pat(P.CAM)
      .prizma(yd(3.9, 8.3, 0.7, 4, kx, 1.9), 6.0, 8.6, { ust: false, hucre: 18 });
    b.sk('beyaz').prizma(yd(4.8, 9.2, 1, 4, kx, 1.9), 8.6, 9, { bev: 0.12, alt: true, ustYuzey: 'membran' });
    for (const k of [-1.4, 1.4]) b.sk('beyazMetal').cyl(0.2, 0.2, 5.5, kx + k, 0.2, 5.75, 10, false);
    for (const k of [-1.6, 0.6]) panel(b, 3.6, 1.8, kx, 9, 1.9 + k);
    s.yazi('KONTROL', 0.55, kx, 5.8 + 0.02, 6.24, 0, { fg: mavi, is: 2.4 });
    b.paint('#FFE7C2', { r: 0.4, e: 4 }).box(2, 0.05, 0.3, kx, 5.56, GUM_Z);
    g.havuz(kx, 0.4, GUM_Z, 3.6, '#FFE4BE', 0.45);
    if (L > 4) for (let i = 0; i < 3; i++) panel(b, 2.6, 1.9, ox + 1 + i * 3, 0.4 + H, oz + 0.2);
  }
  // kontrol kulübesi, bariyer babaları, konilerle ince iş
  const kb = L > 3 ? -10.4 : -9.2;
  b.sk('bordur').prizma(yd(3.4, 1.0, 0.5, 4, kb, 5.72), 0.1, 0.42, { bev: 0.05 });
  if (L < 4) {
    b.sk('beyaz').prizma(yd(1.7, 0.95, 0.15, 2, kb - 0.4, 5.72), 0.42, 1.35, {});
    b.paint('#EDEEEB', { r: 0.4, e: 1.4, k: 1 })
      .pat(P.CAM)
      .prizma(yd(1.6, 0.9, 0.12, 2, kb - 0.4, 5.72), 1.35, 2.6, { ust: false, hucre: 6 });
    b.paint(mavi, { r: 0.45 }).prizma(yd(2.2, 1.25, 0.2, 3, kb - 0.4, 5.72), 2.6, 2.8, { bev: 0.05, alt: true });
  }
  c.h = new Yapi();
  barKol(c.h, 4.9);
  c.m.ornek = 2;
  c.m.bar = [
    [-8.2, 1.12, 5.55, Math.PI / 2],
    [11.4, 1.12, 5.55, Math.PI / 2],
  ];
  for (const [q] of c.m.bar) {
    b.sk('marka').slab(0.42, 1.1, 0.42, q, 0.2, 5.55 + 0.02, 0.05);
    b.sk('bordur').slab(0.9, 0.22, 0.9, q, 0.15, 5.6, 0.05);
  }
  tarh(c, 4.6, 2.4, 10.4, -4.6, 0.8);
  agac(c, 9.4, -4.8, 0.85, 'cinar', 0.35);
  agac(c, 11.6, -4.6, 0.8, 'servi', 0.35);
  if (L < 4) {
    b.koy(araba(ARABA_RENK[1]), L < 3 ? 0.4 : 5, 0.22, -4.4, Math.PI / 2);
    if (L === 1) b.koy(araba(ARABA_RENK[0]), 3.4, 0.22, -4.4, -Math.PI / 2);
  }
  gonder(c, 12.1, -1.2, 9, ['tr'], 0.2, 2.2);
  lamba(c, -12.4, -0.9 + 6.5, 6.5, [0], { r: 5, I: 0.3 });
  b.koy(insan('#F4F3EE'), -6.4, 0.24, 5.4, 1);
  if (L > 2) b.koy(insan('#1D4E7E'), -4.8, 0.22, -0.6, 2);
}
/** Bariyer kolu: yerel +x boyunca uzanır, kırmızı-beyaz */
function barKol(h, L) {
  const n = Math.max(4, Math.round(L / 0.8));
  for (let i = 0; i < n; i++) {
    h.paint(i % 2 ? '#F4F3EE' : '#D8362F', { r: 0.45 });
    const a = 0.3 + ((L - 0.3) * i) / n,
      e = 0.3 + ((L - 0.3) * (i + 1)) / n;
    h.box(e - a, 0.16, 0.1, (a + e) / 2, 0, 0);
  }
  h.sk('celikKoyu').box(0.9, 0.3, 0.22, -0.1, 0, 0, 0.05);
  h.paint('#FF3B28', { r: 0.3, e: 4 }).box(0.1, 0.12, 0.14, L - 0.05, 0.12, 0);
}
const _bm = new THREE.Matrix4(),
  _be = new THREE.Euler(0, 0, 0, 'YXZ'),
  _bq = new THREE.Quaternion(),
  _bp = new THREE.Vector3(),
  _b1 = new THREE.Vector3(1, 1, 1);
/** Bariyer örneklerini yaz: k[i] 0 kapalı .. 1 açık */
function barYaz(mesh, bar, k) {
  for (let i = 0; i < bar.length; i++) {
    const p = bar[i];
    _bp.set(p[0], p[1], p[2]);
    _be.set(0, p[3], k[i] * 1.42);
    _bq.setFromEuler(_be);
    _bm.compose(_bp, _bq, _b1);
    mesh.setMatrixAt(i, _bm);
  }
  mesh.instanceMatrix.needsUpdate = true;
}
/** Kendiliğinden çevrim: bariyer aralıklarla kalkar; oyun setBarrier(i, 0..1) ile devralabilir */
function barCanli(o, faz = 6.1) {
  const bar = o.meta.bar,
    n = bar.length,
    k = new Float32Array(n),
    hedef = new Float32Array(n).fill(-1);
  o.api = {
    ...(o.api || {}),
    barriers: n,
    setBarrier(i, v) {
      hedef[i] = v;
    },
  };
  let ilk = true;
  barYaz(o.hareket, bar, k);
  return (dt, t) => {
    let deg = ilk;
    for (let i = 0; i < n; i++) {
      const c = (t * 0.09 + i * 0.37 * faz) % 1,
        a = hedef[i] >= 0 ? hedef[i] : c > 0.45 && c < 0.8 ? 1 : 0,
        y = ilk ? a : k[i] + clamp(a - k[i], -dt * 0.7, dt * 0.7);
      if (Math.abs(y - k[i]) > 1e-4) deg = true;
      k[i] = y;
    }
    if (deg) barYaz(o.hareket, bar, k);
    ilk = false;
    return k;
  };
}
const cGumruk = { kur: gumruk, canli: (o) => barCanli(o) };

// ═════════════════════════════════════════════════════════════ KONTEYNER YÜK İSTASYONU / DEPO (cfs)
/** Dağıtım kamyonu: +x ileri, kasası düz renk */
const kamyon = (hex) =>
  parca('kamyon' + hex, (b) => {
    b.sk('celikKoyu').box(7.6, 0.3, 1.1, 0, 0.85, 0, 0.05);
    b.paint('#F1F0EC', { r: 0.4 }).box(1.7, 1.5, 2.25, 3.0, 1.55, 0, 0.2);
    b.box(1.45, 0.7, 2.1, 2.9, 2.5, 0, 0.22);
    b.paint('#1E2E36', { r: 0.1, m: 0.5 })
      .yuz(1.85, 0.85, 3.86, 1.98, 0, Math.PI / 2)
      .yuz(0.8, 0.7, 3.2, 1.98, 1.135)
      .yuz(0.8, 0.7, 3.2, 1.98, -1.135, Math.PI);
    b.paint(hex, { r: 0.5 }).box(5.4, 2.5, 2.45, -1.2, 2.3, 0, 0.07);
    b.paint('#F1F0EC', { r: 0.5 }).cikma(5.2, 0.22, 0.02, -1.2, 1.25, 1.225).cikma(5.2, 0.22, 0.02, -1.2, 1.25, -1.225, Math.PI);
    for (const x of [2.7, -1.6, -2.6]) for (const s of [1, -1]) teker(b, x, s * 0.95, 0.46, 0.32, 9);
    b.paint('#F6F1DA', { r: 0.3 })
      .yuz(0.3, 0.2, 3.86, 1.1, 0.8, Math.PI / 2)
      .yuz(0.3, 0.2, 3.86, 1.1, -0.8, Math.PI / 2);
  });
function depo(c, L) {
  const { b, s, g } = c,
    TK = '#127F86',
    TA = '#149AA0';
  arsa(c, 40.4, 26.4, 'asfalt', 1);
  const D = 13.4,
    zb = -12.6,
    z = zb + D / 2,
    zf = z + D / 2,
    H = [6.4, 7, 7.8, 8, 8.4][L - 1],
    kule = L > 3,
    KW = L > 4 ? 15 : 12.4;
  const W = [24, 32, 39.4, 26.8, 24.2][L - 1],
    x = [-7, -3.4, 0, -6.3, -7.6][L - 1],
    nK = [4, 6, 8, 6, 5][L - 1];
  const o = { x, z, w: W, d: D, h: H, supurgelik: 0 };
  if (L === 1) hol(c, { ...o, yuk: 2.1, duvarHex: '#D9D6C8', catiHex: '#8A6B5C', catiYuzey: 'sac', kose: '#B9B09A' });
  else if (L === 2) hol(c, { ...o, yuk: 2.3, duvarHex: '#C9D6D4', catiHex: '#4F7276' });
  else if (L === 3) hol(c, { ...o, yuk: 1.5, duvar: 'pano', catiHex: '#DADFDD', kose: TA });
  else hol(c, { ...o, cati: 'duz', duvar: 'pano', kose: '#F4F3EE' });
  // yükleme rampası: beton kaide, kapılar, körükler, tamponlar, rampa plakaları
  const ry = 1.25;
  b.sk('beton').prizma(yd(W + 0.3, 1.1, 0.05, 1, x, zf + 0.45), 0.1, ry, {});
  const ad = (W / nK) * 0.97;
  for (let i = 0; i < nK; i++) {
    const X = x + (i - (nK - 1) / 2) * ad;
    b.paint('#1E2529', { r: 0.85 });
    b.cikma(3.9, 0.55, 0.8, X, ry + 3.35, zf + 0.3);
    for (const k of [-1, 1]) b.cikma(0.5, 3.2, 0.8, X + k * 1.7, ry + 1.6, zf + 0.3);
    b.sk('kepenk', L > 2 ? '#E8EAE6' : '#B9C1C4');
    const acik = (i * 5 + L) % 4 === 1;
    if (acik) icMekan(b, 2.9, 3.1, X, ry, zf + 0.34);
    else b.yuz(2.9, 3.1, X, ry + 1.55, zf + 0.34);
    b.sk('celik').box(2.1, 0.08, 1.0, X, ry + 0.02, zf + 1.35, 0, 0, 0, 0.09);
    b.sk('siyah');
    for (const k of [-1.2, 1.2]) b.box(0.3, 0.7, 0.25, X + k, ry - 0.4, zf + 1.1, 0.04);
    s.yazi(String(i + 1), 0.75, X, ry + 4.25, zf + 0.06, 0, { fg: '#fff', bg: L > 2 ? TK : PAL.ink, is: 1.1 });
    b.sk('sari');
    for (const k of [-1.65, 1.65]) cizgi(b, X + k, zf + 1.4, X + k, 12.2, 0.13, 0.27);
    if (L < 3) {
      b.paint(PAL.lamp, { r: 0.4, e: 5 }).box(0.4, 0.06, 0.2, X, ry + 5, zf + 0.3);
    }
    g.havuz(X, 0.4, zf + 3.2, 3.6, PAL.lamp, 0.36);
  }
  if (L > 1) {
    b.sk(L > 2 ? 'beyaz' : 'sac', L > 2 ? null : '#4F7276').box(W, 0.22, 3, x, ry + 5.05, zf + 1.5, 0.06, 0, 0, 0.06);
    b.paint(TA, { r: 0.45 }).box(W, 0.4, 0.1, x, ry + 4.98, zf + 3.0);
    b.paint('#FFE7C2', { r: 0.4, e: 4 }).box(W - 1, 0.05, 0.16, x, ry + 4.9, zf + 2.4);
    b.sk('celikKoyu');
    for (let i = 0; i <= nK; i++) b.cubuk([x + (i - nK / 2) * ad, ry + 6.2 + 0.3, zf + 0.1], [x + (i - nK / 2) * ad, ry + 5.1, zf + 2.6], 0.09);
  }
  basamak(b, 1.4, 5, Math.max(x - W / 2 - 0.95, -19.4), 0.2, zf + 2.3, 0, 0.21, 0.3);
  kapi(b, x - W / 2 + 0.001 + 0.9, ry, zf + 0.001, 0, TK, 0.9, 2.1);
  {
    const yy = L > 3 ? H - 0.15 : 0.2 + H + 0.68,
      zz = L > 3 ? zf + 0.1 : zf + 0.52;
    b.sk('beyaz').box(L === 1 ? 4.4 : 6, 1.25, 0.14, x, yy, zz, 0.04);
    s.yazi(L > 3 ? 'DEPO 1' : 'DEPO', 1.05, x, yy + 0.02, zz + 0.08, 0, { fg: TK, is: 1.5 });
    if (L < 4) {
      b.sk('celikKoyu');
      for (const q of [-1.6, 1.6]) b.cubuk([x + q, yy - 0.3, zz], [x + q, yy + 0.2, zz - 1.1], 0.08);
    }
  }
  if (L < 4)
    for (const k of [-4, 0, 4])
      pencere(b, 2.2, 0.9, x + W / 2, H - 1.4, z + k, Math.PI / 2, { nx: 3, ny: 1, sove: '#E9E6DC', oran: 0.7, denizlik: false });
  if (L < 4) {
    const e = x + W / 2;
    sarmal(c, 3.4, 3.8, e, 0.2, z + 2, Math.PI / 2, { hex: L > 2 ? '#E8EAE6' : '#A9B4B6', dikme: true, lamp: true });
  }
  if (L < 3)
    for (let i = 0; i < 4 + L; i++) {
      const X = x - W / 2 + ((i + 0.5) * W) / (4 + L);
      b.push(X, 0.2 + H + [0, 1.05, 1.15][L] * 1, z + D * 0.25, Math.atan2([0, 2.1, 2.3][L], D / 2), 0, 0);
      b.paint('#EDE9DC', { r: 0.55, e: 0.3 }).box(1.2, 0.1, 3.6, 0, 0.1, 0);
      b.pop();
    }
  if (L === 3) {
    for (let i = 0; i < 5; i++)
      for (const k of [-1, 1]) {
        b.push(-15 + i * 7.5, 0.2 + H + 0.92, z + k * D * 0.24, k * Math.atan2(1.5, D / 2), 0, 0);
        b.sk('gunes').box(5.4, 0.08, 4.2, 0, 0.16, 0);
        b.pop();
      }
    b.paint('#EDEEEB', { r: 0.4, e: 1.1, k: 0.7 })
      .pat(P.CAM)
      .yuz(7.5, 1.6, 15.2, 6.1 + 0.55, zf + 0.04, 0, 6, 1);
  }
  if (kule) {
    // otomatik yüksek depo: panel cephe, cam köşede raflar görünür
    const kh = L > 4 ? 22 : 16,
      kx = 19.8 - KW / 2,
      kd = 14.2,
      kz = zb + kd / 2 - 0.1,
      kzf = kz + kd / 2,
      x1 = kx + KW / 2,
      cs = 5.2,
      ck = cs - 0.2;
    const y0 = 0.2,
      yk = y0 + kh;
    const G = [
      [kx - KW / 2, kz - kd / 2],
      [x1, kz - kd / 2],
      [x1, kzf - cs],
      [x1 - cs, kzf - cs],
      [x1 - cs, kzf],
      [kx - KW / 2, kzf],
    ];
    b.sk('pano', '#F3F2ED').pat(P.PANO, 6, 1.1).prizma(G, 0.1, yk, { ust: false });
    b.sk('membran').prizma(yd(KW - 0.4, kd - 0.4, 0.1, 1, kx, kz), yk, yk + 0.1, { yan: false });
    b.paint(TA, { r: 0.45 });
    for (let i = 0; i < 4; i++) {
      const X = kx - KW / 2 + 0.8 + i * 1.15;
      b.cikma(0.55, kh - i * 2.6 - 1, 0.05, X, y0 + (kh - i * 2.6 - 1) / 2 + 0.6, kzf);
    }
    b.sk('beyaz');
    const cb = (o2) => yd(KW + o2, kd + o2, 0.5, 3, kx, kz);
    b.prizma(cb(0.3), yk - 0.2, yk + 1.0, { bev: 0.08, ust: false });
    b.prizma(cb(-0.4), yk - 0.2, yk + 1.0, { ust: false });
    {
      const A = cb(0.14),
        B = cb(-0.4);
      for (let i = 0; i < A.length; i++) {
        const j = (i + 1) % A.length;
        b.quad([B[i][0], yk + 1, B[i][1]], [B[j][0], yk + 1, B[j][1]], [A[j][0], yk + 1, A[j][1]], [A[i][0], yk + 1, A[i][1]]);
      }
    }
    // iç raflar: aydınlık arka duvar + renkli koliler
    const xi = x1 - cs,
      zi = kzf - cs;
    b.paint('#F3E6CB', { r: 0.9, e: 0.75 })
      .pat(P.VITRIN)
      .yuz(cs, kh - 1, xi + cs / 2, y0 + kh / 2, zi + 0.02)
      .yuz(cs, kh - 1, xi + 0.02, y0 + kh / 2, zi + cs / 2, Math.PI / 2);
    const kat = Math.floor((kh - 1.6) / 2),
      RC = ['#F0781E', '#F4B619', '#6C3FA6', '#2C9A57', '#D8362F', '#E9ECEA', '#149AA0', '#C9A46A'];
    const Rr = rng(L * 11 + 3);
    b.sk('celikKoyu', '#2F4F8F');
    for (let k = 0; k <= kat; k++) {
      b.box(ck, 0.12, 0.12, xi + ck / 2 + 0.1, 1.1 + k * 2, zi + 1.7).box(0.12, 0.12, ck, xi + 1.7, 1.1 + k * 2, zi + ck / 2 + 0.1);
    }
    for (let i = 0; i < 4; i++) {
      b.box(0.14, kh - 1.2, 0.14, xi + 0.4 + i * 1.5, y0 + kh / 2 - 0.3, zi + 1.75);
      if (i) b.box(0.14, kh - 1.2, 0.14, xi + 1.75, y0 + kh / 2 - 0.3, zi + 0.4 + i * 1.5);
    }
    for (let k = 0; k < kat; k++)
      for (let i = 0; i < 6; i++) {
        if (Rr() < 0.16) continue;
        const h = 0.95 + Rr() * 0.6,
          on = i < 3;
        b.paint(RC[Math.floor(Rr() * 8)], { r: 0.65, e: 0.22 }).pat(P.VITRIN);
        const y = 1.16 + k * 2 + h / 2;
        if (on) b.cikma(1.2, h, 1.1, xi + 1.15 + i * 1.5, y, zi + 0.5);
        else b.cikma(1.2, h, 1.1, xi + 0.5, y, zi + 1.15 + (i - 3) * 1.5 + 0.3, Math.PI / 2);
      }
    b.paint('#F6F5F0', { r: 0.4 });
    for (const [X, Z] of [
      [x1 - 0.1, kzf - 0.1],
      [xi, kzf - 0.1],
      [x1 - 0.1, zi],
    ])
      b.box(0.3, kh, 0.3, X, y0 + kh / 2, Z, 0.04);
    for (let k = 0; k <= Math.floor(kh / 3.6); k++) {
      const y = y0 + 0.3 + (k * (kh - 0.6)) / Math.floor(kh / 3.6);
      b.cubuk([xi, y, kzf - 0.1], [x1, y, kzf - 0.1], 0.14);
      b.cubuk([x1 - 0.1, y, zi], [x1 - 0.1, y, kzf], 0.14);
    }
    for (const q of [1.7, 3.5]) {
      b.cubuk([xi + q, y0, kzf - 0.1], [xi + q, yk, kzf - 0.1], 0.1);
      b.cubuk([x1 - 0.1, y0, zi + q], [x1 - 0.1, yk, zi + q], 0.1);
    }
    g.hale(x1 - 1.5, y0 + kh * 0.5, kzf, kh * 1.1, '#FFE0B0', 0.16);
    g.havuz(x1 - 1, 0.4, kzf + 1.5, 6, '#FFE0B0', 0.45);
    s.yazi(L > 4 ? 'OTOMATİK DEPO' : 'YÜKSEK DEPO', L > 4 ? 1.2 : 1.05, x1 + 0.06 - 0, yk - 2.6 + (L > 4 ? 0 : 0.4), kz - 2.5, Math.PI / 2, {
      fg: TK,
      is: 1.4,
    });
    s.yazi('DEPO', L > 4 ? 1.9 : 1.6, xi - (KW - cs) * 0.36 + (L > 4 ? 0.3 : 0.2), yk - 2, kzf + 0.07, 0, { fg: TK, is: 1.4 });
    for (let i = 0; i < (L > 4 ? 3 : 2); i++)
      for (let k = 0; k < 4; k++)
        panel(b, KW / (L > 4 ? 3 : 2) - 0.8, 2, kx - KW / 2 + ((i + 0.5) * KW) / (L > 4 ? 3 : 2), yk + 0.1, kz - 4.6 + k * 3, 0);
    g.ikaz(kx - KW / 2 + 0.5, yk + 1.7, kzf - 0.5, 2);
    b.sk('cati').prizma(yd(W - 3.4, 3.6, 0.8, 3, x, z + 3.6), 0.2 + H + 0.05, 0.2 + H + 0.42, {});
    for (let i = 0; i < 4; i++) for (let k = 0; k < 2; k++) panel(b, W / 4 - 1, 2, x + ((i - 1.5) * W) / 4, 0.2 + H + 0.05, z - 0.6 - k * 2.6);
    b.koy(santral(), x - W / 2 + 2, 0.2 + H + 0.05, z - 5.4);
    if (L > 4) {
      b.sk('panjur', '#5E8B4A').pat(P.YESIL);
      b.cikma(2.4, 6.2, 0.3, x + W / 2 - 1.4 - 0, ry + 2.6 + 1.2 - 0.4, zf + 0.02 - 0.3 + 0.02);
    }
  }
  // saha: kamyonlar, paletler, ağaç, lamba
  const doc = (i) => x + (i - (nK - 1) / 2) * ad;
  [
    [1, '#D8362F'],
    [L > 1 ? 4 : -1, '#17365C'],
    [L > 2 ? 2 : -1, '#F4B619'],
    [L === 3 ? 6 : -1, '#6C3FA6'],
  ].forEach(([i, h]) => {
    if (i >= 0 && i < nK) b.koy(kamyon(h), doc(i), 0.22, zf + 5.6, -Math.PI / 2);
  });
  const pl =
    L > 3
      ? [
          [-18.6, 9.4],
          [-17.1, 9.4],
          [-18.6, 10.9],
        ]
      : [
          [x + W / 2 + 2, 4.4],
          [x + W / 2 + 3.6, 4.2],
          [x + W / 2 + 2.2, 6],
          [x + W / 2 + 3.9, 6.1],
        ]
          .filter(([q]) => q < 19)
          .concat([
            [-18.6, 9.4],
            [-17.1, 9.4],
            [-18.6, 10.9],
            [-17, 11.1],
          ]);
  pl.forEach(([q, r], i) => {
    b.koy(palet(i), q, 0.22, r, i * 0.1);
    if (i % 3 === 0) b.koy(palet(i + 2), q, 0.22 + 1.4, r, 0.1);
  });
  if (L < 3) {
    b.sk('ahsap');
    for (let i = 0; i < 9; i++) b.box(1.2, 0.13, 1, 17.6, 0.3 + i * 0.16, 10.6 + (i % 2) * 0.05, 0, (i % 3) * 0.05);
    if (L === 1) {
      b.koy(araba(ARABA_RENK[2]), 14, 0.22, -6, 0);
      b.koy(araba(ARABA_RENK[3]), 14, 0.22, -8.8, 0);
      tarh(c, 7, 2.6, 13.6, -11.2, 0.8);
      agac(c, 11.6, -11.2, 0.9, 'cam', 0.35);
      agac(c, 15.4, -11.2, 0.85, 'cinar', 0.35);
    }
  }
  if (L > 3) {
    tarh(c, 5, 2, 16.6, 11.7, 0.8);
    agac(c, 15.2, 11.7, 0.68, 'zeytin', 0.35);
    agac(c, 18, 11.7, 0.7, 'servi', 0.35);
    park(c, 13.6, 5.6, 4, { w: 2.6, d: 4.8, arac: [0, 1, -1, 4], y: 0.3 });
  }
  c.h = new Yapi();
  c.h.koy(forklift(L > 3 ? '#F2F1EC' : PAL.paintYellow));
  c.h.koy(palet(L), 1.6, 0.3, 0);
  c.m.fork = { x0: L > 3 ? -18 : -18, x1: L === 3 ? 18 : L === 2 ? 17 : L === 1 ? 14 : 5, z: 12.3 - 0.6 };
  b.sk('beyazBoya');
  cizgi(b, -19.6, 10.6, 19.6, 10.6, 0.12, 0.27);
  b.koy(insan(), doc(0) + 1.9, 0.22, zf + 4, 1);
  b.koy(insan('#F2B417'), doc(2) - 1.9, 0.22, zf + 3.2, 2);
  lamba(c, -19.4, 12.2, 8, [0.5], { r: 7 });
  lamba(c, 19.4, L > 3 ? 8.4 : 12.2, 8, [Math.PI - 0.5], { r: 7 });
}
const cDepo = {
  kur: depo,
  canli: (o) => {
    const m = o.meta.fork,
      h = o.hareket;
    h.position.set(m.x0 + 6, 0.24, m.z);
    return (dt, t) => {
      const f = (t * 0.028 + 0.2) % 1,
        sag = f < 0.5,
        a = (sag ? f : 1 - f) * 2,
        k = a * a * (3 - 2 * a);
      h.position.x = lerp(m.x0, m.x1, k);
      const don = clamp(Math.min(Math.abs(f - 0.5), f, 1 - f) / 0.03);
      h.rotation.y = sag
        ? f < 0.25
          ? ((1 - don) * Math.PI) / 2
          : ((1 - don) * -Math.PI) / 2
        : Math.PI + (f < 0.75 ? ((1 - don) * Math.PI) / 2 : ((1 - don) * -Math.PI) / 2);
    };
  },
};

// ═════════════════════════════════════════════════════════════ GİRİŞ KAPISI (gate)
// Alan GATE.w × GATE.d (70 × 36), yerel merkez. Yol kuzey-güney (z). Kuzeyden (-z) gelen tırlar batı şeritlerinden girer (+z'ye gider), doğu şeritlerinden çıkar.
export const GATE_PITCH = 6.2;
/** Şerit eksenleri: [{x, giris}] ; level 1..5 → 2..6 şerit */
export function gateLanes(level) {
  const n = 1 + level,
    ng = Math.ceil(n / 2);
  return Array.from({ length: n }, (_, i) => ({ x: (i - (n - 1) / 2) * GATE_PITCH, giris: i < ng, dir: i < ng ? 1 : -1 }));
}
function kapiAlani(c, L) {
  const { b, s, g } = c,
    S = gateLanes(L),
    n = S.length,
    YW = n * GATE_PITCH + 2.4,
    hz = GATE.d / 2;
  c.m.serit = S;
  c.m.ornek = n;
  c.m.bar = [];
  c.h = new Yapi();
  barKol(c.h, 4.5);
  b.sk('bordur').prizma(yd(68.6, 34.6, 1.4, 3), 0, 0.14, { bev: 0.05 });
  b.sk('parke').prizma(yd(68, 34, 1.2, 3), 0.1, 0.17, { yan: false });
  b.sk('asfalt').prizma(yd(YW, GATE.d, 0.1, 1), 0.02, 0.24, {});
  b.sk('bordur');
  for (const k of [-1, 1]) b.box(0.3, 0.3, 34.4, k * (YW / 2 + 0.1), 0.22, 0, 0.05);
  // şerit çizgileri, oklar, DUR
  b.sk('beyazBoya');
  for (let i = 0; i <= n; i++) {
    const X = (i - n / 2) * GATE_PITCH;
    for (const k of [-1, 1]) {
      const orta = !S[Math.min(n - 1, i)].giris && i > 0 && S[i - 1].giris;
      if (orta) {
        b.sk('sari');
        cizgi(b, X - 0.16, k * 9.6, X - 0.16, k * 17.8, 0.13, 0.3);
        cizgi(b, X + 0.16, k * 9.6, X + 0.16, k * 17.8, 0.13, 0.3);
        b.sk('beyazBoya');
      } else if (i && i < n) for (let q = 0; q < 3; q++) cizgi(b, X, k * (10 + q * 3), X, k * (11.7 + q * 3), 0.15, 0.3);
      else cizgi(b, X, k * 9.6, X, k * 17.8, 0.15, 0.3);
    }
  }
  S.forEach(({ x, dir }) => {
    const y = 0.3;
    b.sk('beyazBoya').yer(4, 0.4, x, y, dir * 4.7); // dur çizgisi: merkezi z = -3·dir'de duran 15.5 m tırın burnu
    s.ok(3.2, x, 0.31, -dir * 13.6, dir > 0 ? -Math.PI / 2 : Math.PI / 2);
    s.ok(3.2, x, 0.31, dir * 12.4, dir > 0 ? -Math.PI / 2 : Math.PI / 2);
    s.yerYazi('DUR', 1.5, x, 0.31, dir * 3, dir > 0 ? Math.PI : 0);
    b.sk('ikaz').prizma(
      [
        [x - 2.1, dir * 8.2],
        [x + 2.1, dir * 8.2],
        [x + 2.1, dir * 8.7],
        [x - 2.1, dir * 8.7],
      ],
      0.2,
      0.33,
      {},
    );
    c.m.bar.push([x - 2.32, 1.18, dir * 5.2, 0]);
    b.sk('marka').slab(0.42, 1.12, 0.42, x - 2.5, 0.4, dir * 5.2);
    b.sk('sari').slab(0.2, 1.0, 0.2, x + 2.42, 0.4, dir * 5.2);
  });
  // adalar, kabinler, kolonlar
  const h = [5.8, 6, 6.2, 6.6, 7][L - 1],
    dz = [10, 10.5, 11.5, 12, 13][L - 1];
  for (let i = 0; i <= n; i++) {
    const X = (i - n / 2) * GATE_PITCH,
      uc = i === 0 || i === n;
    b.sk('bordur').prizma(yd(uc ? 1.5 : 1.8, 13, 0.75, 3, X, 0), 0.15, 0.42, { bev: 0.06 });
    b.sk('ikaz').prizma(yd(uc ? 1.2 : 1.5, 1.1, 0.54, 2, X, 5.95), 0.4, 1.0, { ustYuzey: 'sari' });
    b.prizma(yd(uc ? 1.2 : 1.5, 1.1, 0.54, 2, X, -5.95), 0.4, 1.0, { ustYuzey: 'sari' });
    if (!uc || (n === 2 && i !== 1)) {
      if (L < 4 || i % 2 === 0) {
        const Z = 0;
        b.sk('beyaz').prizma(yd(1.4, 2.6, 0.25, 1, X, Z), 0.42, 1.4, { ust: false });
        b.paint('#EDEEEB', { r: 0.4, e: 1.4, k: 1 })
          .pat(P.CAM)
          .prizma(yd(1.32, 2.5, 0.22, 1, X, Z), 1.4, 2.75, { ust: false, hucre: 9 });
        b.paint(PAL.brand, { r: 0.42 }).prizma(yd(1.75, 3, 0.3, 2, X, Z), 2.75, 2.98, { ustYuzey: 'beyaz' });
      } else
        for (const q of [-1.2, 1.2]) {
          b.sk('beyaz').slab(0.5, 1.7, 0.6, X, 0.42, q);
          b.paint('#5CD6FF', { r: 0.3, e: 2 })
            .yuz(0.34, 0.3, X + 0.255, 1.7, q, Math.PI / 2)
            .yuz(0.34, 0.3, X - 0.255, 1.7, q, -Math.PI / 2);
        }
    }
    if (L < 3) for (const q of [-2.9, 2.9]) b.sk('celik').cubuk([X, 0.4, q], [X, h, q], 0.26);
    else
      for (const q of [-3.2, 3.2]) {
        b.paint('#F4F3EE', { r: 0.4 }).torna(
          [
            [0.3, 0],
            [0.18, h - 1.7],
            [0.4, h - 0.5],
            [0.7, h + 0.1],
          ],
          X,
          0.4,
          q,
          8,
          { kapak: false },
        );
      }
  }
  // kanopi: 1-2 düz, 3+ dalgalı beyaz tonozlar (oluklar kolonlara iner)
  const w = n * GATE_PITCH + 2.6;
  if (L < 3) {
    b.sk('beyaz').prizma(yd(w, dz, 0.5, 3), h, h + 0.55, { bev: 0.08, alt: true, ustYuzey: 'membran' });
    b.paint(PAL.brand, { r: 0.42 }).prizma(yd(w + 0.04, dz + 0.04, 0.5, 3), h + 0.14, h + 0.38, { ust: false });
  } else {
    const NS = 8,
      am = [0, 0, 0.9, 1.15, 1.5][L - 1],
      ust = [],
      al = [];
    for (let i = 0; i <= n * NS; i++) {
      const u = i / NS,
        X = (u - n / 2) * GATE_PITCH,
        q = Math.abs(Math.sin(u * Math.PI)) ** 0.8 * am,
        bom = L > 3 ? 1.1 * Math.cos((u / n - 0.5) * Math.PI) : 0;
      ust.push([X, h + 0.5 + q + bom]);
      al.push([X, h + 0.2 + q + bom]);
    }
    ust.unshift([-w / 2 - 0.6, ust[0][1] + 0.5]);
    al.unshift([-w / 2 - 0.6, al[0][1] + 0.6]);
    ust.push([w / 2 + 0.6, ust[ust.length - 1][1] + 0.5]);
    al.push([w / 2 + 0.6, al[al.length - 1][1] + 0.6]);
    b.stack.push(
      b
        .top()
        .clone()
        .multiply(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0))),
    );
    b.paint('#F8F7F2', { r: 0.42 }).prizma([...al, ...ust.slice().reverse()], -dz / 2, dz / 2, { alt: true });
    b.stack.pop();
    if (L > 3)
      for (let i = 0; i < n; i++) {
        const X = S[i].x,
          bom = 1.1 * Math.cos(((i + 0.5) / n - 0.5) * Math.PI),
          Y = h + 0.5 + am + bom;
        for (const k of [-1, 1]) {
          b.push(X + k * 1.05, Y - 0.13, 0, 0, 0, -k * 0.2);
          b.sk('gunes').box(1.9, 0.07, dz - 2.4, 0, 0.12, 0);
          b.pop();
        }
      }
  }
  // şerit ışıkları ve levhaları
  S.forEach(({ x, giris }, i) => {
    const bom = L > 3 ? 1.1 * Math.cos(((i + 0.5) / n - 0.5) * Math.PI) : 0,
      y = h - 0.55 + (L > 2 ? 0.35 + bom : 0);
    for (const k of [-1, 1]) {
      const Z = k * (dz / 2 - 0.25),
        F = Z + k * 0.13;
      b.sk('siyah').box(3.5, 0.95, 0.22, x, y, Z);
      b.sk('celikKoyu');
      for (const q of [-1.2, 1.2])
        b.cubuk([x + q, y + 0.4, Z], [x + q, L < 3 ? h + 0.1 : h + 0.3 + bom + 0.84 * [0, 0, 0.9, 1.15, 1.5][L - 1], Z], 0.07);
      g.mercek(x - k * 1.25, y, F, 0.62, i, false);
      g.mercek(x + k * 1.25, y, F, 0.62, i, true);
      s.yazi((giris ? 'GİRİŞ ' : 'ÇIKIŞ ') + (giris ? i + 1 : i + 1 - S.filter((q) => q.giris).length), 0.5, x, y, F, k > 0 ? 0 : Math.PI, {
        fg: '#FFFFFF',
        is: 1.3,
      });
    }
    b.paint('#FFEBCB', { r: 0.4, e: 5 }).box(0.3, 0.06, dz - 3, x, h + (L > 2 ? 0.24 + bom + [0, 0, 0.85, 1.1, 1.45][L - 1] : -0.02), 0);
    g.havuz(x, 0.38, 0, 3.6, '#FFE4BE', 0.55, dz * 0.75);
  });
  // büyük ad levhası
  const by = h + [1.35, 1.4, 2.6, 3.9, 4.4][L - 1],
    bh = [1, 1.1, 1.35, 1.6, 1.9][L - 1],
    tx = L === 1 ? 'LİMAN KAPISI' : 'KONTEYNER LİMANI';
  {
    let bw = 0;
    for (const k of [-1, 1])
      bw = s.yazi(tx, bh, 0, by, k * (dz / 2 - 0.6) + k * 0.1, k > 0 ? 0 : Math.PI, { fg: PAL.brandDark, is: 1.7, ara: 2 }) + bh * 0.5;
    b.sk('beyazMetal');
    for (const k of [-1, 1]) {
      b.box(bw, bh * 1.15, 0.16, 0, by, k * (dz / 2 - 0.6), 0.06);
      for (const q of [-0.4, 0, 0.4]) b.cubuk([q * bw, h + 0.3, k * (dz / 2 - 0.8)], [q * bw, by, k * (dz / 2 - 0.72)], 0.14);
    }
  }
  // OCR portalı: kuzey tarafta bütün şeritleri tarar
  const oz = -12.2,
    ow = n * GATE_PITCH + 1,
    oh = 6.4;
  if (L === 1) {
    b.sk('sari');
    for (const k of [-1, 1]) b.box(0.3, 5.6, 0.3, (k * ow) / 2, 2.9, oz, 0.04);
    b.box(ow + 0.3, 0.35, 0.35, 0, 5.8, oz, 0.05);
  } else {
    b.paint('#F4F3EE', { r: 0.4 });
    for (const k of [-1, 1]) for (const q of [-1.1, 1.1]) b.box(0.32, oh, 0.32, (k * ow) / 2, oh / 2 + 0.1, oz + q);
    b.sk('marka');
    for (const q of [-1.1, 1.1]) b.box(ow + 0.5, 0.5, 0.3, 0, oh, oz + q, 0.06);
    b.sk('izgara').box(ow, 0.06, 1.9, 0, oh + 0.28, oz);
    b.sk('beyaz').korkuluk(
      [
        [-ow / 2, oh + 0.3, oz + 1.2],
        [ow / 2, oh + 0.3, oz + 1.2],
      ],
      1,
      5,
      0.07,
    );
    b.sk('galvaniz');
    for (const k of [-1, 1]) for (const q of [1.6, 3.2, 4.8]) b.cubuk([(k * ow) / 2, q, oz - 1.1], [(k * ow) / 2, q, oz + 1.1], 0.12);
  }
  S.forEach(({ x }) => {
    for (const q of [-1.3, 1.3]) {
      b.sk('siyah').box(0.26, 0.26, 0.5, x + q, (L === 1 ? 5.8 : oh) - 0.45, oz + (L > 1 ? 1.1 : 0) + 0.1);
      b.paint('#CFE9FF', { r: 0.3, e: 5 }).box(0.7, 0.1, 0.16, x + q * 0.3, (L === 1 ? 5.8 : oh) - 0.34, oz + (L > 1 ? 1.1 : 0));
    }
    g.havuz(x, 0.38, oz, 3, '#CFE4FF', 0.4, 2.4);
  });
  s.yazi('OCR', 0.5, ow / 2 - 1.5, L === 1 ? 5.8 : oh, oz + (L > 1 ? 1.27 : 0.2), 0, { fg: '#fff' });
  // kapı idare binası (batı) — sahanın sabit köşesi
  const ox = -27,
    W = [7, 8, 10, 12, 13][L - 1],
    O = 6.4,
    OH = L < 3 ? 3.5 : 7,
    oz2 = -6;
  b.sk(L < 3 ? 'sivaKrem' : 'pano').prizma(yd(W, O, L > 3 ? 0.9 : 0.06, 4, ox, oz2), 0.1, 0.2 + OH, {
    bev: 0.06,
    ustYuzey: L > 3 ? 'cati' : 'membran',
  });
  if (L < 3) {
    kirmaCati(b, W + 1.2, O + 1.2, 1.9, ox, 0.25 + OH, oz2);
    for (let i = 0; i < 2 + (L > 1); i++) pencere(b, 1.3, 1.3, ox - W / 2 + 2.9 + i * 2, 2, oz2 + O / 2, 0, { sove: '#E2D8C2', oran: 0.8 });
    kapi(b, ox - W / 2 + 1.2, 0.2, oz2 + O / 2, 0, '#C95A0E');
    aplik(c, ox - W / 2 + 1.2, 3, oz2 + O / 2, 0, 2.4, 2.8);
    for (const k of [-1.4, 1.4]) pencere(b, 1.3, 1.3, ox + W / 2, 2, oz2 + k, Math.PI / 2, { sove: '#E2D8C2', oran: 0.8 });
  } else {
    for (let k = 0; k < 2; k++)
      b.paint('#38454C', { r: 0.5, e: 1.15, k: 0.7 })
        .pat(P.CAM)
        .yuz(W - 2, 1.9, ox, 2.1 + k * 3.4, oz2 + O / 2 + 0.03, 0, Math.round(W / 1.4), 1)
        .yuz(O - 2, 1.9, ox + W / 2 + 0.03, 2.1 + k * 3.4, oz2, Math.PI / 2, 4, 1);
    b.sk('marka').cikma(W - 1.8, 0.28, 0.06, ox, OH - 0.1, oz2 + O / 2);
    kapi(b, ox, 0.2, oz2 + O / 2 + 0.04, 0, '#F4F3EE', 2, 2.4, true);
    b.sk('beyaz').prizma(yd(3.4, 1.8, 0.4, 3, ox, oz2 + O / 2 + 0.8), 2.9, 3.15, { bev: 0.06, alt: true });
    g.havuz(ox, 0.32, oz2 + O / 2 + 1.6, 3);
    b.koy(santral(), ox - 2, 0.2 + OH, oz2 - 1);
    if (L > 3) for (let i = 0; i < 2; i++) panel(b, 3, 1.9, ox + 2 + i * 0, 0.4 + OH, oz2 + 1.6 - i * 2.5);
  }
  s.yazi('GÜVENLİK', 0.55, ox + (L < 3 ? 1 : 0), L < 3 ? 3.25 : 3.02, oz2 + O / 2 + (L < 3 ? 0.06 : 1.72), 0, {
    fg: L < 3 ? '#14212A' : '#14212A',
    is: 0.6,
  });
  b.sk('asfalt').prizma(yd(14, 7, 0.4, 3, -26.6, 6.6), 0.12, 0.22, {});
  park(c, -26.6, 6.6, 5, { arac: [0, 3, -1, 1, L > 2 ? 5 : -1], y: 0.28 });
  gonder(c, -20.4, 13.8, 10, ['tr']);
  if (L > 1) gonder(c, -23.4, 13.8, 10, ['liman']);
  if (n < 6) lamba(c, -YW / 2 - 1.2, 8.6, 9, [0], { r: 7 });
  lamba(c, YW / 2 + 1.2, 8.6, 9, [Math.PI], { r: 7 });
  lamba(c, YW / 2 + 1.2, -14.4, 9, [Math.PI], { r: 7 });
  lamba(c, -YW / 2 - 1.2, -14.4, 9, [0], { r: 7 });
  // doğu: tır bekleme cepleri ve ağaçlar
  tarh(c, 11.4, 9.4, 27.6, -10.8, 1.4);
  [
    [24, -12.6, 'cam', 1],
    [28, -9, 'cinar', 1],
    [31.4, -12.4, 'zeytin', 1.2],
    [30.8, -8.4, 'servi', 0.85],
  ]
    .slice(0, L < 4 ? 2 + L : 3)
    .forEach(([X, Z, t, k]) => agac(c, X, Z, k, t, 0.35));
  b.sk('asfalt').prizma(yd(11.6, 21, 0.5, 3, 27.6, 5.8), 0.12, 0.22, {});
  b.sk('beyazBoya');
  for (let i = 0; i < 4; i++) cizgi(b, 22.4 + i * 3.5, -4, 22.4 + i * 3.5, 15.6, 0.14, 0.28);
  s.yerYazi('P', 2, 24.1, 0.29, 13.6);
  s.yerYazi('P', 2, 27.6, 0.29, 13.6);
  s.yerYazi('P', 2, 31.1, 0.29, 13.6);
  b.koy(kamyon('#2C9A57'), 27.6, 0.22, 4, Math.PI / 2);
  if (L > 2) b.koy(kamyon('#F0781E'), 31.1, 0.22, 5, Math.PI / 2);
  tarh(c, 12, 2.4, -27, -14.6, 0.9);
  agac(c, -30, -14.6, 0.9, 'servi', 0.35);
  agac(c, -26, -14.6, 1, 'zeytin', 0.35);
  if (L < 3) agac(c, -23, -14.6, 0.9, 'servi', 0.35);
  b.koy(insan(), -19.8, 0.2, 1.4, 1); // şeritlerle park cepleri arasında kalan boşluk: şerit sayısı arttıkça daralan yeşil adalar
  for (const [k, sinir] of [
    [-1, 19],
    [1, 21.2],
  ]) {
    const ic = YW / 2 + 2.4,
      gen = sinir - ic,
      X = (k * (ic + sinir)) / 2;
    if (gen < 1.4) continue;
    tarh(c, gen, 11, X, 6.6, Math.min(1.2, gen * 0.35));
    agac(c, X, 9.2, gen > 4 ? 1 : 0.8, gen > 4 ? (k > 0 ? 'cam' : 'cinar') : 'servi', 0.35);
    if (gen > 3) agac(c, X + gen * 0.12, 4, 0.85, k > 0 ? 'zeytin' : 'servi', 0.35);
    cit(c, X - gen * 0.3, 1.9, X + gen * 0.3, 1.9, 0.7, 0.7, 0.35);
  }
}
const cKapi = {
  kur: kapiAlani,
  canli: (o) => {
    const S = o.meta.serit,
      lane = o.isik.material.uniforms.uLane.value,
      bar = barCanli(o, 4.3);
    o.api = { ...o.api, lanes: S.map((q) => ({ x: q.x, dir: q.dir })) };
    return (dt, t) => {
      const k = bar(dt, t);
      for (let i = 0; i < k.length; i++) lane[i] = k[i] > 0.55 ? 1 : 0;
    };
  },
};

// ═════════════════════════════════════════════════════════════ DEMİRYOLU UCU (railterm)
// Yerel başlangıç: dünya (RAIL_X0, QUAY_Y, iki hattın ortası). +x doğuya, trenin geldiği yöne bakar. Hatlar yerel z = ±3. Ray çizilmez.
export const RAILTERM_ORIGIN = { x: RAIL_X0, z: (RAIL_TRACKS[0] + RAIL_TRACKS[1]) / 2 };
function rayUcu(c, L) {
  const { b, s, g } = c,
    hz = Math.abs(RAIL_TRACKS[0] - RAIL_TRACKS[1]) / 2,
    z0 = RAIL_Z1 - RAILTERM_ORIGIN.z + 0.8,
    z1 = RAIL_Z0 - RAILTERM_ORIGIN.z - 0.8;
  b.sk('bordur').prizma(yd(11.6, z1 - z0, 0.9, 3, -7.6, (z0 + z1) / 2), 0, 0.15, { bev: 0.05 });
  b.sk('parkeAcik').prizma(yd(11, z1 - z0 - 0.6, 0.7, 3, -7.6, (z0 + z1) / 2), 0.1, 0.2, {});
  for (const z of [hz, -hz]) {
    // hidrolik tamponlu hat sonu
    b.sk('betonDuz').slab(2.4, 0.8, 3.4, -1.7, 0, z, 0.12);
    b.sk('kirmizi');
    for (const q of [-0.75, 0.75]) {
      b.box(0.3, 1.9, 0.3, 0, 0.95, z + q, 0.05);
      b.beam([0, 1.65, z + q], [-1.9, 0.75, z + q], 0.26);
      b.beam([0, 0.5, z + q], [-1.9, 0.75, z + q], 0.2);
    }
    b.box(0.4, 0.55, 2.9, 0.12, 1.35, z, 0.06);
    b.sk('beyazBoya');
    for (const q of [-1, 0, 1]) b.cikma(0.5, 0.56, 0.02, 0.32, 1.35, z + q * 0.97, Math.PI / 2);
    b.sk('celikKoyu');
    for (const q of [-0.86, 0.86]) {
      b.push(0.3, 1.05, z + q, 0, 0, -Math.PI / 2);
      b.cyl(0.12, 0.12, 0.5, 0, 0, 0, 8);
      b.cyl(0.3, 0.3, 0.1, 0, 0.5, 0, 12);
      b.pop();
    }
    b.paint('#FF3B28', { r: 0.3, e: 6 }).box(0.12, 0.3, 0.3, 0.3, 2.05, z);
    g.hale(0.5, 2.05, z, 2.4, '#FF3B28', 0.8, 0.35);
  }
  const sinyal = (x, z, h, yesil) => {
    b.sk('celikKoyu').cyl(0.08, 0.07, h, x, 0.1, z, 6, false);
    b.sk('bordur').slab(0.6, 0.3, 0.6, x, 0, z, 0.04);
    b.sk('siyah').box(0.3, 1.15, 0.5, x, h, z, 0.08);
    for (let i = 0; i < 3; i++) {
      const on = i === (yesil ? 2 : 0),
        hx = ['#FF3B28', '#FFC22E', '#38E87A'][i];
      b.paint(on ? hx : '#2A3034', { r: 0.3, e: on ? 6 : 0 })
        .push(x + 0.16, h + 0.34 - i * 0.34, z, 0, 0, -Math.PI / 2)
        .cyl(0.12, 0.12, 0.05, 0, 0, 0, 10)
        .pop();
      if (on) g.hale(x + 0.4, h + 0.34 - i * 0.34, z, 1.8, hx, 0.9, 0.5);
    }
  };
  sinyal(-2.4, 0, 4.6, false);
  for (let i = 0; i < 1 + L; i++) {
    const x = 28 + i * 34;
    sinyal(x, 0, 1.5, i % 2 === 1);
    b.sk('beyazBoya').slab(0.16, 0.9, 0.34, x - 16, 0, 0, 0.03);
  } // hatlar arası alçak sinyaller: vagon gabarisinin dışında
  // istasyon evi
  const H = L < 3 ? 3.8 : 4.6,
    W = 8.4,
    zc = -14.6,
    D = [8, 10, 12, 12.4, 13][L - 1],
    xc = -8.2;
  if (L < 3) {
    b.sk('sivaKrem').prizma(yd(W, D, 0.06, 1, xc, zc), 0.1, 0.2 + H, { ust: false });
    b.sk('tas').prizma(yd(W + 0.3, D + 0.3, 0.06, 1, xc, zc), 0.1, 0.8, {});
    b.push(xc, 0.25 + H, zc, 0, Math.PI / 2, 0);
    kirmaCati(b, D + 1.6, W + 1.6, 2.5, 0, 0, 0);
    b.pop();
    for (const k of [-0.32, 0, 0.32])
      if (k || D > 8) pencere(b, 1.1, 1.7, xc + W / 2, 2.4, zc + k * D, Math.PI / 2, { sove: '#E2D8C2', kepenk: '#2F6F6E', oran: 0.8 });
    for (const k of [-2.6, 2.6]) pencere(b, 1.1, 1.7, xc + k, 2.4, zc + D / 2, 0, { sove: '#E2D8C2', kepenk: '#2F6F6E', oran: 0.8 });
    kapi(b, xc, 0.2, zc + D / 2, 0, '#5B3A26', 1.4, 2.4);
  } else {
    b.sk('pano', '#F4F3EE').prizma(yd(W, D, 0.8, 4, xc, zc), 0.1, 0.2 + H, { ustYuzey: 'membran' });
    b.paint('#EDEEEB', { r: 0.4, e: 1.2, k: 0.85 })
      .pat(P.CAM)
      .yuz(D - 2, 3.1, xc + W / 2 + 0.03, 2.3, zc, Math.PI / 2, 8, 2)
      .yuz(W - 2, 3.1, xc, 2.3, zc + D / 2 + 0.03, 0, 5, 2);
    b.paint('#F8F7F2', { r: 0.42 }).prizma(yd(W + 3, D + 3, 1.2, 4, xc + 0.6, zc + 0.4), 0.2 + H, 0.7 + H, {
      bev: 0.14,
      alt: true,
      ustYuzey: L > 3 ? 'cati' : 'membran',
    });
    b.paint(PAL.brand, { r: 0.42 }).cikma(D - 0.4, 0.26, 0.06, xc + W / 2, H - 0.1, zc, Math.PI / 2);
    if (L > 3) for (let i = 0; i < 3; i++) panel(b, 5.6, 2, xc, 0.75 + H, zc - 3.6 + i * 3.4);
    g.yikama(D - 2, 4, xc + W / 2 + 0.06, H, zc, Math.PI / 2, '#FFDDA8', 0.3, true);
  }
  if (L < 3) b.sk('beyaz').cikma(6.2, 0.85, 0.06, xc, H - 0.22, zc + D / 2);
  s.yazi('TREN TERMİNALİ', L < 3 ? 0.6 : 0.62, xc + (L < 3 ? 0 : 0.6), L < 3 ? H - 0.2 : 0.45 + H, zc + D / 2 + (L < 3 ? 0.08 : 1.92), 0, {
    fg: '#14212A',
    is: 1,
  });
  g.havuz(xc + W / 2 + 1.8, 0.34, zc, 4, PAL.lamp, 0.45, D * 0.6);
  g.havuz(xc, 0.34, zc + D / 2 + 1.8, 4, PAL.lamp, 0.4);
  // peron saçağı ve saat
  if (L > 1) {
    const zz = -1.6;
    b.sk('beyazMetal');
    for (const q of [-5.4, 0.4, 6.2]) b.cubuk([-8.4, 0.2, zz + q], [-8.4, 3.8, zz + q], 0.2);
    b.sk(L > 2 ? 'beyaz' : 'kiremit').box(4.4, 0.2, 14.6, -8.4, 4, zz + 0.4, 0.06);
    b.paint('#FFE7C2', { r: 0.4, e: 4 }).box(0.16, 0.04, 13, -8.4, 3.86, zz + 0.4);
    g.havuz(-8.4, 0.34, zz + 0.4, 3.4, PAL.lamp, 0.45, 8);
    for (const q of [-2.4, 3.4]) bank(c, -8.6, zz + q, Math.PI / 2);
  }
  b.sk('sari');
  for (const [q, w] of [
    [-7.4, 5],
    [0, 2.2],
    [7.4, 5],
  ])
    b.yer(0.35, w, -2.6, 0.25, q);
  b.sk('dokme').cyl(0.09, 0.07, 3.4, -4.6, 0.2, 5.6, 8, false);
  const st =
    atlas.yer.get('saat') ||
    bolge('saat', 128, 128, (x) => {
      x.translate(67, 64);
      x.fillStyle = '#F7F5EF';
      x.beginPath();
      x.arc(0, 0, 58, 0, TAU);
      x.fill();
      x.lineWidth = 7;
      x.strokeStyle = '#2B3439';
      x.stroke();
      for (let i = 0; i < 12; i++) {
        x.save();
        x.rotate((i * TAU) / 12);
        x.fillStyle = '#14212A';
        x.fillRect(-2.5, -50, 5, i % 3 ? 9 : 14);
        x.restore();
      }
      x.lineCap = 'round';
      x.lineWidth = 7;
      x.beginPath();
      x.moveTo(0, 0);
      x.lineTo(-22, -17);
      x.stroke();
      x.lineWidth = 5;
      x.beginPath();
      x.moveTo(0, 0);
      x.lineTo(24, -34);
      x.stroke();
    });
  b.push(-4.6, 4, 5.6, Math.PI / 2, 0, 0);
  b.cyl(0.62, 0.62, 0.24, 0, -0.12, 0, 18);
  b.pop();
  s.levha(st, 1.16, 1.08, -4.6, 4, 5.73, 0, 1.1);
  s.levha(st, 1.16, 1.08, -4.6, 4, 5.47, Math.PI, 1.1);
  tarh(c, 3, 5.6, -11.2, 7.4, 0.8);
  agac(c, -11.2, 8.4, 0.8, 'cinar', 0.35);
  agac(c, -11.3, 5.8, 0.75, 'servi', 0.35);
  lamba(c, -4, -5.4, 6, [Math.PI * 0.5], { r: 5 });
  lamba(c, -4, 9.6, 6, [Math.PI * 0.5], { r: 5 });
  b.koy(insan(), -4.6, 0.2, 2.2, 1);
  if (L > 2) b.koy(insan('#2B4C74'), -6.6, 0.2, -1.4, 2);
}

// ═════════════════════════════════════════════════════════════ İSTİF BLOĞU ZEMİNİ (createBlockGround)
// blockSlot() ile birebir: kutu tabanı y = 0.12. Levha üstü .05, çizgiler .09; hiçbir parça yuvaların içine girmez.
const Y_LV = 0.05,
  Y_CZ = 0.09;
const yer0 = (b, w, d, x, z, y = Y_CZ) => b.yer(w, d, x, y, z);
/** Alev / tehlike eşkenarı (UN levhası) */
const unLevha = (n, zemin, renk) =>
  bolge('un' + n + zemin, 128, 128, (x) => {
    x.translate(67, 64);
    x.rotate(Math.PI / 4);
    x.fillStyle = zemin;
    x.fillRect(-42, -42, 84, 84);
    x.lineWidth = 4;
    x.strokeStyle = renk;
    x.strokeRect(-36, -36, 72, 72);
    x.rotate(-Math.PI / 4);
    x.fillStyle = renk;
    x.beginPath();
    x.moveTo(0, -34);
    x.bezierCurveTo(16, -14, 18, -4, 12, 8);
    x.bezierCurveTo(6, 16, -8, 16, -13, 7);
    x.bezierCurveTo(-18, -4, -4, -12, 0, -34);
    x.fill();
    x.fillRect(-16, 15, 32, 4);
    x.font = fnt(24);
    x.textAlign = 'center';
    x.fillText(String(n), 0, 44);
  });
function blokZemin(kind) {
  return (c, L) => {
    const { b, s, g } = c,
      B = BLOCKS[kind],
      W = B.w * CELL,
      D = B.d * CELL,
      zA = -11 + (7 - B.rows) * ROW * 0.5,
      zB = zA + B.rows * ROW,
      bx = (i) => (i - (B.bays - 1) / 2) * BAY,
      haz = kind === 'hazmat',
      ref = kind === 'reefer';
    const T = B.tiers[L - 1];
    // levha: saha betonu + kamyon şeridi asfaltı
    b.sk('sahaBeton', haz ? '#B7BBB0' : ref ? '#C9C9C2' : '#BFBBAE').prizma(yd(W - 0.3, D - 0.3, 0.5, 2), 0, Y_LV, { yan: true });
    b.sk('asfalt').yer(W - 0.3, 4.7, 0, Y_LV + 0.015, BLOCK_LANE_Z);
    // vinç yolu: beton kiriş, ray, uç tamponları
    for (const z of [-12.4, 12.6]) {
      b.sk('betonDuz', '#D3D0C6').prizma(yd(W - 0.5, 1.15, 0.1, 1, 0, z), 0, 0.15, { bev: 0.05 });
      b.sk('celikKoyu').box(W - 1.4, 0.09, 0.42, 0, 0.16, z);
      b.sk('celik').box(W - 1.4, 0.1, 0.13, 0, 0.22, z);
      for (const k of [-1, 1]) {
        b.sk('ikaz').slab(0.35, 0.6, 0.8, k * (W / 2 - 0.55), 0.1, z, 0.05);
      }
    }
    // yuva çizgileri, köşe pabuçları, sıra harfleri, bay numaraları
    const cz = haz ? PAL.paintYellow : PAL.paintWhite;
    for (let i = 0; i < B.bays; i++) {
      const X = bx(i);
      b.paint(cz, { r: 0.8 });
      for (let r = 0; r <= B.rows; r++) yer0(b, 12.7, 0.11, X, zA + r * ROW);
      for (const k of [-1, 1]) yer0(b, 0.13, B.rows * ROW + 0.11, X + k * 6.35, (zA + zB) / 2);
      b.paint('#8E8B80', { r: 0.9 });
      for (let r = 0; r < B.rows; r++)
        for (const k of [-1, 1]) for (const q of [-1, 1]) yer0(b, 0.5, 0.34, X + k * 5.85, zA + (r + 0.5) * ROW + q * 1.02, Y_CZ - 0.012);
      s.yerYazi(String(i * 2 + 1).padStart(2, '0'), 1.05, X - 4.6, Y_CZ + 0.01, 7.95, 0, PAL.paintYellow);
      s.yerYazi(String(i * 2 + 1).padStart(2, '0'), 0.8, X, Y_CZ + 0.01, zA - 0.55, Math.PI, cz);
      if (i % 2 === 0 || B.bays < 4) s.ok(3.4, X + 1.2, Y_CZ + 0.01, BLOCK_LANE_Z + 0.1, 0);
    }
    if (!ref)
      for (let i = 0; i <= B.bays; i++) {
        const X = i === 0 ? -W / 2 + 0.52 : i === B.bays ? W / 2 - 0.52 : (bx(i - 1) + bx(i)) / 2;
        for (let r = 0; r < B.rows; r++) s.yerYazi('ABCDEFG'[r], 0.8, X, Y_CZ + 0.01, zA + (r + 0.5) * ROW, 0, cz);
      }
    b.sk('sari');
    yer0(b, W - 0.8, 0.14, 0, 11.8);
    b.sk('beyazBoya');
    for (let i = 0, n = Math.floor(W / 3.5); i < n; i++) yer0(b, 1.9, 0.13, -W / 2 + 1.7 + i * 3.5, 7.36);
    if (!haz) b.sk('izgara', '#6F787B').yer(W - 1.4, 0.34, 0, Y_CZ, zA - 1.02 + (ref ? -1.1 : 0.62)); // yağmur suyu ızgarası
    // şerit kenarı: ikaz babaları, gömme lambalar
    b.sk('ikaz');
    if (L < 5) for (const k of [-1, 1]) b.cyl(0.13, 0.13, 1, k * (W / 2 - 0.45), 0.04, 7.45, 7);
    if (L > 1)
      for (let i = 0, n = B.bays * 2; i <= n; i++) {
        const X = -W / 2 + 0.7 + (i * (W - 1.4)) / n;
        b.paint('#DDEBFF', { r: 0.4, e: 6 }).slab(0.22, 0.05, 0.16, X, 0.06, 11.95);
        if (L > 2) {
          b.paint('#DDEBFF', { r: 0.4, e: 6 }).slab(0.22, 0.05, 0.16, X, 0.06, 7.12);
        }
        g.hale(X, 0.2, 11.95, 1.1, '#CFE4FF', 0.55);
      }
    g.havuz(0, 0.1, BLOCK_LANE_Z, W * 0.52, PAL.lamp, 0.16 + 0.02 * L, 5);
    if (B.bays > 2) for (let i = 0; i < B.bays; i++) g.havuz(bx(i), 0.11, BLOCK_LANE_Z, 6, PAL.lamp, 0.14, 3.4);
    if (L > 3) {
      // elektrikli vinç barası: kuzey kenarda alçak ayaklar üstünde iletken ray
      const z = -13.42;
      for (let i = 0, n = Math.round(W / 4.6); i <= n; i++) b.sk('galvaniz').slab(0.12, 0.95, 0.14, -W / 2 + 0.7 + (i * (W - 1.4)) / n, 0.03, z);
      b.sk('marka').box(W - 1.1, 0.26, 0.1, 0, 0.98, z + 0.06);
      b.sk('sari').box(W - 1.1, 0.05, 0.2, 0, 1.14, z + 0.04);
      s.yazi('1000 V', 0.24, -W / 2 + 4, 0.98, z + 0.125, 0, { fg: '#fff', is: 0 });
    }
    if (L > 4) {
      // otomasyon: algılayıcı babalar ve turkuaz kılavuz hattı
      b.paint('#149AA0', { r: 0.7 });
      yer0(b, W - 1.4, 0.1, 0, BLOCK_LANE_Z + 1.9);
      yer0(b, W - 1.4, 0.1, 0, BLOCK_LANE_Z - 1.75);
      for (const k of [-1, 1])
        for (const z of [7.42, 11.7]) {
          b.sk('beyaz').slab(0.24, 1.5, 0.24, k * (W / 2 - 0.5), 0.05, z, 0.05);
          b.paint('#5CF0E0', { r: 0.4, e: 4 }).slab(0.26, 0.14, 0.26, k * (W / 2 - 0.5), 1.2, z);
          g.hale(k * (W / 2 - 0.5), 1.27, z, 1.4, '#5CF0E0', 0.6);
        }
    }
    if (ref) reeferRaf(c, L, T, zA, zB);
    if (haz) tehlikeHavuz(c, L, W, zA, zB);
  };
}
/** Soğutuculu kutu rafı: iki bay arasındaki 1.8 m boşlukta çelik yürüyüş yolu, prizler, yeşil durum lambaları */
function reeferRaf(c, L, T, zA, zB) {
  const { b, g, s } = c,
    w = 0.56,
    z0 = zA - 0.75,
    z1 = zB + 0.55,
    H = 0.12 + T * TIER;
  for (const X of [-7, 7]) {
    for (let j = 0; j <= 6; j++) {
      const z = zA + j * ROW;
      for (const k of [-1, 1]) {
        b.sk('galvaniz').cubuk([X + k * w, 0.04, z], [X + k * w, H, z], 0.15);
        if (j < 6 && T > 1) b.cubuk([X + k * w, 0.1 + (j % 2 ? TIER : 0), z], [X + k * w, 0.1 + (j % 2 ? 0 : TIER), z + ROW], 0.06);
      }
      b.cubuk([X - w, H - 0.05, z], [X + w, H - 0.05, z], 0.12);
    }
    for (const k of [-1, 1]) {
      b.sk('galvaniz').cubuk([X + k * w, H - 0.05, zA], [X + k * w, H - 0.05, zB], 0.13);
    }
    for (let t = 0; t < T; t++) {
      const y = 0.1 + t * TIER;
      if (t) {
        b.sk('izgara').box(w * 2 + 0.1, 0.09, z1 - z0, X, y - 0.05, (z0 + z1) / 2);
        b.sk('sari');
        for (const k of [-1, 1]) {
          b.cubuk([X + k * (w + 0.02), y + 1.05, z0], [X + k * (w + 0.02), y + 1.05, z1], 0.075);
          b.cubuk([X + k * (w + 0.02), y + 0.55, z0], [X + k * (w + 0.02), y + 0.55, z1], 0.05);
        }
        b.cubuk([X - w, y + 1.05, z1], [X + w, y + 1.05, z1], 0.075);
        b.cubuk([X - w, y + 0.55, z1], [X + w, y + 0.55, z1], 0.05);
        b.cubuk([X, y, z1], [X, y + 1.05, z1], 0.07);
      }
      for (let r = 0; r < 6; r++) {
        const z = zA + (r + 0.5) * ROW;
        b.sk('beyaz').box(0.34, 0.62, 0.5, X, y + 1.55, z, 0);
        b.sk('marka');
        for (const k of [-1, 1]) {
          b.yuz(0.3, 0.2, X + k * 0.175, y + 1.43, z, (k * Math.PI) / 2);
          b.paint('#38E87A', { r: 0.3, e: 6 }).yuz(0.2, 0.12, X + k * 0.176, y + 1.72, z, (k * Math.PI) / 2);
          b.sk('marka');
        }
        b.sk('siyah').cubuk([X, y + 1.24, z], [X, y + 0.15, z + 0.3], 0.05);
        g.hale(X, y + 1.75, z, 1.25, '#3DF08A', 0.6, 0.03);
      }
    }
    b.sk('celik').cubuk([X, H - 0.25, zA], [X, H - 0.25, zB], 0.3, 0.1);
    kedi(b, X, 0.05, 0.1 + (T - 1) * TIER, z0 - 0.02, Math.PI, T > 2);
    if (T > 1) {
      b.paint('#FFEBC8', { r: 0.4, e: 4 });
      for (let r = 1; r < 6; r += 2) b.box(0.12, 0.06, 1.2, X, H - 0.42, zA + r * ROW);
    }
    g.havuz(X, 0.13, (zA + zB) / 2, 4, '#FFE4BE', 0.3, 9);
  }
  // pano kabinleri (kuzey kenar)
  for (const X of L > 2 ? [-14, 0, 14] : [-14, 14]) {
    b.sk('betonDuz').slab(2.8, 0.2, 1.15, X, 0.04, -10.92, 0.04);
    b.sk('pano', '#E3E6E2').slab(2.5, 1.75, 0.9, X, 0.24, -10.92, 0.06);
    b.sk('panjur').yuz(1, 0.9, X - 0.6, 1.15, -10.46);
    b.paint(PAL.paintYellow, { r: 0.5 }).tri([X + 0.35, 0.9, -10.455], [X + 0.95, 0.9, -10.455], [X + 0.65, 1.45, -10.455]);
    b.paint('#38E87A', { r: 0.4, e: 5 }).yuz(0.4, 0.08, X + 0.65, 1.75, -10.455);
  }
  s.yerYazi('REEFER', 1.05, 16.6, Y_CZ + 0.012, 7.95, 0, '#7FE3E6');
}
/** Tehlikeli yük sahası: sızdırmaz havuz kenarı, rögar, su topları, köpük tankı, rüzgâr tulumu */
function tehlikeHavuz(c, L, W, zA, zB) {
  const { b, g, s } = c,
    X = W / 2 - 0.42,
    za = zA - 0.75,
    zb = zB + 0.85;
  b.paint('#C8463A', { r: 0.85 });
  yer0(b, X * 2 - 0.6, 0.28, 0, za + 0.48);
  yer0(b, X * 2 - 0.6, 0.28, 0, zb - 0.48);
  b.sk('ikaz');
  for (const [w, d, x, z] of [
    [X * 2 + 0.3, 0.3, 0, za],
    [X * 2 + 0.3, 0.3, 0, zb],
    [0.3, zb - za, -X, (za + zb) / 2],
    [0.3, zb - za, X, (za + zb) / 2],
  ])
    b.prizma(yd(w, d, 0.08, 1, x, z), 0, 0.38, { bev: 0.05, ustYuzey: ['ikaz'] });
  b.sk('izgara', '#5F686B').yer(0.5, zb - za - 0.8, 0, Y_CZ + 0.01, (za + zb) / 2); // orta kanal (iki bay arasında)
  b.sk('bordur').prizma(yd(6, 1.9, 0.3, 2, 4.2, -10.5), 0, 0.34, { bev: 0.05 });
  b.sk('izgara', '#4A5256').yer(5.4, 1.35, 4.2, 0.36, -10.5);
  b.sk('sari')
    .cubuk([1.4, 0.35, -11.35], [1.4, 1.3, -11.35], 0.08)
    .cubuk([7, 0.35, -11.35], [7, 1.3, -11.35], 0.08)
    .cubuk([1.4, 1.3, -11.35], [7, 1.3, -11.35], 0.08);
  s.yerYazi('TAŞKIN HAVUZU', 0.5, 4.2, 0.1, -9.35 + 0.14, 0, PAL.paintYellow);
  // levhalar (şerit tarafı, havuz kenarının önünde)
  b.sk('celikKoyu');
  for (const q of [-3.4, 3.4]) b.cubuk([q, 0.05, zb + 0.75], [q, 1.75, zb + 0.75], 0.09);
  b.sk('beyaz').box(7.4, 0.95, 0.08, 0, 1.4, zb + 0.75, 0.03);
  s.yazi('TEHLİKELİ YÜK', 0.62, 0.45, 1.4, zb + 0.8, 0, { fg: '#C8372D', is: 0.9 });
  s.levha(unLevha(3, '#D8362F', '#FFFFFF'), 0.92, 0.92, -3.05, 1.4, zb + 0.8, 0, 0.8);
  s.levha(unLevha(8, '#F4F3EE', '#14212A'), 0.92, 0.92, 3.2, 1.4, zb + 0.8, 0, 0.8);
  // yangın su topu (monitör)
  const top = (x, z, h, ry) => {
    b.sk('kirmizi').cyl(0.11, 0.11, h, x, 0.05, z, 8, false);
    b.cyl(0.28, 0.24, 0.3, x, 0.05, z, 10);
    b.push(x, h, z, 0, ry, 0);
    b.sk('kirmizi').box(0.34, 0.3, 0.34, 0, 0.1, 0, 0.06);
    b.push(0, 0.2, 0.1, 1.05, 0, 0);
    b.cyl(0.13, 0.09, 1.35, 0, 0, 0, 10, false);
    b.sk('pirinc').cyl(0.1, 0.14, 0.3, 0, 1.3, 0, 10);
    b.pop();
    b.pop();
    b.sk('izgara').slab(1, 0.08, 1, x, h - 1.25, z - 0.1);
    b.sk('sari').korkuluk(
      [
        [x - 0.5, h - 1.2, z + 0.4],
        [x - 0.5, h - 1.2, z - 0.6],
        [x + 0.5, h - 1.2, z - 0.6],
        [x + 0.5, h - 1.2, z + 0.4],
      ],
      0.9,
      1,
      0.05,
    );
  };
  top(-12.7, -10.4, L > 2 ? 3.8 : 2.6, 0.8);
  if (L > 1) top(12.7, -10.4, L > 2 ? 3.8 : 2.6, -0.8);
  if (L > 4) {
    top(-12.9, 6.3, 3.2, Math.PI - 0.8);
    top(12.9, 6.3, 3.2, Math.PI + 0.8);
  }
  // dolaplar: yangın, dökülme seti, göz duşu; köpük tankı
  b.sk('kirmizi').slab(1.1, 1.6, 0.55, -9.6, 0.05, -11.2, 0.06);
  b.sk('beyazBoya').yuz(0.6, 0.14, -9.6, 1.2, -10.92);
  b.paint('#2C9A57', { r: 0.45 }).slab(0.9, 0.1, 0.9, -7.4, 0.05, -11).cyl(0.05, 0.05, 2.4, -7.4, 0.1, -11.2, 6, false);
  b.cubuk([-7.4, 2.45, -11.2], [-7.4, 2.45, -10.8], 0.08);
  b.cyl(0.1, 0.26, 0.16, -7.4, 2.3, -10.8, 8);
  b.sk('sari').cyl(0.36, 0.36, 0.95, -5.9, 0.05, -11.1, 12);
  b.cyl(0.36, 0.36, 0.95, -5.0, 0.05, -11.1, 12);
  if (L > 2) {
    b.sk('kirmizi').push(-2.6, 0.75, -10.9, 0, 0, 0);
    b.push(-1.3, 0, 0, 0, 0, -Math.PI / 2);
    b.torna(
      [
        [0.01, -0.25],
        [0.4, -0.16],
        [0.6, 0.06],
        [0.6, 2.54],
        [0.4, 2.76],
        [0.01, 2.85],
      ],
      0,
      0,
      0,
      14,
      { kapak: false },
    );
    b.pop();
    b.pop();
    b.sk('celikKoyu');
    for (const q of [-0.8, 0.8]) b.slab(0.2, 0.4, 0.9, -2.6 + q, 0.03, -10.9);
    s.yazi('KÖPÜK', 0.36, -2.6, 0.8, -10.27, 0, { fg: '#fff', is: 0.3 });
  }
  if (L > 3) {
    b.sk('kirmizi');
    const y = 0.62;
    b.cubuk([-X, y, za], [X, y, za], 0.12).cubuk([-X, y, za], [-X, y, zb], 0.12).cubuk([X, y, za], [X, y, zb], 0.12);
    for (const q of [-1, 1]) {
      b.sk('celikKoyu').cyl(0.05, 0.05, 2.2, q * X, 0.3, zb, 6, false);
      b.sk('sari').box(0.24, 0.3, 0.2, q * X, 2.5, zb, 0.04);
      b.paint('#38E87A', { r: 0.4, e: 5 }).box(0.1, 0.1, 0.22, q * X, 2.55, zb);
      g.hale(q * X, 2.55, zb + 0.1, 1.2, '#38E87A', 0.6, 0.2);
    }
  }
  // rüzgâr tulumu
  const wx = 9.6;
  b.sk('beyazMetal').cyl(0.08, 0.05, 5.9, wx, 0.05, -11.2, 8, false);
  b.push(wx + 0.1, 5.75, -11.2, 0, 0, -Math.PI / 2 - 0.16);
  for (let i = 0; i < 5; i++) {
    b.paint(i % 2 ? '#F4F3EE' : '#F0601E', { r: 0.75 });
    const r = (q) => lerp(0.36, 0.19, q / 5);
    b.torna(
      [
        [r(i), i * 0.46],
        [r(i + 1), (i + 1) * 0.46],
      ],
      0,
      0,
      0,
      10,
      { kapak: false },
    );
  }
  b.pop();
  g.ikaz(wx, 6.1, -11.2, 1.2);
}

// ═════════════════════════════════════════════════════════════ kayıt ve dışa açılan işlevler
const YAPILAR = {
  office: cOfis,
  tower: cKule,
  lighthouse: cFener,
  wind: cTurbin,
  park: { kur: bahce },
  mast: { kur: direk },
  garage: { kur: garaj },
  workshop: cAtolye,
  customs: cGumruk,
  cfs: cDepo,
  gate: cKapi,
  railterm: { kur: rayUcu },
};
const _model = new Map();
function model(kayit, kind, level) {
  const key = kind + level;
  let m = _model.get(key);
  if (m) return m;
  const c = { b: new Yapi(), s: new Tabela(), g: new Isik(), h: null, m: {}, L: level };
  kayit.kur(c, level);
  m = {
    govde: c.b.build(),
    tabela: c.s.bos ? null : c.s.build(),
    isik: c.g.bos ? null : c.g.build(),
    hareket: c.h ? c.h.build() : null,
    isikHareket: c.gh ? c.gh.build() : null,
    meta: c.m,
    ucgen: c.b.tris + (c.h ? c.h.tris : 0) + (c.s.p.length + c.g.p.length) / 9,
  };
  _model.set(key, m);
  return m;
}
function ornek(kayit, kind, level) {
  const m = model(kayit, kind, level),
    group = new THREE.Group();
  group.name = kind + level;
  const o = { group, meta: m.meta, hareket: null, isik: null };
  const g = new THREE.Mesh(m.govde, yapiMat());
  g.castShadow = g.receiveShadow = true;
  group.add(g);
  if (m.hareket) {
    const n = m.meta.ornek || 0;
    o.hareket = n ? new THREE.InstancedMesh(m.hareket, yapiMat(), n) : new THREE.Mesh(m.hareket, yapiMat());
    o.hareket.castShadow = true;
    o.hareket.receiveShadow = !n;
    if (n) o.hareket.frustumCulled = false;
    group.add(o.hareket);
  }
  if (m.tabela) {
    const s = new THREE.Mesh(m.tabela, tabelaMat());
    s.receiveShadow = true;
    s.renderOrder = 1;
    group.add(s);
  }
  if (m.isik) {
    o.isik = new THREE.Mesh(m.isik, isikMat(!!m.meta.serit));
    o.isik.renderOrder = 5;
    group.add(o.isik);
  }
  if (m.isikHareket) {
    o.isikHareket = new THREE.Mesh(m.isikHareket, isikMat());
    o.isikHareket.renderOrder = 6;
    group.add(o.isikHareket);
  }
  const canli = kayit.canli ? kayit.canli(o) : null;
  return {
    group,
    kind,
    level,
    triangles: Math.round(m.ucgen),
    ...(o.api || {}),
    update(dt, t, env) {
      uWind.value = env && env.wind !== undefined ? env.wind : 0.35;
      if (canli) canli(dt, t, env);
    },
  };
}
/** Yapı üret. level 1..5 */
export function createBuilding(kind, level = 1) {
  const k = YAPILAR[kind];
  if (!k) throw new Error('bilinmeyen yapı: ' + kind);
  return ornek(k, kind, clamp(Math.round(level), 1, 5));
}
/** Geliştirme: tabela atlasının tuvali ve doluluğu */
export const signAtlas = () => ({ canvas: atlas.cv, used: atlas.dolu / AT_H });
export const BUILDING_KINDS = Object.keys(YAPILAR);
const ZEMIN = { block: { kur: blokZemin('block') }, reefer: { kur: blokZemin('reefer') }, hazmat: { kur: blokZemin('hazmat') } };
/** İstif bloğu zemini üret. kind: 'block' | 'reefer' | 'hazmat' */
export function createBlockGround(kind, level = 1) {
  const k = ZEMIN[kind];
  if (!k) throw new Error('bilinmeyen blok: ' + kind);
  return ornek(k, 'z' + kind, clamp(Math.round(level), 1, 5));
}
