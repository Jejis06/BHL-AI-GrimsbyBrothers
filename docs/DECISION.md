# Model decyzyjny: „LLM proponuje, kod decyduje”

Instrukcja integracji dla agenta osoby A (mobile). Źródło prawdy: `docs/SPEC.md` §1 (zasady), §4 (akcje), §5 (interpreter odpowiedzi), §6 (drabina), §7 (LLM). Kod: `packages/core/src/decision/index.ts`, testy: `packages/core/test/decision.test.ts`.

## Zasada

Drabina eskalacji L0–L4 działa **w 100% bez LLM**. Bazę zawsze liczy deterministyczne `nextEscalation`. LLM tylko proponuje lepszy krok, a czysta funkcja `guardDecision` przyjmuje go albo odrzuca w granicach, które wyznacza kod. Gdy model się ładuje, ma timeout, zwróci zły JSON albo aplikacja jest w tle, wynik jest identyczny z bazą.

## Przepływ

```mermaid
flowchart TD
  A[Wyzwalacz T1–T5<br/>odpowiedź pacjenta / tick / sieć] --> B[nextEscalation<br/>baza deterministyczna]
  B --> C{Pierwszy plan<br/>i model gotowy?}
  C -- nie --> G
  C -- tak --> D[requestDecision<br/>llama.rn, timeoutMs]
  D -- null: timeout / zły JSON / błąd --> G
  D -- DecisionProposal --> G[guardDecision<br/>czysta funkcja]
  G --> E[transition.effects<br/>EscalationEffect]
  G --> F[confirmations<br/>akcje do potwierdzenia]
  G --> L[transition.events<br/>do dziennika]
  E --> UI[UI / TTS / telefon / karta ICE]
  F --> Dlg[Dialog „Zgadza się?”<br/>→ applyAction / call]
  L --> Log[(dziennik append-only)]
  Dlg --> Log
```

W tle (iOS: LLM nie działa w tle, SPEC §6) gałąź `nie` jest jedyną: `guardDecision(state, input, null, …)` albo bezpośrednio `nextEscalation`.

## Publiczne API (`@kotwica/core`)

```ts
// schemat odpowiedzi modelu
const LLMDecisionSchema: z.ZodObject<…>;
type LLMDecision = {
  answerClass?: PatientAnswerClass;          // remembers | forgot | confused | changed_plan | no_answer
  distress: boolean;
  nextLevel: EscalationLevel;                // 0..4
  actions: Action[];                          // whitelist z ActionSchema
  say: string;                                // ≤ 400 znaków
  confidence: number;                         // 0..1
  reason: string;
  citations: string[];
};
const LLM_DECISION_JSON_SCHEMA: JsonSchema;        // pełny (unia akcji)
const LLM_DECISION_LOOSE_JSON_SCHEMA: JsonSchema;  // luźny, domyślny dla małych modeli/GBNF
interface RawLLMDecision extends Omit<LLMDecision, "actions"> { actions: unknown[] }
function parseLLMDecision(text: string): RawLLMDecision | null;

// kontekst i prompt
interface DecisionContext {
  profile: Profile;
  state: EscalationState;
  input: EscalationInput;
  context: AgentContext;          // now, location, activeTaskId, detour, network
  base?: EscalationOutput;        // wynik nextEscalation, żeby nie liczyć dwa razy
  answerText?: string;            // dosłowna odpowiedź pacjenta
  escalation?: EscalationOptions;
}
function buildDecisionPrompt(ctx: DecisionContext): ChatMessage[];   // [system, user], PL

// wywołanie modelu: nigdy nie rzuca, przy każdym problemie null
interface RequestDecisionOptions {
  timeoutMs: number;
  temperature?: number;     // domyślnie 0.2
  maxTokens?: number;       // domyślnie 220
  strictSchema?: boolean;   // domyślnie false (luźny schemat)
  onEvent?: (e: Event) => void;  // zdarzenie llm_call (ok / timeout / błąd)
}
interface DecisionProposal { decision: RawLLMDecision; provider: LLMProviderId; model?: string; latencyMs: number }
function requestDecision(provider: LLMProvider, ctx: DecisionContext, opts: RequestDecisionOptions): Promise<DecisionProposal | null>;

// strażnik: czysta funkcja
interface GuardResult {
  accepted: boolean;               // false → transition = baza
  transition: EscalationOutput;    // { state, effects, events } — to wykonujesz
  rejectedReason?: string;
  base: EscalationOutput;
  say: string;                     // tekst, który trafił do efektów
  sayFromModel: boolean;
  citations: string[];
  confirmations: Action[];         // wymagają potwierdzenia — NIE wykonuj automatycznie
  autoActions: Action[];           // zwalidowane, bez potwierdzenia, nie-efekty (np. add_detour do znanego miejsca)
  rejectedActions: { action: unknown; reason: string }[];
  notes: string[];
}
function guardDecision(
  state: EscalationState, input: EscalationInput, proposal: DecisionProposal | null,
  profile: Profile, now: string, opts?: { base?: EscalationOutput; escalation?: EscalationOptions },
): GuardResult;

// pomocnicze (eksportowane z escalation)
function escalationEffects(state: EscalationState, profile: Profile): EscalationEffect[];
function transitionTo(from, to, reason, profile, now, opts?): EscalationOutput;
const NO_NETWORK_L3_REASON: string;
const DECISION_MIN_CONFIDENCE = 0.5, DECISION_LOWER_MIN_CONFIDENCE = 0.7, DISTRESS_MIN_LEVEL = 3;
function checkSayCitations(say, citations, profile): { ok: true } | { ok: false; reason: string };
```

