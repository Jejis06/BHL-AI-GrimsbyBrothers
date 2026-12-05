/**
 * Tłumacz (agent na telefonie, tryb kryzysowy).
 *
 * Wypowiedź pacjenta („nie wiem, boję się”, „chyba szedłem do Ewy”) → INTENCJA z zamkniętej listy
 * → 2–4 duże, klikane OPCJE (dom, cel zadania, znane miejsce, telefon/SMS, karta ICE).
 * Model nie generuje tekstu: klasyfikuje (polski model embeddingowy lub słowa kluczowe), a opcje buduje kod.
 *
 * Klasyfikatory, od najlepszego:
 *  1. EmbeddingIntentClassifier — wektory z lokalnego modelu (np. sdadas/mmlw-e5-small przez llama.rn),
 *     k-NN po przykładowych zdaniach (INTENT_EXAMPLES), próg pewności → "unknown".
 *  2. classifyIntentKeywords — słowa kluczowe, zawsze dostępne (bez modelu).
 */
import type { AgentContext, Place, Profile } from "../schema";
import { haversineM, nearestPlace } from "../geo";
import { normalizePl } from "../text";
import { resolveActiveTask } from "../tools/impl";

// ---------- intencje ----------

export const INTENTS = ["go_home", "go_place", "contact", "scared", "lost", "ok", "unknown"] as const;
/**
 * go_home — chce wrócić do domu · go_place — chce iść do konkretnego miejsca (cel, Ewa, apteka)
 * contact — chce zadzwonić / napisać do bliskich · scared — boi się, panika · lost — nie wie, gdzie jest / po co wyszedł
 * ok — wie, dokąd idzie, wszystko w porządku · unknown — nie rozumiemy (pokazujemy wszystkie opcje)
 */
export type Intent = (typeof INTENTS)[number];

export interface IntentResult {
  intent: Intent;
  /** 0–1 */
  confidence: number;
  /** Miejsce wymienione w wypowiedzi (go_place), jeśli rozpoznane. */
  placeId?: string;
  /** Kontakt wymieniony w wypowiedzi (contact), jeśli rozpoznany. */
  contactId?: string;
  method: "embedding" | "keywords" | "llm";
  /** Wyniki dla wszystkich intencji (do testów i dziennika). */
  scores?: Partial<Record<Intent, number>>;
  latencyMs?: number;
}

/**
 * Przykładowe wypowiedzi dla klasyfikatora embeddingowego (few-shot k-NN).
 * Celowo potoczne, krótkie, z błędami i bez polskich znaków — tak mówią i piszą ludzie w stresie.
 */
export const INTENT_EXAMPLES: Record<Exclude<Intent, "unknown">, readonly string[]> = {
  go_home: [
    "chcę wrócić do domu",
    "zaprowadź mnie do domu",
    "jak dojść do domu",
    "wracam do siebie",
    "gdzie jest mój dom",
    "chce do domu",
    "prowadź do domu",
    "którędy do domu",
    "chcę już iść do mieszkania",
    "zabierz mnie do domu",
  ],
  go_place: [
    "idę do Ewy",
    "chyba szedłem do lekarza",
    "muszę iść do apteki",
    "zmieniłem zdanie, idę najpierw do Ewy",
    "prowadź mnie do przychodni",
    "szedłem na bazarek",
    "gdzie jest kościół",
    "chcę iść do parku",
    "miałem być u lekarza",
    "idę na zakupy",
  ],
  contact: [
    "zadzwoń do córki",
    "chcę zadzwonić do Anny",
    "napisz do syna",
    "połącz mnie z córką",
    "niech ktoś po mnie przyjdzie",
    "zadzwoń do kogoś",
    "chce porozmawiać z Anią",
    "daj znać rodzinie",
    "wyślij wiadomość do córki",
    "potrzebuję kogoś z rodziny",
  ],
  scared: [
    "boję się",
    "nie wiem, boję się",
    "pomocy",
    "ratunku",
    "jestem przerażony",
    "coś jest nie tak, boję się",
    "panikuję",
    "serce mi wali, boje sie",
    "nie dam rady",
    "jest mi bardzo źle",
  ],
  lost: [
    "nie wiem, gdzie jestem",
    "po co ja tu przyszedłem",
    "nie pamiętam, dokąd idę",
    "zgubiłem się",
    "nie poznaję tej ulicy",
    "gdzie ja jestem",
    "co ja tu robię",
    "nie wiem, co mam robić",
    "nie pamietam po co wyszedlem",
    "nie wiem gdzie isc",
  ],
  ok: [
    "wszystko w porządku",
    "tak, pamiętam",
    "wiem, dokąd idę",
    "idę, gdzie trzeba",
    "dam sobie radę",
    "nic mi nie jest",
    "tak tak, wszystko dobrze",
    "pamietam, spokojnie",
    "jest ok",
    "wiem co robię",
  ],
};

