// Rafhlöðulíkan fyrir Nýja Húsið. Engin utanaðkomandi pakkar; virkar í vafra og Node.
// Notkun: import { SJALFGEFID, herma, kostnadur } from './likan.js'
//         herma(vedurgogn, { rafhlodur: 3, sellur: 30 })
// Skref: 1 klst. Orka í kWst, afl í kW.

export const SJALFGEFID = {
  rafhlodur: 2,            // fjöldi; hver 51,2 V x 200 Ah
  kWstPerRafhlodu: 10.24,
  nytanlegt: 0.9,          // hlutfall rýmdar sem má nota (forsenda)
  sellur: 20,
  kWPerSellu: 0.455,
  nytniSella: 0.78,        // kWst úr sellum / (kWst/m2 x kW); stillt af mælingu í Garðabæ
  einangrun: true,         // 100 mm á lofti; komin
  innihiti: 20,
  cop: 3.5,                // varmi út / rafmagn inn (skjalið: 4,0 og 6,7)
  daeluaflVarmi: 8,        // kW, mesta varmaafl
  neysluvatnVarmi: 9,      // kWst varma á dag (skjalið)
  taeki: 1.8,              // kWst á dag, ljós og heimilistæki (skjalið, án taps)
  bidtap: 0.055,           // kW, straumbreytir í lausagangi (Victron 48/15000)
  nytniStraumbreytis: 0.9,
  nytniRafhlodu: 0.95,     // hleðsla + afhleðsla
  varmageymir: 0,          // kWst varma sem má safna í hús og tank þegar sól er afgangs
  fyrsti: '06-01', sidasti: '08-15', // 76 dagar
};

// Varmatap upphitaðra rýma (kW), úr flipanum Varmatapsútreikningur.
// Allt húsið: leiðni+loft 194,1 W/K með einangrun, 350,8 W/K án; gólf 776 W. Upphituð rými = 82%.
export function varmatap(uti, p) {
  const UA = p.einangrun ? 0.1941 : 0.3508;
  return Math.max(0, 0.82 * (UA * (p.innihiti - uti) + 0.776 * (p.innihiti - 5) / 15));
}

const MAN = { 5: 0, 6: 31, 7: 61, 8: 92, 9: 123 };
const dagur = (s) => { const [m, d] = s.split('-').map(Number); return MAN[m] + d - 1; };

export function herma(gogn, stillingar = {}) {
  const p = { ...SJALFGEFID, ...stillingar };
  const d0 = dagur(p.fyrsti), d1 = dagur(p.sidasti);
  const rymd = p.rafhlodur * p.kWstPerRafhlodu * p.nytanlegt;
  const arin = Object.entries(gogn.ar).map(([ar, g]) => {
    let hledsla = rymd, varmi = 0, thorf = 0, skortur = 0, framl = 0, ofgnott = 0, skortdagar = 0, lengst = 0, nu = 0;
    for (let d = d0; d <= d1; d++) {
      let skDags = 0;
      for (let k = 0; k < 24; k++) {
        const i = d * 24 + k;
        // Steypt hús bregst hægt við: hitaþörf fylgir meðalhita síðasta sólarhrings.
        let t = 0; const fra = Math.max(0, i - 23);
        for (let j = fra; j <= i; j++) t += g.t10[j]; t = t / (i - fra + 1) / 10;
        const varmaThorf = varmatap(t, p) + p.neysluvatnVarmi / 24;
        const urGeymi = Math.min(varmi, varmaThorf); varmi -= urGeymi;
        const vThorf = Math.min(varmaThorf - urGeymi, p.daeluaflVarmi);
        const taeki = k >= 7 && k < 23 ? p.taeki / 16 : 0;
        const alag = (vThorf / p.cop + taeki) / p.nytniStraumbreytis + p.bidtap;
        const sol = g.sol[i] / 1000 * p.sellur * p.kWPerSellu * p.nytniSella;
        thorf += alag; framl += sol;
        let mism = sol - alag;
        if (mism >= 0) {
          const inn = Math.min(mism, (rymd - hledsla) / p.nytniRafhlodu);
          hledsla += inn * p.nytniRafhlodu; mism -= inn;
          const vInn = Math.min(mism * p.nytniStraumbreytis * p.cop, p.varmageymir - varmi, p.daeluaflVarmi - vThorf);
          if (vInn > 0) { varmi += vInn; const r = vInn / p.cop / p.nytniStraumbreytis; mism -= r; thorf += r; }
          ofgnott += mism;
        } else {
          const ut = Math.min(-mism, hledsla); hledsla -= ut;
          const s = -mism - ut; skortur += s; skDags += s;
        }
      }
      if (skDags > 0.5) { skortdagar++; nu++; lengst = Math.max(lengst, nu); } else nu = 0; // dagur telst með ef >0,5 kWst vantar
    }
    return { ar: +ar, thorf, framl, skortur, ofgnott, skortdagar, lengst };
  });
  const n = arin.length, dagar = d1 - d0 + 1, sum = (f) => arin.reduce((a, x) => a + f(x), 0);
  return {
    thekja: 1 - sum(x => x.skortur) / sum(x => x.thorf),   // hlutfall orkuþarfar sem kerfið annar
    skortdagarMedal: sum(x => x.skortdagar) / n,
    skortdagarVerst: Math.max(...arin.map(x => x.skortdagar)),
    lengstaSkortslota: Math.max(...arin.map(x => x.lengst)),
    skorturADag: sum(x => x.skortur) / Math.max(1, sum(x => x.skortdagar)),
    thorfADag: sum(x => x.thorf) / n / dagar,
    framleidslaADag: sum(x => x.framl) / n / dagar,
    arin,
  };
}