Nowe typy zdarzeń: `decision_proposed`, `decision_accepted`, `decision_rejected`.

### Przykład wywołania (mobile)

```ts
import {
  classifyAnswerHeuristic, guardDecision, nextEscalation, requestDecision,
  type EscalationInput, type EscalationState, type Event,
} from "@kotwica/core";
import { getActiveProvider, getLlmState } from "./llm/llmService";

async function onPatientAnswer(state: EscalationState, text: string, appForeground: boolean) {
  const now = nowIso();                                    // ISO z lokalnym offsetem
  const input: EscalationInput = { type: "answer", answer: classifyAnswerHeuristic(text), now };
  const base = nextEscalation(state, input, profile);      // zawsze, bez LLM

  const events: Event[] = [];
  const canAsk = appForeground && getLlmState().status === "ready";
  const proposal = canAsk
    ? await requestDecision(getActiveProvider(), { profile, state, input, base, context: agentContext(now), answerText: text },
        { timeoutMs: DECISION_TIMEOUT_MS, onEvent: (e) => events.push(e) })
    : null;

  const g = guardDecision(state, input, proposal, profile, now, { base });

  saveState(g.transition.state);
  appendEvents([...events, ...g.transition.events]);       // czarna skrzynka
  for (const effect of g.transition.effects) renderEffect(effect);   // UI / TTS / ICE / telefon
  for (const action of g.confirmations) await askToConfirm(action);  // confirmationPrompt + applyAction
}
```

Dla wyzwalacza / ticka / zmiany sieci tak samo, tylko `input` to `{ type: "trigger", firing, now }`, `{ type: "tick", now }`, `{ type: "network", online, now }`. W tle: `const out = nextEscalation(state, input, profile)` i wykonujesz `out.effects` / `out.events`.

## Reguły strażnika (co kod gwarantuje)

| Sytuacja | Wynik |
|---|---|
| `proposal == null` (model niegotowy, timeout, zły JSON, tło) | baza, bez dodatkowych zdarzeń |
| `confidence < 0.5` | baza + `decision_rejected` |
| model podnosi poziom ponad bazę | przyjęte |
| `distress: true` | co najmniej L3 |
| model obniża poziom | tylko o 1, tylko z `confidence ≥ 0.7`, tylko po odpowiedzi pacjenta (`input.type === "answer"`, nie `no_answer`) |
| obniżenie przy T4 (noc), przy „brak sieci na L3 → L4”, przy distress | zawsze odrzucone (cała propozycja) |
| `snooze_monitoring` | tylko gdy ostatecznie L0, nie przy T4 / distress, przycięty do `thresholds.snoozeMin` |
| akcja spoza whitelisty / zła względem profilu | odrzucona (`rejectedActions`, `action_rejected`), reszta propozycji zostaje |
| akcja z `requiresConfirmation` (create_task, update_task_status, call_contact, add_detour do nieznanego miejsca) | `confirmations` — tylko propozycja |
| `escalate` | traktowane jak propozycja poziomu |
| `show_ice_card` / `speak` | dopisane do efektów (`speak` tylko z cytowaniami) |
| fakt w `say` bez cytowania albo zmyślone źródło | `say` odrzucone, zostaje szablon z drabiny |

## Co robi mobile (osoba A)