// ---------- encje w wypowiedzi (miejsca, kontakty) ----------

const PLACE_KIND_WORDS: Partial<Record<Place["kind"], RegExp>> = {
  home: /\bdom|\bmieszkan|do siebie/,
  clinic: /lekarz|doktor|\bdr\b|przychodni/,
  church: /kosciol|msz[aey]/,
  park: /\bpark/,
};

/** Miejsce wymienione w wypowiedzi: nazwa, rodzaj („lekarz” → przychodnia) albo imię znajomego („do Ewy”). */
export function placeMentioned(text: string, profile: Profile): Place | undefined {
  const t = normalizePl(text);
  const words = t.split(/[^a-z0-9]+/).filter(Boolean);
  const stemHit = (w: string) => {
    const n = normalizePl(w);
    if (n.length < 3) return false;
    const p = n.length <= 4 ? n.slice(0, n.length - 1) : n.slice(0, Math.max(4, n.length - 2));
    return words.some((x) => x.startsWith(p) && (n.length > 4 || x.length <= n.length + 2));
  };
  // imię znajomego → jego miejsce (kind friend, nazwa zawiera rdzeń imienia)
  for (const c of profile.contacts) {
    const first = c.name.split(/\s+/)[0] ?? "";
    if (!stemHit(first)) continue;
    const stem = normalizePl(first).slice(0, 2);
    const pl = profile.places.find((p) => p.kind === "friend" && normalizePl(p.name).split(/\s+/).some((w) => w.startsWith(stem)));
    if (pl) return pl;
  }
  for (const p of profile.places) {
    if (p.kind !== "home" && p.name.split(/\s+/).some((w) => w.length >= 5 && stemHit(w))) return p;
  }
  for (const p of profile.places) if (PLACE_KIND_WORDS[p.kind]?.test(t)) return p;
  if (/aptek/.test(t)) return profile.places.find((p) => /aptek/i.test(p.name));
  if (/bazar|targ|zakup/.test(t)) return profile.places.find((p) => /bazar|targ/i.test(p.name));
  return undefined;
}

/** Kontakt wymieniony w wypowiedzi: imię albo relacja („córka”). */
export function contactMentioned(text: string, profile: Profile): Profile["contacts"][number] | undefined {
  const t = normalizePl(text);
  const words = t.split(/[^a-z0-9]+/).filter(Boolean);
  for (const c of profile.contacts) {
    const first = normalizePl(c.name.split(/\s+/)[0] ?? "");
    const rel = normalizePl(c.relation);
    const firstStem = first.slice(0, Math.max(2, Math.min(4, first.length - 1)));
    const relStem = rel.slice(0, Math.max(3, rel.length - 2));
    if (words.some((w) => (first.length >= 3 && w.startsWith(firstStem)) || (rel.length >= 3 && w.startsWith(relStem)))) return c;
  }
  return undefined;
}

// ---------- klasyfikator: słowa kluczowe (zawsze działa) ----------

