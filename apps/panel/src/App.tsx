import { useCallback, useEffect, useState } from "react";
import { honorific, type Profile } from "@kotwica/core";
import { DEFAULT_SERVER, SyncApi, type Pairing } from "./api";
import { ChatView } from "./ChatView";
import { DashboardView } from "./DashboardView";
import { EventLog } from "./EventLog";
import { SearchView } from "./SearchView";
import { TomorrowView } from "./TomorrowView";
import { PairingView } from "./PairingView";
import { ProfileEditor } from "./ProfileEditor";
import { Icon, type IconName } from "./icons";
import { caregiverOf, initials, patientLine } from "./people";

type Tab = "dashboard" | "search" | "chat" | "tomorrow" | "profile" | "log" | "pairing";

const NAV: [Tab, string, IconName][] = [
  ["dashboard", "Pulpit", "grid"],
  ["chat", "Asystent", "chat"],
  ["tomorrow", "Plan na jutro", "calendar"],
  ["profile", "Profil taty", "user"],
  ["log", "Dziennik zdarzeń", "log"],
];

export function App() {
  const [api] = useState(() => new SyncApi(DEFAULT_SERVER));
  const [tab, setTab] = useState<Tab>("dashboard");
  const [searchKey, setSearchKey] = useState(0);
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

  // Telefon synchronizuje w tle (zadania taty, zgody), więc profil odświeżamy co 5 s — razem z dziennikiem.
  useEffect(() => {
    if (!pairing) return;
    const t = setInterval(() => {
      api
        .profile()
        .then((p) => setProfile((cur) => (cur && cur.version === p.version ? cur : p)))
        .catch(() => undefined);
    }, 5000);
    return () => clearInterval(t);
  }, [api, pairing]);

  /** Zmiana na najświeższym profilu z serwera — zapis z panelu nigdy nie nadpisze tego, co przyszło z telefonu. */
  const updateProfile = async (change: (fresh: Profile) => Profile) => {
    const fresh = await api.profile();
    setProfile(await api.saveProfile(change(fresh)));
  };

  /** Edytor wysyła cały profil: jeśli w międzyczasie telefon coś zmienił, nie zapisujemy starej wersji. */
  const saveEdited = async (p: Profile) => {
    const fresh = await api.profile();
    if (fresh.version !== p.version) {
      setProfile(fresh);
      throw new Error(`Profil zmienił się w międzyczasie (telefon zsynchronizował, wersja ${fresh.version}). Nic nie nadpisałem. Kliknij „Cofnij zmiany”, żeby wczytać nową wersję, i wprowadź zmianę jeszcze raz.`);
    }
    setProfile(await api.saveProfile(p));
  };

  const me = profile ? caregiverOf(profile) : null;
  const father = profile && honorific(profile) === "Pani" ? "mamy" : "taty";
  const startSearch = () => {
    setSearchKey((k) => k + 1);
    setTab("search");
  };

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="logo">
          <Icon name="anchor" size={40} strokeWidth={2} className="ok" />
          <div>
            <b>kotwica.</b>
            <small>PANEL OPIEKUNA</small>
          </div>
        </div>
        <div className="nav-label">CODZIENNA OPIEKA</div>
        <nav className="nav">
          {NAV.map(([id, label, icon]) => (
            <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
              <Icon name={icon} size={22} />
              {id === "profile" ? `Profil ${father}` : label}
            </button>
          ))}
          <hr />
          <button className={`danger ${tab === "search" ? "active" : ""}`} onClick={startSearch}>
            <Icon name="pin" size={22} />
            Gdzie jest {father === "mamy" ? "mama" : "tata"}?
          </button>
        </nav>
        <div className="spacer" />
        <nav className="nav">
          <button className={tab === "pairing" ? "active" : ""} onClick={() => setTab("pairing")}>
            <Icon name="phone" size={22} />
            Parowanie telefonu
          </button>
        </nav>
        <div className="privacy">
          <Icon name="shield" size={22} />
          <div>
            Dane lokalnie · bez chmury
            <span>Tylko na Twoim laptopie.</span>
          </div>
        </div>
        {me && (
          <div className="me">
            <div className="avatar">{initials(me.name)}</div>
            <div>
              <b>{me.name}</b>
              <span>{me.role}</span>
            </div>
          </div>
        )}
      </aside>

      <div className="page">
        <header className="topbar">
          {profile && (
            <>
              <div className="avatar">{initials(`${profile.identity.firstName} ${profile.identity.lastName}`)}</div>
              <div>
                <b>
                  {profile.identity.firstName} {profile.identity.lastName}
                </b>
                <span>{patientLine(profile)}</span>
              </div>
            </>
          )}
          <span className="status">
            <i className={`dot ${pairing ? "" : "off"}`} />
            {pairing ? "Serwer w domu działa" : "Brak połączenia z serwerem"}
            {profile ? ` · profil v${profile.version}` : ""}
          </span>
        </header>
        <main>
          {error && (
            <section>
              <p className="err">{error}</p>
              <button className="primary" onClick={connect}>
                Połącz ponownie
              </button>
            </section>
          )}
          {tab === "dashboard" && profile && <DashboardView api={api} profile={profile} onProfile={updateProfile} onMissing={startSearch} onTomorrow={() => setTab("tomorrow")} />}
          {tab === "search" && profile && <SearchView key={searchKey} api={api} profile={profile} autoRun={searchKey > 0} />}
          {tab === "chat" && pairing && <ChatView api={api} />}
          {tab === "tomorrow" && profile && <TomorrowView api={api} profile={profile} />}
          {tab === "profile" && profile && <ProfileEditor profile={profile} onSave={saveEdited} />}
          {tab === "log" && pairing && <EventLog api={api} />}
          {tab === "pairing" && pairing && <PairingView pairing={pairing} />}
          <div className="footer-note">
            <span>Twoje dane nie opuszczają tego komputera.</span>
            <span>Kotwica · spokojnie, jesteśmy blisko.</span>
          </div>
        </main>
      </div>
    </div>
  );
}
