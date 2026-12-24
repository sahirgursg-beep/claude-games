// Kara modülünün yapı malzemesi: tek gölgelendirici, köşedeki "tür" (aFac.z) yüzeyi seçer.
// Pencereler, kiremitler, taş sıraları doku değil hesapla çizilir; piksel genişliğine göre süzülür (yakında keskin, uzakta titremez).
// Türler: 0 düz · 1 ev cephesi · 2 apartman · 3 cam giydirme · 4 kiremit · 5 bant pencereli ofis · 6 lamba · 7 dükkân · 8 kurşun/bakır kubbe · 9 taş duvar
//         10 rıhtım duvarı (gelgit izi) · 11 lastik · 12 çelik · 13 teras çatı · 14 kaya/tahkimat · 15 ahşap · 16 balast+travers · 17 beton (köprü/tünel) · 18 boyalı köprü çeliği
import * as THREE from 'three';
import { U } from './kit.js';
import { L, G, GLSL_LINES, GROW_PARS, GROW_CODE } from './land-util.js';

const cache = {};
// mode: 'static' | 'city' (aGrow: T0,T1,y) | 'part' (aGrow: parça, evre, tür) | 'bridge' (aGrow: T0,T1,iş)
export function landMaterial(mode = 'static') {
  if (cache[mode]) return cache[mode];
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uNight: U.uNight, uWet: U.uWet, uTime: U.uTime, uNoise: L.uNoise, uNoiseN: L.uNoiseN, uCity: L.uCity, uPart: L.uPart, uBridge: L.uBridge, uSag: BR.uSag, uClamp: BR.uClamp });
    let pars = 'attribute vec4 aFac; varying vec4 vFac; varying vec3 vLw; varying vec3 vNw; flat varying float vSeed;\n', code = '';
    if (mode === 'city') { pars += GROW_PARS; code = GROW_CODE; }
    if (mode === 'part') { pars += PART_PARS; code = PART_CODE; }
    if (mode === 'bridge') { pars += BR.pars; code = BR.code; }
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + pars)
      .replace('#include <color_vertex>', `vColor = vec4(color.rgb*color.rgb, 1.); vSeed = aFac.w;
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb = mix(vColor.rgb, vColor.rgb*instanceColor.rgb, color.a); vSeed += fract(instanceMatrix[3][0]*.137 + instanceMatrix[3][2]*.071)*97.;
        #endif
        vFac = aFac;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${code}
        vec4 lw = vec4(transformed,1.); vec3 nw = normal;
        #ifdef USE_INSTANCING
          lw = instanceMatrix*lw; nw = mat3(instanceMatrix)*nw;
        #endif
        vLw = (modelMatrix*lw).xyz; vNw = nw;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vFac; varying vec3 vLw; varying vec3 vNw; flat varying float vSeed; uniform float uNight, uWet, uTime; float gR, gM; vec3 gE, gB;\n${GLSL_LINES}`)
      .replace('#include <color_fragment>', FRAG)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(gR, gR*.55, uWet);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gM;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + mat3(viewMatrix)*gB);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gE;');
  };
  m.customProgramCacheKey = () => 'landMat_' + mode; return (cache[mode] = m);
}

// Parsel parçaları: aGrow = (parça no, evre 0..1, tür 0 keson · 1 güverte donanımı · 2 doğal kıyı eşyası)
export const PART_PARS = 'attribute vec3 aGrow; uniform float uPart[20];\n';
export const PART_CODE = /* glsl */`
  { float k = uPart[int(aGrow.x+.5)]; float q;
    if (aGrow.z < .5) { q = smoothstep(0.,1., (k-.40-aGrow.y*.28)/.12); transformed.y -= 24.*(1.-q); if (k < .4) transformed = vec3(0.,-9000.,0.); }
    else if (aGrow.z < 1.5) { q = smoothstep(.86+aGrow.y*.06, .94+aGrow.y*.06, k); transformed.y -= 7.*(1.-q); if (k < .86) transformed = vec3(0.,-9000.,0.); }
    else { q = 1.-smoothstep(0.,.16,k); transformed.y -= 7.*(1.-q); if (q < .001) transformed = vec3(0.,-9000.,0.); } }
`;
// Köprü: aGrow = (T0 beliriş, T1 kayboluş, iş). iş: 0 sabit · 1 mavnadan kaldırılan tabliye parçası · 2+n tırmanan kalıp (uClamp[n] kotuna kadar görünür: 0 kule, 1 ayak, 2 ankraj, 3 keson)
// aFac.w = ana açıklıktaki parabol payı: tabliye asılmadan önce boş kablo daha yüksektedir, yüklendikçe son biçimine iner.
export const BR = {
  uSag: { value: 0 }, uClamp: { value: new Float32Array(4) }, pars: 'attribute vec3 aGrow; uniform float uBridge, uSag, uClamp[4];\n',
  code: /* glsl */`
  { if (uBridge <= aGrow.x || uBridge > aGrow.y) transformed = vec3(0.,-9000.,0.);
    else { if (aGrow.z > 1.5) transformed.y = min(transformed.y, uClamp[int(aGrow.z-1.5)]); else if (aGrow.z > .5) { float f = clamp((uBridge-aGrow.x)/.09, 0., 1.); transformed.y -= 57.*(1.-f*f*(3.-2.*f)); } transformed.y += uSag*aFac.w; } }
`,
};