const KEYWORDS: [Intent, RegExp][] = [
  ["scared", /(boj|boi sie|pomocy|ratunku|przeraz|panik|serce mi|nie dam rady|zle mi|jest mi zle)/],
  ["lost", /(gdzie jestem|gdzie ja jestem|zgubil|nie poznaj|po co (ja )?(tu|wyszed)|co ja tu|nie pamiet|nie wiem gdzie|nie wiem co)/],
  ["contact", /(zadzwon|polacz|napisz|wiadomosc|sms|telefon|niech ktos|rodzin|corka|corki|corke|syn)/],
  ["go_home", /(do domu|domu|do siebie|do mieszkania)/],
  ["go_place", /(ide do|ide na|isc do|szedl|prowadz|lekarz|aptek|bazar|kosciol|park|przychodni|zakup)/],
  ["ok", /(w porzadku|pamietam|wiem dokad|dam sobie rade|nic mi nie|wszystko dobrze|jest ok|spokojnie)/],
];

/** Klasyfikacja słowami kluczowymi — fallback bez modelu i punkt odniesienia w testach. */
export function classifyIntentKeywords(text: string, profile: Profile): IntentResult {
  const t = normalizePl(text).trim();
  const base = { method: "keywords" as const };
  if (!t) return { intent: "unknown", confidence: 0, ...base };
  // „nie wiem, boję się” → scared ma pierwszeństwo przed lost; „nie pamiętam” → lost, nie ok
  for (const [intent, re] of KEYWORDS) {
    if (intent === "ok" && /nie pamiet|nie wiem/.test(t)) continue;
    if (!re.test(t)) continue;
    const res: IntentResult = { intent, confidence: 0.6, ...base };
    return withEntities(res, text, profile);
  }
  return { intent: "unknown", confidence: 0, ...base };
}

function withEntities(res: IntentResult, text: string, profile: Profile): IntentResult {
  const out = { ...res };
  if (out.intent === "go_place" || out.intent === "go_home") {
    const pl = placeMentioned(text, profile);
    if (pl?.kind === "home") out.intent = "go_home";
    else if (pl) out.placeId = pl.id;
  }
  if (out.intent === "contact") {
    const c = contactMentioned(text, profile);
    if (c) out.contactId = c.id;
  }
  return out;
}

// ---------- klasyfikator: embeddingi (polski model lokalny) ----------

/** Lokalny model embeddingowy (np. llama.rn z mmlw-e5-small GGUF). Implementacje w aplikacjach. */
export interface EmbeddingProvider {
  readonly id: string;
  /** Zwraca znormalizowane (lub nie) wektory dla tekstów, w tej samej kolejności. */
  embed(texts: readonly string[]): Promise<number[][]>;
}

export interface EmbeddingClassifierOptions {
  examples?: Record<Exclude<Intent, "unknown">, readonly string[]>;
  /** Prefiks wymagany przez modele E5 (mmlw-e5-small): "query: ". */
  prefix?: string;
  /** k najbliższych przykładów głosujących. */
  k?: number;
  /** Minimalne podobieństwo najlepszego przykładu; niżej → "unknown". */
  minSimilarity?: number;
  /** Minimalna przewaga zwycięskiej intencji nad drugą (suma podobieństw w k-NN, znormalizowana). */
  minMargin?: number;
  /**
   * Wyższy próg dla „ok”: pomyłka „ok” u zagubionej osoby jest groźna (mogłaby uciszyć pomoc),
   * więc „ok” musi wygrać wyraźnie, inaczej → „unknown” (pełny zestaw przycisków).
   */
  okMinConfidence?: number;
}

export function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/**
 * Klasyfikator k-NN na embeddingach: przykłady osadzane raz (init), wypowiedź porównywana kosinusowo.
 * Brak pewności → "unknown", a aplikacja pokazuje pełny zestaw opcji (nigdy nie zgadujemy celu).
 */
export class EmbeddingIntentClassifier {
  private bank: { intent: Exclude<Intent, "unknown">; vec: number[] }[] = [];
  private readonly opts: Required<EmbeddingClassifierOptions>;

  constructor(
    private readonly provider: EmbeddingProvider,
    opts: EmbeddingClassifierOptions = {},
  ) {
    this.opts = {
      examples: opts.examples ?? INTENT_EXAMPLES,
      prefix: opts.prefix ?? "query: ",
      k: opts.k ?? 5,
      minSimilarity: opts.minSimilarity ?? 0.8,
      minMargin: opts.minMargin ?? 0.05,
      okMinConfidence: opts.okMinConfidence ?? 0.8,
    };
  }