// Áætlað verð með VSK. Nettó eftir styrk.
export function kostnadur(stillingar = {}, { styrkur = 1500000 } = {}) {
  const p = { ...SJALFGEFID, ...stillingar }, f = 0.93;
  return Math.round(4141434 + (p.rafhlodur - 2) * 402419 * f + (p.sellur - 20) * 41524 * f - styrkur);
}

// ---- Upphitun á köldu húsi í byrjun sumars ----
// Húsið er ein varmarýmd (steypa, kWst á hverja gráðu) sem byrjar við meðalútihita dagana á undan.
// aflgjafi 'varmadaela': takmarkast af sól, rafhlöðum og daeluaflVarmi. 'eldur': stöðugt varmaafl eldurKW allan sólarhringinn.
export const UPPHITUN = {
  massi: 18,            // kWst/°C, gróft mat út frá teikningu (raunhæft bil 12-24)
  upphafsdagur: '06-01',
  markhiti: 20,         // °C, telst orðið hlýtt
  aflgjafi: 'varmadaela',
  eldurKW: 10,
};

export function upphitun(gogn, stillingar = {}) {
  const p = { ...SJALFGEFID, ...UPPHITUN, ...stillingar };
  const i0 = dagur(p.upphafsdagur) * 24;
  if (i0 < 7 * 24) throw new Error('upphafsdagur þarf að vera 8. maí eða síðar');
  const rymd = p.rafhlodur * p.kWstPerRafhlodu * p.nytanlegt;
  const arin = Object.entries(gogn.ar).map(([ar, g]) => {
    const fra = Math.max(0, i0 - 30 * 24);
    let hus = 0; for (let j = fra; j < i0; j++) hus += g.t10[j] / 10; hus /= i0 - fra;
    const upphafshiti = hus; let hledsla = rymd, varmi = 0, raf = 0, klst = null;
    for (let i = i0; i < g.t10.length; i++) {
      const uti = g.t10[i] / 10;
      const UA = 0.82 * (p.einangrun ? 0.1941 : 0.3508), tap = UA * (hus - uti) + 0.82 * 0.776 * (hus - 5) / 15;
      let q;
      if (p.aflgjafi === 'eldur') q = p.eldurKW;
      else {
        const sol = g.sol[i] / 1000 * p.sellur * p.kWPerSellu * p.nytniSella;
        const annad = p.bidtap;
        const tilbod = Math.max(0, sol + hledsla - annad);
        q = Math.min(p.daeluaflVarmi, tilbod * p.nytniStraumbreytis * p.cop);
        const notad = q / p.cop / p.nytniStraumbreytis + annad, mism = sol - notad;
        raf += notad;
        hledsla = Math.max(0, Math.min(rymd, hledsla + (mism > 0 ? mism * p.nytniRafhlodu : mism)));
      }
      varmi += q; hus += (q - tap) / p.massi;
      if (hus >= p.markhiti) { klst = i - i0 + 1; break; }
    }
    return { ar: +ar, upphafshiti, dagar: klst === null ? null : klst / 24, varmi, raf };
  });
  const d = arin.map(x => x.dagar ?? Infinity).sort((a, b) => a - b);
  const medal = (f) => arin.reduce((a, x) => a + f(x), 0) / arin.length;
  return { midgildiDagar: d[Math.floor(d.length / 2)], fljotast: d[0], haegast: d[d.length - 1],
    upphafshiti: medal(x => x.upphafshiti), varmi: medal(x => x.varmi), raf: medal(x => x.raf), arin };
}
