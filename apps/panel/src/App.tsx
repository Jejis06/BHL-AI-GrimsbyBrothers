import { useCallback, useEffect, useState } from "react";
import type { Profile } from "@kotwica/core";
import { DEFAULT_SERVER, SyncApi, type Pairing } from "./api";
import { EventLog } from "./EventLog";
import { PairingView } from "./PairingView";
import { ProfileEditor } from "./ProfileEditor";

type Tab = "profile" | "log" | "pairing";

export function App() {
  const [api] = useState(() => new SyncApi(DEFAULT_SERVER));
  const [tab, setTab] = useState<Tab>("profile");
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const connect = useCallback(async () => {
    try {
      setError(null);
      setPairing(await api.pairing());
      setProfile(await api.profile());
    } catch (e) {
      setError(`Brak połączenia z serwerem ${api.base}. Uruchom: npm run agent:serve\n${(e as Error).message}`);
    }
  }, [api]);

  useEffect(() => {
    void connect();
  }, [connect]);

  return (
    <>
      <header>
        <h1>Kotwica · panel opiekuna</h1>
        <nav>
          {(
            [
              ["profile", "Profil"],
              ["log", "Dziennik zdarzeń"],
              ["pairing", "Parowanie telefonu"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </nav>
        <span className="status">{pairing ? `połączono: ${api.base}` : "brak połączenia"}{profile ? ` · profil v${profile.version}` : ""}</span>
      </header>
      <main>
        {error && (
          <section>
            <p className="err">{error}</p>
            <button className="primary" onClick={connect}>Połącz ponownie</button>
          </section>
        )}
        {tab === "profile" && profile && <ProfileEditor profile={profile} onSave={async (p) => setProfile(await api.saveProfile(p))} />}
        {tab === "log" && pairing && <EventLog api={api} />}
        {tab === "pairing" && pairing && <PairingView pairing={pairing} />}
      </main>
    </>
  );
}