  get ready(): boolean {
    return this.bank.length > 0;
  }

  async init(): Promise<void> {
    const entries = (Object.entries(this.opts.examples) as [Exclude<Intent, "unknown">, readonly string[]][]).flatMap(([intent, xs]) =>
      xs.map((x) => ({ intent, text: x })),
    );
    const vecs = await this.provider.embed(entries.map((e) => this.opts.prefix + e.text));
    this.bank = entries.map((e, i) => ({ intent: e.intent, vec: vecs[i]! }));
  }

  async classify(text: string, profile: Profile): Promise<IntentResult> {
    const started = Date.now();
    if (!text.trim()) return { intent: "unknown", confidence: 0, method: "embedding", latencyMs: 0 };
    if (!this.ready) await this.init();
    const [q] = await this.provider.embed([this.opts.prefix + text]);
    const sims = this.bank.map((b) => ({ intent: b.intent, sim: cosine(q!, b.vec) })).sort((a, b) => b.sim - a.sim);
    const top = sims.slice(0, this.opts.k);
    const votes: Partial<Record<Intent, number>> = {};
    for (const s of top) votes[s.intent] = (votes[s.intent] ?? 0) + s.sim;
    const ranked = (Object.entries(votes) as [Intent, number][]).sort((a, b) => b[1] - a[1]);
    const total = ranked.reduce((n, [, v]) => n + v, 0) || 1;
    const [best, second] = ranked;
    const bestSim = sims[0]?.sim ?? 0;
    const margin = ((best?.[1] ?? 0) - (second?.[1] ?? 0)) / total;
    const scores = Object.fromEntries(ranked.map(([i, v]) => [i, v / total])) as Partial<Record<Intent, number>>;
    const latencyMs = Date.now() - started;
    if (!best || bestSim < this.opts.minSimilarity || margin < this.opts.minMargin) {
      return { intent: "unknown", confidence: bestSim, method: "embedding", scores, latencyMs };
    }
    if (best[0] === "ok" && best[1] / total < this.opts.okMinConfidence) {
      return { intent: "unknown", confidence: best[1] / total, method: "embedding", scores, latencyMs };
    }
    return withEntities({ intent: best[0], confidence: best[1] / total, method: "embedding", scores, latencyMs }, text, profile);
  }
}

/**
 * Tłumacz w trybie produkcyjnym: model embeddingowy, a gdy nie jest pewny („unknown”) — słowa kluczowe.
 * Bez modelu (nie pobrany, błąd) — same słowa kluczowe. Zawsze zwraca wynik.
 */
export async function classifyIntent(text: string, profile: Profile, clf?: EmbeddingIntentClassifier | null): Promise<IntentResult> {
  if (clf) {
    try {
      const r = await clf.classify(text, profile);
      if (r.intent !== "unknown") return r;
      const kw = classifyIntentKeywords(text, profile);
      return kw.intent !== "unknown" ? { ...kw, ...(r.latencyMs !== undefined ? { latencyMs: r.latencyMs } : {}) } : r;
    } catch {
      // model niedostępny → słowa kluczowe
    }
  }
  return classifyIntentKeywords(text, profile);
}

// ---------- opcje kryzysowe (buduje kod) ----------

export type CrisisOptionKind = "navigate" | "call" | "sms" | "ice" | "calm";

export interface CrisisOption {
  id: string;
  kind: CrisisOptionKind;
  /** Krótki napis na dużym przycisku, np. „Wracam do domu”. */
  label: string;
  /** Cel nawigacji albo kontakt. */
  placeId?: string;
  contactId?: string;
  /** Dlaczego ta opcja (do dziennika i dla opiekuna). */
  reason: string;
  /** Źródła faktów (profile.places[...], profile.tasks[...]). */
  source: string[];
}

export interface CrisisInput {
  profile: Profile;
  context: AgentContext;
  intent?: IntentResult;
  /** Czy jest zasięg (sieć komórkowa). Z zasięgiem kontakt idzie na górę. */
  network: "online" | "offline";
  /** Ile opcji pokazać (2–4). */
  max?: number;
}

