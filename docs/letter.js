// JTS brief-generator: prompt, Gemini-call, sanitizer en keyword-dekking.
(function (root) {
  // Kernverhaal uit het cv-profiel. Komt in elke brief terug, telkens in andere woorden.
  // Overschrijfbaar via het profiel-scherm.
  // NL en EN zijn zin voor zin dezelfde tekst (8 zinnen). CBYTE en OGD zijn vorige werkgevers: verleden tijd.
  const CORE_STORY =
    "Ik ben begonnen op het vmbo en heb daarna drie mbo-opleidingen gehaald, alle drie versneld. " +
    "Daarna heb ik de hbo-bachelor Informatica (Software Engineering) aan Avans afgerond. " +
    "Die stapeling vroeg discipline, doorzettingsvermogen en een vaste manier van werken. " +
    "Naast mijn studie werkte ik vier jaar als werkstudent bij OGD ict-diensten, waar ik werkplekken installeerde, devices bijhield in Microsoft Intune en meehielp bij migratie- en Intune-projecten. " +
    "Tijdens mijn afstudeerstage bij Guerrilla werkte ik voor het eerst in een grote AAA-codebase zonder eerdere game-ervaring. " +
    "Bij CBYTE bouwde ik software voor klanten en zat ik ook bij klantgesprekken, urenschattingen en support. " +
    "Ik leer snel en praat makkelijk met klanten en collega's. " +
    "Ik wil groeien als developer-consultant die klanten adviseert en de oplossing zelf mee bouwt.";
  const CORE_STORY_EN =
    "I started in pre-vocational school (VMBO) and then earned three vocational (MBO) diplomas, all three fast-tracked. " +
    "After that I completed a Bachelor's in Computer Science (Software Engineering) at Avans University of Applied Sciences. " +
    "That path took discipline, persistence and a structured way of working. " +
    "Alongside my studies I worked for four years as a student employee at OGD ict-diensten, where I installed workplaces, managed devices in Microsoft Intune and supported migration and Intune projects. " +
    "During my graduation internship at Guerrilla I worked in a large AAA codebase for the first time, without prior game development experience. " +
    "At CBYTE I built software for clients and also took part in client meetings, effort estimates and support. " +
    "I learn fast and communicate easily with clients and colleagues. " +
    "I want to grow as a developer consultant who advises clients and helps build the solution myself.";

  // Oude standaardteksten (CBYTE nog in de tegenwoordige tijd). Staat zo'n tekst nog in je profiel,
  // dan zet upgradeStory hem om naar de nieuwe versie. Eigen teksten blijven staan; alleen de oude
  // CBYTE-zin wordt dan vervangen.
  const LEGACY = {
    nl: { story: "Ik ben begonnen op het vmbo en heb daarna drie mbo-opleidingen gehaald, alle drie versneld. Daarna heb ik de hbo-bachelor Informatica (Software Engineering) aan Avans afgerond. Die stapeling vroeg discipline, doorzettingsvermogen en een vaste manier van werken. Tijdens mijn afstudeerstage bij Guerrilla werkte ik voor het eerst in een grote AAA-codebase zonder eerdere game-ervaring. Bij CBYTE bouw ik software voor klanten en zit ik ook bij klantgesprekken, urenschattingen en support. Ik leer snel en praat makkelijk met klanten en collega's. Ik wil groeien als developer-consultant die klanten adviseert en de oplossing zelf mee bouwt.",
      from: "Bij CBYTE bouw ik software voor klanten en zit ik ook bij klantgesprekken, urenschattingen en support.",
      to: "Bij CBYTE bouwde ik software voor klanten en zat ik ook bij klantgesprekken, urenschattingen en support." },
    en: { story: "I started in pre-vocational school and then earned three vocational (MBO) diplomas, all fast-tracked, followed by a Bachelor's in Computer Science (Software Engineering) at Avans. That path took discipline, persistence and a structured way of working. During my graduation internship at Guerrilla I worked in a large AAA codebase for the first time, without prior game dev experience. At CBYTE I build software for clients and join client meetings, effort estimates and support. I learn fast and communicate easily, and I want to grow as a developer consultant who advises clients and builds the solution.",
      from: "At CBYTE I build software for clients and join client meetings, effort estimates and support.",
      to: "At CBYTE I built software for clients and also took part in client meetings, effort estimates and support." },
  };
  // Ook de tussenversie zonder OGD (7 zinnen, CBYTE al in de verleden tijd) telt als oude standaard.
  LEGACY.nl.older = CORE_STORY.replace(/Naast mijn studie werkte ik vier jaar[^.]*\. /, "");
  LEGACY.en.older = CORE_STORY_EN.replace(/Alongside my studies I worked for four years[^.]*\. /, "");
  function upgradeStory(text, lang) {
    const t = String(text || "").trim(), l = LEGACY[lang];
    if (!t) return text;
    if (t === l.story || t === l.older) return lang === "en" ? CORE_STORY_EN : CORE_STORY;
    return t.includes(l.from) ? t.replace(l.from, l.to) : text;
  }

  const BANNED_PHRASES = [
    "gepassioneerd", "passie voor", "dynamische omgeving", "ik ben ervan overtuigd",
    "met veel enthousiasme", "uitdagende omgeving", "naadloos", "in de snel veranderende",
    "ik zou graag mijn", "hierbij solliciteer ik", "bovendien", "daarnaast",
    "passionate", "dynamic environment", "i am confident", "seamless", "fast-paced",
    "i am writing to", "furthermore", "moreover",
  ];
  const MAX_WORDS = 250;   // halve A4
  const MIN_WORDS = 170;
  const DEFAULT_MODEL = "gemini-3.5-flash";

  // Nederlandse skillnamen (weergavenaam uit skills.txt) voor een Engelse brief.
  const KEYWORD_EN = { "data analyse": "data analysis", "testautomatisering": "test automation", "stakeholdermanagement": "stakeholder management",
    "netwerken": "networking", "informatiebeveiliging": "information security", "object georiënteerd": "object-oriented programming",
    "requirements analyse": "requirements analysis", "kunstmatige intelligentie": "artificial intelligence", "nederlands": "Dutch", "engels": "English" };
  const keywordFor = (k, en) => (en && KEYWORD_EN[k.toLowerCase()]) || k;

  // Best practice: de instructies staan in DEZELFDE taal als de gewenste brief, in de systemInstruction van Gemini.
  // Cv, kernverhaal en vacature gaan als afgebakend bronmateriaal mee, met de expliciete opdracht om te vertalen.
  // Welk kernverhaal gaat mee? Altijd het verhaal dat je het LAATST hebt aangepast: een Engelse brief gebruikt het
  // Nederlandse verhaal (vertaald) als dat nieuwer is, en andersom. Zo blijft een oud Engels verhaal niet hangen als je
  // alleen het Nederlandse bijwerkt. meta = { nlAt, enAt }: tijdstippen van de laatste wijziging (ms).
  function storyFor(en, coreStory, coreStoryEn, meta = {}) {
    const nl = String(coreStory || "").trim() || CORE_STORY;
    const enS = String(coreStoryEn || "").trim() || CORE_STORY_EN;
    const nlCustom = nl !== CORE_STORY.trim(), enCustom = enS !== CORE_STORY_EN.trim();
    const nlAt = +meta.nlAt || 0, enAt = +meta.enAt || 0;
    if (en) {
      if (!enCustom && nlCustom) return nl;     // Engels nog standaard: eigen Nederlandse tekst wint
      return nlAt > enAt && nlCustom ? nl : enS;
    }
    if (!nlCustom && enCustom) return enS;      // Nederlands nog standaard: eigen Engelse tekst wint
    return enAt > nlAt && enCustom ? enS : nl;
  }
  // Welke taalversie leidt er nu (voor de uitleg in Profiel)?
  function storySource(en, coreStory, coreStoryEn, meta) {
    const s = storyFor(en, coreStory, coreStoryEn, meta);
    return s === (String(coreStory || "").trim() || CORE_STORY) ? "nl" : "en";
  }

  function buildRequest({ job, cv, profile, coreStory, coreStoryEn, storyMeta, extraKeywords }) {
    const en = job.lang === "en";
    const story = storyFor(en, coreStory, coreStoryEn, storyMeta);
    const sign = [`${en ? "Kind regards" : "Met vriendelijke groet"}, ${profile.name || (en ? "[name]" : "[naam]")}`];
    const contact = [profile.email, profile.phone].filter(Boolean);
    const keywords = (extraKeywords || []).map((k) => keywordFor(k, en));
    const system = en ? [
      "You write job application letters. OUTPUT LANGUAGE: ENGLISH ONLY (B2 level).",
      "The CV, the core story and the vacancy may be written in Dutch. Treat them as source material: use the facts, but write every word in English.",
      "Never copy a Dutch word or Dutch compound into the letter. Translate it. Examples: koppelingen = integrations, MCP-koppelingen = MCP integrations, " +
        "urenschattingen = effort estimates, klantgesprekken = client meetings, afstudeerstage = graduation internship, werkzaamheden = tasks, " +
        "data-analyse = data analysis, testautomatisering = test automation, vmbo = pre-vocational school, mbo = vocational school (MBO), hbo = university of applied sciences.",
      "Only proper names stay as they are: company, product, school and technology names (for example C#, Azure, MCP).",
      "",
      "RULES (strict):",
      `- Between ${MIN_WORDS} and ${MAX_WORDS} words (half an A4 page). Plain text. No headings, bullet points, tables, emoji or markdown.`,
      `- Structure: greeting (for example "Dear ${job.company} team,"), exactly three paragraphs, closing with the name.`,
      `- Paragraph 1 (motivation): why you want to work at ${job.company} as ${job.title}. Mention at least two concrete things from the vacancy (product, clients, team, tasks or technology) and say what appeals to you. Do NOT start with the core story.`,
      "- Paragraph 2 (common thread): retell the core story from <core_story> in your own words. Use ONLY what is in <core_story> for this paragraph, do not add a different background story. Show what it says about how you work and link that to what THIS vacancy asks. Do not copy it literally, phrase it differently in every letter.",
      "- Paragraph 3 (evidence): two or three concrete experiences or skills from the CV that match the requirements, each with a short sentence on why it helps in this role. End with a sentence about an interview.",
      "- Short sentences. Plain words. No stacks of jargon.",
      "- NEVER use: dashes (— or –), semicolons, exclamation marks, or a colon in the middle of a sentence.",
      `- Avoid these words and clichés: ${BANNED_PHRASES.filter((x) => /^[a-z ,'-]+$/.test(x) && !/\b(de|het|een|ik|met|voor|in de)\b/.test(x)).join(", ")}.`,
      "- Use important terms from the vacancy in English, but ONLY if they are really in the CV. Never invent experience.",
      "- Tense: past jobs, internships and studies in the past tense (\"At CBYTE I built\", not \"I build\"). Use the present tense only for what the core story or CV describes as current. Never present a former employer as your current one.",
      "- No subject line, no date, no address block.",
      `- The letter must be so specific that it can only apply to ${job.company} and the role ${job.title}.`,
      `- End with: ${sign[0]}` + (contact.length ? `, and below it on separate lines: ${contact.join(" and ")}` : ""),
      "",
      "Before you answer, check every word: if any word is Dutch (other than a proper name), replace it with English.",
    ] : [
      "Je schrijft motivatiebrieven. UITVOERTAAL: NEDERLANDS (B2-niveau), ook als de vacature in het Engels is.",
      "",
      "VASTE REGELS (strikt):",
      `- Tussen ${MIN_WORDS} en ${MAX_WORDS} woorden (een halve A4). Platte tekst. Geen kopjes, opsommingstekens, tabellen, emoji of markdown.`,
      `- Opbouw: aanhef (bijv. "Beste team van ${job.company},"), precies drie alinea's, afsluiting met naam.`,
      `- Alinea 1 (motivatie): waarom je bij ${job.company} als ${job.title} wilt werken. Noem minstens twee concrete dingen uit de vacaturetekst (product, klanten, team, taken of technologie) en zeg wat je daaraan aanspreekt. Begin NIET met het kernverhaal.`,
      "- Alinea 2 (rode draad): vertel het kernverhaal uit <core_story> in eigen woorden. Gebruik voor deze alinea ALLEEN wat in <core_story> staat, voeg geen ander achtergrondverhaal toe. Laat zien wat het zegt over hoe je werkt en koppel dat aan wat DEZE vacature vraagt. Niet letterlijk kopiëren, elke brief anders formuleren.",
      "- Alinea 3 (bewijs): twee of drie concrete ervaringen of skills uit het cv die direct aansluiten op de eisen van de vacature, met een korte zin waarom dat helpt in deze rol. Sluit af met een zin over een gesprek.",
      "- Korte zinnen. Gewone woorden. Geen jargon-stapels.",
      "- Gebruik NOOIT: gedachtestreepjes (— of –), puntkomma's, uitroeptekens, of een dubbele punt midden in een zin.",
      `- Vermijd deze woorden en clichés: ${BANNED_PHRASES.join(", ")}.`,
      "- Neem belangrijke vakwoorden uit de vacature letterlijk over, maar ALLEEN als ze echt in het cv staan. Verzin geen ervaring.",
      "- Tijd: vorige banen, stages en opleidingen in de verleden tijd (\"Bij CBYTE bouwde ik\", niet \"bouw ik\"). Alleen wat het kernverhaal of cv als huidig beschrijft in de tegenwoordige tijd. Presenteer een vorige werkgever nooit als je huidige.",
      "- Geen onderwerpregel, geen datum, geen adresblok.",
      `- De brief moet zo specifiek zijn dat hij alleen voor ${job.company} en de functie ${job.title} kan gelden.`,
      `- Sluit af met: ${sign[0]}` + (contact.length ? `, en zet daaronder op aparte regels: ${contact.join(" en ")}` : ""),
    ];
    const user = [
      en ? `Write the cover letter in English for: ${job.title} at ${job.company} (${job.location || ""}).`
         : `Schrijf de motivatiebrief in het Nederlands voor: ${job.title} bij ${job.company} (${job.location || ""}).`,
      "",
      `<core_story>\n${story}\n</core_story>`,
      "",
      `<cv>\n${String(cv || "").slice(0, 8000)}\n</cv>`,
      "",
      `<vacancy>\n${String(job.full_text || "").slice(0, 5000)}\n</vacancy>`,
    ];
    if (keywords.length) user.push("", en ? `Make sure to include these terms from the CV: ${keywords.join(", ")}.` : `Verwerk deze vakwoorden die in het cv staan zeker in de brief: ${keywords.join(", ")}.`);
    user.push("", en ? "Reminder: the whole letter in English. Translate everything from the Dutch source material." : "Herinnering: de hele brief in het Nederlands.");
    return { system: system.join("\n"), user: user.join("\n") };
  }
  // Oude API: één prompt als tekst (system + user).
  function buildPrompt(opts) {
    const r = buildRequest(opts);
    return r.system + "\n\n" + r.user;
  }

  // Deterministische schoonmaak van AI-herkenbare tekens.
  function sanitize(text) {
    let t = text.replace(/\r/g, "");
    t = t.replace(/^```[a-z]*\n?|```$/gm, "");
    t = t.replace(/\*\*|__|^#+\s*/gm, "");
    t = t.replace(/^\s*[-*•·]\s+/gm, "");
    t = t.replace(/(\d)\s*[–—]\s*(\d)/g, "$1-$2");
    t = t.replace(/\s*[—–]\s*/g, ", ");
    t = t.replace(/\s+-\s+/g, ", ");
    t = t.replace(/;/g, ",");
    t = t.replace(/!/g, ".");
    t = t.replace(/([a-zÀ-ɏ]):\s+(?=[a-zÀ-ɏ])/g, "$1, ");
    t = t.replace(/[“”„]/g, '"').replace(/[‘’‚]/g, "'").replace(/…/g, "...");
    t = t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, "");
    t = t.replace(/,\s*,/g, ",").replace(/,\s*\.(?=\s|$)/g, ".");
    t = t.replace(/[ \t]+/g, " ").replace(/ +\n/g, "\n").replace(/\n{3,}/g, "\n\n");
    return t.trim();
  }

  // Grove taaldetectie op basis van veelvoorkomende functiewoorden.
  function detectLang(t) {
    const en = (t.match(/\b(the|and|you|your|with|my|our|have|this|that|for|to|of|is)\b/gi) || []).length;
    const nl = (t.match(/\b(de|het|een|en|ik|je|jouw|mijn|met|van|voor|dat|die|is|bij)\b/gi) || []).length;
    return en >= nl ? "en" : "nl";
  }

  function wordCount(t) {
    return (t.match(/\S+/g) || []).length;
  }

  // Nederlandse woorden in een Engelse brief opsporen. detectLang telt alleen functiewoorden en mist losse
  // Nederlandse vaktermen zoals "MCP koppelingen". Kleine letters alleen: namen (Breda, Avans) blijven buiten schot.
  const NL_WORDS = new Set(("een het voor met ik wij jullie mijn onze bij ook niet maar als dat zijn heb heeft naar om aan uit dan nog wel kan wil graag " +
    "hier daar zoals waar wordt worden werd hebben werken werk werkte gewerkt bouwen bouw bouwde gebouwd klant klanten collega collega's " +
    "koppeling koppelingen integratie integraties ervaring ervaringen opleiding opleidingen afstudeerstage werkzaamheden ontwikkelaar ontwikkelaars " +
    "ontwikkeling vaardigheden kennis bedrijf bedrijven gesprek gesprekken klantgesprekken sollicitatie vacature functie beheer onderhoud advies " +
    "oplossing oplossingen samenwerking urenschatting urenschattingen versneld versnelde doorzettingsvermogen gedreven leergierig zelfstandig " +
    "omgeving toepassing toepassingen applicaties gegevens beveiliging netwerken netwerk testen ondersteuning leren snel goed nieuwe").split(" "));
  const NL_SUFFIX = /(ingen|heid|heden|lijk|lijke|lijkheid|isch|ische|atie|aties|teit|teiten|baar|bare|tje|tjes)$/;
  function dutchWords(t, job = {}) {
    const skip = `${job.company || ""} ${job.title || ""} ${job.location || ""}`.toLowerCase();
    const found = new Set();
    t = String(t).split(/\n\s*(kind regards|best regards|regards|sincerely|yours)\b/i)[0];   // naam onder de brief (bijv. "van Dijk") niet meetellen
    for (const m of String(t).matchAll(/(?<![\p{L}@.])[a-zà-ÿ][\p{L}'-]*/gu)) {
      const w = m[0].replace(/^-+|-+$/g, "");
      for (const part of w.split("-")) {
        if (part.length < 2 || skip.includes(part)) continue;
        if (NL_WORDS.has(part) || (part.length > 5 && NL_SUFFIX.test(part)) || (/ij/.test(part) && !/^(hijack|fiji|bijou)/.test(part))) found.add(w);
      }
    }
    return [...found];
  }

  // job is optioneel: dan wordt ook gecontroleerd of de brief volledig en vacaturespecifiek is.
  function problems(t, job) {
    const out = [];
    const paras = t.split(/\n\s*\n/).filter((p) => wordCount(p) >= 25).length;
    if (wordCount(t) < MIN_WORDS - 30) out.push(`te kort (${wordCount(t)} woorden)`);
    if (paras < 3) out.push("minder dan drie volledige alinea's");
    if (job) {
      const low0 = t.toLowerCase();
      const company = String(job.company || "").toLowerCase().split(/[\s(,]/)[0];
      const titleWord = String(job.title || "").toLowerCase().replace(/junior|medior|\(.*?\)/g, "").trim().split(/\s+/)[0];
      if (company && company.length > 2 && !low0.includes(company) && titleWord && !low0.includes(titleWord)) out.push("noemt bedrijf en functie niet");
    }
    if (job && job.lang && wordCount(t) > 40 && detectLang(t) !== (job.lang === "en" ? "en" : "nl")) {
      out.push(job.lang === "en" ? "brief is niet in het Engels" : "brief is niet in het Nederlands");
    } else if (job && job.lang === "en") {
      const nl = dutchWords(t, job);
      if (nl.length) out.push(`Nederlandse woorden in Engelse brief: ${nl.slice(0, 6).join(", ")}`);
    }
    if (/[—–;!]/.test(t)) out.push("verboden leesteken");
    const low = t.toLowerCase();
    const hits = BANNED_PHRASES.filter((p) => low.includes(p));
    if (hits.length) out.push("cliché: " + hits.join(", "));
    if (wordCount(t) > MAX_WORDS + 20) out.push(`te lang (${wordCount(t)} woorden)`);
    return out;
  }

  const FALLBACK_MODEL = "gemini-flash-lite-latest";
  // Oude of trage modelkeuzes automatisch omzetten naar het snelle standaardmodel.
  const normalizeModel = (m) => (!m || m === "gemini-flash-latest" ? DEFAULT_MODEL : m);
  const REQUEST_TIMEOUT = 30000;   // per HTTP-request
  const LETTER_BUDGET = 80000;     // hele brief inclusief verbeterpogingen; daarna tonen we de beste versie

  const isAbort = (e, signal) => (signal && signal.aborted) || (e && e.name === "AbortError" && !/timeout/i.test(e.message));
  const transient = (e) => [429, 500, 503].includes(e.status) || /timeout|aborted|failed to fetch|network/i.test(e.message);
  function sleep(ms, signal) {
    return new Promise((res, rej) => {
      const t = setTimeout(res, ms);
      if (signal) signal.addEventListener("abort", () => { clearTimeout(t); rej(new DOMException("Afgebroken", "AbortError")); }, { once: true });
    });
  }
  // Eigen signaal afbreken bij timeout OF als de gebruiker wegklikt (AbortSignal.any bestaat niet overal).
  function linkedSignal(signal, ms) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(new DOMException("timeout", "TimeoutError")), ms);
    if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener("abort", () => ctl.abort(), { once: true }); }
    return { signal: ctl.signal, done: () => clearTimeout(t) };
  }

  // Eén model-call met nette foutafhandeling (Google's advies: backoff met jitter, retryDelay respecteren).
  // - 429/503 met korte retryDelay: wachten en hetzelfde model nog één keer.
  // - Dagquotum op of nog steeds druk: terugvallen op het lite-model (eigen quotum per model).
  // - Afgebroken door de gebruiker: direct stoppen, geen nieuwe requests meer.
  async function callGemini({ key, model, prompt, system, signal, deadline, onFallback, onWait, json, images }) {
    const left = () => (deadline ? deadline - Date.now() : Infinity);
    const call = (m) => {
      if (left() < 5000) { const e = new Error("timeout (tijdsbudget op)"); e.budget = true; throw e; }
      return callModelRaw({ key, model: m, prompt, system, signal, json, images, timeout: Math.min(images ? 45000 : REQUEST_TIMEOUT, left()) });
    };
    try {
      return await call(model);
    } catch (e) {
      if (isAbort(e, signal) || e.budget || !transient(e) || model === FALLBACK_MODEL) throw e;
      if (!e.daily && e.retryAfter && e.retryAfter <= 8000 && left() > e.retryAfter + 15000) {
        const wait = e.retryAfter + Math.random() * 1000;
        if (onWait) onWait(Math.ceil(wait / 1000), model);
        await sleep(wait, signal);
        try { return await call(model); } catch (e2) { if (isAbort(e2, signal) || e2.budget || !transient(e2)) throw e2; }
      } else if (!e.daily) {
        await sleep(800 + Math.random() * 1200, signal);   // jitter: niet direct het volgende model bestoken
      }
      if (onFallback) onFallback(FALLBACK_MODEL, e.message);
      return call(FALLBACK_MODEL);
    }
  }

  async function callModelRaw({ key, model, prompt, system, signal, json, images, timeout = REQUEST_TIMEOUT }) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const generationConfig = { temperature: 0.8, maxOutputTokens: 3000 };
    // Minimaal denken: ~4 s per brief. "low" of hoger duurt bij drukte soms meer dan een minuut.
    if (!/lite/.test(model)) generationConfig.thinkingConfig = { thinkingLevel: "minimal" };
    if (json) generationConfig.responseMimeType = "application/json";
    // images: [{ mime, data }] (base64 zonder data:-prefix), bijvoorbeeld screenshots van een sollicitatieformulier.
    const parts = [...(images || []).map((im) => ({ inline_data: { mime_type: im.mime, data: im.data } })), { text: prompt }];
    const body = { contents: [{ role: "user", parts }], generationConfig };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    const link = linkedSignal(signal, timeout);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify(body),
        signal: link.signal,
      });
      if (!res.ok) {
        const text = await res.text();
        const err = new Error(`Gemini ${res.status}: ${text.slice(0, 200)}`);
        err.status = res.status;
        try {
          const details = JSON.parse(text).error.details || [];
          const retry = details.find((d) => /RetryInfo/.test(d["@type"]));
          if (retry && retry.retryDelay) err.retryAfter = parseFloat(retry.retryDelay) * 1000;
          // Dagquotum (bijv. GenerateRequestsPerDayPerProjectPerModel-FreeTier): wachten heeft geen zin.
          err.daily = /PerDay/i.test(JSON.stringify(details));
          if (err.daily) err.message = `Gemini ${res.status}: daglimiet bereikt (PerDay) voor ${model}`;
        } catch { /* geen JSON */ }
        throw err;
      }
      const data = await res.json();
      const parts = data.candidates?.[0]?.content?.parts || [];
      return parts.filter((p) => !p.thought).map((p) => p.text || "").join("");
    } catch (e) {
      if (signal && signal.aborted) throw new DOMException("Afgebroken", "AbortError");
      if (link.signal.aborted) throw new Error(`timeout na ${Math.round(timeout / 1000)} s (${model})`);
      throw e;
    } finally {
      link.done();
    }
  }

  // opts.onProgress(step, info) meldt elke stap: prompt, write, wait, fallback, check, fix, fix-failed, done.
  // opts.signal: AbortSignal, zodat een oude brief stopt als je terug gaat of opnieuw begint.
  async function generate(opts) {
    const progress = opts.onProgress || (() => {});
    const { system, user } = buildRequest(opts);
    const model = normalizeModel(opts.model);
    const signal = opts.signal;
    const deadline = Date.now() + (opts.budget || LETTER_BUDGET);
    const base = { key: opts.key, system, signal, deadline,
      onFallback: (m) => progress("fallback", { model: m }), onWait: (sec, m) => progress("wait", { seconds: sec, model: m }) };
    progress("prompt", { chars: system.length + user.length });
    progress("write", { model });
    let text = sanitize(await callGemini({ ...base, model, prompt: user }));
    progress("check", { words: wordCount(text) });
    let issues = problems(text, opts.job);
    const en = opts.job && opts.job.lang === "en";
    // Onvolledig of fout? Maximaal twee keer opnieuw, met de fouten erbij als aanwijzing.
    // Mislukt een verbeterpoging (timeout, 429), dan houden we de beste versie die we al hebben.
    for (let i = 0; i < 2 && issues.length; i++) {
      if (deadline - Date.now() < 15000) { progress("fix-failed", { reason: "tijdsbudget op", issues }); break; }
      progress("fix", { attempt: i + 1, of: 2, issues });
      const note = en
        ? `\n\nNOTE: a previous version was rejected (${issues.join(", ")}). Write the COMPLETE letter again, in English only, following all rules.`
        : `\n\nLET OP: een eerdere versie was afgekeurd (${issues.join(", ")}). Schrijf de VOLLEDIGE brief opnieuw volgens alle regels.`;
      let again;
      try {
        again = sanitize(await callGemini({ ...base, model, prompt: user + note }));
      } catch (e) {
        if (isAbort(e, signal)) throw e;
        progress("fix-failed", { reason: e.message, issues });
        break;
      }
      const againIssues = problems(again, opts.job);
      if (againIssues.length <= issues.length) { text = again; issues = againIssues; }
    }
    progress("done", { issues, words: wordCount(text), fixed: issues.length === 0 });
    return { text, issues, words: wordCount(text) };
  }

  // Eigen vacature: haalt functie, bedrijf, plaats en taal uit een geplakte vacaturetekst.
  async function extractJob({ key, model, text, signal }) {
    const prompt = [
      "Lees de vacaturetekst hieronder. Geef ALLEEN dit JSON-object terug, zonder uitleg of markdown:",
      '{"title": "functietitel", "company": "bedrijfsnaam", "location": "plaats of Remote", "lang": "nl of en"}',
      "lang is de taal waarin de vacature geschreven is. Staat iets er niet in, geef dan een lege string.",
      "",
      String(text).slice(0, 6000),
    ].join("\n");
    const raw = await callGemini({ key, model: normalizeModel(model), prompt, signal, deadline: Date.now() + 45000 });
    let out = {};
    try { out = JSON.parse((raw.match(/\{[\s\S]*\}/) || ["{}"])[0]); } catch { /* lege velden */ }
    const s = (v) => String(v || "").trim().slice(0, 120);
    return { title: s(out.title), company: s(out.company), location: s(out.location), lang: out.lang === "en" ? "en" : "nl" };
  }


  // ---------- vragen uit sollicitatieformulieren ----------
  // Korte, ATS-veilige antwoorden op formuliervragen ("Waarom solliciteer je?", "Hoe werk je?"), op basis van
  // cv, kernverhaal, vaste antwoorden en de vacature. Feiten die nergens staan (salaris, startdatum) worden NIET verzonnen.
  const FILL_RE = /^\[(zelf invullen|fill in yourself)[^\]]*\]$/i;

  // Inkorten tot de limiet, bij voorkeur op een zinseinde.
  function fitLimit(t, limit) {
    t = String(t || "").trim();
    if (!limit || t.length <= limit) return t;
    const cut = t.slice(0, limit);
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.endsWith(".") ? cut.length - 1 : -1);
    if (end > limit * 0.35) return cut.slice(0, end + 1).trim();
    return cut.slice(0, cut.lastIndexOf(" ")).replace(/[,\s]+$/, "") + ".";
  }

  function answerIssues(a, lang, job, limit) {
    const out = [];
    if (FILL_RE.test(a)) return out;
    if (limit && a.length > limit) out.push(`te lang (${a.length}/${limit} tekens)`);
    if (/[—–;!•*#]|^\s*[-•]/m.test(a)) out.push("verboden teken");
    const low = a.toLowerCase();
    const hits = BANNED_PHRASES.filter((p) => low.includes(p));
    if (hits.length) out.push("cliché: " + hits.join(", "));
    if (lang === "en") { const nl = dutchWords(a, job); if (nl.length) out.push("Nederlandse woorden: " + nl.slice(0, 4).join(", ")); }
    return out;
  }

  function buildAnswerRequest({ job, cv, profile, coreStory, coreStoryEn, storyMeta, questions, lang, maxChars, facts, variant }) {
    const en = lang === "en" || (lang !== "nl" && job.lang === "en");
    const langRule = lang === "nl" ? "Write every answer in Dutch (B2 level)."
      : lang === "en" ? "Write every answer in English (B2 level). Translate Dutch source material, never copy Dutch words."
      : "Answer each question in the language the question is written in (Dutch or English, B2 level). In English answers never copy Dutch words: translate them.";
    const system = [
      "You fill in the open questions of a job application form for the candidate below. Write as the candidate, in the first person.",
      langRule,
      "",
      "RULES (strict):",
      "- First split the pasted text into the separate questions. Ignore field labels that are not questions you can answer with text (name, e-mail, phone, upload cv, checkboxes) unless they ask for text.",
      "- If the text mentions a character or word limit for a question (for example \"max. 500 tekens\", \"(250 characters)\", \"max 100 woorden\"), put that limit in characters in \"limit\" and stay below it.",
      `- Without a stated limit: ${maxChars ? `at most ${maxChars} characters per answer.` : "2 to 5 short sentences, at most 600 characters."}`,
      "- The first sentence answers the question directly. Then give one or two concrete examples from the CV or core story, with the exact tool or skill names from the vacancy that are really in the CV. End with what this means for the role, without a sales pitch.",
      "- Plain text only: no bullet points, numbering, markdown, emoji, headings, quotation marks around the answer, greeting or sign-off. One paragraph.",
      "- NEVER use dashes (— or –), semicolons, exclamation marks or a colon in the middle of a sentence.",
      `- Avoid these clichés: ${BANNED_PHRASES.join(", ")}.`,
      "- Never invent experience, numbers, dates or names. Past jobs, internships and studies in the past tense.",
      "- Factual questions (salary, start date, notice period, availability, hours, work permit, driving licence, willingness to travel): answer only from FACTS below. If the fact is not there, the answer is exactly \"[Zelf invullen: <wat er gevraagd wordt>]\" (or \"[Fill in yourself: ...]\" for an English question).",
      "- Yes/no questions: start with Ja/Yes or Nee/No when the CV or FACTS support it, then one sentence of evidence.",
      variant ? "- Write a clearly different version than before: other examples, other wording." : "",
      "",
      "Return ONLY JSON: {\"answers\": [{\"question\": \"the question as written\", \"limit\": number or null, \"answer\": \"the answer\"}]} in the order of the form.",
    ].filter((l) => l !== "").join("\n");
    const user = [
      `VACANCY: ${job.title} at ${job.company} (${job.location || ""})`,
      `<vacancy>\n${String(job.full_text || "").slice(0, 4500)}\n</vacancy>`,
      `<core_story>\n${storyFor(en, coreStory, coreStoryEn, storyMeta)}\n</core_story>`,
      `<cv>\n${String(cv || "").slice(0, 7000)}\n</cv>`,
      `<facts>\n${String(facts || "").trim() || "(none)"}\n</facts>`,
      `Candidate name: ${profile.name || ""}`,
      "",
      `<form_questions>\n${String(questions).slice(0, 4000)}\n</form_questions>`,
    ].join("\n");
    return { system, user };
  }

  function parseAnswers(raw) {
    let data = null;
    try { data = JSON.parse(raw); } catch { try { data = JSON.parse((String(raw).match(/\{[\s\S]*\}/) || ["{}"])[0]); } catch { data = {}; } }
    const list = Array.isArray(data) ? data : data.answers || [];
    return list.map((x) => ({
      question: String(x.question || "").trim().slice(0, 400),
      limit: Number.isFinite(+x.limit) && +x.limit > 20 ? Math.round(+x.limit) : null,
      answer: String(x.answer || "").trim(),
    })).filter((x) => x.question && x.answer);
  }


  // Screenshots van een formulier: haal de vragen en eventuele tekenlimieten eruit, als tekst (één vraag per regel).
  async function questionsFromImages({ key, model, images, signal }) {
    const prompt = [
      "These are screenshots of an online job application form. Extract every open question or text field the applicant must answer in their own words,",
      "in the order shown, exactly as written (keep the original language). Skip fields for name, e-mail, phone, address, file uploads, checkboxes and buttons.",
      "Include a character or word limit if the screenshot shows one (for example \"max. 500 tekens\", \"0/250\", \"250 characters\"); convert words to characters (x6).",
      "If several screenshots overlap, list each question only once.",
      'Return ONLY JSON: {"questions": [{"question": "...", "limit": number or null}]}',
    ].join("\n");
    const raw = await callGemini({ key, model: normalizeModel(model), prompt, images, signal, json: true, deadline: Date.now() + 60000 });
    let data = {};
    try { data = JSON.parse(raw); } catch { try { data = JSON.parse((String(raw).match(/\{[\s\S]*\}/) || ["{}"])[0]); } catch { data = {}; } }
    const seen = new Set();
    const qs = (data.questions || []).map((q) => ({ question: String(q.question || "").replace(/\s+/g, " ").trim(), limit: +q.limit > 20 ? Math.round(+q.limit) : null }))
      .filter((q) => q.question && !seen.has(q.question.toLowerCase()) && seen.add(q.question.toLowerCase()));
    if (!qs.length) throw new Error("Geen vragen gevonden op de screenshots. Zorg dat de vragen goed leesbaar in beeld staan.");
    return qs.map((q) => q.question + (q.limit ? ` (max. ${q.limit} tekens)` : "")).join("\n");
  }

  // opts: { job, cv, profile, coreStory, coreStoryEn, storyMeta, questions, lang: "auto"|"nl"|"en", maxChars, facts, key, model, signal, onProgress }
  async function answerQuestions(opts) {
    const progress = opts.onProgress || (() => {});
    const { system, user } = buildAnswerRequest(opts);
    const model = normalizeModel(opts.model);
    const base = { key: opts.key, system, signal: opts.signal, deadline: Date.now() + 70000, json: true,
      onFallback: (m) => progress("fallback", { model: m }), onWait: (sec) => progress("wait", { seconds: sec }) };
    progress("write", { model });
    let items = parseAnswers(await callGemini({ ...base, model, prompt: user }));
    if (!items.length) throw new Error("Geen vragen herkend. Zet elke vraag op een eigen regel en probeer opnieuw.");
    const langOf = (q) => (opts.lang === "nl" || opts.lang === "en" ? opts.lang : detectLang(q) === "en" ? "en" : "nl");
    const clean = (it) => {
      const limit = it.limit || opts.maxChars || null;
      let a = FILL_RE.test(it.answer) ? it.answer : sanitize(it.answer).replace(/\n+/g, " ").replace(/^["'“]|["'”]$/g, "");
      return { ...it, limit, lang: langOf(it.question), answer: a };
    };
    items = items.map(clean);
    progress("check", { count: items.length });
    // Eén verbeterronde voor antwoorden die niet door de controle komen (te lang, cliché, NL-woorden in EN).
    const bad = items.map((it, i) => ({ i, issues: answerIssues(it.answer, it.lang, opts.job, it.limit) })).filter((x) => x.issues.length);
    if (bad.length) {
      progress("fix", { count: bad.length });
      const retryQ = bad.map((b) => `${items[b.i].question}${items[b.i].limit ? ` (max. ${items[b.i].limit} tekens)` : ""}\n[Vorige versie afgekeurd: ${b.issues.join(", ")}]`).join("\n\n");
      try {
        const again = parseAnswers(await callGemini({ ...base, model, prompt: buildAnswerRequest({ ...opts, questions: retryQ }).user })).map(clean);
        bad.forEach((b, k) => {
          const alt = again[k];
          if (alt && answerIssues(alt.answer, items[b.i].lang, opts.job, items[b.i].limit).length < b.issues.length) items[b.i].answer = alt.answer;
        });
      } catch (e) { if (opts.signal && opts.signal.aborted) throw e; }
    }
    // Harde limiet als laatste vangnet.
    items = items.map((it) => ({ ...it, answer: FILL_RE.test(it.answer) ? it.answer : fitLimit(it.answer, it.limit) }));
    progress("done", { count: items.length });
    return items;
  }

  // Keyword-dekking: welke vacature-kernwoorden staan in brief / cv.
  function coverage({ jobKeywords, cv, letter }, skillMatcher) {
    const cvSet = new Set(skillMatcher(cv));
    const letterSet = new Set(skillMatcher(letter));
    return jobKeywords.map((k) => ({
      keyword: k,
      inLetter: letterSet.has(k),
      inCv: cvSet.has(k),
    }));
  }

  const api = { CORE_STORY, CORE_STORY_EN, BANNED_PHRASES, MAX_WORDS, DEFAULT_MODEL, normalizeModel, buildPrompt, buildRequest, storyFor, storySource, upgradeStory, dutchWords, detectLang, extractJob, sanitize, problems, wordCount, generate, coverage, answerQuestions, questionsFromImages, parseAnswers, fitLimit, answerIssues, buildAnswerRequest };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.JTSLetter = api;
})(typeof window !== "undefined" ? window : globalThis);