1. **Provider `local`**: `LocalLlamaProvider` (llama.rn + Bielik GGUF) już jest na branchu `feat/mobile-llm` w `apps/mobile/src/llm`. Musi obsługiwać `ChatRequest.jsonSchema` (llama.rn `response_format: { type: "json_schema" }`), `temperature`, `maxTokens` i zwracać `latencyMs`.
2. **Wywołuje `requestDecision` tylko wtedy, gdy** aplikacja jest na pierwszym planie (`AppState === "active"`) **i** model ma status `ready`. W każdej innej sytuacji przekazuje `null` do `guardDecision` albo woła tylko `nextEscalation`.
3. **W tle** (geofence, zaplanowane powiadomienia, foreground service na Androidzie) używa wyłącznie `nextEscalation`. Nie ładuje modelu w tle.
4. **Renderuje `EscalationEffect`**: `ask` (pytanie + TTS), `remind` (karta celu), `suggest_route_home` (kafelek „Wróć do domu”), `contact_caregiver` (połączenie / SMS), `queue_message` (kolejka offline), `show_ice_card` (pełny ekran), `speak` (TTS; `loud: true` = głośno, dla przechodnia), `snooze` (wycisza wyzwalacze na `minutes`).
5. **Pokazuje dialog potwierdzenia** dla każdej akcji z `g.confirmations`: tekst z `confirmationPrompt(profile, action, now)`, po „tak” `applyAction(...)` (zapisy) albo wykonanie (`call_contact`), oba wyniki do dziennika (`action_confirmed` / `action_rejected`).
6. **Zapisuje zdarzenia** do dziennika append-only: `llm_call` z `onEvent` oraz wszystkie `g.transition.events` (`escalation_level`, `decision_*`, `action_*`).
7. Trzyma `EscalationState` między wywołaniami (stan aplikacji + trwały zapis), aktualizuje `network` przez `{ type: "network", online }`.

### Zalecane parametry

| Urządzenie | Model | `timeoutMs` | `temperature` | `maxTokens` |
|---|---|---|---|---|
| iPhone 15 Pro (8 GB) | Bielik-4.5B-v3.0-Instruct Q4_K_M | 6000 | 0.2 | 220 |
| iPhone 13 mini (4 GB) | Bielik-1.5B-v3.0-Instruct Q4/Q8 | 4000 | 0.1 | 180 |
| Mac (Ollama, testy) | Bielik 4.5B | 8000 | 0.2 | 220 |

Uzasadnienie: decyzja nie może opóźniać komunikatu do pacjenta. Przy przekroczeniu czasu kod i tak wykonuje bazę. Prompt jest krótki (poniżej ~3000 znaków), więc większość czasu zajmuje generowanie ~150 tokenów JSON. Na 1.5B zostańcie przy domyślnym luźnym schemacie (`strictSchema: false`). Zmierzcie `latencyMs` z dziennika i dostrójcie timeout na konkretnym telefonie.

Wskazówka UX: na czas oczekiwania pokaż neutralny wskaźnik („Chwileczkę…”), nie efekty bazy. Inaczej TTS powtórzy komunikat, a stan zapisze się dwa razy. Przy timeoucie `guardDecision` dostaje `null` i zwraca bazę.

## Czego mobile NIE robi

- Nie decyduje samo o poziomie drabiny. Poziom pochodzi wyłącznie z `nextEscalation` / `guardDecision`.
- Nie omija `guardDecision`: nie wykonuje `proposal.decision.actions` ani `nextLevel` bezpośrednio.
- Nie dodaje akcji spoza whitelisty (`ACTION_TYPES`) i nie wykonuje akcji z `confirmations` bez dialogu.
- Nie wywołuje LLM w tle i nie czeka na LLM z alarmem krytycznym (T4, L3/L4 offline).
- Nie podaje faktów o pacjencie spoza profilu: `say` pochodzi ze strażnika (model z cytowaniami albo szablon).

## Podział ról botów

| | Agent B (Core/Desktop) | Agent A (Mobile) |
|---|---|---|
| Właściciel plików | `packages/core/**`, `apps/agent/**`, `apps/panel/**`, `docs/**`, `data/**` | `apps/mobile/**` |
| Odpowiada za | kontrakt i logikę: drabina, strażnik, walidacja akcji, prompty, providery w core, ACP, panel, sync server, dokumentacja | powłokę na telefon: provider `local` (llama.rn), stan aplikacji, AppState, geofence i powiadomienia, render efektów, dialogi potwierdzeń, TTS, trwały dziennik |
| Testy | vitest w `packages/core` (`npm test`) | typecheck + ręczny test na urządzeniu |

**Zmiana w core potrzebna mobile'owi:**
1. Najpierw sprawdź, czy da się to obejść lokalnym adapterem w `apps/mobile`.
2. Jeśli nie: osobny, **minimalny** PR tylko z tą zmianą w `packages/core` (np. nowe pole w typie, nowy eksport), addytywnie, bez łamania sygnatur z `src/index.ts`. Opisz w PR, po co to mobile'owi.
3. Albo zgłoś potrzebę osobie B (opis + przykład wywołania), a B dostarczy zmianę.