/** Miejsca, do których Nawigator może prowadzić: dom i miejsca zatwierdzone przez opiekuna. */
export function navigablePlaces(profile: Profile): Place[] {
  return profile.places.filter((p) => p.kind === "home" || p.confirmed !== false);
}

/**
 * Buduje 2–4 klikane opcje z zamkniętej listy. Kolejność:
 * zasięg + strach/zagubienie/prośba o kontakt → kontakt na górze; potem cel z wypowiedzi albo z aktywnego zadania,
 * najbliższe znane miejsce, dom. „Wracam do domu” jest zawsze (ręczny przycisk w UI też).
 */
export function buildCrisisOptions(input: CrisisInput): CrisisOption[] {
  const { profile, context, intent, network } = input;
  const max = Math.min(4, Math.max(2, input.max ?? 4));
  const home = profile.places.find((p) => p.kind === "home");
  const allowed = new Set(navigablePlaces(profile).map((p) => p.id));
  const first = intent?.contactId ? profile.contacts.find((c) => c.id === intent.contactId) : profile.contacts[0];
  const out: CrisisOption[] = [];
  const push = (o: CrisisOption) => {
    if (!out.some((x) => x.id === o.id)) out.push(o);
  };
  const navigate = (p: Place, reason: string, extra: string[] = []): CrisisOption => ({
    id: `nav:${p.id}`,
    kind: "navigate",
    label: p.kind === "home" ? "Wracam do domu" : `Idę do: ${p.name}`,
    placeId: p.id,
    reason,
    source: [`profile.places[${p.id}]`, ...extra],
  });
  const contact = (): CrisisOption | null =>
    first
      ? network === "online"
        ? { id: `call:${first.id}`, kind: "call", label: `Zadzwoń do: ${first.name.split(" ")[0]}`, contactId: first.id, reason: "jest zasięg — najszybsza pomoc to bliska osoba", source: [`profile.contacts[${first.id}]`] }
        : { id: `sms:${first.id}`, kind: "sms", label: `Wiadomość do: ${first.name.split(" ")[0]}`, contactId: first.id, reason: "brak zasięgu — wiadomość wyjdzie, gdy wróci sieć", source: [`profile.contacts[${first.id}]`] }
      : null;

  const kind = intent?.intent ?? "unknown";
  const urgent = kind === "scared" || kind === "lost" || kind === "contact";
  if (urgent && network === "online") {
    const c = contact();
    if (c) push(c);
  }
  if (kind === "go_home" && home) push(navigate(home, "pacjent chce wrócić do domu"));
  if (intent?.placeId && allowed.has(intent.placeId)) {
    const p = profile.places.find((x) => x.id === intent.placeId)!;
    push(navigate(p, "pacjent wymienił to miejsce"));
  }
  const task = resolveActiveTask(profile, context);
  const taskPlace = task?.placeId ? profile.places.find((p) => p.id === task.placeId) : undefined;
  if (taskPlace && allowed.has(taskPlace.id) && kind !== "go_home") push(navigate(taskPlace, `cel zadania: ${task!.title}`, [`profile.tasks[${task!.id}]`]));
  if (kind === "scared" || kind === "unknown") push({ id: "calm", kind: "calm", label: "Nie wiem — pomóż mi", reason: "spokojny komunikat i karta ICE", source: [] });
  if (home) push(navigate(home, "dom jest zawsze dostępny"));
  if (context.location) {
    const candidates = navigablePlaces(profile).filter((p) => p.kind !== "home");
    const n = nearestPlace(candidates, context.location);
    if (n && haversineM(n.place, context.location) < 1500) push(navigate(n.place, `najbliższe znane miejsce (${Math.round(n.distanceM)} m)`));
  }
  if (!urgent || network === "offline") {
    const c = contact();
    if (c) push(c);
  }
  push({ id: "ice", kind: "ice", label: "Pokaż kartę ICE", reason: "dane dla przechodnia lub służb", source: ["profile.identity", "profile.medical"] });
  return out.slice(0, max);
}
