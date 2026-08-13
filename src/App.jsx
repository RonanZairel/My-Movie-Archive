import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Film, Search, Heart, ChevronDown, ChevronRight, Plus, X,
  Clock, Tag, HelpCircle, Sparkles,
  BookOpen, Eye, EyeOff, Flame,
  Users, Compass, ListTree, MessageSquareText, Gauge, RotateCcw,
  Home as HomeIcon, LibraryBig, Pencil, Trash2, ArrowUp, ArrowDown, AlertTriangle
} from "lucide-react";

// Local browser storage replacement for Claude Artifact's window.storage
if (!window.storage) {
  window.storage = {
    get: async (key) => {
      const value = localStorage.getItem(key);
      return value ? { key, value } : null;
    },

    set: async (key, value) => {
      localStorage.setItem(key, value);
      return { key, value };
    },

    delete: async (key) => {
      localStorage.removeItem(key);
      return { key };
    },
  };
}

/* ============================================================
   ID HELPERS
   ============================================================ */

let uidCounter = 0;
function uid(prefix = "id") {
  uidCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${uidCounter.toString(36)}`;
}

function slugify(str) {
  const s = String(str || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  return s || "movie";
}

/* ============================================================
   MOVIE DATA MODEL — helpers that create/repair movie objects
   so the app never breaks on missing or malformed fields.
   ============================================================ */

function emptyMovie(overrides = {}) {
  return {
    id: uid("movie"),
    title: "",
    originalTitle: "",
    year: "",
    director: "",
    country: "",
    runtime: "",
    genres: [],
    poster: "",
    backdrop: "",
    cast: [],
    watchDate: "",
    watchPlatform: "",
    favorite: false,
    recommend: null,
    rewatch: null,
    rating: { overall: null, story: null, atmosphere: null, characters: null, horror: null, acting: null, symbolism: null, ending: null, rewatchability: null },
    synopsis: "",
    personalImpression: "",
    characters: [],
    themes: [],
    symbols: [],
    timeline: [],
    questions: [],
    interpretations: [],
    notes: [],
    tags: [],
    ...overrides,
  };
}

function sanitizeCharacter(c) {
  return {
    id: c?.id || uid("char"),
    name: c?.name || "Unnamed Character",
    role: c?.role || "",
    summary: c?.summary || "",
    notes: Array.isArray(c?.notes)
      ? c.notes.map((n) => ({ id: n?.id || uid("note"), topic: n?.topic || "", text: n?.text || "" }))
      : [],
  };
}
function sanitizeTheme(t) {
  return { id: t?.id || uid("theme"), name: t?.name || "Untitled Theme", description: t?.description ?? t?.blurb ?? "" };
}
function sanitizeSymbol(s) {
  return {
    id: s?.id || uid("symbol"),
    name: s?.name || "Untitled Symbol",
    whatHappens: s?.whatHappens || "",
    meaning: s?.meaning || "",
    interpretation: s?.interpretation || "",
    confidence: s?.confidence || s?.badge || "THEORY",
  };
}
function sanitizeTimelineEvent(ev, i) {
  if (typeof ev === "string") return { id: uid("tl"), title: ev, description: "" };
  return { id: ev?.id || uid("tl"), title: ev?.title || `Event ${i + 1}`, description: ev?.description || "" };
}
function sanitizeQuestion(q) {
  const legacyAnswers = Array.isArray(q?.blocks) ? q.blocks.map((b) => ({ id: uid("ans"), confidence: b.badge, text: b.text })) : [];
  return {
    id: q?.id || uid("q"),
    question: q?.question || "Untitled question",
    status: q?.status || "Still unanswered",
    answers: Array.isArray(q?.answers) ? q.answers : legacyAnswers,
  };
}
function sanitizeInterpretation(i2) {
  return {
    id: i2?.id || uid("interp"),
    title: i2?.title || "Untitled Interpretation",
    interpretation: i2?.interpretation || i2?.text || "",
    confidence: i2?.confidence || "THEORY",
  };
}
function sanitizeNote(n) {
  return {
    id: n?.id || uid("note"),
    title: n?.title || "",
    text: n?.text || n?.content || "",
    character: n?.character || "",
    tags: Array.isArray(n?.tags) ? n.tags : [],
    spoiler: n?.spoiler !== false,
    date: n?.date || n?.dateCreated || new Date().toISOString().slice(0, 10),
  };
}

// Defensive repair: guarantees every field exists in the shape the UI expects,
// even if what's in storage is partial, malformed, or from an older version.
function sanitizeMovie(raw) {
  if (!raw || typeof raw !== "object") return emptyMovie({ title: "Untitled Movie" });
  try {
    const base = emptyMovie();
    return {
      ...base,
      ...raw,
      id: raw.id || base.id,
      title: raw.title || "Untitled Movie",
      genres: Array.isArray(raw.genres) ? raw.genres : base.genres,
      cast: Array.isArray(raw.cast) ? raw.cast : base.cast,
      tags: Array.isArray(raw.tags) ? raw.tags : base.tags,
      rating: { ...base.rating, ...(raw.rating || {}) },
      characters: Array.isArray(raw.characters) ? raw.characters.map(sanitizeCharacter) : [],
      themes: Array.isArray(raw.themes) ? raw.themes.map(sanitizeTheme) : [],
      symbols: Array.isArray(raw.symbols) ? raw.symbols.map(sanitizeSymbol) : [],
      timeline: Array.isArray(raw.timeline) ? raw.timeline.map(sanitizeTimelineEvent) : [],
      questions: Array.isArray(raw.questions) ? raw.questions.map(sanitizeQuestion) : [],
      interpretations: Array.isArray(raw.interpretations) ? raw.interpretations.map(sanitizeInterpretation) : [],
      notes: Array.isArray(raw.notes) ? raw.notes.map(sanitizeNote) : [],
    };
  } catch {
    return emptyMovie({ id: raw.id || uid("movie"), title: raw.title || "Untitled Movie" });
  }
}

/* ============================================================
   STORAGE — localStorage is the single source of truth for the
   movie collection. All CRUD flows through these functions.
   ============================================================ */

const MOVIES_KEY = "movie_archive_movies";

async function loadMoviesFromStorage() {
  try {
    const res = await window.storage.get(MOVIES_KEY, false);
    if (res && res.value) {
      const parsed = JSON.parse(res.value);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // malformed data — fall through and let the caller reseed
  }
  return null;
}

async function saveMoviesToStorage(movies) {
  try {
    await window.storage.set(MOVIES_KEY, JSON.stringify(movies), false);
    return true;
  } catch {
    return false;
  }
}

/* ============================================================
   SEED DATA — "The Day of the Lord" is the initial example
   entry only. It is stored, edited, and deleted exactly like
   any other movie; nothing downstream treats it specially.
   ============================================================ */

const SEED_LEGACY = {
  id: "day-of-the-lord",
  title: "The Day of the Lord",
  originalTitle: "Menéndez: El día del Señor",
  year: 2020,
  genres: ["Horror", "Supernatural", "Exorcism"],
  director: "Santiago Alvarado Ilarri",
  runtime: null,
  country: null,
  synopsis:
    "A former Catholic priest, Menéndez, lives in self-imposed isolation after a failed exorcism years earlier. When Sebastián asks him to help his daughter Raquel, who is showing signs of possession, Menéndez is pulled back into the world he abandoned — and forced to confront the guilt he never resolved.",
  personalImpression:
    "The movie initially presents Menéndez as a broken and isolated man consumed by alcohol, guilt, religious trauma, sexual repression, and self-neglect. After Sebastián asks him to help Raquel, Menéndez begins what can be read as his own process of redemption — cleaning his body, his home, and discarding his alcohol before confronting the entity connected to his previous failure.\n\nOne of the strongest ideas here is that emotional vulnerability can become a weapon: the entity exploits Sebastián's love for his daughter and Menéndez's guilt over Marisa's son, attacking emotional wounds rather than simply overpowering people physically.\n\nThe cleaning sequence reads as a symbolic 'casting out' before the actual exorcism — Menéndez begins expelling what has consumed his own life before attempting to expel the demon from Raquel.",
  cast: [],
  characters: [
    {
      name: "Menéndez",
      role: "Former Catholic priest, protagonist",
      notes: [
        { topic: "Alcoholism", text: "Drinks heavily and is shown searching desperately for more; alcohol is the clearest external marker of his self-destruction." },
        { topic: "Isolation", text: "Lives alone, cut off from his former vocation and community." },
        { topic: "Guilt", text: "Carries the death of Marisa's son as an unresolved failure." },
        { topic: "Loss of faith", text: "Appears psychologically and spiritually broken at the film's opening." },
        { topic: "Sexuality and repression", text: "Searches for sexual material online, then closes it — suggesting conflict between desire, guilt, and religious self-control." },
        { topic: "Relationship with Marisa", text: "Emotionally attached to her in a way entangled with affection, guilt, and loneliness rather than a conventional romance." },
        { topic: "Relationship with Raquel", text: "Positioned as her would-be savior; the film raises but does not confirm concern about how he reads her." },
        { topic: "Desire for redemption", text: "Sebastián's request gives him a second chance to do what he could not do for Marisa's son." },
        { topic: "Previous exorcism", text: "Performed an exorcism on Marisa's son that expelled the demon but could not save the boy's life." },
      ],
    },
    {
      name: "Raquel",
      role: "Sebastián's daughter — subject of the exorcism",
      notes: [
        { topic: "Dinner behavior", text: "Tells Menéndez a disturbing personal story; her manner during the conversation is unusual and hard to read." },
        { topic: "Provocative behavior", text: "Later behaves provocatively toward Menéndez — it is unclear how much originates from her versus the entity." },
        { topic: "Vulnerabilities", text: "Possible sources include loneliness, family conflict, sexuality, emotional instability, and her relationship with her father." },
      ],
    },
    {
      name: "Sebastián",
      role: "Raquel's father",
      notes: [
        { topic: "Motivation", text: "Desperate to save his daughter; trusts Menéndez enough to allow the exorcism to proceed." },
        { topic: "Vulnerability", text: "His love for Raquel is his emotional weak point." },
        { topic: "Role in the exorcism", text: "His presence becomes the demon's weapon: seeing Raquel suffer triggers his paternal instinct, he attacks Menéndez, and the ritual breaks down." },
      ],
    },
    {
      name: "Marisa",
      role: "Mother of the boy from Menéndez's earlier exorcism",
      notes: [
        { topic: "Connection to Menéndez", text: "Their bond is intertwined with affection, guilt, loneliness, her son's death, and Menéndez's need for redemption." },
        { topic: "Nightmare appearance", text: "Appears in Menéndez's dream carrying a large pair of scissors." },
      ],
    },
    {
      name: "Marisa's son",
      role: "Subject of Menéndez's earlier, failed exorcism",
      notes: [
        { topic: "What happened", text: "Was possessed; the demon was expelled during Menéndez's exorcism, but the boy died anyway." },
        { topic: "Significance", text: "Menéndez treats this as his defining failure; the same demon is later recognized during Raquel's exorcism." },
      ],
    },
    {
      name: "The entity",
      role: "The demon connected to both possessions",
      notes: [
        { topic: "Method", text: "Rather than simply overpowering victims physically, it exploits emotional weaknesses that already exist in the people around it." },
        { topic: "Recognition", text: "Menéndez recognizes it during Raquel's exorcism as the same presence from Marisa's son's case." },
      ],
    },
    {
      name: "The nun-like figure",
      role: "Unidentified figure at the film's close",
      notes: [
        { topic: "Appearance", text: "Floats into view after Menéndez's final phone conversation, approaches him, and screams." },
        { topic: "Identity", text: "Never explicitly identified by the film — left deliberately unresolved." },
      ],
    },
  ],
  themes: [
    { name: "Guilt", blurb: "The unresolved weight of Marisa's son's death drives most of Menéndez's arc." },
    { name: "Redemption", blurb: "Raquel's case is Menéndez's chance to succeed where he failed before." },
    { name: "Faith", blurb: "Menéndez's relationship to God is in question throughout — present in the phone calls, absent in his lifestyle." },
    { name: "Religious trauma", blurb: "His vocation is the source of both his purpose and his collapse." },
    { name: "Addiction", blurb: "Alcohol tracks his self-destruction and, later, his recovery." },
    { name: "Sexual repression", blurb: "Desire surfaces and is suppressed rather than resolved." },
    { name: "Emotional vulnerability", blurb: "The film's central mechanism: the entity attacks existing emotional wounds rather than overpowering people outright." },
    { name: "Possession", blurb: "Both a literal plot engine and a metaphor for being consumed by guilt or grief." },
    { name: "Fatherhood", blurb: "Sebastián's paternal love is both his motivation and his liability." },
    { name: "Sacrifice", blurb: "Multiple characters risk themselves for someone they love or feel responsible for." },
    { name: "Self-forgiveness", blurb: "The arc's endpoint — less about defeating the demon than about Menéndez forgiving himself." },
  ],
  symbols: [
    { name: "Alcohol", whatHappens: "Menéndez drinks heavily and is shown searching desperately for more.", meaning: "An external marker of his self-destruction.", interpretation: "Later discarded as the first act of his personal 'exorcism' before Raquel's.", badge: "STRONG" },
    { name: "The dirty house", whatHappens: "Menéndez's home is shown cluttered, with dishes left everywhere.", meaning: "Reflects a neglected internal life.", interpretation: "A physical mirror of a man who has stopped taking care of himself in any sense.", badge: "STRONG" },
    { name: "Cleaning the house", whatHappens: "The morning after agreeing to help, Menéndez sweeps, washes dishes, and tidies the home.", meaning: "Purification and renewal.", interpretation: "Framed as Menéndez casting the disorder out of his own life before attempting to cast a demon out of Raquel.", badge: "STRONG" },
    { name: "Throwing away alcohol", whatHappens: "Menéndez discards his bottles as part of the same cleaning sequence.", meaning: "Rejecting the coping mechanism behind his decline.", interpretation: "Marks his re-commitment to the role he abandoned after Marisa's son's death.", badge: "STRONG" },
    { name: "The crucifix", whatHappens: "A crucifix is present as an ordinary marker of Menéndez's faith.", meaning: "Standard symbol of his lapsed vocation.", interpretation: "Its later inversion gives it new, ominous weight.", badge: "CONFIRMED" },
    { name: "The inverted crucifix", whatHappens: "After dinner, as supernatural signs escalate, the crucifix is shown inverted.", meaning: "A classic sign of demonic presence.", interpretation: "Confirms Menéndez's suspicion of possession and pushes the film toward the exorcism.", badge: "IMPORTANT" },
    { name: "The telephone", whatHappens: "Menéndez is repeatedly shown speaking on the telephone.", meaning: "An ambiguous point of contact.", interpretation: "Who — or what — is on the other end is left open until late in the film.", badge: "THEORY" },
    { name: "The disconnected telephone", whatHappens: "The phone is revealed to be physically unplugged even as Menéndez keeps speaking into it.", meaning: "The disconnection itself is shown on screen.", interpretation: "Director Santiago Alvarado Ilarri has said he intends Menéndez to be speaking to God; the film itself leaves room for a psychological or supernatural reading.", badge: "CONFIRMED" },
    { name: "The nun-like figure", whatHappens: "A floating figure appears after Menéndez's final call, approaches him, and screams.", meaning: "Never explicitly identified.", interpretation: "Divine messenger, demonic deception, or a projection of Menéndez's guilt or faith — the film does not choose.", badge: "UNRESOLVED" },
    { name: "The scissors", whatHappens: "In a nightmare, Marisa appears carrying a gigantic pair of scissors.", meaning: "Possible severing, castration, or repression imagery.", interpretation: "Not resolved by the film — flagged as interpretation, not fact.", badge: "THEORY" },
    { name: "The exorcism", whatHappens: "Menéndez performs the ritual on Raquel, echoing his earlier failed attempt with Marisa's son.", meaning: "A direct confrontation with his past failure.", interpretation: "Narratively completes the arc begun with the cleaning sequence.", badge: "STRONG" },
  ],
  timeline: [
    "Menéndez's isolated life", "Alcohol and self-neglect", "Sebastián visits",
    "Menéndez accepts Raquel's case", "Nightmare involving Marisa and scissors",
    "Menéndez cleans himself and his house", "Alcohol is discarded", "Raquel arrives",
    "Dinner conversation", "Supernatural signs", "Inverted crucifix", "Exorcism begins",
    "Sebastián intervenes", "Demon reveals itself", "Menéndez recognizes the entity",
    "Menéndez confronts his past", "Raquel survives", "Menéndez's mysterious phone call",
    "Phone revealed to be disconnected", "Floating nun-like figure appears", "Scream", "Ending",
  ],
  questions: [
    {
      id: "q1",
      question: "Who was Menéndez talking to on the telephone?",
      status: "Partially answered",
      blocks: [
        { badge: "CONFIRMED", text: "The phone is shown to be unplugged, yet Menéndez continues speaking as though someone is on the other end." },
        { badge: "DIRECTOR", text: "Director Santiago Alvarado Ilarri has stated that, in his own reading, Menéndez is speaking to God." },
        { badge: "THEORY", text: "The calls could also be read as a manifestation of Menéndez's faith, his psychological state, or genuine supernatural communication — the film keeps this deliberately open." },
      ],
    },
    {
      id: "q2",
      question: "Who was the floating nun-like figure at the end?",
      status: "Still unanswered",
      blocks: [
        { badge: "CONFIRMED", text: "A floating, nun-like figure appears after Menéndez's final phone conversation, approaches him, and screams. The film never explicitly identifies her." },
        { badge: "THEORY", text: "Possible readings: a supernatural or divine messenger, a manifestation tied to Menéndez's religious world, a representation of his guilt or faith, or a demonic entity disguised in religious imagery." },
        { badge: "UNANSWERED", text: "None of these is presented as confirmed — her identity remains genuinely ambiguous." },
      ],
    },
    {
      id: "q3",
      question: "What happened to Marisa's son?",
      status: "Answered",
      blocks: [
        { badge: "CONFIRMED", text: "Marisa's son was possessed. Menéndez performed an exorcism; the demon was expelled, but the boy died. Menéndez considers this a failure because he could not save the boy, and the event destroyed his faith and contributed to his psychological collapse. The same demon is later recognized by Menéndez during Raquel's exorcism." },
        { badge: "STRONG", text: "Symbolically, the boy's death anchors Menéndez's guilt for the rest of the film — distinct from the plain facts of what the film establishes." },
      ],
    },
    {
      id: "q4",
      question: "Did Menéndez fall in love with Marisa?",
      status: "Ambiguous",
      blocks: [
        { badge: "STRONG", text: "Menéndez clearly has an emotional attachment to Marisa, reasonably read as romantic or emotionally intimate." },
        { badge: "THEORY", text: "His feelings are intertwined with affection, guilt, loneliness, the death of her son, and his desire for redemption — the film does not establish them as officially lovers." },
      ],
    },
    {
      id: "q5",
      question: "Was Menéndez a sexual predator who might take advantage of Raquel?",
      status: "Ambiguous",
      blocks: [
        { badge: "STRONG", text: "Menéndez is portrayed as a conflicted man with sexual desires he attempts to suppress — early on he searches for sexual material and then closes it, suggesting internal conflict between desire and guilt." },
        { badge: "CONFIRMED", text: "Raquel later behaves provocatively toward him. The film does not establish that Menéndez sexually abuses or intends to abuse her." },
        { badge: "UNANSWERED", text: "Sexual attraction or temptation is not the same as sexual exploitation or abuse — and it's difficult to tell which of Raquel's actions originate from her and which are influenced by the entity." },
      ],
    },
  ],
  // Deep-dive material from the original write-up. This isn't part of the
  // generic schema, so it's folded into ordinary "interpretations" below
  // rather than kept as bespoke, movie-specific sections.
  redemptionArc: [
    { stage: 1, title: "Self-Destruction", text: "Menéndez drinks heavily, appears dependent on alcohol, and lives in a dirty, neglected house. He is isolated, unkempt, faithless, and psychologically broken." },
    { stage: 2, title: "Sexual Repression", text: "He searches for sexual material online and closes it — read here as ongoing conflict between desire, guilt, religion, and self-control, not as settled fact." },
    { stage: 3, title: "Sebastián Arrives", text: "Sebastián's request gives Menéndez a new purpose: a chance to do what he previously failed to do." },
    { stage: 4, title: "The Nightmare", text: "Menéndez dreams of Marisa carrying a gigantic pair of scissors. Possible readings include severing himself from the past, cutting away guilt, or repression/castration imagery — none confirmed." },
    { stage: 5, title: "Casting Out Before the Exorcism", text: "The next morning Menéndez cleans himself, trims his hair, washes his dishes, sweeps his floor, and throws away his alcohol. Before he attempts to cast a demon out of Raquel, he begins casting out what has consumed his own life." },
    { stage: 6, title: "The Exorcism", text: "Menéndez confronts both the demon and the trauma of his earlier failure." },
    { stage: 7, title: "Redemption", text: "Raquel survives. Menéndez finally accomplishes what he could not with Marisa's son — the beginning of self-forgiveness." },
  ],
  specialCards: [
    { title: "Raquel's Story", badge: "AMBIGUOUS", text: "During dinner, Raquel tells Menéndez a disturbing personal story. Her behavior through the conversation is unusual, and Menéndez is visibly observing and evaluating her. At this point the film has not yet resolved whether what we're seeing is psychological disturbance or supernatural possession — later events establish that the entity can manipulate Raquel's behavior, but that doesn't retroactively settle what's happening here." },
    { title: "The Inverted Crucifix — Timeline Note", badge: "IMPORTANT", text: "The inverted crucifix does not appear during the dinner conversation. The correct sequence: Raquel arrives → Menéndez observes her → they have dinner → strange behavior and supernatural signs develop → the crucifix is shown inverted → Menéndez's suspicion of possession strengthens → the situation escalates into the exorcism." },
    { title: "Why Did Menéndez Need Sebastián?", badge: null, text: "It's unusual for a family member to take part in something like an exorcism — the way a close relative would normally be too emotionally compromised to assist in a tightly controlled procedure. But this isn't a hospital, and Menéndez doesn't operate to conventional professional standards. Sebastián is there because he is Raquel's father, he wants to save her, and he trusts Menéndez enough to accept extreme measures.\n\nHis presence turns out to be essential to the demon's strategy: Menéndez hurts Raquel → Sebastián sees his daughter suffering → his paternal instincts take over → he attacks Menéndez → the exorcism breaks down → the demon gains ground.", quote: "Love can become a vulnerability." },
  ],
  vulnerabilities: [
    { who: "Sebastián", weakness: "Love for his daughter", text: "The entity exploits his paternal instinct directly during the exorcism." },
    { who: "Menéndez", weakness: "Guilt over Marisa's son", text: "The entity uses his unresolved trauma against him." },
    { who: "Raquel", weakness: "Loneliness, family conflict, sexuality, emotional instability, relationship with her father", text: "Multiple possible sources — the film doesn't isolate a single cause." },
  ],
  vulnerabilityQuote: "The demon does not simply overpower people physically. It exploits the emotional weaknesses that already exist within them.",
  symbolismTimeline: [
    "Alcohol", "Self-destruction", "Dirty house", "Neglected internal life",
    "Scissors", "Severing / guilt / repression", "Cleaning", "Purification / renewal",
    "Inverted crucifix", "Recognition of supernatural evil", "Exorcism", "Confrontation with guilt",
    "Disconnected telephone", "Faith / God / psychological ambiguity", "Nun-like figure", "Unresolved supernatural mystery",
  ],
  endingAnalysis: {
    sequence: "Menéndez survives the exorcism. He speaks on the telephone. The phone is revealed to be disconnected. A supernatural, nun-like figure appears, approaches him, and screams. Cut to black.",
    blocks: [
      { badge: "CONFIRMED", text: "The telephone is physically disconnected." },
      { badge: "DIRECTOR", text: "Director Santiago Alvarado Ilarri has stated that, in his interpretation, Menéndez is speaking to God." },
      { badge: "UNRESOLVED", text: "The identity and nature of the nun-like figure are never explicitly explained." },
      { badge: "THEORY", text: "Possible readings include a divine messenger, a supernatural entity, a religious manifestation, a psychological manifestation, or a demonic deception. None is confirmed by the film." },
    ],
  },
};

function legacyInterpretations(m) {
  const list = [];
  if (Array.isArray(m.redemptionArc) && m.redemptionArc.length) {
    const text = m.redemptionArc.map((st) => `Stage ${st.stage} — ${st.title}: ${st.text}`).join("\n\n");
    list.push({ id: uid("interp"), title: "Menéndez's Path Toward Redemption", interpretation: text, confidence: "STRONG" });
  }
  if (Array.isArray(m.specialCards)) {
    m.specialCards.forEach((c) => {
      list.push({ id: uid("interp"), title: c.title, interpretation: c.text + (c.quote ? `\n\n"${c.quote}"` : ""), confidence: c.badge || "THEORY" });
    });
  }
  if (Array.isArray(m.vulnerabilities) && m.vulnerabilities.length) {
    const text = m.vulnerabilities.map((v) => `${v.who} — ${v.weakness}: ${v.text}`).join("\n") + (m.vulnerabilityQuote ? `\n\n"${m.vulnerabilityQuote}"` : "");
    list.push({ id: uid("interp"), title: "Emotional Vulnerability — The Demon's Real Weapon", interpretation: text, confidence: "STRONG" });
  }
  if (m.endingAnalysis) {
    const text = [m.endingAnalysis.sequence, ...(m.endingAnalysis.blocks || []).map((b) => b.text)].filter(Boolean).join("\n\n");
    list.push({ id: uid("interp"), title: "The Ending", interpretation: text, confidence: "DIRECTOR" });
  }
  if (Array.isArray(m.symbolismTimeline) && m.symbolismTimeline.length) {
    list.push({ id: uid("interp"), title: "Symbolism Timeline (Sequence)", interpretation: m.symbolismTimeline.join(" → "), confidence: "THEORY" });
  }
  return list;
}

function buildSeedMovies() {
  const sanitized = sanitizeMovie(SEED_LEGACY);
  return [{ ...sanitized, interpretations: [...legacyInterpretations(SEED_LEGACY), ...sanitized.interpretations] }];
}

const SEED_MOVIES = buildSeedMovies();

/* ============================================================
   BADGE / STATUS VOCABULARY — shared across symbols, question
   answers, and interpretations so confidence reads consistently.
   ============================================================ */

function hashRotate(str) {
  let h = 0;
  for (let i = 0; i < String(str).length; i++) h = (h * 31 + String(str).charCodeAt(i)) | 0;
  return ((Math.abs(h) % 7) - 3) * 0.6; // small deterministic tilt, -1.8..1.8deg
}

const STAMP_CONFIG = {
  CONFIRMED: { label: "Confirmed", tone: "gold", style: "solid" },
  DIRECTOR: { label: "Director's Interpretation", tone: "gold", style: "outline" },
  STRONG: { label: "Strong Interpretation", tone: "burgundy", style: "outline" },
  THEORY: { label: "Possible Theory", tone: "burgundy", style: "dashed" },
  SPECULATION: { label: "Speculation", tone: "teal", style: "dashed" },
  UNANSWERED: { label: "Unanswered", tone: "teal", style: "dashed" },
  UNRESOLVED: { label: "Unresolved", tone: "teal", style: "dashed" },
  AMBIGUOUS: { label: "Interpretive / Ambiguous", tone: "teal", style: "outline" },
  IMPORTANT: { label: "Important Detail", tone: "gold", style: "outline" },
};

const STATUS_CONFIG = {
  "Answered": { tone: "gold" },
  "Partially answered": { tone: "burgundy" },
  "Ambiguous": { tone: "teal" },
  "Theory": { tone: "burgundy" },
  "Still unanswered": { tone: "teal" },
};

const QUESTION_STATUSES = ["Still unanswered", "Ambiguous", "Theory", "Partially answered", "Answered"];

/* ============================================================
   GLOBAL STYLE
   ============================================================ */

function GlobalStyle() {
  return (
    <style>{`
      @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500&family=Inter:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap');

      .dossier {
        --bg: #0c0a09;
        --bg-panel: #17130f;
        --bg-panel-2: #1e1810;
        --ink: #ece4d6;
        --ink-dim: #a89d8c;
        --ink-faint: #6b6155;
        --burgundy: #a23347;
        --burgundy-dim: #4a1520;
        --gold: #c9a24b;
        --gold-dim: #8a7233;
        --teal: #6c8386;
        --teal-dim: #3a4749;
        --line: rgba(236,228,214,0.09);
        font-family: 'Inter', sans-serif;
        background: var(--bg);
        color: var(--ink);
        min-height: 100vh;
        position: relative;
      }
      .dossier * { box-sizing: border-box; }
      .dossier ::selection { background: var(--burgundy-dim); color: var(--ink); }
      .dossier h1, .dossier h2, .dossier h3, .dossier .display {
        font-family: 'Cormorant Garamond', serif;
        letter-spacing: 0.01em;
        font-weight: 600;
        color: var(--ink);
        margin: 0;
      }
      .dossier .mono {
        font-family: 'IBM Plex Mono', monospace;
        letter-spacing: 0.06em;
      }
      .dossier .eyebrow {
        font-family: 'IBM Plex Mono', monospace;
        text-transform: uppercase;
        letter-spacing: 0.18em;
        font-size: 11px;
        color: var(--ink-faint);
      }
      .dossier a { color: inherit; }
      .dossier button { font-family: inherit; cursor: pointer; }
      .dossier ::-webkit-scrollbar { width: 10px; height: 10px; }
      .dossier ::-webkit-scrollbar-track { background: var(--bg); }
      .dossier ::-webkit-scrollbar-thumb { background: #2a231b; border-radius: 8px; }

      .grain-overlay {
        position: fixed; inset: 0; pointer-events: none; z-index: 500;
        opacity: 0.045; mix-blend-mode: overlay;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
      }

      .panel {
        background: linear-gradient(180deg, var(--bg-panel), var(--bg-panel-2));
        border: 1px solid var(--line);
        border-radius: 3px;
        position: relative;
      }
      .panel::before {
        content: ''; position: absolute; top: 0; left: 0; right: 0; height: 1px;
        background: linear-gradient(90deg, transparent, var(--line), transparent);
      }

      .stamp {
        display: inline-flex; align-items: center; gap: 6px;
        font-family: 'IBM Plex Mono', monospace;
        text-transform: uppercase;
        font-size: 10.5px;
        letter-spacing: 0.11em;
        padding: 4px 10px 4px 8px;
        border-radius: 2px;
        white-space: nowrap;
        line-height: 1.5;
      }
      .stamp-gold-solid { color: #17130f; background: var(--gold); border: 1px solid var(--gold); }
      .stamp-gold-outline { color: var(--gold); border: 1px solid var(--gold-dim); background: rgba(201,162,75,0.07); }
      .stamp-burgundy-outline { color: #e7a9b4; border: 1px solid var(--burgundy); background: rgba(162,51,71,0.09); }
      .stamp-burgundy-dashed { color: #e7a9b4; border: 1px dashed var(--burgundy); background: rgba(162,51,71,0.05); }
      .stamp-teal-outline { color: #b9cbcd; border: 1px solid var(--teal); background: rgba(108,131,134,0.09); }
      .stamp-teal-dashed { color: #b9cbcd; border: 1px dashed var(--teal); background: rgba(108,131,134,0.06); }

      .btn {
        font-family: 'IBM Plex Mono', monospace;
        font-size: 12px; letter-spacing: 0.06em; text-transform: uppercase;
        padding: 9px 16px; border-radius: 2px; border: 1px solid var(--line);
        background: transparent; color: var(--ink-dim);
        display: inline-flex; align-items: center; gap: 7px;
        transition: border-color .15s ease, color .15s ease, background .15s ease;
      }
      .btn:hover { border-color: var(--ink-faint); color: var(--ink); }
      .btn-gold { border-color: var(--gold-dim); color: var(--gold); }
      .btn-gold:hover { border-color: var(--gold); background: rgba(201,162,75,0.08); }
      .btn-burgundy { border-color: var(--burgundy); color: #e7a9b4; }
      .btn-burgundy:hover { background: rgba(162,51,71,0.12); }
      .btn-active { background: rgba(201,162,75,0.12); border-color: var(--gold); color: var(--gold); }
      .btn-sm { padding: 5px 9px; font-size: 10.5px; }

      .field {
        background: var(--bg); border: 1px solid var(--line); color: var(--ink);
        border-radius: 2px; padding: 8px 10px; font-family: 'Inter', sans-serif; font-size: 13px;
        width: 100%;
      }
      .field:focus { outline: none; border-color: var(--gold-dim); }
      textarea.field { resize: vertical; font-family: 'Inter', sans-serif; }

      .form-label {
        font-family: 'IBM Plex Mono', monospace;
        text-transform: uppercase;
        letter-spacing: 0.1em;
        font-size: 10px;
        color: var(--ink-faint);
        margin-bottom: 5px;
        display: block;
      }

      .tab-fold {
        clip-path: polygon(10px 0, 100% 0, 100% 100%, 0 100%, 0 10px);
      }

      @keyframes flicker {
        0%, 19%, 21%, 23%, 25%, 54%, 56%, 100% { opacity: 1; }
        20%, 22%, 24%, 55% { opacity: 0.86; }
      }
      .flicker { animation: flicker 6s infinite; }

      @media (prefers-reduced-motion: reduce) {
        .flicker { animation: none; }
      }
    `}</style>
  );
}

/* ============================================================
   GENERATED ATMOSPHERE — CSS-only art, used as a fallback when
   a movie doesn't have a real poster/backdrop URL.
   ============================================================ */

function Backdrop({ backdropUrl, height = 420 }) {
  return (
    <div style={{ position: "absolute", inset: 0, height, overflow: "hidden" }}>
      {backdropUrl ? (
        <img
          src={backdropUrl}
          alt=""
          onError={(e) => { e.currentTarget.style.display = "none"; }}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", opacity: 0.55 }}
        />
      ) : (
        <div style={{
          position: "absolute", inset: 0,
          background: `
            radial-gradient(ellipse 60% 50% at 25% 20%, rgba(162,51,71,0.16), transparent 60%),
            radial-gradient(ellipse 45% 40% at 80% 10%, rgba(201,162,75,0.09), transparent 60%),
            repeating-linear-gradient(100deg, rgba(255,255,255,0.012) 0px, rgba(255,255,255,0.012) 1px, transparent 1px, transparent 4px),
            linear-gradient(180deg, #100c0b 0%, #0c0a09 60%, #0c0a09 100%)
          `,
        }} />
      )}
      <div className="flicker" style={{
        position: "absolute", left: "18%", top: "28%", width: 220, height: 220, borderRadius: "50%",
        background: "radial-gradient(circle, rgba(201,162,75,0.16) 0%, transparent 70%)",
        filter: "blur(10px)",
      }} />
      <div style={{
        position: "absolute", inset: 0,
        background: "linear-gradient(180deg, transparent 0%, var(--bg) 100%)",
      }} />
      <div style={{
        position: "absolute", inset: 0,
        boxShadow: "inset 0 0 160px 40px rgba(0,0,0,0.7)",
      }} />
    </div>
  );
}

function PosterArt({ title, posterUrl }) {
  const [failed, setFailed] = useState(false);
  if (posterUrl && !failed) {
    return (
      <div style={{ width: "100%", aspectRatio: "2/3", position: "relative", overflow: "hidden", border: "1px solid var(--line)", borderRadius: 2, background: "var(--bg-panel)" }}>
        <img src={posterUrl} alt={title} onError={() => setFailed(true)} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      </div>
    );
  }
  return (
    <div style={{
      width: "100%", aspectRatio: "2/3", position: "relative", overflow: "hidden",
      background: "linear-gradient(160deg, #150f0d 0%, #0c0a09 55%, #14100c 100%)",
      border: "1px solid var(--line)", borderRadius: 2,
    }}>
      <div style={{
        position: "absolute", left: "50%", top: "22%", width: 160, height: 160, borderRadius: "50%",
        transform: "translate(-50%,-50%)",
        background: "radial-gradient(circle, rgba(201,162,75,0.18) 0%, transparent 72%)",
        filter: "blur(4px)",
      }} />
      <svg width="100%" height="100%" viewBox="0 0 240 360" style={{ position: "absolute", inset: 0 }}>
        <line x1="120" y1="40" x2="120" y2="150" stroke="var(--gold-dim)" strokeWidth="2" opacity="0.55" />
        <line x1="85" y1="70" x2="155" y2="70" stroke="var(--gold-dim)" strokeWidth="2" opacity="0.55" />
        <line x1="90" y1="180" x2="150" y2="120" stroke="var(--burgundy)" strokeWidth="2" opacity="0.35" />
        <line x1="150" y1="180" x2="90" y2="120" stroke="var(--burgundy)" strokeWidth="2" opacity="0.35" />
      </svg>
      <div style={{
        position: "absolute", left: 0, right: 0, bottom: 0, padding: "22px 14px 20px",
        background: "linear-gradient(0deg, rgba(0,0,0,0.75), transparent)",
      }}>
        <div className="eyebrow" style={{ marginBottom: 8, textAlign: "center" }}>A Personal Archive Entry</div>
        <div className="display" style={{
          fontSize: 22, textAlign: "center", lineHeight: 1.15, color: "var(--ink)",
          textShadow: "0 2px 14px rgba(0,0,0,0.6)",
        }}>
          {title}
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   SHARED UI
   ============================================================ */

function Stamp({ code, small }) {
  const cfg = STAMP_CONFIG[code];
  if (!cfg) return null;
  const cls = `stamp stamp-${cfg.tone}-${cfg.style === "solid" ? "solid" : cfg.style === "dashed" ? "dashed" : "outline"}`;
  const rot = hashRotate(cfg.label);
  return (
    <span className={cls} style={{ transform: `rotate(${rot}deg)`, fontSize: small ? 9.5 : 10.5 }}>
      {cfg.label}
    </span>
  );
}

function ConfidenceSelect({ value, onChange }) {
  return (
    <select className="field" value={value || "THEORY"} onChange={(e) => onChange(e.target.value)}>
      {Object.entries(STAMP_CONFIG).map(([code, cfg]) => <option key={code} value={code}>{cfg.label}</option>)}
    </select>
  );
}

function StatusPill({ status }) {
  const cfg = STATUS_CONFIG[status] || { tone: "teal" };
  return (
    <span className={`stamp stamp-${cfg.tone}-outline`} style={{ transform: `rotate(${hashRotate(status)}deg)` }}>
      {status}
    </span>
  );
}

function SpoilerGate({ children, label = "Contains spoilers" }) {
  const [open, setOpen] = useState(false);
  if (open) {
    return (
      <div>
        <button className="btn" onClick={() => setOpen(false)} style={{ marginBottom: 10 }}>
          <EyeOff size={13} /> Hide spoilers
        </button>
        {children}
      </div>
    );
  }
  return (
    <button
      onClick={() => setOpen(true)}
      className="panel"
      style={{
        width: "100%", padding: "22px 16px", textAlign: "center", border: "1px dashed var(--line)",
        background: "repeating-linear-gradient(135deg, rgba(236,228,214,0.02) 0px, rgba(236,228,214,0.02) 8px, transparent 8px, transparent 16px)",
      }}
    >
      <Eye size={16} style={{ color: "var(--gold)", marginBottom: 6 }} />
      <div className="mono" style={{ fontSize: 11.5, color: "var(--ink-dim)", textTransform: "uppercase", letterSpacing: "0.12em" }}>
        {label} · tap to reveal
      </div>
    </button>
  );
}

function SectionHeading({ eyebrow, title, icon: Icon, action }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, marginBottom: 22, flexWrap: "wrap" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
        {Icon && <Icon size={18} style={{ color: "var(--gold)", position: "relative", top: 2 }} />}
        <div>
          {eyebrow && <div className="eyebrow" style={{ marginBottom: 4 }}>{eyebrow}</div>}
          <h2 className="display" style={{ fontSize: 28 }}>{title}</h2>
        </div>
      </div>
      {action}
    </div>
  );
}

function EmptyState({ text, action }) {
  return (
    <div className="panel" style={{ padding: "28px 20px", textAlign: "center" }}>
      <p className="mono" style={{ fontSize: 11.5, color: "var(--ink-faint)", marginBottom: action ? 14 : 0, textTransform: "uppercase", letterSpacing: "0.08em" }}>{text}</p>
      {action}
    </div>
  );
}

function EditableField({ value, onSave, placeholder, type = "text" }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(value || "");
  useEffect(() => setVal(value || ""), [value]);
  if (editing) {
    return (
      <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
        <input
          className="field" type={type} autoFocus value={val} style={{ width: 150, padding: "4px 8px", fontSize: 12.5 }}
          onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { onSave(val); setEditing(false); } if (e.key === "Escape") setEditing(false); }}
        />
        <button className="btn btn-sm" onClick={() => { onSave(val); setEditing(false); }}>Save</button>
      </span>
    );
  }
  return (
    <button onClick={() => setEditing(true)} style={{ background: "none", border: "none", color: value ? "var(--ink)" : "var(--ink-faint)", padding: 0, fontSize: 13, fontFamily: "inherit", textDecoration: value ? "none" : "underline dotted", cursor: "pointer" }}>
      {value || placeholder}
    </button>
  );
}

function EditableTextArea({ value, onSave, placeholder, rows = 5 }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(value || "");
  useEffect(() => setVal(value || ""), [value]);
  if (editing) {
    return (
      <div>
        <textarea className="field" rows={rows} autoFocus value={val} onChange={(e) => setVal(e.target.value)} />
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button className="btn btn-gold btn-sm" onClick={() => { onSave(val.trim()); setEditing(false); }}>Save</button>
          <button className="btn btn-sm" onClick={() => { setVal(value || ""); setEditing(false); }}>Cancel</button>
        </div>
      </div>
    );
  }
  return (
    <button onClick={() => setEditing(true)} style={{ background: "none", border: "none", padding: 0, textAlign: "left", width: "100%", cursor: "pointer" }}>
      {value ? (
        <p style={{ fontSize: 13, lineHeight: 1.7, color: "var(--ink-dim)", fontStyle: "italic", margin: 0, whiteSpace: "pre-line" }}>{value}</p>
      ) : (
        <p className="mono" style={{ fontSize: 11.5, color: "var(--ink-faint)", textDecoration: "underline dotted", margin: 0 }}>{placeholder}</p>
      )}
    </button>
  );
}

/* ============================================================
   MODAL + CONFIRM DIALOG
   ============================================================ */

function Modal({ title, onClose, children, wide }) {
  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(8,6,5,0.75)", backdropFilter: "blur(3px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "40px 16px", overflowY: "auto" }}
      onClick={onClose}
    >
      <div className="panel" style={{ width: "100%", maxWidth: wide ? 760 : 560, padding: 0, marginTop: 10 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "18px 22px", borderBottom: "1px solid var(--line)", position: "sticky", top: 0, background: "var(--bg-panel)", borderRadius: "3px 3px 0 0" }}>
          <div className="display" style={{ fontSize: 20 }}>{title}</div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "var(--ink-faint)" }}><X size={18} /></button>
        </div>
        <div style={{ padding: 22 }}>{children}</div>
      </div>
    </div>
  );
}

function ConfirmDialog({ title, message, confirmLabel = "Confirm", onConfirm, onCancel, danger }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 1100, background: "rgba(8,6,5,0.8)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onCancel}>
      <div className="panel" style={{ maxWidth: 420, width: "100%", padding: 26 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
          {danger && <AlertTriangle size={18} style={{ color: "#e7a9b4" }} />}
          <div className="display" style={{ fontSize: 19 }}>{title}</div>
        </div>
        <p style={{ fontSize: 13.5, color: "var(--ink-dim)", lineHeight: 1.6, marginBottom: 22 }}>{message}</p>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className={`btn ${danger ? "btn-burgundy" : "btn-gold"}`} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   NAV
   ============================================================ */

function NavBar({ view, setView, questionCount, onAddMovie }) {
  const items = [
    { id: "home", label: "Home", icon: HomeIcon },
    { id: "movies", label: "Movies", icon: LibraryBig },
    { id: "questions", label: "Questions", icon: HelpCircle, badge: questionCount },
  ];
  return (
    <div style={{
      position: "sticky", top: 0, zIndex: 100,
      background: "rgba(12,10,9,0.88)", backdropFilter: "blur(10px)",
      borderBottom: "1px solid var(--line)",
    }}>
      <div style={{ maxWidth: 1180, margin: "0 auto", padding: "14px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
        <button onClick={() => setView("home")} style={{ background: "none", border: "none", display: "flex", alignItems: "center", gap: 10 }}>
          <Film size={18} style={{ color: "var(--gold)" }} />
          <span className="display" style={{ fontSize: 18, letterSpacing: "0.02em" }}>Ronan's Movie Archive</span>
        </button>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          {items.map((it) => (
            <button
              key={it.id}
              onClick={() => setView(it.id)}
              className={`btn ${view === it.id ? "btn-active" : ""}`}
              style={{ position: "relative" }}
            >
              <it.icon size={13} /> {it.label}
              {!!it.badge && (
                <span className="mono" style={{
                  position: "absolute", top: -6, right: -6, background: "var(--burgundy)", color: "#fff",
                  fontSize: 9, borderRadius: 8, padding: "1px 5px", lineHeight: 1.4,
                }}>{it.badge}</span>
              )}
            </button>
          ))}
          <button className="btn btn-gold" onClick={onAddMovie}><Plus size={13} /> Add Movie</button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   MOVIE FORM — used for both Add Movie and Edit Movie
   ============================================================ */

function MovieForm({ initial, onSave, onCancel }) {
  const [title, setTitle] = useState(initial?.title || "");
  const [originalTitle, setOriginalTitle] = useState(initial?.originalTitle || "");
  const [year, setYear] = useState(initial?.year ?? "");
  const [director, setDirector] = useState(initial?.director || "");
  const [country, setCountry] = useState(initial?.country || "");
  const [runtime, setRuntime] = useState(initial?.runtime ?? "");
  const [genres, setGenres] = useState((initial?.genres || []).join(", "));
  const [poster, setPoster] = useState(initial?.poster || "");
  const [backdrop, setBackdrop] = useState(initial?.backdrop || "");
  const [watchDate, setWatchDate] = useState(initial?.watchDate || "");
  const [watchPlatform, setWatchPlatform] = useState(initial?.watchPlatform || "");
  const [personalRating, setPersonalRating] = useState(initial?.rating?.overall ?? "");
  const [favorite, setFavorite] = useState(initial?.favorite || false);
  const [recommend, setRecommend] = useState(initial?.recommend || null);
  const [rewatch, setRewatch] = useState(initial?.rewatch || null);
  const [synopsis, setSynopsis] = useState(initial?.synopsis || "");
  const [personalImpression, setPersonalImpression] = useState(initial?.personalImpression || "");
  const [tags, setTags] = useState((initial?.tags || []).join(", "));
  const [error, setError] = useState("");

  const submit = () => {
    if (!title.trim()) { setError("Title is required."); return; }
    onSave({
      title: title.trim(),
      originalTitle: originalTitle.trim(),
      year: year === "" ? "" : (Number(year) || year),
      director: director.trim(),
      country: country.trim(),
      runtime: runtime === "" ? "" : (Number(runtime) || runtime),
      genres: genres.split(",").map((g) => g.trim()).filter(Boolean),
      poster: poster.trim(),
      backdrop: backdrop.trim(),
      watchDate,
      watchPlatform: watchPlatform.trim(),
      rating: { overall: personalRating === "" ? null : Number(personalRating) },
      favorite,
      recommend,
      rewatch,
      synopsis: synopsis.trim(),
      personalImpression: personalImpression.trim(),
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
    });
  };

  const FieldGroup = ({ label, children }) => (
    <div>
      <label className="form-label">{label}</label>
      {children}
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 26 }}>
      <div>
        <div className="eyebrow" style={{ marginBottom: 14 }}>Basic Information</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px,1fr))", gap: 14 }}>
          <FieldGroup label="Title *"><input className="field" value={title} onChange={(e) => { setTitle(e.target.value); setError(""); }} autoFocus /></FieldGroup>
          <FieldGroup label="Original Title"><input className="field" value={originalTitle} onChange={(e) => setOriginalTitle(e.target.value)} /></FieldGroup>
          <FieldGroup label="Release Year"><input className="field" value={year} onChange={(e) => setYear(e.target.value)} placeholder="e.g. 2024" /></FieldGroup>
          <FieldGroup label="Director"><input className="field" value={director} onChange={(e) => setDirector(e.target.value)} /></FieldGroup>
          <FieldGroup label="Country"><input className="field" value={country} onChange={(e) => setCountry(e.target.value)} /></FieldGroup>
          <FieldGroup label="Runtime (minutes)"><input className="field" value={runtime} onChange={(e) => setRuntime(e.target.value)} /></FieldGroup>
          <FieldGroup label="Genres (comma separated)"><input className="field" value={genres} onChange={(e) => setGenres(e.target.value)} placeholder="Horror, Drama" /></FieldGroup>
          <FieldGroup label="Tags (comma separated)"><input className="field" value={tags} onChange={(e) => setTags(e.target.value)} /></FieldGroup>
          <FieldGroup label="Poster Image URL"><input className="field" value={poster} onChange={(e) => setPoster(e.target.value)} placeholder="https://…" /></FieldGroup>
          <FieldGroup label="Backdrop Image URL"><input className="field" value={backdrop} onChange={(e) => setBackdrop(e.target.value)} placeholder="https://…" /></FieldGroup>
        </div>
        {error && <p className="mono" style={{ fontSize: 11.5, color: "#e7a9b4", marginTop: 10 }}>{error}</p>}
      </div>

      <div style={{ borderTop: "1px solid var(--line)", paddingTop: 20 }}>
        <div className="eyebrow" style={{ marginBottom: 14 }}>Watching Information</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px,1fr))", gap: 14 }}>
          <FieldGroup label="Date Watched"><input className="field" type="date" value={watchDate} onChange={(e) => setWatchDate(e.target.value)} /></FieldGroup>
          <FieldGroup label="Where I Watched It"><input className="field" value={watchPlatform} onChange={(e) => setWatchPlatform(e.target.value)} placeholder="e.g. Cinema, Netflix" /></FieldGroup>
          <FieldGroup label="Personal Rating (0–10)"><input className="field" type="number" min="0" max="10" value={personalRating} onChange={(e) => setPersonalRating(e.target.value)} /></FieldGroup>
          <FieldGroup label="Favorite">
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "var(--ink-dim)", height: 34 }}>
              <input type="checkbox" checked={favorite} onChange={(e) => setFavorite(e.target.checked)} /> Mark as favorite
            </label>
          </FieldGroup>
          <FieldGroup label="Would I Recommend It?">
            <div style={{ display: "flex", gap: 6 }}>
              {["Yes", "Maybe", "No"].map((o) => <button type="button" key={o} className={`btn btn-sm ${recommend === o ? "btn-active" : ""}`} onClick={() => setRecommend(o)}>{o}</button>)}
            </div>
          </FieldGroup>
          <FieldGroup label="Would I Rewatch It?">
            <div style={{ display: "flex", gap: 6 }}>
              {["Yes", "Maybe", "No"].map((o) => <button type="button" key={o} className={`btn btn-sm ${rewatch === o ? "btn-active" : ""}`} onClick={() => setRewatch(o)}>{o}</button>)}
            </div>
          </FieldGroup>
        </div>
      </div>

      <div style={{ borderTop: "1px solid var(--line)", paddingTop: 20 }}>
        <div className="eyebrow" style={{ marginBottom: 14 }}>Personal Information</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <FieldGroup label="Synopsis"><textarea className="field" rows={3} value={synopsis} onChange={(e) => setSynopsis(e.target.value)} /></FieldGroup>
          <FieldGroup label="My Overall Impression"><textarea className="field" rows={4} value={personalImpression} onChange={(e) => setPersonalImpression(e.target.value)} /></FieldGroup>
        </div>
      </div>

      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", borderTop: "1px solid var(--line)", paddingTop: 18 }}>
        <button className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn btn-gold" onClick={submit}>Save Movie</button>
      </div>
    </div>
  );
}

/* ============================================================
   CHARACTERS
   ============================================================ */

function CharacterCard({ character, onUpdate, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(character.name);
  const [role, setRole] = useState(character.role);
  const [summary, setSummary] = useState(character.summary);
  const [noteTopic, setNoteTopic] = useState("");
  const [noteText, setNoteText] = useState("");

  const saveEdit = () => {
    if (!name.trim()) return;
    onUpdate({ ...character, name: name.trim(), role: role.trim(), summary: summary.trim() });
    setEditing(false);
  };

  const addNote = () => {
    if (!noteText.trim()) return;
    onUpdate({ ...character, notes: [...character.notes, { id: uid("note"), topic: noteTopic.trim(), text: noteText.trim() }] });
    setNoteTopic(""); setNoteText("");
  };

  const deleteNote = (nid) => onUpdate({ ...character, notes: character.notes.filter((n) => n.id !== nid) });

  return (
    <div className="panel" style={{ padding: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
        {editing ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1 }}>
            <input className="field" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
            <input className="field" placeholder="Role" value={role} onChange={(e) => setRole(e.target.value)} />
            <textarea className="field" placeholder="Analysis / summary (optional)" rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} />
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn btn-gold btn-sm" onClick={saveEdit}>Save</button>
              <button className="btn btn-sm" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div>
            <div className="display" style={{ fontSize: 19 }}>{character.name}</div>
            {character.role && <div className="mono" style={{ fontSize: 10.5, color: "var(--ink-faint)", marginTop: 3 }}>{character.role}</div>}
          </div>
        )}
        {!editing && (
          <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
            <button className="btn btn-sm" onClick={() => setEditing(true)}><Pencil size={12} /></button>
            <button className="btn btn-sm btn-burgundy" onClick={() => window.confirm(`Delete character "${character.name}"?`) && onDelete()}><Trash2 size={12} /></button>
          </div>
        )}
      </div>

      {!editing && character.summary && (
        <p style={{ fontSize: 12.5, color: "var(--ink-dim)", lineHeight: 1.6, marginTop: 12 }}>{character.summary}</p>
      )}

      {!editing && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14 }}>
          {character.notes.length === 0 && (
            <p className="mono" style={{ fontSize: 11, color: "var(--ink-faint)" }}>No notes on this character yet.</p>
          )}
          {character.notes.map((n) => (
            <div key={n.id} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <div>
                {n.topic && <div className="mono" style={{ fontSize: 10, color: "var(--gold-dim)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 2 }}>{n.topic}</div>}
                <div style={{ fontSize: 13, color: "var(--ink-dim)", lineHeight: 1.55 }}>{n.text}</div>
              </div>
              <button onClick={() => deleteNote(n.id)} style={{ background: "none", border: "none", color: "var(--ink-faint)", flexShrink: 0 }}><X size={12} /></button>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8, marginTop: 4, flexWrap: "wrap" }}>
            <input className="field" style={{ flex: "1 1 100px" }} placeholder="Topic (optional)" value={noteTopic} onChange={(e) => setNoteTopic(e.target.value)} />
            <input className="field" style={{ flex: "2 1 180px" }} placeholder="Add a note about this character…" value={noteText} onChange={(e) => setNoteText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addNote()} />
            <button className="btn btn-sm" onClick={addNote}>Add</button>
          </div>
        </div>
      )}
    </div>
  );
}

function AddCharacterForm({ onAdd }) {
  const [showing, setShowing] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  if (!showing) return <button className="btn btn-gold" onClick={() => setShowing(true)}><Plus size={13} /> Add Character</button>;
  const submit = () => {
    if (!name.trim()) return;
    onAdd({ id: uid("char"), name: name.trim(), role: role.trim(), summary: "", notes: [] });
    setName(""); setRole(""); setShowing(false);
  };
  return (
    <div className="panel" style={{ padding: 16, display: "flex", gap: 10, flexWrap: "wrap" }}>
      <input className="field" style={{ flex: "1 1 160px" }} placeholder="Character name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      <input className="field" style={{ flex: "1 1 160px" }} placeholder="Role (optional)" value={role} onChange={(e) => setRole(e.target.value)} />
      <button className="btn btn-gold" onClick={submit}>Save</button>
      <button className="btn" onClick={() => setShowing(false)}>Cancel</button>
    </div>
  );
}

/* ============================================================
   THEMES
   ============================================================ */

function ThemeCard({ theme, onUpdate, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(theme.name);
  const [description, setDescription] = useState(theme.description);

  if (editing) {
    return (
      <div className="panel" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} />
        <textarea className="field" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn btn-gold btn-sm" onClick={() => { if (name.trim()) { onUpdate({ ...theme, name: name.trim(), description: description.trim() }); setEditing(false); } }}>Save</button>
          <button className="btn btn-sm" onClick={() => setEditing(false)}>Cancel</button>
        </div>
      </div>
    );
  }
  return (
    <div className="panel" style={{ padding: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, marginBottom: 6 }}>
        <div className="display" style={{ fontSize: 15.5, color: "var(--gold)" }}>{theme.name}</div>
        <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
          <button className="btn btn-sm" onClick={() => setEditing(true)}><Pencil size={11} /></button>
          <button className="btn btn-sm btn-burgundy" onClick={() => window.confirm(`Delete theme "${theme.name}"?`) && onDelete()}><Trash2 size={11} /></button>
        </div>
      </div>
      {theme.description && <div style={{ fontSize: 12.5, color: "var(--ink-dim)", lineHeight: 1.55 }}>{theme.description}</div>}
    </div>
  );
}

function AddThemeForm({ onAdd }) {
  const [showing, setShowing] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  if (!showing) return <button className="btn btn-gold" onClick={() => setShowing(true)}><Plus size={13} /> Add Theme</button>;
  const submit = () => {
    if (!name.trim()) return;
    onAdd({ id: uid("theme"), name: name.trim(), description: description.trim() });
    setName(""); setDescription(""); setShowing(false);
  };
  return (
    <div className="panel" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
      <input className="field" placeholder="Theme name (e.g. Guilt, Isolation)" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      <textarea className="field" rows={2} placeholder="Where / how does this theme show up? (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn btn-gold" onClick={submit}>Save</button>
        <button className="btn" onClick={() => setShowing(false)}>Cancel</button>
      </div>
    </div>
  );
}

/* ============================================================
   SYMBOLS
   ============================================================ */

function SymbolCard({ symbol, onUpdate, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(symbol.name);
  const [whatHappens, setWhatHappens] = useState(symbol.whatHappens);
  const [interpretation, setInterpretation] = useState(symbol.interpretation);
  const [confidence, setConfidence] = useState(symbol.confidence);

  if (editing) {
    return (
      <div className="panel" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
        <input className="field" placeholder="Symbol name" value={name} onChange={(e) => setName(e.target.value)} />
        <textarea className="field" rows={2} placeholder="What happens" value={whatHappens} onChange={(e) => setWhatHappens(e.target.value)} />
        <textarea className="field" rows={2} placeholder="Interpretation" value={interpretation} onChange={(e) => setInterpretation(e.target.value)} />
        <ConfidenceSelect value={confidence} onChange={setConfidence} />
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn btn-gold btn-sm" onClick={() => { if (name.trim()) { onUpdate({ ...symbol, name: name.trim(), whatHappens: whatHappens.trim(), interpretation: interpretation.trim(), confidence }); setEditing(false); } }}>Save</button>
          <button className="btn btn-sm" onClick={() => setEditing(false)}>Cancel</button>
        </div>
      </div>
    );
  }

  return (
    <div className="panel" style={{ padding: 18, display: "grid", gridTemplateColumns: "160px 1fr", gap: 18 }}>
      <div>
        <div className="display" style={{ fontSize: 17, marginBottom: 8 }}>{symbol.name}</div>
        <Stamp code={symbol.confidence} />
        <div style={{ display: "flex", gap: 4, marginTop: 10 }}>
          <button className="btn btn-sm" onClick={() => setEditing(true)}><Pencil size={11} /></button>
          <button className="btn btn-sm btn-burgundy" onClick={() => window.confirm(`Delete symbol "${symbol.name}"?`) && onDelete()}><Trash2 size={11} /></button>
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 14 }}>
        {symbol.whatHappens && (
          <div>
            <div className="mono" style={{ fontSize: 9.5, color: "var(--ink-faint)", textTransform: "uppercase", marginBottom: 3 }}>What happens</div>
            <div style={{ fontSize: 12.5, color: "var(--ink-dim)", lineHeight: 1.55 }}>{symbol.whatHappens}</div>
          </div>
        )}
        {symbol.meaning && (
          <div>
            <div className="mono" style={{ fontSize: 9.5, color: "var(--ink-faint)", textTransform: "uppercase", marginBottom: 3 }}>Possible meaning</div>
            <div style={{ fontSize: 12.5, color: "var(--ink-dim)", lineHeight: 1.55 }}>{symbol.meaning}</div>
          </div>
        )}
        {symbol.interpretation && (
          <div>
            <div className="mono" style={{ fontSize: 9.5, color: "var(--ink-faint)", textTransform: "uppercase", marginBottom: 3 }}>My interpretation</div>
            <div style={{ fontSize: 12.5, color: "var(--ink-dim)", lineHeight: 1.55 }}>{symbol.interpretation}</div>
          </div>
        )}
      </div>
    </div>
  );
}

function AddSymbolForm({ onAdd }) {
  const [showing, setShowing] = useState(false);
  const [name, setName] = useState("");
  const [whatHappens, setWhatHappens] = useState("");
  const [interpretation, setInterpretation] = useState("");
  const [confidence, setConfidence] = useState("THEORY");
  if (!showing) return <button className="btn btn-gold" onClick={() => setShowing(true)}><Plus size={13} /> Add Symbol</button>;
  const submit = () => {
    if (!name.trim()) return;
    onAdd({ id: uid("symbol"), name: name.trim(), whatHappens: whatHappens.trim(), meaning: "", interpretation: interpretation.trim(), confidence });
    setName(""); setWhatHappens(""); setInterpretation(""); setConfidence("THEORY"); setShowing(false);
  };
  return (
    <div className="panel" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
      <input className="field" placeholder="Symbol name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      <textarea className="field" rows={2} placeholder="What happens (optional)" value={whatHappens} onChange={(e) => setWhatHappens(e.target.value)} />
      <textarea className="field" rows={2} placeholder="Your interpretation (optional)" value={interpretation} onChange={(e) => setInterpretation(e.target.value)} />
      <ConfidenceSelect value={confidence} onChange={setConfidence} />
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn btn-gold" onClick={submit}>Save</button>
        <button className="btn" onClick={() => setShowing(false)}>Cancel</button>
      </div>
    </div>
  );
}

/* ============================================================
   TIMELINE
   ============================================================ */

function TimelineRow({ event, index, total, onUpdate, onDelete, onMove }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(event.title);
  const [description, setDescription] = useState(event.description);

  if (editing) {
    return (
      <div className="panel" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
        <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea className="field" rows={2} placeholder="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn btn-gold btn-sm" onClick={() => { if (title.trim()) { onUpdate({ ...event, title: title.trim(), description: description.trim() }); setEditing(false); } }}>Save</button>
          <button className="btn btn-sm" onClick={() => setEditing(false)}>Cancel</button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "9px 0", borderBottom: "1px solid var(--line)" }}>
      <span className="mono" style={{ fontSize: 10.5, color: "var(--gold-dim)", width: 22, flexShrink: 0, marginTop: 3 }}>{String(index + 1).padStart(2, "0")}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <span style={{ fontSize: 13, color: "var(--ink-dim)" }}>{event.title}</span>
        {event.description && <div style={{ fontSize: 12, color: "var(--ink-faint)", marginTop: 3 }}>{event.description}</div>}
      </div>
      <div style={{ display: "flex", gap: 3, flexShrink: 0 }}>
        <button className="btn btn-sm" disabled={index === 0} style={{ opacity: index === 0 ? 0.35 : 1 }} onClick={() => onMove(-1)}><ArrowUp size={11} /></button>
        <button className="btn btn-sm" disabled={index === total - 1} style={{ opacity: index === total - 1 ? 0.35 : 1 }} onClick={() => onMove(1)}><ArrowDown size={11} /></button>
        <button className="btn btn-sm" onClick={() => setEditing(true)}><Pencil size={11} /></button>
        <button className="btn btn-sm btn-burgundy" onClick={() => window.confirm("Delete this timeline event?") && onDelete()}><Trash2 size={11} /></button>
      </div>
    </div>
  );
}

function AddTimelineForm({ onAdd }) {
  const [showing, setShowing] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  if (!showing) return <button className="btn btn-gold" onClick={() => setShowing(true)}><Plus size={13} /> Add Timeline Event</button>;
  const submit = () => {
    if (!title.trim()) return;
    onAdd({ id: uid("tl"), title: title.trim(), description: description.trim() });
    setTitle(""); setDescription(""); setShowing(false);
  };
  return (
    <div className="panel" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10, marginTop: 14 }}>
      <input className="field" placeholder="What happens in this scene/event?" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
      <input className="field" placeholder="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn btn-gold" onClick={submit}>Save</button>
        <button className="btn" onClick={() => setShowing(false)}>Cancel</button>
      </div>
    </div>
  );
}

/* ============================================================
   QUESTIONS
   ============================================================ */

function QuestionCard({ q, onUpdate, onDelete }) {
  const [open, setOpen] = useState(false);
  const [editingQ, setEditingQ] = useState(false);
  const [text, setText] = useState(q.question);
  const [ansConfidence, setAnsConfidence] = useState("THEORY");
  const [ansText, setAnsText] = useState("");

  const addAnswer = () => {
    if (!ansText.trim()) return;
    onUpdate({ ...q, answers: [...q.answers, { id: uid("ans"), confidence: ansConfidence, text: ansText.trim() }] });
    setAnsText("");
  };
  const deleteAnswer = (aid) => onUpdate({ ...q, answers: q.answers.filter((a) => a.id !== aid) });

  return (
    <div className="panel">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px 18px", gap: 10, flexWrap: "wrap" }}>
        <button onClick={() => setOpen((v) => !v)} style={{ display: "flex", alignItems: "center", gap: 12, background: "none", border: "none", textAlign: "left", flex: 1, minWidth: 200 }}>
          {open ? <ChevronDown size={15} style={{ color: "var(--gold)" }} /> : <ChevronRight size={15} style={{ color: "var(--ink-faint)" }} />}
          <span className="display" style={{ fontSize: 16 }}>{q.question}</span>
        </button>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <StatusPill status={q.status} />
          <button className="btn btn-sm btn-burgundy" onClick={() => window.confirm("Delete this question?") && onDelete()}><Trash2 size={12} /></button>
        </div>
      </div>
      {open && (
        <div style={{ padding: "0 18px 20px 45px", display: "flex", flexDirection: "column", gap: 14 }}>
          {editingQ ? (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input className="field" style={{ flex: "1 1 200px" }} value={text} onChange={(e) => setText(e.target.value)} />
              <button className="btn btn-gold btn-sm" onClick={() => { if (text.trim()) { onUpdate({ ...q, question: text.trim() }); setEditingQ(false); } }}>Save</button>
              <button className="btn btn-sm" onClick={() => setEditingQ(false)}>Cancel</button>
            </div>
          ) : (
            <button className="btn btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => setEditingQ(true)}><Pencil size={11} /> Edit question</button>
          )}

          <div>
            <div className="form-label">Status</div>
            <select className="field" style={{ width: 220 }} value={q.status} onChange={(e) => onUpdate({ ...q, status: e.target.value })}>
              {QUESTION_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {q.answers.length === 0 && <p className="mono" style={{ fontSize: 11, color: "var(--ink-faint)" }}>No answer notes yet.</p>}
            {q.answers.map((a) => (
              <div key={a.id} style={{ display: "flex", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
                <Stamp code={a.confidence} />
                <div style={{ fontSize: 13, color: "var(--ink-dim)", lineHeight: 1.6, flex: 1, minWidth: 200 }}>{a.text}</div>
                <button onClick={() => deleteAnswer(a.id)} style={{ background: "none", border: "none", color: "var(--ink-faint)" }}><X size={12} /></button>
              </div>
            ))}
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
            <div style={{ width: 190 }}><ConfidenceSelect value={ansConfidence} onChange={setAnsConfidence} /></div>
            <input className="field" style={{ flex: "1 1 200px" }} placeholder="Add an answer, theory, or detail…" value={ansText} onChange={(e) => setAnsText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addAnswer()} />
            <button className="btn btn-sm" onClick={addAnswer}>Add</button>
          </div>
        </div>
      )}
    </div>
  );
}

function AddQuestionForm({ onAdd }) {
  const [text, setText] = useState("");
  const [showing, setShowing] = useState(false);
  if (!showing) return <button className="btn btn-gold" onClick={() => setShowing(true)}><Plus size={13} /> Add a Question</button>;
  return (
    <div className="panel" style={{ padding: 16, display: "flex", gap: 10, flexWrap: "wrap" }}>
      <input className="field" style={{ flex: "1 1 220px" }} placeholder="What are you still wondering about?" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      <button className="btn btn-gold" onClick={() => { if (text.trim()) { onAdd({ id: uid("q"), question: text.trim(), status: "Still unanswered", answers: [] }); setText(""); setShowing(false); } }}>Save</button>
      <button className="btn" onClick={() => setShowing(false)}>Cancel</button>
    </div>
  );
}

/* ============================================================
   INTERPRETATIONS
   ============================================================ */

function InterpretationCard({ interp, onUpdate, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(interp.title);
  const [text, setText] = useState(interp.interpretation);
  const [confidence, setConfidence] = useState(interp.confidence);

  if (editing) {
    return (
      <div className="panel" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
        <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea className="field" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
        <ConfidenceSelect value={confidence} onChange={setConfidence} />
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn btn-gold btn-sm" onClick={() => { if (title.trim()) { onUpdate({ ...interp, title: title.trim(), interpretation: text.trim(), confidence }); setEditing(false); } }}>Save</button>
          <button className="btn btn-sm" onClick={() => setEditing(false)}>Cancel</button>
        </div>
      </div>
    );
  }

  return (
    <div className="panel" style={{ padding: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, marginBottom: 10 }}>
        <div className="display" style={{ fontSize: 16.5 }}>{interp.title}</div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexShrink: 0 }}>
          <Stamp code={interp.confidence} small />
          <button className="btn btn-sm" onClick={() => setEditing(true)}><Pencil size={11} /></button>
          <button className="btn btn-sm btn-burgundy" onClick={() => window.confirm(`Delete interpretation "${interp.title}"?`) && onDelete()}><Trash2 size={11} /></button>
        </div>
      </div>
      {interp.interpretation && <p style={{ fontSize: 12.5, color: "var(--ink-dim)", lineHeight: 1.65, whiteSpace: "pre-line", margin: 0 }}>{interp.interpretation}</p>}
    </div>
  );
}

function AddInterpretationForm({ onAdd }) {
  const [showing, setShowing] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [confidence, setConfidence] = useState("THEORY");
  if (!showing) return <button className="btn btn-gold" onClick={() => setShowing(true)}><Plus size={13} /> Add Interpretation</button>;
  const submit = () => {
    if (!title.trim()) return;
    onAdd({ id: uid("interp"), title: title.trim(), interpretation: text.trim(), confidence });
    setTitle(""); setText(""); setConfidence("THEORY"); setShowing(false);
  };
  return (
    <div className="panel" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
      <input className="field" placeholder="Title of your theory" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
      <textarea className="field" rows={3} placeholder="Your interpretation" value={text} onChange={(e) => setText(e.target.value)} />
      <ConfidenceSelect value={confidence} onChange={setConfidence} />
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn btn-gold" onClick={submit}>Save</button>
        <button className="btn" onClick={() => setShowing(false)}>Cancel</button>
      </div>
    </div>
  );
}

/* ============================================================
   NOTES
   ============================================================ */

function NoteCard({ note, onUpdate, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(note.title);
  const [text, setText] = useState(note.text);

  const body = editing ? (
    <div className="panel" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
      <input className="field" placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea className="field" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn btn-gold btn-sm" onClick={() => { if (text.trim()) { onUpdate({ ...note, title: title.trim(), text: text.trim() }); setEditing(false); } }}>Save</button>
        <button className="btn btn-sm" onClick={() => setEditing(false)}>Cancel</button>
      </div>
    </div>
  ) : (
    <div className="panel" style={{ padding: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
        <div>
          {note.title && <div className="display" style={{ fontSize: 15, marginBottom: 4 }}>{note.title}</div>}
          <div className="mono" style={{ fontSize: 10, color: "var(--ink-faint)" }}>{note.date}{note.character ? ` · ${note.character}` : ""}</div>
        </div>
        <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
          <button className="btn btn-sm" onClick={() => setEditing(true)}><Pencil size={11} /></button>
          <button className="btn btn-sm btn-burgundy" onClick={() => window.confirm("Delete this note?") && onDelete()}><Trash2 size={11} /></button>
        </div>
      </div>
      <p style={{ fontSize: 13, color: "var(--ink-dim)", lineHeight: 1.6, marginTop: 10 }}>{note.text}</p>
      {note.tags?.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
          {note.tags.map((t) => <span key={t} className="mono" style={{ fontSize: 9.5, color: "var(--gold-dim)", border: "1px solid var(--line)", padding: "2px 7px", borderRadius: 2 }}>#{t}</span>)}
        </div>
      )}
    </div>
  );
  if (note.spoiler && !editing) return <SpoilerGate label="Note marked as spoiler">{body}</SpoilerGate>;
  return body;
}

function AddNoteForm({ onAdd }) {
  const [showing, setShowing] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [tags, setTags] = useState("");
  const [spoiler, setSpoiler] = useState(true);
  const [character, setCharacter] = useState("");

  if (!showing) return <button className="btn btn-gold" onClick={() => setShowing(true)}><Plus size={13} /> Add Note</button>;

  const submit = () => {
    if (!text.trim()) return;
    onAdd({ id: uid("note"), title: title.trim(), text: text.trim(), character: character.trim(), spoiler, tags: tags.split(",").map((t) => t.trim()).filter(Boolean), date: new Date().toISOString().slice(0, 10) });
    setTitle(""); setText(""); setTags(""); setCharacter(""); setSpoiler(true); setShowing(false);
  };

  return (
    <div className="panel" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
      <input className="field" placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea className="field" placeholder="What did you notice?" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <input className="field" style={{ flex: 1, minWidth: 140 }} placeholder="Character (optional)" value={character} onChange={(e) => setCharacter(e.target.value)} />
        <input className="field" style={{ flex: 1, minWidth: 140 }} placeholder="Tags, comma separated" value={tags} onChange={(e) => setTags(e.target.value)} />
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "var(--ink-dim)" }}>
        <input type="checkbox" checked={spoiler} onChange={(e) => setSpoiler(e.target.checked)} /> Contains spoilers
      </label>
      <div style={{ display: "flex", gap: 10 }}>
        <button className="btn btn-gold" onClick={submit}>Save Note</button>
        <button className="btn" onClick={() => setShowing(false)}>Cancel</button>
      </div>
    </div>
  );
}

/* ---------- Rating panel ---------- */

const SUBRATINGS = ["story", "atmosphere", "characters", "horror", "acting", "symbolism", "ending", "rewatchability"];

function RatingRow({ label, value, onChange }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 12 }}>
      <div style={{ width: 120, fontSize: 12.5, color: "var(--ink-dim)", textTransform: "capitalize" }}>{label}</div>
      <input type="range" min="0" max="10" step="1" value={value ?? 0} onChange={(e) => onChange(Number(e.target.value))} style={{ flex: 1, accentColor: "var(--gold)" }} />
      <div className="mono" style={{ width: 28, textAlign: "right", fontSize: 12.5, color: value != null ? "var(--gold)" : "var(--ink-faint)" }}>{value ?? "–"}</div>
    </div>
  );
}

function YesMaybeNo({ label, value, onChange }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div className="eyebrow" style={{ marginBottom: 8 }}>{label}</div>
      <div style={{ display: "flex", gap: 8 }}>
        {["Yes", "Maybe", "No"].map((opt) => (
          <button key={opt} className={`btn ${value === opt ? "btn-active" : ""}`} style={{ flex: 1 }} onClick={() => onChange(opt)}>{opt}</button>
        ))}
      </div>
    </div>
  );
}

function RatingPanel({ movie, setRating, update }) {
  return (
    <div className="panel" style={{ padding: 22 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 20 }}>
        <div className="eyebrow">Overall</div>
        <input type="range" min="0" max="10" step="1" value={movie.rating.overall ?? 0} onChange={(e) => setRating("overall", Number(e.target.value))} style={{ flex: 1, accentColor: "var(--gold)" }} />
        <div className="display" style={{ fontSize: 22, color: "var(--gold)", width: 40, textAlign: "right" }}>{movie.rating.overall ?? "–"}</div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px,1fr))", gap: "4px 32px" }}>
        {SUBRATINGS.map((k) => (
          <RatingRow key={k} label={k} value={movie.rating[k]} onChange={(v) => setRating(k, v)} />
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px,1fr))", gap: 20, marginTop: 10 }}>
        <YesMaybeNo label="Would I recommend it?" value={movie.recommend} onChange={(v) => update({ recommend: v })} />
        <YesMaybeNo label="Would I rewatch it?" value={movie.rewatch} onChange={(v) => update({ rewatch: v })} />
      </div>
    </div>
  );
}

/* ============================================================
   MOVIE DETAIL — single scroll with a dossier-tab nav.
   Entirely data-driven: every section reads from `movie` and
   writes back through `updateMovie`. Nothing here is aware of
   any specific movie's identity.
   ============================================================ */

const DETAIL_SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "characters", label: "Characters" },
  { id: "themes", label: "Themes" },
  { id: "symbolism", label: "Symbolism" },
  { id: "timeline", label: "Timeline" },
  { id: "questions", label: "Q & A" },
  { id: "interpretations", label: "Interpretations" },
  { id: "notes", label: "My Notes" },
];

function DossierNav({ active, onJump }) {
  return (
    <div style={{
      position: "sticky", top: 57, zIndex: 90, background: "rgba(12,10,9,0.94)",
      borderBottom: "1px solid var(--line)", overflowX: "auto",
    }}>
      <div style={{ maxWidth: 1180, margin: "0 auto", padding: "0 24px", display: "flex", gap: 2 }}>
        {DETAIL_SECTIONS.map((s) => (
          <button
            key={s.id}
            onClick={() => onJump(s.id)}
            className="tab-fold mono"
            style={{
              padding: "12px 16px 10px", fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase",
              background: active === s.id ? "var(--bg-panel)" : "transparent",
              color: active === s.id ? "var(--gold)" : "var(--ink-faint)",
              border: "none", borderBottom: active === s.id ? "2px solid var(--gold)" : "2px solid transparent",
              whiteSpace: "nowrap",
            }}
          >
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function MovieDetailPage({ movie, updateMovie, onEdit, onDelete }) {
  const [active, setActive] = useState("overview");
  const refs = useRef({});

  const jump = (id) => {
    setActive(id);
    refs.current[id]?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const update = (patch) => updateMovie(patch);
  const setRating = (key, val) => update({ rating: { ...movie.rating, [key]: val } });
  const setRef = (id) => (el) => (refs.current[id] = el);

  return (
    <div>
      {/* HERO */}
      <div style={{ position: "relative", overflow: "hidden" }}>
        <Backdrop backdropUrl={movie.backdrop} />
        <div style={{ maxWidth: 1180, margin: "0 auto", padding: "84px 24px 40px", position: "relative", display: "flex", gap: 36, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div style={{ width: 190, flexShrink: 0 }}>
            <PosterArt title={movie.title} posterUrl={movie.poster} />
          </div>
          <div style={{ flex: 1, minWidth: 260 }}>
            <div className="eyebrow" style={{ marginBottom: 10 }}>{movie.genres.length ? movie.genres.join(" · ") : "Uncategorized"}</div>
            <h1 className="display" style={{ fontSize: "clamp(30px,5vw,46px)", lineHeight: 1.05 }}>{movie.title}</h1>
            {movie.originalTitle && <div style={{ color: "var(--ink-faint)", fontStyle: "italic", fontSize: 15, marginTop: 6 }}>{movie.originalTitle}</div>}

            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 28px", marginTop: 20 }}>
              {[
                ["Year", movie.year || "—"],
                ["Director", movie.director || "—"],
                ["Runtime", movie.runtime || "—"],
                ["Country", movie.country || "—"],
              ].map(([label, val]) => (
                <div key={label}>
                  <div className="eyebrow" style={{ fontSize: 9.5, marginBottom: 2 }}>{label}</div>
                  <div style={{ fontSize: 13.5 }}>{val}</div>
                </div>
              ))}
              <div>
                <div className="eyebrow" style={{ fontSize: 9.5, marginBottom: 2 }}>Watched</div>
                <EditableField value={movie.watchDate} placeholder="add date" type="date" onSave={(v) => update({ watchDate: v })} />
              </div>
              <div>
                <div className="eyebrow" style={{ fontSize: 9.5, marginBottom: 2 }}>Platform</div>
                <EditableField value={movie.watchPlatform} placeholder="add platform" onSave={(v) => update({ watchPlatform: v })} />
              </div>
            </div>

            <div style={{ display: "flex", gap: 10, marginTop: 24, flexWrap: "wrap" }}>
              <button className={`btn ${movie.favorite ? "btn-burgundy" : ""}`} onClick={() => update({ favorite: !movie.favorite })}>
                <Heart size={13} fill={movie.favorite ? "#e7a9b4" : "none"} /> {movie.favorite ? "Favorited" : "Mark Favorite"}
              </button>
              <button className="btn" onClick={() => jump("notes")}><Plus size={13} /> Add Note</button>
              <button className="btn" onClick={() => jump("questions")}><HelpCircle size={13} /> Add Question</button>
              <button className="btn btn-gold" onClick={() => jump("notes")}><Gauge size={13} /> Rate It</button>
              <button className="btn" onClick={onEdit}><Pencil size={13} /> Edit Movie</button>
              <button className="btn btn-burgundy" onClick={onDelete}><Trash2 size={13} /> Delete Movie</button>
            </div>
          </div>

          {movie.rating.overall != null && (
            <div className="panel" style={{ padding: "14px 22px", textAlign: "center" }}>
              <div className="display" style={{ fontSize: 34, color: "var(--gold)" }}>{movie.rating.overall}<span style={{ fontSize: 16, color: "var(--ink-faint)" }}>/10</span></div>
              <div className="eyebrow" style={{ marginTop: 2 }}>My Rating</div>
            </div>
          )}
        </div>
      </div>

      <DossierNav active={active} onJump={jump} />

      <div style={{ maxWidth: 1180, margin: "0 auto", padding: "0 24px" }}>

        {/* OVERVIEW */}
        <section ref={setRef("overview")} style={{ padding: "48px 0" }}>
          <SectionHeading eyebrow="Spoiler-Free" title="Overview" icon={BookOpen} />
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.4fr) minmax(0,1fr)", gap: 32 }}>
            <div>
              <div className="eyebrow" style={{ marginBottom: 8 }}>Synopsis</div>
              <EditableTextArea value={movie.synopsis} placeholder="Add a synopsis…" rows={4} onSave={(v) => update({ synopsis: v })} />
              <div style={{ marginTop: 18 }}>
                <div className="eyebrow" style={{ marginBottom: 8 }}>Cast</div>
                {movie.cast.length === 0 ? (
                  <p className="mono" style={{ fontSize: 12, color: "var(--ink-faint)" }}>Not recorded yet.</p>
                ) : (
                  <p style={{ fontSize: 13.5 }}>{movie.cast.join(", ")}</p>
                )}
              </div>
            </div>
            <div className="panel" style={{ padding: 20 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                <MessageSquareText size={14} style={{ color: "var(--gold)" }} />
                <div className="eyebrow">My Impression</div>
              </div>
              <EditableTextArea value={movie.personalImpression} placeholder="What did you think of it?" rows={5} onSave={(v) => update({ personalImpression: v })} />
            </div>
          </div>
        </section>

        {/* CHARACTERS */}
        <section ref={setRef("characters")} style={{ padding: "48px 0", borderTop: "1px solid var(--line)" }}>
          <SectionHeading eyebrow="My Analysis" title="Characters" icon={Users} />
          {movie.characters.length === 0 ? (
            <EmptyState text="No characters have been analyzed yet." action={<AddCharacterForm onAdd={(c) => update({ characters: [...movie.characters, c] })} />} />
          ) : (
            <SpoilerGate label="Character notes contain plot details">
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px,1fr))", gap: 18, marginBottom: 16 }}>
                {movie.characters.map((c) => (
                  <CharacterCard
                    key={c.id}
                    character={c}
                    onUpdate={(next) => update({ characters: movie.characters.map((x) => x.id === c.id ? next : x) })}
                    onDelete={() => update({ characters: movie.characters.filter((x) => x.id !== c.id) })}
                  />
                ))}
              </div>
              <AddCharacterForm onAdd={(c) => update({ characters: [...movie.characters, c] })} />
            </SpoilerGate>
          )}
        </section>

        {/* THEMES */}
        <section ref={setRef("themes")} style={{ padding: "48px 0", borderTop: "1px solid var(--line)" }}>
          <SectionHeading eyebrow="My Analysis" title="Themes" icon={ListTree} />
          {movie.themes.length === 0 ? (
            <EmptyState text="No themes have been recorded yet." action={<AddThemeForm onAdd={(t) => update({ themes: [...movie.themes, t] })} />} />
          ) : (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px,1fr))", gap: 14, marginBottom: 16 }}>
                {movie.themes.map((t) => (
                  <ThemeCard
                    key={t.id}
                    theme={t}
                    onUpdate={(next) => update({ themes: movie.themes.map((x) => x.id === t.id ? next : x) })}
                    onDelete={() => update({ themes: movie.themes.filter((x) => x.id !== t.id) })}
                  />
                ))}
              </div>
              <AddThemeForm onAdd={(t) => update({ themes: [...movie.themes, t] })} />
            </>
          )}
        </section>

        {/* SYMBOLISM */}
        <section ref={setRef("symbolism")} style={{ padding: "48px 0", borderTop: "1px solid var(--line)" }}>
          <SectionHeading eyebrow="My Analysis" title="Symbolism" icon={Sparkles} />
          {movie.symbols.length === 0 ? (
            <EmptyState text="No symbols have been traced yet." action={<AddSymbolForm onAdd={(s) => update({ symbols: [...movie.symbols, s] })} />} />
          ) : (
            <SpoilerGate label="Symbol readings reveal plot details">
              <div style={{ display: "flex", flexDirection: "column", gap: 14, marginBottom: 16 }}>
                {movie.symbols.map((s) => (
                  <SymbolCard
                    key={s.id}
                    symbol={s}
                    onUpdate={(next) => update({ symbols: movie.symbols.map((x) => x.id === s.id ? next : x) })}
                    onDelete={() => update({ symbols: movie.symbols.filter((x) => x.id !== s.id) })}
                  />
                ))}
              </div>
              <AddSymbolForm onAdd={(s) => update({ symbols: [...movie.symbols, s] })} />
            </SpoilerGate>
          )}
        </section>

        {/* TIMELINE */}
        <section ref={setRef("timeline")} style={{ padding: "48px 0", borderTop: "1px solid var(--line)" }}>
          <SectionHeading eyebrow="Scene By Scene" title="Movie Timeline" icon={Clock} />
          {movie.timeline.length === 0 ? (
            <EmptyState text="No timeline events yet." action={<AddTimelineForm onAdd={(ev) => update({ timeline: [...movie.timeline, ev] })} />} />
          ) : (
            <SpoilerGate label="Full chronological event list">
              <div>
                {movie.timeline.map((ev, i) => (
                  <TimelineRow
                    key={ev.id}
                    event={ev}
                    index={i}
                    total={movie.timeline.length}
                    onUpdate={(next) => update({ timeline: movie.timeline.map((x) => x.id === ev.id ? next : x) })}
                    onDelete={() => update({ timeline: movie.timeline.filter((x) => x.id !== ev.id) })}
                    onMove={(dir) => {
                      const arr = [...movie.timeline];
                      const j = i + dir;
                      if (j < 0 || j >= arr.length) return;
                      [arr[i], arr[j]] = [arr[j], arr[i]];
                      update({ timeline: arr });
                    }}
                  />
                ))}
              </div>
              <AddTimelineForm onAdd={(ev) => update({ timeline: [...movie.timeline, ev] })} />
            </SpoilerGate>
          )}
        </section>

        {/* QUESTIONS & ANSWERS */}
        <section ref={setRef("questions")} style={{ padding: "48px 0", borderTop: "1px solid var(--line)" }}>
          <SectionHeading eyebrow="The Heart Of The Archive" title="Questions & Answers" icon={HelpCircle} />
          {movie.questions.length === 0 ? (
            <EmptyState text="You haven't recorded any questions about this movie yet." action={<AddQuestionForm onAdd={(q) => update({ questions: [...movie.questions, q] })} />} />
          ) : (
            <>
              <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 24 }}>
                {movie.questions.map((q) => (
                  <QuestionCard
                    key={q.id}
                    q={q}
                    onUpdate={(next) => update({ questions: movie.questions.map((x) => x.id === q.id ? next : x) })}
                    onDelete={() => update({ questions: movie.questions.filter((x) => x.id !== q.id) })}
                  />
                ))}
              </div>
              <AddQuestionForm onAdd={(q) => update({ questions: [...movie.questions, q] })} />
            </>
          )}
        </section>

        {/* INTERPRETATIONS */}
        <section ref={setRef("interpretations")} style={{ padding: "48px 0", borderTop: "1px solid var(--line)" }}>
          <SectionHeading eyebrow="Reading Between The Frames" title="Interpretations" icon={Flame} />
          {movie.interpretations.length === 0 ? (
            <EmptyState text="No interpretations recorded yet." action={<AddInterpretationForm onAdd={(it) => update({ interpretations: [...movie.interpretations, it] })} />} />
          ) : (
            <SpoilerGate label="Interpretations discuss the full plot">
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px,1fr))", gap: 16, marginBottom: 16 }}>
                {movie.interpretations.map((it) => (
                  <InterpretationCard
                    key={it.id}
                    interp={it}
                    onUpdate={(next) => update({ interpretations: movie.interpretations.map((x) => x.id === it.id ? next : x) })}
                    onDelete={() => update({ interpretations: movie.interpretations.filter((x) => x.id !== it.id) })}
                  />
                ))}
              </div>
              <AddInterpretationForm onAdd={(it) => update({ interpretations: [...movie.interpretations, it] })} />
            </SpoilerGate>
          )}
        </section>

        {/* NOTES + RATING */}
        <section ref={setRef("notes")} style={{ padding: "48px 0 80px", borderTop: "1px solid var(--line)" }}>
          <SectionHeading eyebrow="My Own Words" title="Personal Notes & Rating" icon={Gauge} />

          <RatingPanel movie={movie} setRating={setRating} update={update} />

          <div style={{ marginTop: 40 }}>
            <div className="eyebrow" style={{ marginBottom: 14 }}>Free-Form Notes</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 18 }}>
              {movie.notes.length === 0 && (
                <p className="mono" style={{ fontSize: 12, color: "var(--ink-faint)" }}>No notes yet — the first thought is often the best one.</p>
              )}
              {movie.notes.map((n) => (
                <NoteCard
                  key={n.id}
                  note={n}
                  onUpdate={(next) => update({ notes: movie.notes.map((x) => x.id === n.id ? next : x) })}
                  onDelete={() => update({ notes: movie.notes.filter((x) => x.id !== n.id) })}
                />
              ))}
            </div>
            <AddNoteForm onAdd={(note) => update({ notes: [note, ...movie.notes] })} />
          </div>

          <div style={{ marginTop: 48, textAlign: "right" }}>
            <button
              className="btn"
              onClick={() => {
                if (window.confirm && window.confirm("Reset all notes, ratings, and questions for this movie? This does not delete the movie itself.")) {
                  update({
                    favorite: false, watchDate: "", watchPlatform: "",
                    rating: { overall: null, story: null, atmosphere: null, characters: null, horror: null, acting: null, symbolism: null, ending: null, rewatchability: null },
                    recommend: null, rewatch: null, notes: [], questions: [],
                  });
                }
              }}
            >
              <RotateCcw size={12} /> Reset my data for this movie
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

/* ============================================================
   QUESTIONS DASHBOARD — scans every movie in the archive
   ============================================================ */

function QuestionsDashboard({ movies, goToMovie }) {
  const rows = [];
  movies.forEach((m) => {
    (m.questions || []).forEach((q) => rows.push({ movie: m, question: q.question, status: q.status, id: q.id }));
  });

  return (
    <div style={{ maxWidth: 900, margin: "0 auto", padding: "56px 24px 80px" }}>
      <SectionHeading eyebrow="Across The Archive" title="Unanswered Questions" icon={HelpCircle} />
      <p style={{ color: "var(--ink-dim)", fontSize: 14, lineHeight: 1.6, maxWidth: 600, marginBottom: 32 }}>
        Every open thread I've logged, in one place, so I can come back and revisit a theory whenever something new occurs to me.
      </p>
      {rows.length === 0 ? (
        <EmptyState text="No questions logged yet. Open a movie and add one." />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {rows.map((r, i) => (
            <button key={i} onClick={() => goToMovie(r.movie.id)} className="panel" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, padding: "16px 18px", width: "100%", textAlign: "left" }}>
              <div>
                <div className="eyebrow" style={{ marginBottom: 5 }}>{r.movie.title}</div>
                <div style={{ fontSize: 14.5 }}>{r.question}</div>
              </div>
              <StatusPill status={r.status} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ============================================================
   MOVIES LIBRARY
   ============================================================ */

function MoviesPage({ movies, goToMovie, onAddMovie }) {
  const [query, setQuery] = useState("");
  const [genreFilter, setGenreFilter] = useState("All");
  const [sortBy, setSortBy] = useState("recent");
  const [favOnly, setFavOnly] = useState(false);

  const allGenres = useMemo(() => ["All", ...new Set(movies.flatMap((m) => m.genres || []))], [movies]);

  const filtered = useMemo(() => {
    let list = movies.filter((m) => {
      if (favOnly && !m.favorite) return false;
      if (genreFilter !== "All" && !(m.genres || []).includes(genreFilter)) return false;
      if (query) {
        const haystack = [m.title, m.originalTitle, m.director, ...(m.genres || []), ...(m.tags || [])].filter(Boolean).join(" ").toLowerCase();
        if (!haystack.includes(query.toLowerCase())) return false;
      }
      return true;
    });
    list = [...list].sort((a, b) => {
      if (sortBy === "az") return a.title.localeCompare(b.title);
      if (sortBy === "year") return (Number(b.year) || 0) - (Number(a.year) || 0);
      if (sortBy === "rating") return (b.rating?.overall || 0) - (a.rating?.overall || 0);
      return 0; // recent = collection order (newest additions first)
    });
    return list;
  }, [movies, query, genreFilter, sortBy, favOnly]);

  return (
    <div style={{ maxWidth: 1180, margin: "0 auto", padding: "56px 24px 80px" }}>
      <SectionHeading eyebrow="The Collection" title="Movie Library" icon={LibraryBig} action={<button className="btn btn-gold" onClick={onAddMovie}><Plus size={13} /> Add Movie</button>} />

      {movies.length === 0 ? (
        <EmptyState text="Your archive is empty. Log your first film to get started." action={<button className="btn btn-gold" onClick={onAddMovie}><Plus size={13} /> Add Movie</button>} />
      ) : (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 28, alignItems: "center" }}>
            <div style={{ position: "relative", flex: "1 1 220px" }}>
              <Search size={13} style={{ position: "absolute", left: 10, top: 11, color: "var(--ink-faint)" }} />
              <input className="field" style={{ paddingLeft: 30 }} placeholder="Search title, director, genre, tags…" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <select className="field" style={{ width: 150 }} value={genreFilter} onChange={(e) => setGenreFilter(e.target.value)}>
              {allGenres.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <select className="field" style={{ width: 170 }} value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
              <option value="recent">Recently added</option>
              <option value="az">Alphabetical</option>
              <option value="year">Year</option>
              <option value="rating">Highest rated</option>
            </select>
            <button className={`btn ${favOnly ? "btn-active" : ""}`} onClick={() => setFavOnly((v) => !v)}>
              <Heart size={13} /> Favorites
            </button>
          </div>

          {filtered.length === 0 ? (
            <div className="panel" style={{ padding: 40, textAlign: "center" }}>
              <div className="display" style={{ fontSize: 18, marginBottom: 6 }}>No entries match</div>
              <p style={{ color: "var(--ink-faint)", fontSize: 13 }}>Adjust the filters, or log a new film to grow the archive.</p>
            </div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px,1fr))", gap: 20 }}>
              {filtered.map((m) => {
                const openQ = (m.questions || []).filter((q) => q.status !== "Answered").length;
                return (
                  <button key={m.id} onClick={() => goToMovie(m.id)} style={{ textAlign: "left", background: "none", border: "none", padding: 0 }}>
                    <div style={{ position: "relative" }}>
                      <PosterArt title={m.title} posterUrl={m.poster} />
                      {m.favorite && (
                        <div style={{ position: "absolute", top: 8, right: 8 }}>
                          <Heart size={16} fill="var(--burgundy)" color="var(--burgundy)" />
                        </div>
                      )}
                    </div>
                    <div style={{ padding: "10px 2px" }}>
                      <div className="display" style={{ fontSize: 15.5, lineHeight: 1.25 }}>{m.title}</div>
                      <div className="mono" style={{ fontSize: 10, color: "var(--ink-faint)", marginTop: 4 }}>
                        {m.year || "—"} · {m.rating?.overall != null ? `${m.rating.overall}/10` : "Unrated"}
                      </div>
                      {openQ > 0 && (
                        <div className="mono" style={{ fontSize: 10, color: "var(--teal)", marginTop: 3 }}>
                          {openQ} open question{openQ > 1 ? "s" : ""}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ============================================================
   HOME
   ============================================================ */

function HomePage({ movies, goToMovie, setView, onAddMovie }) {
  const featured = movies[0] || null;
  const favGenres = useMemo(() => {
    const tally = {};
    movies.forEach((m) => (m.genres || []).forEach((g) => (tally[g] = (tally[g] || 0) + 1)));
    return Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([g]) => g);
  }, [movies]);
  const thisYear = new Date().getFullYear();

  const favoritesCount = movies.filter((m) => m.favorite).length;
  const withAnalysis = movies.filter((m) =>
    (m.characters?.length || 0) + (m.themes?.length || 0) + (m.symbols?.length || 0) + (m.questions?.length || 0) + (m.interpretations?.length || 0) > 0
  ).length;
  const unanswered = movies.reduce((acc, m) => acc + (m.questions || []).filter((q) => q.status !== "Answered").length, 0);
  const openThreadMovies = movies.filter((m) => (m.questions || []).some((q) => q.status !== "Answered"));

  return (
    <div>
      <div style={{ position: "relative", overflow: "hidden" }}>
        <Backdrop />
        <div style={{ maxWidth: 1180, margin: "0 auto", padding: "108px 24px 76px", position: "relative" }}>
          <div className="eyebrow" style={{ marginBottom: 16 }}>Est. {thisYear} · Private Collection</div>
          <h1 className="display" style={{ fontSize: "clamp(38px, 6vw, 64px)", lineHeight: 1.04, maxWidth: 720 }}>
            Ronan's Movie Archive
          </h1>
          <p style={{ color: "var(--ink-dim)", fontSize: 16, maxWidth: 480, marginTop: 18, lineHeight: 1.6 }}>
            A personal archive of films I've watched, analyzed, questioned, and remembered.
          </p>
          <div style={{ display: "flex", gap: 12, marginTop: 32, flexWrap: "wrap" }}>
            {featured && (
              <button className="btn btn-gold" onClick={() => goToMovie(featured.id)}>
                <Compass size={13} /> Enter the Archive
              </button>
            )}
            <button className="btn" onClick={() => setView("movies")}>
              <LibraryBig size={13} /> Browse Library
            </button>
            <button className="btn" onClick={onAddMovie}>
              <Plus size={13} /> Add Movie
            </button>
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 1180, margin: "0 auto", padding: "0 24px 60px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px,1fr))", gap: 1, background: "var(--line)", border: "1px solid var(--line)", marginTop: -34, position: "relative", zIndex: 2 }}>
          {[
            { label: "Movies Watched", value: movies.length },
            { label: "Favorites", value: favoritesCount },
            { label: "Movies With Analysis", value: withAnalysis },
            { label: "Unanswered Questions", value: unanswered },
          ].map((s) => (
            <div key={s.label} style={{ background: "var(--bg-panel)", padding: "20px 18px" }}>
              <div className="display" style={{ fontSize: 32, color: "var(--gold)" }}>{s.value}</div>
              <div className="mono" style={{ fontSize: 10.5, color: "var(--ink-faint)", textTransform: "uppercase", letterSpacing: "0.1em", marginTop: 4 }}>{s.label}</div>
            </div>
          ))}
        </div>

        {movies.length === 0 ? (
          <div style={{ marginTop: 64 }}>
            <EmptyState text="Your archive is empty. Add your first movie to start building it." action={<button className="btn btn-gold" onClick={onAddMovie}><Plus size={13} /> Add Movie</button>} />
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.3fr) minmax(0,1fr)", gap: 40, marginTop: 64 }}>
            <div>
              <SectionHeading eyebrow="Recently Added" title="Continue Exploring" icon={Compass} />
              <button onClick={() => goToMovie(featured.id)} className="panel" style={{ display: "flex", gap: 18, padding: 18, width: "100%", textAlign: "left", alignItems: "center" }}>
                <div style={{ width: 84 }}><PosterArt title={featured.title} posterUrl={featured.poster} /></div>
                <div style={{ flex: 1 }}>
                  <div className="eyebrow" style={{ marginBottom: 6 }}>{featured.year || "—"} · {(featured.genres || []).join(" / ") || "Uncategorized"}</div>
                  <div className="display" style={{ fontSize: 21 }}>{featured.title}</div>
                  {featured.originalTitle && <div style={{ color: "var(--ink-faint)", fontSize: 12.5, fontStyle: "italic", marginTop: 2 }}>{featured.originalTitle}</div>}
                  <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                    {favGenres.slice(0, 3).map((g) => <span key={g} className="mono" style={{ fontSize: 10.5, color: "var(--ink-dim)", border: "1px solid var(--line)", padding: "3px 8px", borderRadius: 2 }}>{g}</span>)}
                  </div>
                </div>
                <ChevronRight size={18} style={{ color: "var(--ink-faint)" }} />
              </button>

              <div style={{ marginTop: 40 }}>
                <SectionHeading eyebrow="Open Threads" title="Movies With Unanswered Questions" icon={HelpCircle} />
                {openThreadMovies.length === 0 ? (
                  <EmptyState text="No open questions right now." />
                ) : (
                  openThreadMovies.map((m) => (
                    <button key={m.id} onClick={() => goToMovie(m.id)} className="panel" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "14px 18px", width: "100%", textAlign: "left", marginBottom: 10 }}>
                      <div>
                        <div className="display" style={{ fontSize: 16 }}>{m.title}</div>
                        <div className="mono" style={{ fontSize: 10.5, color: "var(--ink-faint)", marginTop: 3 }}>
                          {m.questions.filter((q) => q.status !== "Answered").length} open question(s)
                        </div>
                      </div>
                      <ChevronRight size={15} style={{ color: "var(--ink-faint)" }} />
                    </button>
                  ))
                )}
              </div>
            </div>

            <div>
              <SectionHeading eyebrow="At a Glance" title="Favorite Genres" icon={Tag} />
              <div className="panel" style={{ padding: 20 }}>
                {favGenres.length === 0 ? (
                  <p className="mono" style={{ fontSize: 11.5, color: "var(--ink-faint)" }}>No genres recorded yet.</p>
                ) : (
                  favGenres.map((g, i) => (
                    <div key={g} style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: i === favGenres.length - 1 ? 0 : 14 }}>
                      <span className="mono" style={{ fontSize: 10, color: "var(--ink-faint)", width: 18 }}>{String(i + 1).padStart(2, "0")}</span>
                      <span style={{ flex: 1, fontSize: 14 }}>{g}</span>
                      <div style={{ width: 70, height: 3, background: "var(--line)", borderRadius: 2, overflow: "hidden" }}>
                        <div style={{ width: `${Math.max(100 - i * 22, 8)}%`, height: "100%", background: "var(--gold-dim)" }} />
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div style={{ marginTop: 32 }}>
                <SectionHeading eyebrow="Recently Added" title="Latest Analysis" icon={Sparkles} />
                <div className="panel" style={{ padding: 18 }}>
                  <div className="display" style={{ fontSize: 16, marginBottom: 6 }}>{featured.title}</div>
                  <p style={{ fontSize: 12.5, color: "var(--ink-dim)", lineHeight: 1.6, margin: 0 }}>
                    {featured.characters.length} characters documented · {featured.symbols.length} symbols traced · {featured.questions.length} open questions logged.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================
   ROOT APP
   ============================================================ */

export default function App() {
  const [view, setView] = useState("home");
  const [selectedId, setSelectedId] = useState(null);
  const [movies, setMovies] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [movieForm, setMovieForm] = useState(null); // { mode: 'add'|'edit', movie }
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [toast, setToast] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const stored = await loadMoviesFromStorage();
      let list;
      if (!stored) {
        list = SEED_MOVIES;
        await saveMoviesToStorage(list);
      } else {
        list = stored.map(sanitizeMovie);
      }
      if (!cancelled) {
        setMovies(list);
        setSelectedId(list[0]?.id || null);
        setLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const persist = (next) => { saveMoviesToStorage(next); return next; };

  const goToMovie = (id) => {
    setSelectedId(id);
    setView("movie");
    window.scrollTo({ top: 0 });
  };

  const updateMovie = (id, patch) => {
    setMovies((prev) => persist(prev.map((m) => (m.id === id ? { ...m, ...patch } : m))));
  };

  const openAddMovie = () => setMovieForm({ mode: "add", movie: null });
  const openEditMovie = (movie) => setMovieForm({ mode: "edit", movie });
  const closeMovieForm = () => setMovieForm(null);

  const saveMovieForm = (data) => {
    if (movieForm.mode === "add") {
      const id = `${slugify(data.title)}-${Date.now().toString(36)}`;
      const created = emptyMovie({ ...data, id });
      setMovies((prev) => persist([created, ...prev]));
      setToast(`"${data.title}" added to your archive.`);
      closeMovieForm();
      goToMovie(id);
    } else {
      const target = movieForm.movie;
      updateMovie(target.id, { ...data, rating: { ...target.rating, overall: data.rating.overall } });
      setToast(`"${data.title}" updated.`);
      closeMovieForm();
    }
  };

  const requestDeleteMovie = (movie) => setDeleteTarget(movie);
  const confirmDeleteMovie = () => {
    const id = deleteTarget.id;
    const title = deleteTarget.title;
    setMovies((prev) => persist(prev.filter((m) => m.id !== id)));
    setDeleteTarget(null);
    setToast(`"${title}" deleted.`);
    if (selectedId === id) setView("movies");
  };

  const questionCount = movies.reduce((acc, m) => acc + (m.questions || []).filter((q) => q.status !== "Answered").length, 0);
  const selectedMovie = movies.find((m) => m.id === selectedId) || null;

  if (!loaded) {
    return (
      <div className="dossier" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: 480 }}>
        <GlobalStyle />
        <div style={{ textAlign: "center" }}>
          <Film size={22} className="flicker" style={{ color: "var(--gold)", marginBottom: 10 }} />
          <div className="mono" style={{ fontSize: 11, color: "var(--ink-faint)", textTransform: "uppercase", letterSpacing: "0.12em" }}>
            Opening the archive…
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="dossier">
      <GlobalStyle />
      <div className="grain-overlay" />
      <NavBar view={view === "movie" ? "movie" : view} setView={setView} questionCount={questionCount} onAddMovie={openAddMovie} />

      {view === "home" && <HomePage movies={movies} goToMovie={goToMovie} setView={setView} onAddMovie={openAddMovie} />}
      {view === "movies" && <MoviesPage movies={movies} goToMovie={goToMovie} onAddMovie={openAddMovie} />}
      {view === "questions" && <QuestionsDashboard movies={movies} goToMovie={goToMovie} />}
      {view === "movie" && selectedMovie && (
        <MovieDetailPage
          movie={selectedMovie}
          updateMovie={(patch) => updateMovie(selectedMovie.id, patch)}
          onEdit={() => openEditMovie(selectedMovie)}
          onDelete={() => requestDeleteMovie(selectedMovie)}
        />
      )}
      {view === "movie" && !selectedMovie && (
        <div style={{ padding: "80px 24px", textAlign: "center" }}>
          <div className="display" style={{ fontSize: 20, marginBottom: 14 }}>Movie not found.</div>
          <button className="btn btn-gold" onClick={() => setView("movies")}>Back to Library</button>
        </div>
      )}

      {movieForm && (
        <Modal title={movieForm.mode === "add" ? "Add Movie" : `Edit ${movieForm.movie.title}`} onClose={closeMovieForm} wide>
          <MovieForm initial={movieForm.movie} onSave={saveMovieForm} onCancel={closeMovieForm} />
        </Modal>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Delete this movie?"
          message={`Are you sure you want to permanently delete "${deleteTarget.title}" and all of its analysis?`}
          confirmLabel="Delete Movie"
          danger
          onConfirm={confirmDeleteMovie}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {toast && (
        <div style={{ position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)", zIndex: 1200 }}>
          <div className="panel mono" style={{ padding: "10px 18px", fontSize: 12, color: "var(--gold)", borderColor: "var(--gold-dim)" }}>{toast}</div>
        </div>
      )}

      <div style={{ borderTop: "1px solid var(--line)", padding: "28px 24px", textAlign: "center" }}>
        <div className="mono" style={{ fontSize: 10, color: "var(--ink-faint)", letterSpacing: "0.1em" }}>
          MY MOVIE ARCHIVE · {movies.length} FILM{movies.length === 1 ? "" : "S"} LOGGED · CHANGES SAVE AUTOMATICALLY
        </div>
      </div>
    </div>
  );
}
