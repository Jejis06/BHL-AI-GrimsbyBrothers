/**
 * Wspólna tura opiekuna dla panelu (POST /chat) i JetBrains (ACP): ten sam model lokalny,
 * te same narzędzia Tropiciela i Kronikarza, te same zabezpieczenia z core.
 */
import { caregiverTools, createEvent, directCaregiverAnswer, percentagesMatch, runAgentTurn, searchSummary, type AgentContext, type AgentTurnOptions, type AgentTurnResult, type ChatMessage, type Event, type LLMProvider, type Profile } from "@kotwica/core";
import { operatorPrompt } from "./prompt";

export interface CaregiverTurnInput {
  provider: LLMProvider;
  profile: Profile;
  events: readonly Event[];
  history: ChatMessage[];
  userText: string;
  now: string;
  channel: "acp" | "panel";
  pendingAction?: unknown;
  onTool?: AgentTurnOptions["onTool"];
}

export async function caregiverTurn(input: CaregiverTurnInput): Promise<AgentTurnResult> {
  const context: AgentContext = { now: input.now, location: null, network: "offline" };
  const direct = directCaregiverAnswer({ profile: input.profile, events: input.events }, input.userText, input.now);
  if (direct) {
    input.onTool?.({ id: "direct", name: direct.tool, args: {}, phase: "end" });
    return {
      response: { say: direct.say, citations: direct.citations, actions: [] },
      actions: [],
      toolCalls: [{ name: direct.tool, args: {}, result: { tool: direct.tool, data: {}, source: direct.citations } }],
      events: [createEvent("report_generated", { kind: direct.tool, channel: input.channel }, { now: input.now })],
      history: [...input.history, { role: "user", content: input.userText }, { role: "assistant", content: direct.say.slice(0, 600) }],
      strategy: "prefetch",
    };
  }
  const turn = await runAgentTurn(input.provider, input.profile, context, input.history, input.userText, {
    mode: "chat",
    actor: "caregiver",
    channel: input.channel,
    toolStrategy: "auto",
    systemExtra: operatorPrompt(input.profile, context),
    eventLog: input.events,
    extraTools: caregiverTools({ profile: input.profile, events: input.events }, input.userText),
    prefetchDays: 3,
    allowedActions: ["create_task", "update_task_status"],
    ...(input.pendingAction ? { pendingAction: input.pendingAction } : {}),
    ...(input.onTool ? { onTool: input.onTool } : {}),
  });
  // liczby z rankingu liczy program: jeśli model podał inne procenty, odpowiedź budujemy z rankingu
  const where = turn.toolCalls.find((t) => t.name === "gdzie_jest" && "data" in t.result);
  const ranked = where && "data" in where.result ? ((where.result.data as { ranked?: { label: string; probability: number; reasons: string[] }[] }).ranked ?? []) : [];
  if (ranked.length && !percentagesMatch(turn.response.say, ranked)) {
    turn.response.say = searchSummary(ranked);
    const last = turn.history[turn.history.length - 1];
    if (last) last.content = turn.response.say;
  }
  return turn;
}
