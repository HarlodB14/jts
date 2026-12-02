// JTS inzichten per vacature: salaris(indicatie), reisafstand/-tijd vanaf je vertrekplaats en cv-match.
// Alles lokaal berekend: er gaat niets naar een externe dienst. Reistijden zijn schattingen; voor exacte
// tijden linkt de app naar Google Maps en 9292.
(function (root) {
  // [lat, lon, station]: station 2 = intercity, 1 = sprinter/tram, 0 = alleen bus.
  const PLACES = {
    "tilburg": [51.560, 5.091, 2], "amsterdam": [52.370, 4.895, 2], "amsterdam-zuidoost": [52.312, 4.947, 2], "utrecht": [52.090, 5.121, 2],
    "rotterdam": [51.924, 4.478, 2], "den haag": [52.078, 4.300, 2], "eindhoven": [51.441, 5.478, 2], "groningen": [53.219, 6.567, 2],
    "maasdijk": [51.957, 4.212, 0], "deventer": [52.255, 6.163, 2], "apeldoorn": [52.211, 5.970, 2], "delft": [52.012, 4.357, 2],
    "hoofddorp": [52.303, 4.689, 2], "sliedrecht": [51.821, 4.776, 1], "amersfoort": [52.156, 5.388, 2], "rosmalen": [51.716, 5.365, 1],
    "zwolle": [52.517, 6.083, 2], "uden": [51.661, 5.619, 0], "zoetermeer": [52.057, 4.494, 1], "oosterwolde": [52.991, 6.290, 0],
    "veghel": [51.616, 5.549, 0], "breda": [51.589, 4.776, 2], "amstelveen": [52.301, 4.864, 1], "veenendaal": [52.028, 5.558, 1],
    "haarlem": [52.387, 4.646, 2], "arnhem": [51.985, 5.899, 2], "vianen": [51.992, 5.092, 0], "lijnden": [52.348, 4.755, 0],
    "enschede": [52.221, 6.894, 2], "leiden": [52.160, 4.497, 2], "assen": [52.993, 6.562, 2], "den bosch": [51.690, 5.304, 2],
    "rijswijk": [52.036, 4.325, 1], "tiel": [51.886, 5.430, 1], "papendrecht": [51.832, 4.689, 0], "beverwijk": [52.483, 4.657, 1],
    "numansdorp": [51.731, 4.437, 0], "hilversum": [52.223, 5.176, 2], "hengelo": [52.266, 6.793, 2], "harderwijk": [52.342, 5.620, 1],
    "ridderkerk": [51.872, 4.603, 0], "oud-beijerland": [51.824, 4.413, 0], "emmeloord": [52.711, 5.749, 0], "nieuwegein": [52.029, 5.081, 1],
    "meppel": [52.696, 6.194, 1], "wageningen": [51.970, 5.665, 0], "oldenzaal": [52.313, 6.929, 1], "emmen": [52.786, 6.898, 1],
    "nunspeet": [52.375, 5.786, 1], "heemstede": [52.355, 4.620, 1], "eersel": [51.357, 5.318, 0], "hendrik-ido-ambacht": [51.845, 4.638, 0],
    "stolwijk": [51.972, 4.773, 0], "etten-leur": [51.570, 4.637, 1], "zaandam": [52.439, 4.826, 2], "heerenveen": [52.960, 5.920, 1],
    "baarn": [52.212, 5.287, 1], "maastricht aachen airport": [50.916, 5.770, 0], "domburg": [51.564, 3.497, 0], "naarden": [52.296, 5.162, 1],
    "bunnik": [52.067, 5.198, 1], "dirksland": [51.749, 4.100, 0], "maarsbergen": [52.047, 5.392, 1], "bilthoven": [52.129, 5.204, 1],
    "groenlo": [52.042, 6.612, 0], "schiphol": [52.309, 4.762, 2], "venlo": [51.370, 6.172, 2], "maastricht": [50.851, 5.691, 2],
    "berkel en rodenrijs": [51.993, 4.475, 1], "nuenen": [51.471, 5.552, 0], "doetinchem": [51.965, 6.289, 1], "gouda": [52.017, 4.708, 2],
    "huis ter heide": [52.115, 5.237, 0], "veldhoven": [51.418, 5.403, 0], "almere": [52.371, 5.222, 2], "badhoevedorp": [52.338, 4.785, 0],
    "odijk": [52.053, 5.235, 0], "breukelen": [52.172, 5.001, 1], "zeewolde": [52.330, 5.541, 0], "stellendam": [51.808, 4.033, 0],
    "boxtel": [51.591, 5.329, 1], "kinderdijk": [51.884, 4.638, 0], "wognum": [52.668, 5.026, 0], "elst": [51.920, 5.849, 1],
    "hattem": [52.475, 6.065, 0], "elburg": [52.444, 5.832, 0], "boxmeer": [51.646, 5.947, 1], "ede": [52.040, 5.667, 2],
    "belfeld": [51.317, 6.115, 0], "diemen": [52.339, 4.960, 1], "weert": [51.251, 5.707, 2], "drachten": [53.105, 6.099, 0],
    "veenhuizen": [53.039, 6.389, 0], "oss": [51.765, 5.518, 1], "helmond": [51.476, 5.661, 1], "roosendaal": [51.531, 4.465, 2],
    "bergen op zoom": [51.495, 4.287, 1], "oosterhout": [51.645, 4.860, 0], "waalwijk": [51.683, 5.070, 0], "dongen": [51.627, 4.939, 0],
    "oisterwijk": [51.579, 5.188, 1], "goirle": [51.521, 5.067, 0], "best": [51.507, 5.390, 1], "geldrop": [51.421, 5.558, 1],
    "valkenswaard": [51.351, 5.459, 0], "vught": [51.653, 5.288, 1], "schiedam": [51.919, 4.400, 2], "vlaardingen": [51.912, 4.341, 1],
    "capelle aan den ijssel": [51.929, 4.578, 0], "barendrecht": [51.856, 4.535, 1], "dordrecht": [51.813, 4.690, 2], "zeist": [52.090, 5.233, 0],
    "houten": [52.028, 5.168, 1], "de bilt": [52.110, 5.181, 0], "maarssen": [52.135, 5.032, 1], "ijsselstein": [52.020, 5.043, 0],
    "nijmegen": [51.842, 5.853, 2], "leeuwarden": [53.201, 5.800, 2], "alkmaar": [52.632, 4.748, 2], "lelystad": [52.518, 5.471, 2],
    "hoorn": [52.643, 5.060, 1], "purmerend": [52.505, 4.959, 1], "leidschendam": [52.083, 4.390, 0], "voorburg": [52.072, 4.358, 1],
    "zaltbommel": [51.810, 5.248, 1], "gorinchem": [51.836, 4.973, 1], "middelburg": [51.499, 3.611, 1], "vlissingen": [51.443, 3.573, 1],
    "goes": [51.504, 3.889, 1], "heerlen": [50.888, 5.979, 1], "sittard": [51.000, 5.869, 1], "roermond": [51.194, 5.987, 2],
    "rijen": [51.590, 4.919, 1], "gilze": [51.544, 4.940, 1], "kaatsheuvel": [51.656, 5.043, 0], "udenhout": [51.610, 5.143, 0],
    "berkel-enschot": [51.585, 5.143, 0], "hilvarenbeek": [51.486, 5.137, 0], "capelle": [51.929, 4.578, 0], "krimpen aan den ijssel": [51.917, 4.600, 0],
    "zundert": [51.470, 4.656, 0], "heusden": [51.731, 5.137, 0], "drunen": [51.686, 5.133, 0], "schijndel": [51.622, 5.432, 0],
    "son": [51.515, 5.493, 0], "woerden": [52.085, 4.883, 2], "zutphen": [52.139, 6.196, 1], "alphen aan den rijn": [52.129, 4.656, 1],
  };
  const ALIASES = { "the hague": "den haag", "'s-gravenhage": "den haag", "s-gravenhage": "den haag", "'s-hertogenbosch": "den bosch",
    "s-hertogenbosch": "den bosch", "hertogenbosch": "den bosch", "hengelo ov": "hengelo", "eindhoven area": "eindhoven" };

  const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  // Zoek de plaats in een locatietekst als "Etten-Leur, North Brabant, Netherlands" of "Amsterdam Nieuw-West".
  function findPlace(location) {
    const loc = norm(location);
    if (!loc) return null;
    for (const [a, key] of Object.entries(ALIASES)) if (loc.includes(a)) return { key, name: titleCase(key), ll: PLACES[key] };
    let best = null;
    for (const key of Object.keys(PLACES)) {
      const re = new RegExp(`(^|[^a-z])${key.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")}($|[^a-z])`);
      if (re.test(loc) && (!best || key.length > best.length)) best = key;
    }
    return best ? { key: best, name: titleCase(best), ll: PLACES[best] } : null;
  }
  const titleCase = (s) => s.replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\bAan Den\b/g, "aan den").replace(/\bEn\b/g, "en");

  function haversine([la1, lo1], [la2, lo2]) {
    const r = Math.PI / 180, dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r;
    const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(a));
  }

  // Grove schatting: hemelsbreed x omrijfactor, gemiddelde snelheden per afstand. OV: voor- en natransport,
  // wachttijd, treinsnelheid en een overstap bij langere ritten of een bestemming zonder intercitystation.
  function travel(fromLoc, toLoc, remote) {
    const from = findPlace(fromLoc) || { key: "tilburg", name: "Tilburg", ll: PLACES.tilburg };
    const to = findPlace(toLoc);
    if (!to) return { from: from.name, to: null, remote: !!remote || /remote|thuis|anywhere/i.test(toLoc || "") };
    const km = haversine(from.ll, to.ll);
    if (km < 2) return { from: from.name, to: to.name, km: 0, same: true, car: { km: 0, min: 10 }, ov: { min: 15 } };
    const roadKm = km * (km < 25 ? 1.35 : 1.22);
    const speed = roadKm < 20 ? 45 : roadKm < 60 ? 72 : 88;
    const carMin = roadKm / speed * 60 + 8;   // + parkeren/stad in en uit
    const st = Math.min(from.ll[2], to.ll[2]);
    const trainKm = km * 1.2;
    let ovMin = 12 + 6 + trainKm / (st === 2 ? 95 : 65) * 60 + 10;   // naar station + wachten + rit + naar werk
    if (to.ll[2] === 0) ovMin += 20;            // laatste stuk met de bus
    else if (to.ll[2] === 1 && from.ll[2] === 2) ovMin += 8;   // overstap op sprinter
    if (km > 45) ovMin += 8;                    // meestal een overstap
    return { from: from.name, to: to.name, km: Math.round(km), car: { km: Math.round(roadKm), min: round5(carMin) }, ov: { min: round5(ovMin), station: to.ll[2] } };
  }
  const round5 = (m) => Math.max(5, Math.round(m / 5) * 5);
  const fmtMin = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} u ${String(m % 60).padStart(2, "0")}`);

  // ---------- salaris ----------
  const num = (s) => {
    let t = String(s).replace(/[€\s]/g, "");
    const k = /k$/i.test(t); t = t.replace(/k$/i, "");
    // 3.200 of 3,200 = duizendtal; 3.200,50 of 3200,50 = decimalen weggooien
    t = t.replace(/[.,]\d{2}$/, (m) => (/[.,]\d{3}/.test(t) || t.length > 6 ? "" : m)).replace(/[.,](?=\d{3}\b)/g, "").replace(",", ".");
    const n = parseFloat(t);
    return k ? n * 1000 : n;
  };
  function toMonthly(n, unit) {
    if (/jaar|year|annual|p\.?j/i.test(unit) || n > 15000) return n / 12.96;   // incl. 8% vakantiegeld
    if (/uur|hour/i.test(unit) || n < 150) return n * 168;
    return n;
  }
  function parseSalary(job) {
    const fmt = (lo, hi, src, note) => ({ lo: Math.round(lo / 50) * 50, hi: Math.round(hi / 50) * 50, source: src, note });
    const range = (txt) => {
      const m = String(txt).match(/€\s?(\d(?:[\d.,]*\d)?k?)(?:,-+)?\s*(?:-|–|tot|to|t\/m|en|and)\s*€?\s?(\d(?:[\d.,]*\d)?k?)\s*(?:bruto\s*)?(?:per|p\/|\/|a)?\s*(maand|mnd|jaar|year|month|uur|hour|p\.?m|p\.?j)?/i);
      if (m) return [num(m[1]), num(m[2]), m[3] || ""];
      const one = String(txt).match(/€\s?(\d(?:[\d.,]*\d)?k?)\s*(?:bruto\s*)?(?:per|p\/|\/|a)?\s*(maand|mnd|jaar|year|month|uur|hour|p\.?m|p\.?j)?/i);
      return one ? [num(one[1]), num(one[1]), one[2] || ""] : null;
    };
    if (job.salary) {
      const r = range(job.salary);
      if (r && r[0] > 0) {
        const out = fmt(toMonthly(r[0], r[2] || job.salary), toMonthly(r[1], r[2] || job.salary), "vacature");
        // Uurtarief voor freelancers, stage- of bijbaanvergoeding: niet omrekenen, maar tonen zoals vermeld.
        if (out.lo < 1200 || out.hi > 12000) { out.raw = job.salary; out.odd = true; }
        return out;
      }
    }
    const text = String(job.full_text || "");
    const scale = text.match(/(?:salaris)?schaal\s*(\d{1,2})/i);
    // Bedragen in de tekst, alleen met een salaris-woord vlak ervoor (geen omzet of budgetten).
    const AMOUNT = /€\s?\d(?:[\d.,]*\d)?k?(?:,-+)?(?:\s*(?:-|–|tot|to|t\/m|en|and)\s*€\s?\d(?:[\d.,]*\d)?k?)?[^.\n€]{0,30}/gi;
    for (const m of text.matchAll(AMOUNT)) {
      const before = text.slice(Math.max(0, m.index - 80), m.index);
      if (!/salaris|salary|bruto|gross|beloning|verdien|schaal\s*\d|pay\b|compensation/i.test(before + m[0])) continue;
      const r = range(m[0]);
      if (!r || r[0] < 1500 || r[1] > 250000) continue;
      const lo = toMonthly(r[0], r[2]), hi = toMonthly(r[1], r[2]);
      if (lo >= 1500 && hi <= 12000) return fmt(lo, hi, "tekst", scale ? `schaal ${scale[1]}` : "");
    }
    // Geen bedrag: indicatie voor junior IT in NL, iets hoger in de Randstad en voor data/cloud/security.
    const t = norm(job.title);
    let lo = 2900, hi = 3800;
    if (job.traineeship || /trainee|graduate|starter/.test(t)) { lo = 2900; hi = 3500; }
    if (/data|cloud|devops|security|engineer|consultant/.test(t)) { lo += 150; hi += 300; }
    if (/medior/.test(t)) { lo += 600; hi += 900; }
    if (/amsterdam|utrecht|den haag|the hague|rotterdam|schiphol|amstelveen/i.test(job.location || "")) { lo += 150; hi += 200; }
    return fmt(lo, hi, "schatting", scale ? `schaal ${scale[1]} genoemd in vacature` : "");
  }

  // ---------- cv-match ----------
  const LANG_SKILLS = ["Engels", "Nederlands"];
  function cvMatch(job, cv, findSkills) {
    const jobSkills = [...new Set([...(job.skills || []), ...findSkills(job.full_text || "")])].filter((s) => !LANG_SKILLS.includes(s));
    const mine = new Set(findSkills(cv || ""));
    const have = jobSkills.filter((s) => mine.has(s));
    const miss = jobSkills.filter((s) => !mine.has(s));
    const m = job.match || {};
    const ignored = new Set((m.ignored_unrealistic || []).map(norm));
    const pct = jobSkills.length ? Math.round(100 * have.length / jobSkills.length) : null;
    return { jobSkills, have, miss: miss.filter((s) => !ignored.has(norm(s))), pct,
      ai: m.ai ? m.score : null, local: m.score != null ? m.score : null, reason: m.reason || "",
      aiMissing: m.missing_realistic || [], ignored: m.ignored_unrealistic || [], matched: m.matched_skills || [] };
  }

  const api = { PLACES, findPlace, travel, fmtMin, parseSalary, cvMatch, haversine };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.JTSInsights = api;
})(typeof window !== "undefined" ? window : globalThis);