const FRAG = /* glsl */`
  vec3 col = vColor.rgb; int kd = int(vFac.z+.5); float u = vFac.x, v = vFac.y, sd = vSeed; gR = .78; gM = 0.; gE = vec3(0.); gB = vec3(0.);
  float wu = fwidth(u), wv = fwidth(v); vec3 P = vLw; float side = 1.-abs(vNw.y); vec2 pw = mix(P.xz, vec2(P.x+P.z, P.y), side);
  vec4 n0 = texture2D(uNoise, pw/7.), n1 = texture2D(uNoise, pw/43.);
  float lit = smoothstep(.15,.7,uNight);
  if (kd == 0) { col *= .9 + .2*n1.r; col *= .96+.08*n0.g; }
  else if (kd == 1 || kd == 2 || kd == 5 || kd == 7) {
    // delikli cepheler
    float bay = kd==1 ? 3.1 : kd==2 ? 3.5 : kd==5 ? 1.6 : 4.6, fl = kd==1 ? 3. : kd==2 ? 3.1 : kd==5 ? 3.7 : 4.2;
    float ci = floor(u/bay), fj = floor(v/fl); float hc = h21(vec2(ci, fj)+sd*1.7), hk = h21(vec2(ci*1.3, sd*2.3+5.)), hs = h21(vec2(sd, 3.7));
    vec2 wx, wy; vec3 frame = ${G('#F4F1E8')}; float ex = 1.;
    if (kd==1) { wx = vec2(1.0,2.1); wy = vec2(.95,2.35); ex = step(.16, hc); if (fj < .5 && hc > .8) { wy = vec2(.02,2.2); } }
    else if (kd==2) { if (hk > .45) { wx = vec2(.55,2.95); wy = vec2(.12,2.4); } else { wx = vec2(1.05,2.45); wy = vec2(1.,2.4); } }
    else if (kd==5) { wx = vec2(.07,1.53); wy = vec2(.95,2.95); }
    else { wx = vec2(.3,4.3); wy = vec2(.35,3.05); }
    float above = smoothstep(-.02,.02,v)*ex; wv = max(wv, .001);
    float gx = pulse(u,wu,bay,wx.x,wx.y), gy = pulse(v,wv,fl,wy.x,wy.y), glass = gx*gy*above;
    float fx = pulse(u,wu,bay,wx.x-.12,wx.y+.12), fy = pulse(v,wv,fl,wy.x-.12,wy.y+.12), fr = max(0., fx*fy*above-glass);
    col *= .93 + .12*n1.r; col *= mix(.74, 1., smoothstep(-.3, 2.6, v)); col *= 1. - .10*smoothstep(.55,.8,texture2D(uNoise, vec2(pw.x/3., pw.y/40.)).r);
    if (kd==1) { float sx = pulse(u,wu,bay,wx.x-.62,wx.x-.14)+pulse(u,wu,bay,wx.y+.14,wx.y+.62); vec3 sc = hs < .3 ? ${G('#3E7C9C')} : hs < .55 ? ${G('#4B8A63')} : hs < .75 ? ${G('#7FA3A8')} : ${G('#F1E7D3')};
      col = mix(col, sc*(.85+.3*pulse(v,wv,.16,0.,.09)), min(1.,sx)*pulse(v,wv,fl,.95,2.35)*above*step(.02,hs)*(fj<.5&&hc>.8?0.:1.)); }
    if (kd==2) { float sl2 = pulse(v,wv,fl,0.,.2); col = mix(col, col*1.12, sl2); col *= 1.-.16*pulse(v,wv,fl,fl-.18,fl); }
    if (kd==5) { col *= 1.-.12*pulse(v,wv,fl,2.95,3.1); }
    if (kd==7) { float aw = pulse(v,wv,fl,3.1,3.75)*above; vec3 ac = hc < .25 ? ${G('#C9573B')} : hc < .5 ? ${G('#2F7F86')} : hc < .72 ? ${G('#F2B417')} : ${G('#F4F1E8')}; col = mix(col, ac, aw*.85*pulse(u,wu,bay,.15,4.45)); }
    col = mix(col, frame, fr*(kd==5?.35:.9));
    float mul = pulse(u,wu,bay,(wx.x+wx.y)*.5-.05,(wx.x+wx.y)*.5+.05)*(kd==5?0.:1.);
    vec3 gc = mix(vec3(.030,.055,.065), vec3(.10,.15,.17), h21(vec2(ci*3.1,fj*1.7+sd))*.7); float fv = v-fj*fl; gc *= mix(1., .35, smoothstep(wy.y-.28, wy.y-.12, fv)*(1.-min(1.,wv*2.)));
    gc = mix(gc, vec3(.55,.52,.46), step(.62,h21(vec2(ci*7.7,fj*2.9+sd*1.1)))*(kd==5?.12:.45)); gc = mix(gc, frame*.7, mul*.8);
    col = mix(col, gc, glass); gR = mix(.8, .1, glass); gM = glass*(kd==5?.35:.12);
    float hl = h21(vec2(ci*(kd==5?.34:1.)+.5, fj*1.9)+sd*3.3); if (kd==5) hl = h21(floor(vec2(ci/4.,fj))+sd*3.3);
    float on = step(hl, kd==5?.42:kd==7?.92:.5); vec3 lc = mix(vec3(1.,.55,.20), vec3(1.,.78,.46), h21(vec2(hl*91.,sd))); if (kd==5) lc = mix(lc, vec3(.80,.92,1.), .38); if (kd==7) lc = vec3(1.,.74,.42);
    gE = lc*glass*on*lit*(kd==7?1.15:.62)*(.5+.7*h21(vec2(hl*17.,3.)));
  }
  else if (kd == 3) {
    // cam giydirme cephe: kat şeridi, ince kayıtlar, panellerin hafif açısı
    float fl = 3.9, bay = 1.5, ci = floor(u/bay), fj = floor(v/fl); float sp = pulse(v,wv,fl,0.,.95), mu = pulse(u,wu,bay,0.,.09), fm = max(pulse(v,wv,fl,.9,1.02), pulse(v,wv,fl,0.,.1)); float hp = h21(vec2(ci,fj)+sd);
    float near = 1.-smoothstep(.5,1.6,wu/bay*2.); vec3 gl = col*(.72+.5*hp*near+.25*(1.-near)); gl = mix(gl, col*.55, sp*.6); gl *= .9+.25*n1.a; col = mix(gl, ${G('#D5DAD9')}, max(mu*.55, fm*.5)); gR = mix(.07, .3, max(mu,sp*.4)); gM = .62*(1.-max(mu,fm)*.6);
    gB = (vec3(h21(vec2(ci,fj)+1.3),h21(vec2(fj,ci)+4.1),h21(vec2(ci+7.,fj))) - .5)*.045*near;
    float hl = h21(floor(vec2(ci/5.,fj))*1.31+sd); float on = step(hl,.4)*(1.-sp)*(1.-mu); gE = mix(vec3(1.,.78,.5), vec3(.72,.88,1.), step(.6,h21(vec2(fj,sd))))*on*lit*(.22+.5*h21(vec2(hl*31.,1.)));
  }
  else if (kd == 4) {
    // kiremit çatı
    float rib = pulse(u,wu,.42,0.,.2), row = pulse(v,wv,.55,0.,.1); vec4 nt = texture2D(uNoise, vec2(u,v)/11.+sd*.37); float hs4 = fract(sd*7.13); col = mix(col, hs4 < .33 ? ${G('#B98468')} : hs4 < .66 ? ${G('#C98A66')} : ${G('#AE6249')}, .45); col *= .82+.3*fract(sd*3.7); col *= .80 + .30*nt.r + .12*n0.g; col = mix(col, col*vec3(1.12,1.05,.92), smoothstep(.5,.7,nt.a)); col *= 1.-.24*rib-.16*row; gR = .82;
  }
  else if (kd == 6) { gE = col*sd*lit; col = mix(col, vec3(.85), .4); gR = .3; }
  else if (kd == 8) { float seam = pulse(u,wu,1.4,0.,.1); col *= .88+.24*n1.r; col *= 1.-.18*seam; gR = .48; gM = .35; }
  else if (kd == 9) { float cr = floor(v/.55); float j = max(pulse(v,wv,.55,0.,.05), pulse(u+cr*.47,wu,1.1,0.,.05)); col *= .88 + .2*h21(vec2(cr, floor((u+cr*.47)/1.1)))*(1.-smoothstep(.2,.8,wv)) ; col *= .92+.16*n0.r; col *= 1.-.2*j; gR = .85; }
  else if (kd == 10) {
    // rıhtım duvarı: kalıp izleri, gelgit bandı, tuz ve yosun
    col *= .86 + .22*n1.r; col *= .95+.1*n0.g; float st = texture2D(uNoise, vec2(pw.x/5., P.y/46.)).r; col *= 1. - .22*smoothstep(.52,.78,st)*smoothstep(4.,1.,P.y);
    float f = P.y + (n0.r-.5)*.9 + (n1.a-.5)*.6; col = mix(col, ${G('#7D8577')}, smoothstep(1.9,1.2,f)*.75); col = mix(col, ${G('#3C4A3C')}, smoothstep(1.0,-.1,f)*.85); col = mix(col, ${G('#E2DED2')}, smoothstep(.25,.0,abs(f-2.1))*.35);
    float jt = max(pulse(P.x,fwidth(P.x),28.,0.,.12)*step(.5,abs(vNw.z)), pulse(P.y,fwidth(P.y),3.4,0.,.06)*.5); col *= 1.-.5*jt; gR = mix(.9,.45,smoothstep(1.6,.6,f));
  }
  else if (kd == 11) { col *= .8+.4*n0.r; gR = .68; }
  else if (kd == 12) { col *= .85+.3*n1.r; gR = .36; gM = .8; }
  else if (kd == 13) { col *= .84+.3*n1.a; col *= .94+.12*n0.g; col = mix(col, col*.8, smoothstep(.55,.72,n1.r)*.6); gR = .92; }
  else if (kd == 14) {
    vec4 r0 = texture2D(uNoise, pw/3.7); col *= .62 + .5*n0.r + .35*r0.a; float f = P.y + (n0.r-.5)*1.; col = mix(col, ${G('#6E7566')}, smoothstep(1.7,.8,f)*.7); col = mix(col, ${G('#3F4B3C')}, smoothstep(.7,-.4,f)*.8); gR = mix(.92,.5,smoothstep(1.4,.4,f)); vec2 bb = texture2D(uNoiseN, pw/7.).xy*2.-1.; gB = vec3(bb.x, bb.y*side, bb.y*(1.-side))*.55;
  }
  else if (kd == 15) { float pl = pulse(u,wu,.24,0.,.03); col *= .75+.4*n0.r; col *= 1.-.45*pl; gR = .86; }
  else if (kd == 16) {
    // balast ve traversler (dünya konumundan)
    vec3 bal = mix(${G('#8E9190')}, ${G('#B7B4AA')}, n0.g*.6+n0.b*.5); float dz = min(abs(P.z+205.), abs(P.z+211.)); float w = fwidth(P.x); float slp = pulse(P.x, w, .7, 0., .27)*band(dz, fwidth(P.z), -1., 1.28); col = mix(bal*(.85+.25*n1.r), ${G('#C9C5BA')}*(.9+.2*n0.r), slp*.9); col *= 1.-.22*band(dz, fwidth(P.z), .55, .95); gR = .95;
  }
  else if (kd == 17) { col *= .88+.2*n1.r; col *= .96+.08*n0.g; col *= 1.-.12*smoothstep(.5,.8,texture2D(uNoise, vec2(pw.x/4., P.y/60.)).r)*side; float f = P.y+(n0.r-.5); col = mix(col, ${G('#5B6756')}, smoothstep(1.7,.2,f)*.75); col *= 1.-.14*pulse(P.y,fwidth(P.y),4.,0.,.07)*side; gR = .88; }
  else if (kd == 18) { col *= .94+.1*n1.r; col *= 1.-.16*pulse(P.y,fwidth(P.y),6.,0.,.09)*side; gR = .42; gM = .15; if (abs(P.x+640.) < 24. && P.y > 6.) gE = col*vec3(.55,.68,1.)*lit*side*.34*(.35+.65*exp(-abs(P.y-64.)/16.)); } // köprü kulelerinde cephe aydınlatması
  col *= 1. - uWet*.25*(1.-gM); diffuseColor.rgb = col;
`;
