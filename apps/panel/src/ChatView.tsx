import { useRef, useState } from "react";
import type { ChatReply, SyncApi } from "./api";

type Msg = { who: "me" | "agent"; text: string; meta?: ChatReply };

const SUGGESTIONS = ["Tata nie wrócił do domu. Gdzie może być?", "Przygotuj raport dla policji", "Gdzie tata lubi bywać?", "Jak minął wczoraj dzień taty?", "Co tata ma jutro w planie?"];

export function ChatView({ api }: { api: SyncApi }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const send = async (t: string) => {
    if (!t.trim() || busy) return;
    setMsgs((m) => [...m, { who: "me", text: t }]);
    setText("");
    setBusy(true);
    try {
      const r = await api.chat(t);
      setMsgs((m) => [...m, { who: "agent", text: r.say, meta: r }]);
    } catch (e) {
      setMsgs((m) => [...m, { who: "agent", text: `Model lokalny nie odpowiada: ${(e as Error).message}` }]);
    } finally {
      setBusy(false);
      setTimeout(() => end.current?.scrollIntoView({ behavior: "smooth" }), 50);
    }
  };
  return (
    <section>
      <h2>Rozmowa z lokalnym asystentem</h2>
      <p className="muted">Bielik 4.5B działa na tym komputerze (Ollama). Fakty pochodzą wyłącznie z narzędzi, a źródło jest pod każdą odpowiedzią.</p>
      <div className="chat">
        {msgs.map((m, i) => (
          <div key={i} className={`msg ${m.who}`}>
            <p style={{ whiteSpace: "pre-wrap" }}>{m.text}</p>
            {m.meta && (
              <p className="meta">
                {m.meta.citations.length > 0 && <>źródła: {m.meta.citations.join(", ")} · </>}
                narzędzia: {m.meta.tools.filter((t) => !t.startsWith("get_")).join(", ") || "—"} · {(m.meta.latencyMs / 1000).toFixed(1)} s
              </p>
            )}
          </div>
        ))}
        {busy && <div className="msg agent"><p className="muted">Myślę lokalnie…</p></div>}
        <div ref={end} />
      </div>
      <div className="suggest">
        {SUGGESTIONS.map((s) => (
          <button key={s} className="small" onClick={() => send(s)} disabled={busy}>{s}</button>
        ))}
      </div>
      <form className="bar" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <input style={{ flex: 1 }} value={text} onChange={(e) => setText(e.target.value)} placeholder="Zapytaj o tatę…" />
        <button className="primary" disabled={busy}>Wyślij</button>
      </form>
    </section>
  );
}
