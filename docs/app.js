// JTS - Job Tracking System frontend
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const L = window.JTSLetter;

  // ---------- opslag (alleen op dit apparaat) ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem("jts." + k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem("jts." + k, JSON.stringify(v)); } catch { /* privé-modus */ } },
  };
  const profile = Object.assign({ name: "", email: "", phone: "", cv: "", coreStory: L.CORE_STORY, coreStoryEn: L.CORE_STORY_EN,
    key: "", model: L.DEFAULT_MODEL, home: "Tilburg", minScore: null }, store.get("profile", {}));
  profile.model = L.normalizeModel(profile.model);   // oude, trage modelkeuze omzetten
  // Kernverhaal bijwerken: oude standaardtekst of de oude CBYTE-zin (tegenwoordige tijd) naar de nieuwe versie.
  {
    const nl = L.upgradeStory(profile.coreStory, "nl"), en = L.upgradeStory(profile.coreStoryEn, "en");
    if (nl !== profile.coreStory || en !== profile.coreStoryEn) {
      profile.coreStory = nl; profile.coreStoryEn = en; store.set("profile", profile);
      setTimeout(() => toast("Kernverhaal bijgewerkt: OGD toegevoegd en CBYTE in de verleden tijd"), 1500);
    }
  }
  const status = store.get("status", {});      // id -> {s: skip|saved|applied, at, title, company, url}
  const answers = store.get("answers", {});    // id -> { q, lang, maxChars, items: [{question, limit, lang, answer}], at }
  const letters = store.get("letters2", {});   // id -> tekst (nieuwe versie: oude, onvolledige brieven niet hergebruiken)
  const letterLang = store.get("letterLang", {}); // id -> "nl" | "en": gekozen brieftaal (anders de taal van de vacature)
  const langOf = (job) => letterLang[job.id] || (job.lang === "en" ? "en" : "nl");
  // Brief per taal bewaren. De taal van de vacature houdt de oude sleutel, zodat bestaande brieven blijven werken.
  const letterKey = (job) => langOf(job) === (job.lang === "en" ? "en" : "nl") ? job.id : `${job.id}@${langOf(job)}`;
  const ownJobs = store.get("ownJobs", {});
  const storyMeta = () => ({ nlAt: profile.coreStoryAt, enAt: profile.coreStoryEnAt });
  // Eenmalig: nog geen tijdstippen bekend. Het Nederlandse verhaal is het verhaal dat in de praktijk wordt bijgewerkt,
  // dus dat leidt tot je het Engelse weer zelf aanpast.
  if (profile.coreStoryAt == null && profile.coreStoryEnAt == null) { profile.coreStoryAt = Date.now(); store.set("profile", profile); }
  // Vingerafdruk van wat in de brief gaat (kernverhaal, cv, contactgegevens), per brief bewaard.
  // Verschilt die van nu, dan is je profiel na het schrijven aangepast en bieden we een nieuwe versie aan.
  const letterMeta = store.get("letterMeta", {});
  const templateHash = (lang) => {
    const src = [L.storyFor(lang === "en", profile.coreStory, profile.coreStoryEn, storyMeta()), profile.cv, profile.name, profile.email, profile.phone].join("\u0001");
    let h = 5381; for (let i = 0; i < src.length; i++) h = (h * 33 + src.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  };    // id -> zelf geplakte vacature
  // Lokale kopie van alle vacatures (7 dagen), zodat niets verdwijnt als jobs.json ververst of offline is.
  const cache = store.get("jobsCache", {});
  let jobs = Object.values(cache), meta = store.get("meta", {}), skillRes = [], lastLoad = 0;
  // Locatievoorkeur: standaard Brabant, Rotterdam en Utrecht.
  const DEFAULT_LOCS = ["brabant", "rotterdam", "utrecht"];
  const F = Object.assign({ cat: "all", top: false, few: false, q: "", locs: [...DEFAULT_LOCS] }, store.get("filters", {}));
  if (F.v !== 2) { F.locs = [...DEFAULT_LOCS]; F.v = 2; store.set("filters", F); }   // nieuwe standaard: Mijn regio
  const isMyRegion = (locs) => locs.length === DEFAULT_LOCS.length && DEFAULT_LOCS.every((l) => locs.includes(l));
  let sortBy = store.get("sort", "new");
  // "nieuw" = nog niet gezien op dit apparaat. Wordt bijgewerkt als je de app verlaat.
  const seen = new Set(store.get("seen", []));
  const isNewSinceVisit = (j) => seen.size > 0 && !seen.has(j.id);
  const markSeen = () => { jobs.forEach((j) => seen.add(j.id)); store.set("seen", [...seen].slice(-3000)); };

  // ---------- hulpjes ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "#");
  const hoursOld = (j) => (Date.now() - new Date(j.posted_at || j.first_seen).getTime()) / 36e5;
  const MAX_AGE_H = 7 * 24;   // alleen vacatures van de afgelopen week
  const tooOld = (j) => { const h = hoursOld(j); return !(h <= MAX_AGE_H); };   // ook ongeldige datum = weg
  function ago(j) {
    const h = hoursOld(j);
    if (!j.posted_at) return h < 24 ? "datum onbekend, vandaag gevonden" : `datum onbekend, ${Math.round(h / 24)} dag${h >= 36 ? "en" : ""} geleden gevonden`;
    if (h < 1) return "net geplaatst";
    if (h < 24) return `${Math.round(h)} uur geleden`;
    return `${Math.round(h / 24)} dag${h >= 36 ? "en" : ""} geleden`;
  }
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("on");
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 2200);
  }
  function setStatus(job, s) {
    status[job.id] = { s, at: new Date().toISOString(), title: job.title, company: job.company, url: job.url };
    store.set("status", status);
  }

  // skills-matcher, gedeeld met de scraper via skills.txt
  function buildSkills(txt) {
    skillRes = txt.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => {
      const names = l.split("|").map((n) => n.trim());
      const alt = names.sort((a, b) => b.length - a.length).map((n) => n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
      return [l.split("|")[0].trim(), new RegExp(`(?<![a-z0-9])(${alt})(?![a-z0-9#+])`)];
    });
  }
  const findSkills = (text) => { const low = (text || "").toLowerCase(); return skillRes.filter(([, r]) => r.test(low)).map(([n]) => n); };

  // ---------- data ----------
  const gh = () => (profile.ghRepo && profile.ghToken ? profile : null);
  const ghHeaders = () => ({ Authorization: `Bearer ${profile.ghToken}`, Accept: "application/vnd.github+json" });

  async function fetchJobsJson() {
    // Met GitHub-token: direct uit de repo, dus zonder de ~10 min cache van GitHub Pages.
    if (gh()) {
      const r = await fetch(`https://api.github.com/repos/${profile.ghRepo}/contents/docs/jobs.json`,
        { headers: { ...ghHeaders(), Accept: "application/vnd.github.raw+json" }, cache: "no-store" });
      if (r.ok) return r.json();
    }
    const r = await fetch(`jobs.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`jobs.json ${r.status}`);
    return r.json();
  }

  function saveCache() {
    // Opruimen op plaatsingsdatum (of eerste keer gezien als de bron geen datum gaf): niets ouder dan een week.
    for (const [id, j] of Object.entries(cache)) if (tooOld(j)) delete cache[id];
    try { store.set("jobsCache", cache); } catch { /* opslag vol: alleen in geheugen */ }
  }

  function updateMeta(offline) {
    const upd = meta.updated_at ? new Date(meta.updated_at).toLocaleString("nl-NL", { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "nog nooit";
    const mins = lastLoad ? Math.round((Date.now() - lastLoad) / 6e4) : null;
    $("#meta").textContent = `${jobs.length} vacatures · scraper ${upd}` +
      (offline ? " · offline" : mins === null ? "" : mins < 1 ? " · net opgehaald" : ` · opgehaald ${mins} min geleden`);
  }

  // Haalt jobs.json op en voegt nieuwe/bijgewerkte vacatures toe. Bestaande vacatures blijven staan.
  async function load({ quiet = false } = {}) {
    let added = 0, offline = false;
    try {
      if (!skillRes.length) buildSkills(await (await fetch("skills.txt")).text());
      const data = await fetchJobsJson();
      for (const j of data.jobs || []) {
        if (!cache[j.id]) added++;
        cache[j.id] = Object.assign({}, j, { full_text: (j.full_text || "").slice(0, 3000) });
      }
      saveCache();
      jobs = Object.values(cache);
      meta = { updated_at: data.updated_at, min_score: data.min_score, sources: data.sources };
      store.set("meta", meta);
      lastLoad = Date.now();
      if (quiet && added) toast(`${added} nieuwe vacature${added > 1 ? "s" : ""} binnen`);
    } catch (e) {
      offline = true;
      if (!quiet) toast(jobs.length ? "Offline: je ziet de laatst opgehaalde vacatures" : "Kon vacatures niet laden");
    }
    updateMeta(offline);
    if (!$("#sheet").classList.contains("on")) render();
    return added;
  }

  // Vernieuwen: haalt direct de nieuwste lijst op en start (met GitHub-token) de scraper op de achtergrond.
  let scrapeStarted = 0;
  async function refreshNow() {
    const btn = $("#btn-refresh");
    btn.disabled = true; btn.classList.add("spin");
    try {
      const n = await load();
      if (!gh()) {
        toast(n ? `${n} nieuwe vacature${n > 1 ? "s" : ""}` : "Up-to-date. Voor live scrapen: vul GitHub in bij Profiel");
        return;
      }
      if (Date.now() - scrapeStarted < 4 * 6e4) {
        toast(n ? `${n} nieuwe vacature${n > 1 ? "s" : ""}, scraper loopt nog` : "Scraper loopt al, nieuwe vacatures komen vanzelf");
        return;
      }
      const r = await fetch(`https://api.github.com/repos/${profile.ghRepo}/actions/workflows/fetch.yml/dispatches`,
        { method: "POST", headers: ghHeaders(), body: JSON.stringify({ ref: profile.ghBranch || "main" }) });
      if (!r.ok) throw new Error(`GitHub ${r.status}`);
      scrapeStarted = Date.now();
      toast((n ? `${n} nieuwe vacature${n > 1 ? "s" : ""}. ` : "") + "Scraper gestart, meer volgt binnen ±5 min");
      waitForScrape(meta.updated_at);
    } catch (e) {
      toast(`Vernieuwen mislukt: ${e.message}`);
    } finally {
      btn.disabled = false; btn.classList.remove("spin");
    }
  }
  // Op de achtergrond wachten tot de scraper klaar is; de lijst ververst dan vanzelf.
  async function waitForScrape(before) {
    for (let i = 0; i < 30; i++) {            // max ~10 minuten
      await new Promise((res) => setTimeout(res, 20000));
      const n = await load({ quiet: true });
      if (meta.updated_at !== before) { if (!n) toast("Scraper klaar, geen nieuwe vacatures"); return; }
    }
  }

  // ---------- trek omlaag om te verversen (zoals TikTok/Instagram) ----------
  const ptr = document.createElement("div");
  ptr.className = "ptr";
  ptr.innerHTML = `<span class="ptr-icon">↓</span><span class="ptr-text"></span>`;
  document.body.prepend(ptr);
  const PTR_MAX = 110, PTR_GO = 70;
  let pStart = null, pDist = 0, pulling = false, ptrBusy = false;
  function ptrShow(dist, text, cls = "") {
    ptr.className = "ptr " + cls;
    ptr.style.transform = `translate(-50%, ${dist}px)`;
    $(".ptr-text", ptr).textContent = text;
    $(".ptr-icon", ptr).textContent = cls.includes("loading") ? "↻" : "↓";
  }
  function ptrAtTop(target) {
    const card = target.closest && target.closest(".deck .card");
    return card ? card.scrollTop <= 0 : window.scrollY <= 0;
  }
  addEventListener("touchstart", (e) => {
    const v = store.get("view", "list");
    if (ptrBusy || e.touches.length !== 1 || (v !== "list" && v !== "swipe") || $("#sheet").classList.contains("on")) return;
    if (e.target.closest("input,textarea,button,a") || !ptrAtTop(e.target)) return;
    pStart = { x: e.touches[0].clientX, y: e.touches[0].clientY }; pDist = 0; pulling = false;
  }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (!pStart) return;
    const dx = e.touches[0].clientX - pStart.x, dy = e.touches[0].clientY - pStart.y;
    if (!pulling) {
      if (dy > 12 && dy > Math.abs(dx) * 1.5) pulling = true;
      else if (Math.abs(dx) > 12 || dy < -4) { pStart = null; return; }
      else return;
    }
    pDist = Math.min(PTR_MAX, dy * 0.5);
    ptrShow(pDist, pDist >= PTR_GO ? "Loslaten om te verversen" : "Trek omlaag om te verversen", "dragging" + (pDist >= PTR_GO ? " ready" : ""));
  }, { passive: true });
  addEventListener("touchend", async () => {
    if (!pStart) return;
    const go = pulling && pDist >= PTR_GO;
    pStart = null; pulling = false;
    if (!go) return ptrShow(0, "");
    ptrBusy = true;
    ptrShow(PTR_GO, "Nieuwe vacatures ophalen...", "loading");
    try { await refreshNow(); } finally { ptrBusy = false; ptrShow(0, ""); }
  });
  addEventListener("touchcancel", () => { pStart = null; pulling = false; if (!ptrBusy) ptrShow(0, ""); });

  const minScore = () => profile.minScore ?? meta.min_score ?? 55;
  const score = (j) => (j.match ? j.match.score : null);
  // Alleen een echte AI-beoordeling mag een vacature als "niet junior" verbergen; de lokale schatting niet.
  const notJunior = (j) => !!(j.match && j.match.ai && j.match.is_junior === false);
  const isVisible = (j) => (j.match ? !notJunior(j) && j.match.score >= minScore() : true);
  const rank = (j) => (score(j) ?? 50) - hoursOld(j) * 0.4;

  const fewApplicants = (j) => j.applicants != null && j.applicants <= 25;
  const CATS = {
    all: () => true,
    trainee: (j) => j.traineeship,
  };
  // Regio's op basis van de plaatsnaam. Volgorde telt: de eerste die past wint.
  const REGIONS = [
    // Heel Noord-Brabant
    ["brabant", /brabant|\bnb\b|eindhoven|tilburg|den bosch|hertogenbosch|breda|helmond|\boss\b|\buden\b|veghel|waalwijk|oosterhout|roosendaal|bergen op zoom|veldhoven|boxtel|vught|udenhout|oisterwijk|dongen|etten-leur|valkenswaard|geldrop|nuenen|\bson\b|cuijk|schijndel|drunen|heusden|meierijstad|^best\b|rosmalen|kaatsheuvel|goirle|bladel|eersel|deurne|boxmeer|waalre|someren|gemert|zundert|rucphen|moerdijk|made\b|geertruidenberg|loon op zand|tilburg|berkel-enschot|sint-michielsgestel|vught|haaren|best,|oirschot|reusel|bergeijk|mierlo|asten|laarbeek|veldhoven/i],
    // Rotterdam en directe ring
    ["rotterdam", /rotterdam|schiedam|vlaardingen|capelle|barendrecht|ridderkerk|krimpen|rhoon|lansingerland|berkel en rodenrijs|bleiswijk|bergschenhoek|albrandswaard|poortugaal/i],
    // Utrecht en directe ring
    ["utrecht", /^utrecht|utrecht binnenstad|utrecht noord|utrecht oost|utrecht zuid|utrecht west|utrecht, |leidsche rijn|vleuten|nieuwegein|zeist|houten|de bilt|bilthoven|maarssen|ijsselstein|odijk|bunnik|groenekan|lopik/i],
    ["amsterdam", /amsterdam|amstelveen|hoofddorp|haarlem|diemen|zaandam|schiphol|\bnh\b|noord-holland|north holland|almere|hilversum|aalsmeer|alkmaar/i],
    ["denhaag", /den haag|the hague|gravenhage|delft|zoetermeer|rijswijk|leiden|ypenburg|westland|naaldwijk|wassenaar/i],
  ];
  const LOC_LABELS = { brabant: "Noord-Brabant", rotterdam: "Rotterdam e.o.", utrecht: "Utrecht e.o.", amsterdam: "Amsterdam e.o.",
    denhaag: "Den Haag e.o.", remote: "Remote", overig: "Overig NL" };
  function regionOf(j) {
    const loc = j.location || "";
    for (const [key, re] of REGIONS) if (re.test(loc)) return key;
    return j.remote ? "remote" : "overig";
  }
  function matchesQuery(j, q) {
    if (!q) return true;
    const hay = `${j.title} ${j.company} ${j.location} ${(j.skills || []).join(" ")} ${j.full_text}`.toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
  }
  // f = filterstand (standaard de huidige); zo kunnen de chips tellen hoeveel er per categorie zijn.
  // Gesloten = de bron meldt "no longer accepting applications", of je hebt hem zelf als gesloten gemarkeerd.
  const isClosed = (j) => !!j.closed || status[j.id]?.s === "closed";
  function filtered({ includeDone = false, deck = false, f = F } = {}) {
    return jobs.filter((j) => {
      if (isClosed(j) || tooOld(j)) return false;
      if (!includeDone && status[j.id] && status[j.id].s !== "saved") return false;
      if ((deck || f.top) && !isVisible(j)) return false;
      if (notJunior(j)) return false;
      if (f.few && !fewApplicants(j)) return false;
      if (f.locs.length && !f.locs.includes(regionOf(j))) return false;
      return CATS[f.cat](j) && matchesQuery(j, f.q);
    }).sort(deck || sortBy === "match" ? (a, b) => rank(b) - rank(a) : (a, b) => hoursOld(a) - hoursOld(b));
  }

  function renderFilters() {
    const deck = store.get("view", "list") === "swipe";
    const count = (patch) => filtered({ includeDone: !deck, deck, f: Object.assign({}, F, patch) }).length;
    document.querySelectorAll("#filters .chip:not(.reset)").forEach((c) => {
      const k = c.dataset.f;
      if (!c.dataset.label) c.dataset.label = c.textContent;
      const on = k in CATS ? F.cat === k : F[k];
      c.classList.toggle("on", !!on);
      const n = k in CATS ? count({ cat: k }) : count({ [k]: true });
      c.textContent = `${c.dataset.label} (${n})`;
    });
    // Locatiechips: aan/uit per regio, met aantallen.
    const locChips = Object.keys(LOC_LABELS).map((k) => {
      const n = count({ locs: [k] });
      return `<button class="chip loc${F.locs.includes(k) ? " on" : ""}" data-l="${k}">${LOC_LABELS[k]} (${n})</button>`;
    });
    $("#locs").innerHTML = `<span class="row-label">Locatie</span>` +
      `<button class="chip loc mine${isMyRegion(F.locs) ? " on" : ""}" data-l="mine">📍 Mijn regio (${count({ locs: DEFAULT_LOCS })})</button>` +
      `<button class="chip loc${F.locs.length ? "" : " on"}" data-l="*">Overal (${count({ locs: [] })})</button>` + locChips.join("");
    const defaultLocs = isMyRegion(F.locs);
    const active = F.cat !== "all" || F.top || F.few || F.q || !defaultLocs;
    $("#f-reset").hidden = !active;
    if ($("#q").value !== F.q) $("#q").value = F.q;
  }
  function setFilter(patch) {
    Object.assign(F, patch);
    store.set("filters", F);
    render();
  }

  // ---------- kaarten ----------
  function cardHtml(j) {
    const m = j.match;
    const sc = m ? m.score : null;
    const cls = sc == null ? "" : sc >= 75 ? "hi" : sc >= 55 ? "mid" : "lo";
    const badges = [
      sc != null ? `<span class="b score ${cls}">${sc}% match${m.ai ? "" : " (lokaal)"}</span>` : "",
      isNewSinceVisit(j) ? `<span class="b new">nieuw</span>` : "",
      j.applicants != null ? `<span class="b ${fewApplicants(j) ? "hi" : j.applicants > 100 ? "lo" : "mid"}">${j.applicants} sollicitanten</span>` : "",
      j.traineeship ? `<span class="b tr">Traineeship</span>` : "",
      j.linkedin && j.publisher !== "LinkedIn" ? `<span class="b tr">LinkedIn</span>` : "",
      m && m.check ? `<span class="b mid">controleren</span>` : "",
      `<span class="b">${esc(ago(j))}</span>`,
      `<span class="b">${esc(j.publisher && j.publisher !== j.source ? j.publisher + " via " + j.source : j.source)}</span>`,
    ].join("");
    const benefits = (j.benefits || []).map((b) => `<span class="b">${esc(b)}</span>`).join("");
    const ignored = m && m.ignored_unrealistic && m.ignored_unrealistic.length
      ? `<div class="ignored">Genegeerd (onrealistisch): ${m.ignored_unrealistic.map((x) => `<s>${esc(x)}</s>`).join(", ")}</div>` : "";
    return `
      <h3><a class="jlink" href="${esc(safeUrl(j.url))}" target="_blank" rel="noopener" data-jid="${esc(j.id)}">${esc(j.title)} <span aria-hidden="true">↗</span></a></h3>
      <div class="co">${esc(j.company)} · ${esc(j.location || "")}${j.salary ? " · " + esc(j.salary) : ""}</div>
      <div class="badges">${badges}</div>
      ${m && m.reason ? `<p class="reason">${esc(m.reason)}</p>` : ""}
      <p class="desc">${esc(j.short_desc)}</p>
      ${benefits ? `<div class="badges">${benefits}</div>` : ""}
      ${m && m.matched_skills && m.matched_skills.length ? `<div class="ignored">Past: ${esc(m.matched_skills.join(", "))}</div>` : ""}
      ${ignored}`;
  }

  // Kaart vult de ruimte tussen filters en knoppen, op elk scherm.
  function sizeDeck() {
    const deck = $("#deck");
    if (!deck.offsetParent) return;
    const top = deck.getBoundingClientRect().top;
    const below = $(".swipe-actions").offsetHeight + ($(".hint").offsetHeight || 0) + $("#tabs").offsetHeight + 28;
    deck.style.height = Math.max(280, Math.min(680, innerHeight - top - below)) + "px";
  }
  addEventListener("resize", sizeDeck);
  // Swipe-overzicht: 10 vacatures per pagina, scrollbaar in een strook boven de kaart.
  const PAGE = 10;
  let swipeCur = null, swipePos = 0;   // id van de huidige kaart, en positie als terugval als die verdwenen is
  function deckState(list) {
    let pos = list.findIndex((j) => j.id === swipeCur);
    if (pos < 0) pos = Math.min(swipePos, list.length - 1);
    pos = Math.max(0, pos);
    swipeCur = list[pos] ? list[pos].id : null; swipePos = pos;
    return { pos, page: Math.floor(pos / PAGE), pages: Math.max(1, Math.ceil(list.length / PAGE)) };
  }
  function goSwipe(list, pos) {
    pos = Math.max(0, Math.min(list.length - 1, pos));
    if (list[pos]) { swipeCur = list[pos].id; swipePos = pos; }
    renderDeck();
  }
  function renderPager(list, st) {
    const pager = $("#swipe-pager");
    if (!list.length) { pager.innerHTML = ""; return; }
    const from = st.page * PAGE, items = list.slice(from, from + PAGE);
    const scCls = (sc) => (sc == null ? "" : sc >= 75 ? "hi" : sc >= 55 ? "mid" : "lo");
    pager.innerHTML = `
      <div class="pager-row">
        <button class="btn small" data-pg="prev" ${st.page ? "" : "disabled"} aria-label="Vorige 10 vacatures">‹ Vorige 10</button>
        <span class="muted">${from + 1}-${from + items.length} van ${list.length} · pagina ${st.page + 1}/${st.pages}</span>
        <button class="btn small" data-pg="next" ${st.page < st.pages - 1 ? "" : "disabled"} aria-label="Volgende 10 vacatures">Volgende 10 ›</button>
      </div>
      <div class="qstrip" role="list">${items.map((j, i) => `
        <button class="qitem${from + i === st.pos ? " on" : ""}" role="listitem" data-pos="${from + i}" title="${esc(j.title)} · ${esc(j.company)}">
          <span class="qn">${from + i + 1}</span>
          <span class="qt">${esc(j.title)}</span>
          <span class="qc">${esc(j.company)}</span>
          ${score(j) != null ? `<span class="b score ${scCls(score(j))}">${score(j)}%</span>` : ""}
        </button>`).join("")}</div>`;
    pager.onclick = (e) => {
      const b = e.target.closest("button"); if (!b || b.disabled) return;
      if (b.dataset.pg === "prev") goSwipe(list, (st.page - 1) * PAGE);
      else if (b.dataset.pg === "next") goSwipe(list, (st.page + 1) * PAGE);
      else if (b.dataset.pos) goSwipe(list, +b.dataset.pos);
    };
    const on = $(".qitem.on", pager);
    if (on) { const strip = on.parentElement; strip.scrollLeft = on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2; }
  }
  function renderDeck() {
    const deck = $("#deck");
    const list = filtered({ deck: true });
    const st = deckState(list);
    renderPager(list, st);
    requestAnimationFrame(sizeDeck);
    deck.innerHTML = "";
    if (!list.length) {
      deck.innerHTML = `<div class="empty">Alles gezien in deze selectie.<br>Bekijk alle vacatures in de <a href="#" id="to-list">lijst</a>.</div>`;
      $("#to-list").onclick = (e) => { e.preventDefault(); show("list"); };
      return;
    }
    list.slice(st.pos, st.pos + 2).reverse().forEach((j, i, arr) => {
      const el = document.createElement("article");
      el.className = "card" + (i < arr.length - 1 ? " behind" : "");
      el.innerHTML = `<div class="stamp yes">SOLLICITEER</div><div class="stamp no">SKIP</div>` + cardHtml(j);
      el.dataset.id = j.id;
      deck.appendChild(el);
    });
    attachSwipe(deck.lastElementChild);
  }

  function attachSwipe(el) {
    let x0 = null, y0 = 0, dx = 0, moved = 0, t0 = 0, st0 = 0;
    el.addEventListener("pointerdown", (e) => {
      if (e.target.closest("a,button")) return;
      x0 = e.clientX; y0 = e.clientY; dx = 0; moved = 0; t0 = Date.now(); st0 = el.scrollTop; el.classList.add("dragging");
    });
    el.addEventListener("pointermove", (e) => {
      if (x0 === null) return;
      if (pulling) { x0 = null; el.classList.remove("dragging"); el.style.transform = ""; return; }  // omlaag trekken = verversen, geen swipe
      dx = e.clientX - x0;
      moved = Math.max(moved, Math.abs(dx), Math.abs(e.clientY - y0));
      if (Math.abs(dx) < 8 && Math.abs(e.clientY - y0) > 8) return;
      if (Math.abs(dx) > 8) el.setPointerCapture(e.pointerId);
      el.style.transform = `translateX(${dx}px) rotate(${dx / 20}deg)`;
      $(".stamp.yes", el).style.opacity = Math.max(0, dx / 100);
      $(".stamp.no", el).style.opacity = Math.max(0, -dx / 100);
    });
    const end = () => {
      if (x0 === null) return;
      x0 = null; el.classList.remove("dragging");
      // Tikken (niet slepen of scrollen) opent de details.
      if (moved < 8 && Date.now() - t0 < 500 && Math.abs(el.scrollTop - st0) < 4) {
        el.style.transform = "";
        const job = jobs.find((j) => j.id === el.dataset.id);
        if (job) openDetail(job, "swipe");
        return;
      }
      if (dx > 100) decide("yes");
      else if (dx < -100) decide("no");
      else { el.style.transform = ""; el.querySelectorAll(".stamp").forEach((s) => (s.style.opacity = 0)); }
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  function decide(kind) {
    const top = $("#deck").lastElementChild;
    if (!top || !top.dataset.id) return;
    const job = jobs.find((j) => j.id === top.dataset.id);
    // Volgende kaart onthouden: bewaarde of gekozen vacatures blijven in de lijst staan.
    const list = filtered({ deck: true }), pos = list.findIndex((j) => j.id === job.id);
    if (list[pos + 1]) { swipeCur = list[pos + 1].id; swipePos = pos + (kind === "no" ? 0 : 1); }
    const dir = kind === "no" ? -1 : 1;
    top.style.transform = `translateX(${dir * 600}px) rotate(${dir * 30}deg)`;
    top.style.opacity = 0;
    if (kind === "no") { setStatus(job, "skip"); toast("Overgeslagen"); }
    if (kind === "save") { setStatus(job, "saved"); toast("Bewaard in tracker"); }
    setTimeout(() => {
      renderDeck();
      if (kind === "yes") openSheet(job);
    }, 220);
  }

  function renderList() {
    const list = filtered({ includeDone: true });
    const fresh = list.filter(isNewSinceVisit).length;
    const closedN = jobs.filter(isClosed).length;
    $("#list").innerHTML = `<div class="list-head"><span class="muted">${list.length} vacatures${fresh ? ` · <b>${fresh} nieuw</b> sinds je laatste bezoek` : ""}${closedN ? ` · ${closedN} gesloten verborgen` : ""}</span>
      <button class="chip" id="sort">${sortBy === "new" ? "Nieuwste eerst" : "Beste match eerst"} ⇅</button></div>` +
      (list.length ? "" : `<div class="empty">Geen vacatures in deze selectie.</div>`);
    $("#sort").onclick = () => { sortBy = sortBy === "new" ? "match" : "new"; store.set("sort", sortBy); renderList(); };
    list.forEach((j) => {
      const el = document.createElement("article");
      el.className = "card" + (status[j.id]?.s === "skip" ? " done" : "");
      const st = status[j.id] ? `<span class="b">${{ skip: "overgeslagen", saved: "bewaard", applied: "gesolliciteerd" }[status[j.id].s]}</span>` : "";
      el.innerHTML = cardHtml(j) + `<div class="card-actions">
        <button class="btn primary" data-a="letter">Brief maken</button>
        <a class="btn" href="${esc(safeUrl(j.url))}" target="_blank" rel="noopener" data-jid="${esc(j.id)}">Vacature</a>
        <button class="btn closed-btn" data-a="closed" aria-label="Markeer als gesloten" title="Op de vacaturesite staat dat solliciteren niet meer kan">🚫<span class="lbl"> Gesloten</span></button>
        ${st}</div>`;
      $("[data-a=letter]", el).onclick = () => openSheet(j);
      $("[data-a=closed]", el).onclick = () => markClosed(j);
      el.classList.add("tappable");
      el.onclick = (e) => { if (!e.target.closest("a,button")) openDetail(j); };
      $("#list").appendChild(el);
    });
  }

  function renderTracker() {
    const rows = Object.entries(status).filter(([, v]) => v.s !== "skip").sort((a, b) => b[1].at.localeCompare(a[1].at));
    const label = { saved: "bewaard", applied: "gesolliciteerd", closed: "gesloten" };
    $("#tracker").innerHTML = rows.length ? rows.map(([id, v]) => `
      <div class="trow"><div>${v.url ? `<a href="${esc(safeUrl(v.url))}" target="_blank" rel="noopener">${esc(v.title)}</a>` : esc(v.title)}
        <div class="muted">${esc(v.company)}${ownJobs[id] ? " · eigen vacature" : ""}</div></div>
      <div class="st">${label[v.s]}<div class="muted">${new Date(v.at).toLocaleDateString("nl-NL")}</div>
        ${v.s === "closed" ? `<button class="btn small" data-reopen="${esc(id)}">Toch open</button>`
          : findJob(id) ? `<button class="btn small" data-letter="${esc(id)}">Brief</button>` : ""}</div></div>`).join("")
      : `<div class="empty">Nog niets gesolliciteerd of bewaard.</div>`;
  }
  const findJob = (id) => ownJobs[id] || jobs.find((j) => j.id === id);

  function exportCsv() {
    const q = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
    const lines = [["datum", "status", "functie", "bedrijf", "url"].join(",")];
    Object.values(status).filter((v) => v.s !== "skip").forEach((v) => lines.push([v.at.slice(0, 10), v.s, v.title, v.company, v.url].map(q).join(",")));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = `jts-sollicitaties-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  // ---------- gesloten vacatures ----------
  function markClosed(job) {
    setStatus(job, "closed");
    toast("Gemarkeerd als gesloten, verborgen uit de lijst");
    hideCheck();
    if ($("#sheet").classList.contains("on")) closeSheet(); else render();
  }
  // Na het openen van een vacature (bijv. in de LinkedIn-app) vragen we bij terugkomst of solliciteren nog kon.
  let pendingCheck = null;
  const asked = new Set(store.get("askedOpen", []));
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-jid]");
    if (a) pendingCheck = { id: a.dataset.jid, at: Date.now() };
  }, true);
  function hideCheck() { $("#check").classList.remove("on"); }
  function maybeAskOpen() {
    const p = pendingCheck; pendingCheck = null;
    if (!p || Date.now() - p.at < 2500 || Date.now() - p.at > 30 * 6e4 || asked.has(p.id)) return;
    const job = findJob(p.id);
    if (!job || isClosed(job) || status[job.id]?.s === "applied") return;
    asked.add(job.id); store.set("askedOpen", [...asked].slice(-500));
    const box = $("#check");
    box.innerHTML = `<div class="check-q">Kon je nog solliciteren op <b>${esc(job.title)}</b>?</div>
      <div class="check-a">
        <button class="btn" data-c="open">Ja, nog open</button>
        <button class="btn good" data-c="applied">Gesolliciteerd</button>
        <button class="btn bad" data-c="closed">🚫 Gesloten</button>
      </div>`;
    box.classList.add("on");
    box.onclick = (e) => {
      const c = e.target.closest("[data-c]")?.dataset.c; if (!c) return;
      if (c === "closed") return markClosed(job);
      if (c === "applied") { setStatus(job, "applied"); toast("Opgeslagen in tracker"); render(); }
      hideCheck();
    };
    clearTimeout(box._t); box._t = setTimeout(hideCheck, 20000);
  }

  // ---------- detail: salaris, reistijd en cv-match ----------
  const I = window.JTSInsights;
  const euro = (n) => "€ " + Math.round(n).toLocaleString("nl-NL");
  const home = () => profile.home || "Tilburg";
  function scoreLabel(sc) {
    if (sc == null) return ["Nog geen score", ""];
    return sc >= 75 ? ["Sterke match", "hi"] : sc >= 55 ? ["Redelijke match", "mid"] : ["Zwakke match", "lo"];
  }
  function openDetail(job, from = "list") {
    cancelGen();
    $("#sheet-bg").classList.add("on"); $("#sheet").classList.add("on");
    document.body.classList.add("sheet-open");
    const m = I.cvMatch(job, profile.cv, findSkills);
    const sc = m.ai ?? m.local ?? m.pct;
    const [label, cls] = scoreLabel(sc);
    const sal = I.parseSalary(job);
    const tr = I.travel(home(), job.location, job.remote);
    const st = status[job.id]?.s;
    const salSrc = { vacature: "Uit de vacature", tekst: "Gevonden in de vacaturetekst", schatting: "Schatting: geen salaris vermeld" }[sal.source];
    // Positie van de salarisband op een schaal van € 2.000 tot € 7.000 per maand.
    const pos = (n) => Math.max(0, Math.min(100, (n - 2000) / 50));
    const dest = encodeURIComponent(job.location || job.company), orig = encodeURIComponent(home());
    const salHtml = sal.odd
      ? `<div class="big">${esc(sal.raw)}</div><div class="muted">Zoals vermeld (uurtarief of vergoeding, niet omgerekend)</div>`
      : `<div class="salcols">
           <div><span class="muted">Per maand</span><b>${euro(sal.lo)}${sal.hi > sal.lo ? `<br>– ${euro(sal.hi)}` : ""}</b><small class="muted">bruto</small></div>
           <div><span class="muted">Per jaar</span><b>${euro(sal.lo * 12.96)}${sal.hi > sal.lo ? `<br>– ${euro(sal.hi * 12.96)}` : ""}</b><small class="muted">incl. 8% vakantiegeld</small></div>
         </div>
         <div class="salbar" aria-hidden="true"><i style="left:${pos(sal.lo)}%;width:${Math.max(2, pos(sal.hi) - pos(sal.lo))}%"></i></div>
         <div class="salscale muted"><span>€ 2.000</span><span>€ 4.500</span><span>€ 7.000</span></div>`;
    let travelHtml;
    if (!tr.to) {
      travelHtml = tr.remote ? `<div class="big">Remote</div><div class="muted">Geen reistijd, check wel of je soms op kantoor moet zijn.</div>`
        : `<div class="big">${esc(job.location || "Onbekend")}</div><div class="muted">Plaats niet herkend, gebruik de routeknoppen voor de reistijd.</div>`;
    } else {
      travelHtml = `<div class="big">${esc(tr.to)} <small>${tr.same ? "in je eigen plaats" : `${tr.km} km hemelsbreed vanaf ${esc(tr.from)}`}</small></div>
        <div class="trav">
          <div><span class="ti">🚗</span><b>${I.fmtMin(tr.car.min)}</b><span class="muted">auto · ±${tr.car.km} km</span></div>
          <div><span class="ti">🚆</span><b>${I.fmtMin(tr.ov.min)}</b><span class="muted">OV${tr.ov.station === 0 ? " · laatste stuk bus" : tr.ov.station === 2 ? " · intercity" : ""}</span></div>
        </div>
        <div class="muted">Schatting enkele reis. Exacte tijden via de knoppen hieronder.</div>`;
    }
    const chips = (arr, c) => arr.map((x) => `<span class="b ${c}">${esc(x)}</span>`).join("");
    const desc = esc(job.full_text || job.short_desc || "").replace(/\s*(?:\n|(?<=[.!?])\s+(?=[-•]\s))\s*/g, "\n").replace(/\n{2,}/g, "\n");
    sheetShell(job, `
      <div class="dhero">
        <div class="ring ${cls}" style="--p:${sc ?? 0}"><b>${sc ?? "–"}${sc != null ? "%" : ""}</b></div>
        <div><div class="dlabel ${cls}">${label}</div>
          ${m.reason ? `<div class="muted">${esc(m.reason)}</div>` : ""}
          <div class="badges" style="margin-top:6px">
            ${job.traineeship ? `<span class="b tr">Traineeship</span>` : ""}
            ${job.applicants != null ? `<span class="b ${fewApplicants(job) ? "hi" : job.applicants > 100 ? "lo" : "mid"}">${job.applicants} sollicitanten</span>` : ""}
            <span class="b">${esc(ago(job))}</span><span class="b">${esc(job.publisher || job.source || "")}</span>
          </div></div>
      </div>
      <div class="dgrid">
        <section class="dcard"><h4>💶 Salaris</h4>${salHtml}<div class="src ${sal.source}">${esc(salSrc)}${sal.note ? ` · ${esc(sal.note)}` : ""}</div></section>
        <section class="dcard"><h4>📍 Locatie en reistijd</h4>${travelHtml}
          <div class="row wrap dlinks">
            <a class="btn small" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&origin=${orig}&destination=${dest}&travelmode=driving">Route auto ↗</a>
            <a class="btn small" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&origin=${orig}&destination=${dest}&travelmode=transit">Route OV ↗</a>
            <a class="btn small" target="_blank" rel="noopener" href="https://9292.nl/">9292 ↗</a>
          </div></section>
        <section class="dcard wide"><h4>🎯 Match met je cv</h4>
          <div class="mbars">
            ${m.ai != null ? `<div><span>AI-beoordeling (cv + vacature)</span><b>${m.ai}%</b><div class="bar"><i class="${cls}" style="width:${m.ai}%"></i></div></div>` : ""}
            ${m.pct != null ? `<div><span>Skills uit je cv (dit apparaat)</span><b>${m.have.length}/${m.jobSkills.length}</b><div class="bar"><i class="${scoreLabel(m.pct)[1]}" style="width:${m.pct}%"></i></div></div>` : ""}
          </div>
          ${!profile.cv ? `<p class="muted">Vul je cv in bij Profiel voor een match op skills.</p>` : ""}
          ${m.have.length ? `<div class="mlabel">Heb je</div><div class="cov">${chips(m.have, "ok")}</div>` : ""}
          ${m.miss.length || m.aiMissing.length ? `<div class="mlabel">Mis je nog</div><div class="cov">${chips([...new Set([...m.miss, ...m.aiMissing])], "cv")}</div>` : ""}
          ${m.ignored.length ? `<div class="mlabel">Genegeerd (onrealistisch voor junior)</div><div class="cov">${chips(m.ignored, "no")}</div>` : ""}
        </section>
      </div>
      ${(job.benefits || []).length ? `<div class="badges" style="margin:10px 0">${chips(job.benefits, "")}</div>` : ""}
      <details class="covbox"><summary>Volledige vacaturetekst</summary><div class="dtext">${desc}</div></details>`,
      `<button class="btn primary" id="d-letter">Brief maken</button>
       ${job.url ? `<a class="btn" href="${esc(safeUrl(job.url))}" target="_blank" rel="noopener" data-jid="${esc(job.id)}">Open vacature ↗</a>` : ""}
       <button class="btn" id="d-save">${st === "saved" ? "Bewaard ☆" : st === "applied" ? "Gesolliciteerd ✓" : "☆ Bewaar"}</button>
       <button class="btn bad-outline" id="d-closed" title="Op de vacaturesite staat dat solliciteren niet meer kan">🚫 Gesloten</button>
       <button class="btn wide" id="d-qa">📝 Formuliervragen beantwoorden${answers[job.id]?.items?.length ? ` (${answers[job.id].items.length})` : ""}</button>`);
    $("#d-closed").onclick = () => markClosed(job);
    $("#d-qa").onclick = () => openQuestions(job);
    $("#d-letter").onclick = () => openSheet(job);
    $("#d-save").onclick = () => {
      if (!st) { setStatus(job, "saved"); toast("Bewaard in tracker"); }
      closeSheet();
    };
  }

  // ---------- brief-sheet ----------
  // Vaste opbouw: kop met titel en sluitknop, scrollbaar midden, vaste knoppenbalk onderin (goed klikbaar op mobiel).
  function sheetShell(job, body, foot = "") {
    $("#sheet").innerHTML = `
      <div class="sheet-head">
        <div class="sheet-title"><h3>${esc(job.title)}</h3><div class="muted">${esc([job.company, job.location].filter(Boolean).join(" · "))}</div></div>
        <button class="icon-btn" id="sheet-x" aria-label="Sluiten">✕</button>
      </div>
      <div class="sheet-body">${body}</div>
      ${foot ? `<div class="sheet-foot">${foot}</div>` : ""}`;
    $("#sheet-x").onclick = closeSheet;
  }
  function closeSheet() {
    cancelGen();   // lopende brief stoppen
    $("#sheet").classList.remove("on"); $("#sheet-bg").classList.remove("on");
    document.body.classList.remove("sheet-open");
    render();
  }

  // ---------- voortgang tijdens het schrijven ----------
  // Elke stap krijgt een status: todo, active, done (groen vinkje), skip of error. Met balk, tijd, retry en terug-knop.
  let genSeq = 0, genCtl = null;
  // Lopende brief stoppen: niet meer tonen én de requests naar Gemini echt afbreken (scheelt quotum en drukte).
  function cancelGen() { genSeq++; if (genCtl) { genCtl.abort(); genCtl = null; } }
  const isOwn = (job) => String(job.id || "").startsWith("own-");
  // Velden van een eigen vacature terug in het formulier, zodat je ze kunt aanpassen.
  const ownForm = (job) => ({ editId: job.id, text: job.full_text, title: job.title, company: job.company,
    location: job.location, url: job.url, letterLang: letterLang[job.id] || "" });
  function backTarget(job) {
    return isOwn(job)
      ? { label: "← Terug naar formulier", go: () => openOwnSheet(ownForm(job)) }
      : { label: "← Profiel aanpassen", go: () => { closeSheet(); show("profile"); } };
  }
  function letterSteps(job, lang, extraKeywords) {
    return [
      { id: "prompt", label: "Gegevens verzamelen", detail: `Cv, kernverhaal en vacaturetekst van ${job.company || "de werkgever"}` +
        (extraKeywords && extraKeywords.length ? ` + ${extraKeywords.length} ontbrekende vakwoorden` : "") },
      { id: "write", label: `${lang === "en" ? "Engelse" : "Nederlandse"} brief schrijven`, detail: "Gemini schrijft de brief, meestal 5 tot 10 seconden" },
      { id: "check", label: "ATS-controle", detail: "Lengte, drie alinea's, taal, clichés en verboden leestekens" },
      { id: "fix", label: "Verbeteren", detail: "Alleen nodig als de controle iets vindt" },
      { id: "save", label: "Opslaan", detail: "Brief bewaren op dit apparaat" },
    ];
  }
  function startProgress(job, steps, { title, back, retry }) {
    cancelGen();
    genCtl = new AbortController();
    const seq = genSeq, t0 = Date.now(), signal = genCtl.signal;
    const state = Object.fromEntries(steps.map((st) => [st.id, "todo"]));
    sheetShell(job, `
      <div class="prog" aria-live="polite">
        <div class="prog-title"><b id="prog-title">${esc(title)}</b><span class="muted" id="prog-time">0 s</span></div>
        <div class="prog-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i id="prog-fill"></i></div>
        <div class="muted" id="prog-pct">0%</div>
        <ol class="steps">${steps.map((st) => `
          <li class="step todo" data-step="${st.id}">
            <span class="dot" aria-hidden="true"></span>
            <div><b>${esc(st.label)}</b><div class="muted" data-detail>${esc(st.detail || "")}</div></div>
          </li>`).join("")}</ol>
        <div class="prog-err" id="prog-err" hidden></div>
      </div>`,
      `<button class="btn wide" id="prog-back">${esc(back.label)}</button>
       <button class="btn primary" id="prog-retry" hidden>↻ Opnieuw proberen</button>`);
    const alive = () => seq === genSeq && !signal.aborted;
    $("#prog-back").onclick = () => { cancelGen(); back.go(); };
    $("#prog-retry").onclick = () => retry();
    const timer = setInterval(() => {
      const el = $("#prog-time");
      if (!alive() || !el) return clearInterval(timer);
      el.textContent = Math.round((Date.now() - t0) / 1000) + " s";
    }, 500);
    const paint = () => {
      if (!alive()) return;
      const vals = Object.values(state);
      const done = vals.filter((v) => v === "done" || v === "skip").length + vals.filter((v) => v === "active").length * 0.4;
      const pct = Math.round((done / vals.length) * 100);
      $("#prog-fill").style.width = pct + "%";
      $("#prog-pct").textContent = pct + "%";
      $(".prog-bar").setAttribute("aria-valuenow", pct);
      $(".prog-bar").classList.toggle("busy", vals.includes("active"));
    };
    const api = {
      alive, signal,
      set(id, st, detail) {
        if (!alive() || !(id in state)) return;
        // Een nieuwe actieve stap rondt alle eerdere actieve stappen af.
        if (st === "active") for (const k in state) { if (k === id) break; if (state[k] === "active" || state[k] === "todo") api.set(k, state[k] === "todo" ? "skip" : "done"); }
        state[id] = st;
        const li = $(`.step[data-step="${id}"]`);
        li.className = "step " + st;
        if (detail != null) $("[data-detail]", li).textContent = detail;
        paint();
      },
      current: () => Object.keys(state).find((k) => state[k] === "active"),
      fail(msg) {
        clearInterval(timer);
        if (!alive()) return;
        const cur = Object.keys(state).find((k) => state[k] === "active") || Object.keys(state).find((k) => state[k] === "todo");
        if (cur) api.set(cur, "error");
        $("#prog-title").textContent = "Er ging iets mis";
        $(".prog-bar").classList.add("failed");
        const err = $("#prog-err");
        err.hidden = false;
        err.innerHTML = `<b>${esc(friendlyError(msg))}</b><div class="muted">${esc(msg)}</div>`;
        $("#prog-retry").hidden = false;
        $("#prog-back").classList.remove("wide");
      },
      finish() {
        clearInterval(timer);
        for (const k in state) if (state[k] === "active") api.set(k, "done"); else if (state[k] === "todo") api.set(k, "skip");
        if (alive()) $("#prog-title").textContent = "Klaar";
      },
    };
    return api;
  }
  function friendlyError(msg) {
    if (/\b(400|401|403)\b|API key/i.test(msg)) return "Je Gemini API-key lijkt niet te kloppen. Controleer hem bij Profiel.";
    if (/PerDay/i.test(msg)) return "Je daglimiet bij Gemini is op. Morgen werkt het weer, of gebruik een key van een ander Google-project.";
    if (/\b429\b/.test(msg)) return "Gemini is druk of je limiet is bereikt. Wacht even en probeer opnieuw.";
    if (/\b(500|503)\b/.test(msg)) return "Gemini is tijdelijk niet beschikbaar. Probeer het zo opnieuw.";
    if (/timeout|aborted/i.test(msg)) return "Gemini reageerde te traag (vaak drukte of je limiet per minuut). Wacht een halve minuut en probeer opnieuw.";
    if (/failed to fetch|network/i.test(msg)) return "Geen verbinding. Controleer je internet en probeer opnieuw.";
    return "De brief kon niet worden gemaakt.";
  }
  const STEP_SKIPPED = { fix: "Niet nodig, de brief kwam direct door de controle" };

  async function openSheet(job, extraKeywords) {
    $("#sheet-bg").classList.add("on"); $("#sheet").classList.add("on");
    document.body.classList.add("sheet-open");
    const openBtn = job.url ? `<a class="btn" href="${esc(safeUrl(job.url))}" target="_blank" rel="noopener">Open vacature ↗</a>` : "";
    if (!profile.cv || !profile.key) {
      cancelGen();
      sheetShell(job, `<p>Vul eerst je cv en Gemini API-key in bij Profiel.</p>`,
        `<button class="btn primary" id="go-prof">Naar profiel</button>${openBtn}`);
      $("#go-prof").onclick = () => { closeSheet(); show("profile"); };
      return;
    }
    const lang = langOf(job), key = letterKey(job);
    let text = letters[key];
    // Opgeslagen brief in de verkeerde taal (bijv. een eerdere mislukte EN-poging)? Dan opnieuw schrijven.
    if (text && L.wordCount(text) > 40 && L.detectLang(text) !== lang) text = "";
    if (text && !extraKeywords) { cancelGen(); return renderSheet(job, text); }
    const prog = startProgress(job, letterSteps(job, lang, extraKeywords), {
      title: `Brief schrijven voor ${job.company}`, back: backTarget(job), retry: () => openSheet(job, extraKeywords),
    });
    await writeLetter(job, extraKeywords, prog);
  }

  // Schrijft de brief en werkt de voortgang bij. Wordt ook gebruikt door de eigen-vacature-flow.
  async function writeLetter(job, extraKeywords, prog) {
    const lang = langOf(job), key = letterKey(job);
    let res;
    try {
      res = await L.generate({ job: { ...job, lang }, cv: profile.cv, profile, coreStory: profile.coreStory, coreStoryEn: profile.coreStoryEn, storyMeta: storyMeta(),
        key: profile.key, model: profile.model, extraKeywords, signal: prog.signal,
        onProgress: (step, info) => {
          if (step === "wait") prog.set(prog.current() || "write", "active", `Gemini is druk, ${info.seconds} s wachten en dan opnieuw (advies van Google)`);
          if (step === "fix-failed") prog.set("fix", "done", `Verbeteren lukte niet (${info.reason.slice(0, 60)}), beste versie bewaard`);
          if (step === "prompt") prog.set("prompt", "active");
          if (step === "write") prog.set("write", "active", `Gemini (${info.model}) schrijft de brief, meestal 5 tot 10 seconden`);
          if (step === "fallback") prog.set(prog.current() || "write", "active", `Model is druk, overgestapt op ${info.model}`);
          if (step === "check") prog.set("check", "active", `${info.words} woorden ontvangen, regels controleren`);
          if (step === "fix") prog.set("fix", "active", `Poging ${info.attempt} van ${info.of}: ${info.issues.join(", ")}`);
          if (step === "done") {
            prog.set("check", "done", info.issues.length ? `Nog aandachtspunten: ${info.issues.join(", ")}` : `${info.words} woorden, ATS-clean`);
            const fixEl = $('.step[data-step="fix"]');
            if (fixEl.classList.contains("active")) prog.set("fix", "done", info.issues.length ? "Beste versie gekozen" : "Verbeterd en goedgekeurd");
            else if (!fixEl.classList.contains("done")) prog.set("fix", "skip", STEP_SKIPPED.fix);
          }
        } });
    } catch (e) {
      prog.fail(e.message || String(e));
      return;
    }
    // Ook als je intussen bent teruggegaan, bewaren we de brief.
    letters[key] = res.text; store.set("letters2", letters);
    letterMeta[key] = templateHash(lang); store.set("letterMeta", letterMeta);
    if (!prog.alive()) return;
    prog.set("save", "active");
    prog.set("save", "done", "Bewaard op dit apparaat");
    prog.finish();
    setTimeout(() => { if (prog.alive()) { cancelGen(); renderSheet(job, res.text); } }, 650);
  }

  function renderSheet(job, text) {
    const jobKeywords = (job.skills || []).filter((s) => s !== "Engels" && s !== "Nederlands");
    const cov = L.coverage({ jobKeywords, cv: profile.cv, letter: text }, findSkills);
    const fixable = cov.filter((c) => !c.inLetter && c.inCv).map((c) => c.keyword);
    const tips = cov.filter((c) => !c.inCv).map((c) => c.keyword);
    const lang = langOf(job), key = letterKey(job);
    const issues = L.problems(text, { ...job, lang });
    const stale = letterMeta[key] !== templateHash(lang);
    const applied = status[job.id]?.s === "applied";
    sheetShell(job, `
      ${stale ? `<div class="stale"><div><b>Je profiel is aangepast na deze brief</b><div class="muted">Kernverhaal, cv of contactgegevens zijn veranderd (of de brief komt uit een oudere versie van JTS). Maak een nieuwe versie om je aanpassingen te gebruiken.</div></div>
        <button class="btn primary" id="regen-stale">↻ Nieuwe versie met je aanpassingen</button></div>` : ""}
      <textarea id="letter" aria-label="Motivatiebrief">${esc(text)}</textarea>
      <div class="muted"><span id="wc">${L.wordCount(text)}</span> woorden ${issues.length ? `<span class="issues">· ${esc(issues.join(", "))}</span>` : "· ATS-clean"}</div>
      <div class="sheet-tools">
        <div class="seg" role="group" aria-label="Taal van de brief">
          <button class="chip ${lang === "nl" ? "on" : ""}" data-lang="nl" aria-pressed="${lang === "nl"}">NL</button>
          <button class="chip ${lang === "en" ? "on" : ""}" data-lang="en" aria-pressed="${lang === "en"}">EN</button>
        </div>
        <button class="btn" id="regen">↻ Nieuwe versie</button>
        ${isOwn(job) ? `<button class="btn" id="edit-own">✎ Vacature aanpassen</button>` : ""}
        <button class="btn" data-dl="pdf">⬇ Download PDF</button>
        <button class="btn" data-dl="docx">⬇ Download Word</button>
        <button class="btn" id="qa">📝 Vragen formulier${answers[job.id]?.items?.length ? ` (${answers[job.id].items.length})` : ""}</button>
        ${fixable.length ? `<button class="btn" id="fix">+ Verwerk ontbrekende (${fixable.length})</button>` : ""}
      </div>
      ${cov.length ? `<details class="covbox"><summary>Keyword-dekking (${cov.filter((c) => c.inLetter).length}/${cov.length} in brief)</summary>
        <div class="muted">Groen = in brief, oranje = in cv maar niet in brief, doorgestreept = niet in cv</div>
        <div class="cov">${cov.map((c) => `<span class="b ${c.inLetter ? "ok" : c.inCv ? "cv" : "no"}">${esc(c.keyword)}</span>`).join("")}</div>
        ${tips.length ? `<div class="muted">Tip: beheers je ${esc(tips.slice(0, 5).join(", "))}? Zet het dan in je cv en LinkedIn-profiel.</div>` : ""}
      </details>` : ""}`,
      `<button class="btn primary" id="copy">Kopieer brief</button>
       ${job.url ? `<a class="btn" id="open" href="${esc(safeUrl(job.url))}" target="_blank" rel="noopener" data-jid="${esc(job.id)}">Open vacature ↗</a>` : ""}
       <button class="btn good wide" id="applied">${applied ? "Gesolliciteerd ✓" : "Markeer als gesolliciteerd"}</button>`);
    const ta = $("#letter");
    ta.oninput = () => {
      letters[key] = ta.value; store.set("letters2", letters);
      $("#wc").textContent = L.wordCount(ta.value);
    };
    $("#copy").onclick = async () => {
      const clean = L.sanitize(ta.value);
      try { await navigator.clipboard.writeText(clean); }
      catch { ta.value = clean; ta.select(); document.execCommand("copy"); }
      toast("Brief gekopieerd");
    };
    if ($("#open")) $("#open").onclick = () => { if (!status[job.id]) setStatus(job, "saved"); };
    if (fixable.length) $("#fix").onclick = () => openSheet(job, fixable);
    $("#regen").onclick = () => { delete letters[key]; openSheet(job); };
    if ($("#regen-stale")) $("#regen-stale").onclick = () => { delete letters[key]; openSheet(job); };
    if ($("#edit-own")) $("#edit-own").onclick = () => openOwnSheet(ownForm(job));
    $("#qa").onclick = () => openQuestions(job);
    // Brief als bestand (PDF of Word), met de tekst zoals je hem hierboven eventueel hebt aangepast.
    document.querySelectorAll("#sheet [data-dl]").forEach((b) => b.onclick = async () => {
      const kind = b.dataset.dl, label = b.textContent;
      b.disabled = true; b.textContent = "Bezig...";
      try {
        const how = await window.JTSDownload.downloadLetter(kind, { profile, job, text: L.sanitize(ta.value), lang });
        if (how !== "cancelled") toast(kind === "pdf" ? "PDF klaar" : "Word-bestand klaar");
        if (!status[job.id]) setStatus(job, "saved");   // staat dan ook in je tracker
      } catch (e) { toast(e.message || "Downloaden mislukt"); }
      finally { b.disabled = false; b.textContent = label; }
    });
    document.querySelectorAll("#sheet [data-lang]").forEach((b) => b.onclick = () => {
      if (b.dataset.lang === lang) return;
      letterLang[job.id] = b.dataset.lang; store.set("letterLang", letterLang);
      openSheet(job);   // bestaande brief in die taal wordt hergebruikt, anders nieuw genereren
    });
    $("#applied").onclick = () => { setStatus(job, "applied"); toast("Opgeslagen in tracker"); closeSheet(); };
  }


  // ---------- vragen uit sollicitatieformulieren ----------
  // Plak de vragen (of het hele formulier); JTS schrijft per vraag een kort, ATS-veilig antwoord om te kopiëren.
  const QA_LIMITS = [["", "Auto"], ["300", "300"], ["500", "500"], ["1000", "1000"]];
  function openQuestions(job, draft) {
    cancelGen();
    $("#sheet-bg").classList.add("on"); $("#sheet").classList.add("on"); document.body.classList.add("sheet-open");
    const saved = answers[job.id];
    if (!draft && saved?.items?.length) return renderAnswers(job);
    const d = draft || saved || { q: "", lang: "auto", maxChars: "" };
    sheetShell(job, `
      <p class="muted">Voeg screenshots van het formulier toe of plak de vragen als tekst. JTS haalt de vragen eruit en houdt zich aan limieten zoals "(max. 500 tekens)".</p>
      <div class="shots" id="qa-shots">
        <label class="drop" id="qa-drop">
          <input type="file" id="qa-file" accept="image/*" multiple hidden>
          <span class="drop-i">📷</span>
          <span><b>Screenshots van het formulier</b><span class="muted">Kies of sleep ze hierheen, of plak met Ctrl+V. JTS leest de vragen en limieten eruit.</span></span>
        </label>
        <div class="thumbs" id="qa-thumbs"></div>
      </div>
      <p class="muted or">of typ / plak de vragen als tekst</p>
      <textarea id="qa-text" aria-label="Vragen uit het formulier" placeholder="Waarom solliciteer je bij ons?&#10;Hoe ziet jouw werkwijze eruit? (max. 500 tekens)&#10;Wanneer kun je beginnen?">${esc(d.q || "")}</textarea>
      <div class="sheet-tools">
        ${navigator.clipboard?.readText ? `<button class="btn" id="qa-paste">Plak van klembord</button>` : ""}
        <div class="seg" role="group" aria-label="Taal van de antwoorden">${[["auto", "Auto"], ["nl", "NL"], ["en", "EN"]].map(([v, t]) =>
          `<button class="chip ${d.lang === v ? "on" : ""}" data-qlang="${v}" aria-pressed="${d.lang === v}">${t}</button>`).join("")}</div>
        <div class="seg" role="group" aria-label="Maximale lengte per antwoord"><span class="muted">Max. tekens</span>${QA_LIMITS.map(([v, t]) =>
          `<button class="chip ${String(d.maxChars || "") === v ? "on" : ""}" data-qmax="${v}" aria-pressed="${String(d.maxChars || "") === v}">${t}</button>`).join("")}</div>
      </div>
      ${profile.facts ? "" : `<p class="muted">Tip: vul bij Profiel "Vaste antwoorden" in (beschikbaarheid, salarisindicatie, rijbewijs). Anders zet JTS bij zulke vragen "[Zelf invullen]".</p>`}`,
      `${saved?.items?.length ? `<button class="btn" id="qa-cancel">← Terug naar antwoorden</button>` : `<button class="btn" id="qa-letter">← Terug naar brief</button>`}
       <button class="btn primary" id="qa-go">Beantwoord vragen</button>`);
    let lang = d.lang || "auto", maxChars = String(d.maxChars || "");
    const pick = (attr, set) => document.querySelectorAll(`#sheet [${attr}]`).forEach((b) => b.onclick = () => {
      set(b.getAttribute(attr));
      document.querySelectorAll(`#sheet [${attr}]`).forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); });
    });
    pick("data-qlang", (v) => (lang = v)); pick("data-qmax", (v) => (maxChars = v));
    if ($("#qa-paste")) $("#qa-paste").onclick = async () => {
      try { $("#qa-text").value = await navigator.clipboard.readText(); } catch { toast("Plakken niet toegestaan, houd het veld ingedrukt en kies Plakken"); }
    };
    const shots = [];   // { mime, data, url } — alleen in het geheugen, niet opgeslagen
    const showThumbs = () => {
      $("#qa-thumbs").innerHTML = shots.map((sh, i) => `<div class="thumb"><img src="${sh.url}" alt="Screenshot ${i + 1}"><button type="button" data-rm="${i}" aria-label="Verwijder screenshot">✕</button></div>`).join("");
      document.querySelectorAll("#qa-thumbs [data-rm]").forEach((b) => b.onclick = () => { shots.splice(+b.dataset.rm, 1); showThumbs(); });
      $("#qa-go").textContent = shots.length ? `Lees ${shots.length} screenshot${shots.length > 1 ? "s" : ""} en beantwoord` : "Beantwoord vragen";
    };
    const addFiles = async (files) => {
      for (const f of [...files].filter((x) => /^image\//.test(x.type))) {
        if (shots.length >= 8) { toast("Maximaal 8 screenshots tegelijk"); break; }
        try { shots.push(await shrinkImage(f)); } catch { toast("Kon een afbeelding niet lezen"); }
      }
      showThumbs();
    };
    $("#qa-file").onchange = (e) => addFiles(e.target.files);
    const drop = $("#qa-drop");
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
    drop.ondragleave = () => drop.classList.remove("over");
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); addFiles(e.dataTransfer.files); };
    $("#sheet").onpaste = (e) => {
      const imgs = [...(e.clipboardData?.files || [])].filter((f) => /^image\//.test(f.type));
      if (imgs.length) { e.preventDefault(); addFiles(imgs); }
    };
    if ($("#qa-cancel")) $("#qa-cancel").onclick = () => renderAnswers(job);
    if ($("#qa-letter")) $("#qa-letter").onclick = () => openSheet(job);
    $("#qa-go").onclick = () => {
      const q = $("#qa-text").value.trim();
      if (q.length < 5 && !shots.length) return toast("Voeg screenshots toe of plak de vragen");
      $("#sheet").onpaste = null;
      writeAnswers(job, { q, lang, maxChars, images: shots.map(({ mime, data }) => ({ mime, data })) });
    };
  }

  // Screenshot verkleinen (max. 1600 px, JPEG) zodat het verzenden snel gaat en onder de limiet van Gemini blijft.
  async function shrinkImage(file) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    const url = c.toDataURL("image/jpeg", 0.85);
    return { mime: "image/jpeg", data: url.split(",")[1], url };
  }

  async function writeAnswers(job, d, only) {
    if (!profile.cv || !profile.key) return toast("Vul eerst je cv en Gemini API-key in bij Profiel");
    const shots = !only && d.images?.length ? d.images : null;
    const steps = [
      ...(shots ? [{ id: "read", label: `${shots.length} screenshot${shots.length > 1 ? "s" : ""} lezen`, detail: "Vragen en tekenlimieten uit de afbeeldingen halen" }] : []),
      { id: "write", label: only ? "Nieuwe versie schrijven" : "Vragen herkennen en beantwoorden", detail: "Met je cv, kernverhaal, vaste antwoorden en de vacature" },
      { id: "check", label: "ATS-controle", detail: "Tekenlimiet, platte tekst, geen clichés of verzonnen feiten" },
      { id: "fix", label: "Verbeteren", detail: "Alleen voor antwoorden die niet door de controle komen" },
      { id: "save", label: "Opslaan", detail: "Antwoorden bewaren bij deze vacature" },
    ];
    const prog = startProgress(job, steps, { title: only ? "Antwoord opnieuw schrijven" : "Formuliervragen beantwoorden",
      back: { label: "← Vragen aanpassen", go: () => openQuestions(job, d) }, retry: () => writeAnswers(job, d, only) });
    let items;
    try {
      if (shots) {
        prog.set("read", "active");
        const found = await L.questionsFromImages({ key: profile.key, model: profile.model, images: shots, signal: prog.signal });
        d = { ...d, q: [d.q, found].filter(Boolean).join("\n"), images: null };   // tekst bewaren, afbeeldingen niet
        prog.set("read", "done", `${found.split("\n").length} vragen gevonden`);
        $("#prog-back").onclick = () => { cancelGen(); openQuestions(job, d); };
        $("#prog-retry").onclick = () => writeAnswers(job, d);
      }
      items = await L.answerQuestions({ job, cv: profile.cv, profile, coreStory: profile.coreStory, coreStoryEn: profile.coreStoryEn, storyMeta: storyMeta(),
        questions: only ? `${only.question}${only.limit ? ` (max. ${only.limit} tekens)` : ""}` : d.q, lang: d.lang, maxChars: +d.maxChars || null,
        facts: profile.facts, key: profile.key, model: profile.model, signal: prog.signal, variant: !!only,
        onProgress: (step, info) => {
          if (step === "write") prog.set("write", "active");
          if (step === "fallback") prog.set(prog.current() || "write", "active", `Model is druk, overgestapt op ${info.model}`);
          if (step === "wait") prog.set(prog.current() || "write", "active", `Gemini is druk, ${info.seconds} s wachten`);
          if (step === "check") prog.set("check", "active", `${info.count} ${info.count === 1 ? "vraag" : "vragen"} herkend, antwoorden controleren`);
          if (step === "fix") prog.set("fix", "active", `${info.count} antwoord${info.count === 1 ? "" : "en"} verbeteren`);
          if (step === "done") {
            prog.set("check", "done", `${info.count} antwoord${info.count === 1 ? "" : "en"} ATS-veilig`);
            if (!$('.step[data-step="fix"]').classList.contains("active")) prog.set("fix", "skip", "Niet nodig");
          }
        } });
    } catch (e) { prog.fail(e.message || String(e)); return; }
    const prev = answers[job.id] || {};
    if (only) {
      const list = (prev.items || []).slice();
      list[only.index] = { ...list[only.index], answer: items[0].answer };
      answers[job.id] = { ...prev, items: list, at: new Date().toISOString() };
    } else {
      answers[job.id] = { q: d.q, lang: d.lang, maxChars: d.maxChars, items, at: new Date().toISOString() };
    }
    store.set("answers", answers);
    if (!prog.alive()) return;
    prog.set("save", "done", "Bewaard bij deze vacature"); prog.finish();
    setTimeout(() => { if (prog.alive()) { cancelGen(); renderAnswers(job); } }, 500);
  }

  function renderAnswers(job) {
    const a = answers[job.id]; if (!a?.items?.length) return openQuestions(job, { q: "", lang: "auto", maxChars: "" });
    const count = (t, l) => `${t.length}${l ? `/${l}` : ""} tekens`;
    sheetShell(job, `
      <p class="muted">Tik op Kopieer en plak het antwoord in het formulier. Je kunt elk antwoord hier ook aanpassen.</p>
      ${a.items.map((it, i) => {
        const todo = /^\[(zelf invullen|fill in yourself)/i.test(it.answer);
        return `<div class="qa${todo ? " todo" : ""}" data-i="${i}">
          <div class="qa-q">${esc(it.question)}</div>
          <textarea class="qa-a" rows="2" aria-label="Antwoord">${esc(it.answer)}</textarea>
          <div class="qa-bar"><span class="muted qa-n ${it.limit && it.answer.length > it.limit ? "over" : ""}">${count(it.answer, it.limit)}</span>
            <button class="btn small" data-act="redo">↻ Andere versie</button>
            <button class="btn small primary" data-act="copy">Kopieer</button></div>
        </div>`; }).join("")}`,
      `<button class="btn" id="qa-edit">← Vragen aanpassen</button>
       <button class="btn primary" id="qa-all">Kopieer alles</button>
       <button class="btn wide" id="qa-letter">Naar de brief</button>`);
    const copy = async (t) => { try { await navigator.clipboard.writeText(t); } catch { prompt("Kopieer:", t); } };
    // Antwoordvak groeit mee met de tekst, zodat je het hele antwoord ziet (ook op een smal scherm).
    const fit = (ta) => { ta.style.height = "auto"; ta.style.height = ta.scrollHeight + 2 + "px"; };
    document.querySelectorAll("#sheet .qa").forEach((box) => {
      const i = +box.dataset.i, ta = $(".qa-a", box), n = $(".qa-n", box), it = a.items[i];
      requestAnimationFrame(() => fit(ta));
      ta.oninput = () => {
        fit(ta);
        it.answer = ta.value; store.set("answers", answers);
        n.textContent = count(ta.value, it.limit); n.classList.toggle("over", !!it.limit && ta.value.length > it.limit);
        box.classList.toggle("todo", /^\[(zelf invullen|fill in yourself)/i.test(ta.value));
      };
      $('[data-act="copy"]', box).onclick = async () => {
        if (/^\[(zelf invullen|fill in yourself)/i.test(ta.value)) return toast("Vul dit antwoord eerst zelf in");
        await copy(L.sanitize(ta.value).replace(/\n+/g, " ")); toast("Antwoord gekopieerd");
      };
      $('[data-act="redo"]', box).onclick = () => writeAnswers(job, a, { index: i, question: it.question, limit: it.limit });
    });
    $("#qa-all").onclick = async () => {
      await copy(a.items.map((it) => `${it.question}\n${it.answer}`).join("\n\n")); toast("Alle vragen en antwoorden gekopieerd");
    };
    $("#qa-edit").onclick = () => openQuestions(job, a);
    $("#qa-letter").onclick = () => openSheet(job);
  }

  // ---------- eigen vacature: tekst plakken, JTS leest hem uit en schrijft direct de brief ----------
  const OWN = { title: "Eigen vacature", company: "Plak een vacaturetekst, JTS schrijft er direct een brief bij" };
  const looksEnglish = (t) => (t.match(/\b(the|and|you|your|with|we|our|will)\b/gi) || []).length >
    (t.match(/\b(de|het|een|en|je|jouw|wij|met|van)\b/gi) || []).length;

  function openOwnSheet(pre = {}, msg = "") {
    cancelGen();
    $("#sheet-bg").classList.add("on"); $("#sheet").classList.add("on");
    document.body.classList.add("sheet-open");
    if (!profile.cv || !profile.key) {
      sheetShell(OWN, `<p>Vul eerst je cv en Gemini API-key in bij Profiel.</p>`, `<button class="btn primary" id="go-prof">Naar profiel</button>`);
      $("#go-prof").onclick = () => { closeSheet(); show("profile"); };
      return;
    }
    const open = !!(pre.title || pre.company || pre.location || pre.url || msg);
    sheetShell(OWN, `
      ${msg ? `<p class="issues">${esc(msg)}</p>` : ""}
      <textarea id="own-text" aria-label="Vacaturetekst" placeholder="Plak hier de hele vacaturetekst (functie, bedrijf, taken en eisen)">${esc(pre.text || "")}</textarea>
      <div class="sheet-tools">${navigator.clipboard?.readText ? `<button class="btn" id="own-paste">Plak van klembord</button>` : ""}
        <div class="seg" role="group" aria-label="Taal van de brief">
          ${[["", "Auto"], ["nl", "NL"], ["en", "EN"]].map(([v, t]) => `<button class="chip ${(pre.letterLang || "") === v ? "on" : ""}" data-ownlang="${v}" aria-pressed="${(pre.letterLang || "") === v}">${t}</button>`).join("")}
        </div></div>
      ${pre.editId ? `<p class="muted">Pas de vacaturetekst of de velden aan en schrijf de brief opnieuw.</p>` : ""}
      <details class="covbox"${open ? " open" : ""}><summary>Functie, bedrijf en link (optioneel, anders leest JTS ze zelf uit)</summary>
        <label class="field">Functie <input id="own-title" value="${esc(pre.title || "")}"></label>
        <label class="field">Bedrijf <input id="own-company" value="${esc(pre.company || "")}"></label>
        <label class="field">Plaats <input id="own-loc" value="${esc(pre.location || "")}"></label>
        <label class="field">Link naar vacature <input id="own-url" type="url" value="${esc(pre.url || "")}" placeholder="https://..."></label>
      </details>`,
      `<button class="btn primary wide" id="own-go">${pre.editId ? "Schrijf brief opnieuw" : "Lees vacature en schrijf brief"}</button>`);
    if ($("#own-paste")) $("#own-paste").onclick = async () => {
      try { $("#own-text").value = await navigator.clipboard.readText(); } catch { toast("Plakken niet toegestaan, houd het veld ingedrukt en kies Plakken"); }
    };
    let ownLang = pre.letterLang || "";
    document.querySelectorAll("#sheet [data-ownlang]").forEach((b) => b.onclick = () => {
      ownLang = b.dataset.ownlang;
      document.querySelectorAll("#sheet [data-ownlang]").forEach((x) => {
        x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b);
      });
    });
    $("#own-go").onclick = () => makeOwnJob({ letterLang: ownLang, editId: pre.editId,
      text: $("#own-text").value.trim(), title: $("#own-title").value.trim(), company: $("#own-company").value.trim(),
      location: $("#own-loc").value.trim(), url: $("#own-url").value.trim(),
    });
  }

  async function makeOwnJob(f) {
    if (f.text.length < 80) return openOwnSheet(f, "Plak eerst de vacaturetekst. Een link alleen is niet genoeg, JTS kan de pagina zelf niet openen.");
    let lang = looksEnglish(f.text) ? "en" : "nl";
    const id = f.editId && ownJobs[f.editId] ? f.editId : "own-" + Date.now().toString(36);
    const draft = { id, title: f.title || "Eigen vacature", company: f.company || "", location: f.location };
    const steps = [{ id: "read", label: "Vacature lezen", detail: "Functie, bedrijf, plaats en taal uitlezen" },
      ...letterSteps(draft, f.letterLang || lang)];
    const prog = startProgress(draft, steps, {
      title: "Vacature lezen en brief schrijven", back: { label: "← Terug naar formulier", go: () => openOwnSheet(f) },
      retry: () => makeOwnJob(f),
    });
    prog.set("read", "active");
    if (!f.title || !f.company || !f.location) {
      try {
        const x = await L.extractJob({ key: profile.key, model: profile.model, text: f.text, signal: prog.signal });
        f.title ||= x.title; f.company ||= x.company; f.location ||= x.location; lang = x.lang;
      } catch (e) {
        if (!prog.alive()) return;
        if (!f.title || !f.company) return prog.fail(e.message || String(e));
      }
    }
    if (!prog.alive()) return;
    if (!f.company || !f.title) return openOwnSheet(f, "JTS kon functie of bedrijf niet vinden. Vul ze hieronder zelf in.");
    prog.set("read", "done", [f.title, f.company, f.location].filter(Boolean).join(" · "));
    const job = {
      id, title: f.title, company: f.company, location: f.location, lang,
      url: /^https?:\/\//i.test(f.url) ? f.url : "", full_text: f.text, skills: findSkills(f.text),
      source: "Eigen vacature", first_seen: ownJobs[id]?.first_seen || new Date().toISOString(),
    };
    ownJobs[job.id] = job; store.set("ownJobs", ownJobs);
    if (f.letterLang) letterLang[job.id] = f.letterLang; else delete letterLang[job.id];
    store.set("letterLang", letterLang);
    // Aangepaste vacature: oude brieven weggooien, die horen bij de vorige tekst.
    if (f.editId) { delete letters[job.id]; delete letters[`${job.id}@nl`]; delete letters[`${job.id}@en`]; store.set("letters2", letters); }
    if (!status[job.id] || status[job.id].s === "saved") setStatus(job, "saved");   // staat meteen in de tracker
    else { Object.assign(status[job.id], { title: job.title, company: job.company, url: job.url }); store.set("status", status); }
    // Kop van het scherm bijwerken met de uitgelezen functie en het bedrijf.
    $(".sheet-title h3").textContent = job.title;
    $(".sheet-title .muted").textContent = [job.company, job.location].filter(Boolean).join(" · ");
    // Terug-knop en retry gaan vanaf nu over de aangemaakte vacature.
    $("#prog-back").onclick = () => { cancelGen(); openOwnSheet(ownForm(job)); };
    $("#prog-retry").onclick = () => openSheet(job);
    await writeLetter(job, undefined, prog);
  }

  // ---------- profiel ----------
  if (!profile.ghRepo && location.hostname.endsWith(".github.io")) {
    profile.ghRepo = `${location.hostname.split(".")[0]}/${location.pathname.split("/")[1] || ""}`.replace(/\/$/, "");
  }
  // Uitleg onder de kernverhalen: welk verhaal Engelse en Nederlandse brieven nu gebruiken.
  function storyHint() {
    const el = $("#story-hint"); if (!el) return;
    const en = L.storySource(true, profile.coreStory, profile.coreStoryEn, storyMeta());
    const nl = L.storySource(false, profile.coreStory, profile.coreStoryEn, storyMeta());
    el.textContent = en === "nl"
      ? "Engelse brieven gebruiken nu je Nederlandse kernverhaal (het meest recent aangepast), automatisch vertaald. Pas je het Engelse aan, dan gebruiken Engelse brieven dat weer."
      : nl === "en"
        ? "Nederlandse brieven gebruiken nu je Engelse kernverhaal (het meest recent aangepast), automatisch vertaald."
        : "Nederlandse brieven gebruiken het Nederlandse verhaal, Engelse brieven het Engelse.";
  }
  function fillProfile() {
    const f = $("#profile");
    for (const k of ["name", "email", "phone", "cv", "coreStory", "coreStoryEn", "facts", "key", "model", "home", "ghRepo", "ghToken", "ghBranch"]) f.elements[k].value = profile[k] || "";
    f.elements.minScore.value = profile.minScore ?? "";
    storyHint();
  }
  function saveProfile(msg) {
    const f = $("#profile");
    const prevNl = profile.coreStory, prevEn = profile.coreStoryEn;
    for (const k of ["name", "email", "phone", "cv", "coreStory", "coreStoryEn", "facts", "key", "model", "home", "ghRepo", "ghToken", "ghBranch"]) profile[k] = f.elements[k].value.trim();
    profile.minScore = f.elements.minScore.value === "" ? null : Number(f.elements.minScore.value);
    if (profile.coreStory !== (prevNl || "").trim()) profile.coreStoryAt = Date.now();
    if (profile.coreStoryEn !== (prevEn || "").trim()) profile.coreStoryEnAt = Date.now();
    storyHint();
    store.set("profile", profile);
    $("#profile-msg").textContent = msg;
  }
  $("#profile").onsubmit = (e) => { e.preventDefault(); saveProfile("Opgeslagen ✓"); toast("Profiel opgeslagen"); };
  let saveTimer;
  $("#profile").oninput = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => saveProfile("Automatisch opgeslagen ✓"), 600); };

  // ---------- blijvend bewaren ----------
  async function checkStorage() {
    const el = $("#storage-status");
    const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    let persisted = false;
    try { persisted = (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false; } catch { /* niet ondersteund */ }
    const has = !!(profile.cv || profile.key);
    el.innerHTML = [
      has ? "✓ Je profiel staat op dit apparaat en blijft bewaard als je JTS opnieuw opent." : "Nog geen profiel op dit apparaat.",
      persisted ? "✓ De browser bewaart het blijvend." : "",
      !standalone && /iPhone|iPad/.test(navigator.userAgent)
        ? "Tip voor iPhone: Safari wist websitegegevens na 7 dagen zonder bezoek. Zet JTS op je beginscherm (Deel → Zet op beginscherm) en vul je gegevens daar één keer in. De beginscherm-app heeft zijn eigen opslag, los van Safari, en die blijft staan." : "",
    ].filter(Boolean).join("<br>");
  }

  // ---------- overzetten naar ander apparaat (versleutelde link, geen server) ----------
  const b64u = {
    enc: (bytes) => { let s = ""; bytes.forEach((b) => (s += String.fromCharCode(b))); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); },
    dec: (str) => Uint8Array.from(atob(str.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)),
  };
  async function deriveKey(code, salt) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 250000, hash: "SHA-256" }, base,
      { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function makeTransfer(code) {
    const payload = new TextEncoder().encode(JSON.stringify({ v: 1, profile, filters: F, status }));
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await deriveKey(code, salt), payload));
    const all = new Uint8Array(28 + ct.length);
    all.set(salt); all.set(iv, 16); all.set(ct, 28);
    return `${location.origin}${location.pathname}#import=${b64u.enc(all)}`;
  }
  async function applyTransfer(blob, code) {
    const all = b64u.dec(blob);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(16, 28) }, await deriveKey(code, all.slice(0, 16)), all.slice(28));
    const data = JSON.parse(new TextDecoder().decode(plain));
    Object.assign(profile, data.profile); store.set("profile", profile);
    if (data.filters) { Object.assign(F, data.filters); store.set("filters", F); }
    if (data.status) { Object.assign(status, data.status); store.set("status", status); }
    fillProfile(); checkStorage(); render();
  }
  let xferLink = "";
  $("#xfer-make").onclick = async () => {
    const code = $("#xfer-code").value;
    if (code.length < 6) return toast("Kies een code van minimaal 6 tekens");
    saveProfile("Opgeslagen ✓");
    xferLink = await makeTransfer(code);
    $("#xfer-share").hidden = !navigator.share; $("#xfer-copy").hidden = false;
    $("#xfer-msg").textContent = "Link gemaakt. Stuur hem naar je andere apparaat (bijv. AirDrop of mail aan jezelf), open hem daar en vul dezelfde code in. Deel de link en de code niet met anderen.";
  };
  $("#xfer-share").onclick = () => navigator.share({ title: "JTS overzetlink", url: xferLink }).catch(() => {});
  $("#xfer-copy").onclick = async () => { try { await navigator.clipboard.writeText(xferLink); toast("Link gekopieerd"); } catch { prompt("Kopieer de link:", xferLink); } };
  async function importFrom(link) {
    const m = String(link).match(/#import=([A-Za-z0-9_-]+)/);
    if (!m) return toast("Dit is geen geldige overzetlink");
    const code = prompt("Vul de code in die je bij het maken van de overzetlink koos:");
    if (!code) return;
    try { await applyTransfer(m[1], code); toast("Gegevens overgezet ✓"); show("list"); }
    catch { toast("Verkeerde code of beschadigde link"); }
  }
  $("#xfer-import").onclick = () => importFrom($("#xfer-paste").value);
  if (location.hash.startsWith("#import=")) {
    const link = location.href;
    history.replaceState(null, "", location.pathname);   // link niet in de adresbalk laten staan
    setTimeout(() => importFrom(link), 300);
  }
  $("#cv-file").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const ta = $("#profile").elements.cv;
    if (file.type !== "application/pdf") { ta.value = await file.text(); return; }
    if (!window.pdfjsLib) { toast("PDF-lezer niet geladen, plak de tekst"); return; }
    pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    let out = "";
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await (await pdf.getPage(p)).getTextContent();
      let lastY = null;
      for (const it of page.items) {
        const y = it.transform[5];
        out += lastY !== null && Math.abs(y - lastY) > 2 ? "\n" : " ";
        out += it.str; lastY = y;
      }
      out += "\n\n";
    }
    ta.value = out.replace(/[ \t]+/g, " ").replace(/\n /g, "\n").trim();
    toast("Cv ingelezen, controleer en klik Opslaan");
  };

  // ---------- navigatie ----------
  function show(v) {
    document.querySelectorAll(".view").forEach((s) => s.classList.toggle("on", s.id === "view-" + v));
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.v === v));
    $("#filterbar").style.display = v === "swipe" || v === "list" ? "" : "none";
    store.set("view", v);
    render();
  }
  function render() {
    const v = store.get("view", "list");
    if (v === "swipe" || v === "list") renderFilters();
    if (v === "swipe") renderDeck();
    if (v === "list") renderList();
    if (v === "tracker") renderTracker();
  }
  $("#tabs").onclick = (e) => { const b = e.target.closest("button"); if (b) show(b.dataset.v); };
  $("#filters").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const k = b.dataset.f;
    if (k === "reset") setFilter({ cat: "all", top: false, few: false, q: "", locs: [...DEFAULT_LOCS] });
    else if (k === "all") setFilter({ cat: "all", top: false, few: false, q: "" });
    else if (k in CATS) setFilter({ cat: F.cat === k ? "all" : k });
    else setFilter({ [k]: !F[k] });
  };
  $("#locs").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const l = b.dataset.l;
    if (l === "*") return setFilter({ locs: [] });
    if (l === "mine") return setFilter({ locs: [...DEFAULT_LOCS] });
    setFilter({ locs: F.locs.includes(l) ? F.locs.filter((x) => x !== l) : [...F.locs, l] });
  };
  let qTimer;
  $("#q").oninput = (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => setFilter({ q: e.target.value.trim() }), 200); };
  $("#btn-refresh").onclick = refreshNow;
  $("#btn-own").onclick = () => openOwnSheet();
  $("#tracker").onclick = (e) => {
    const b = e.target.closest("[data-letter]"); if (b) openSheet(findJob(b.dataset.letter));
    const r = e.target.closest("[data-reopen]");
    if (r) { delete status[r.dataset.reopen]; store.set("status", status); toast("Weer zichtbaar in de lijst"); renderTracker(); }
  };
  $("#btn-no").onclick = () => decide("no");
  $("#btn-yes").onclick = () => decide("yes");
  $("#btn-save").onclick = () => decide("save");
  $("#btn-csv").onclick = exportCsv;
  $("#sheet-bg").onclick = closeSheet;
  document.addEventListener("keydown", (e) => {
    if ($("#sheet").classList.contains("on") || e.target.matches("input,textarea")) return;
    if (store.get("view", "list") !== "swipe") return;
    if (e.key === "ArrowLeft") decide("no");
    if (e.key === "ArrowRight") decide("yes");
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const list = filtered({ deck: true });
      goSwipe(list, deckState(list).pos + (e.key === "ArrowDown" ? 1 : -1));
    }
  });

  if ("serviceWorker" in navigator) {
    // Nieuwe versie van de app? Dan één keer herladen zodat je nooit een oude versie blijft zien.
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadController && !reloaded) { reloaded = true; location.reload(); }
    });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((r) => r.update()).catch(() => {});
  }
  const shared = new URLSearchParams(location.search);
  if (["title", "text", "url"].some((k) => shared.get(k))) {
    history.replaceState(null, "", location.pathname);
    const txt = [shared.get("title"), shared.get("text")].filter(Boolean).join("\n\n");
    const url = shared.get("url") || (txt.match(/https?:\/\/\S+/) || [""])[0];
    const text = txt.replace(url, "").trim();
    setTimeout(() => openOwnSheet({ text, url }, text.length < 80 ? "Link ontvangen. Kopieer nu ook de vacaturetekst en plak die hieronder." : ""), 300);
  }
  fillProfile();
  checkStorage();
  updateMeta();
  show(store.get("view", "list"));   // toont direct de lokale kopie
  load();
  // Automatisch verversen: elke 5 min, en meteen als je de app weer opent.
  setInterval(() => { load({ quiet: true }); }, 5 * 6e4);
  setInterval(() => updateMeta(), 3e4);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") return markSeen();
    maybeAskOpen();
    if (Date.now() - lastLoad > 6e4) load({ quiet: true });
  });
  window.addEventListener("pagehide", markSeen);
  addEventListener("focus", () => maybeAskOpen());   // desktop: nieuw tabblad gesloten
  // Schaduw onder de vaste balk zodra de lijst eronder scrolt.
  addEventListener("scroll", () => $("#appbar").classList.toggle("scrolled", scrollY > 4), { passive: true });
})();
