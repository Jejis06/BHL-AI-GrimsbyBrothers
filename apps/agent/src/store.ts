/**
 * Pliki agenta: profil (JSON) i dziennik czarnej skrzynki (JSONL, tylko dopisywanie).
 * I/O Node — dlatego tutaj, a nie w core.
 */
import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { EventSchema, parseProfile, type Event, type Profile } from "@kotwica/core";

export class ProfileStore {
  constructor(
    readonly profilePath: string,
    readonly logPath: string = defaultLogPath(profilePath),
  ) {}

  async load(): Promise<Profile> {
    return parseProfile(JSON.parse(await readFile(this.profilePath, "utf8")));
  }

  /** Zapis atomowy (tmp + rename), profil walidowany przed zapisem. */
  async save(profile: Profile): Promise<void> {
    const valid = parseProfile(profile);
    const tmp = `${this.profilePath}.tmp`;
    await writeFile(tmp, `${JSON.stringify(valid, null, 2)}\n`, "utf8");
    await rename(tmp, this.profilePath);
  }

  async appendEvents(events: readonly Event[]): Promise<void> {
    if (events.length === 0) return;
    await mkdir(dirname(this.logPath), { recursive: true });
    await appendFile(this.logPath, events.map((e) => JSON.stringify(e)).join("\n") + "\n", "utf8");
  }

  async readEvents(): Promise<Event[]> {
    let raw: string;
    try {
      raw = await readFile(this.logPath, "utf8");
    } catch {
      return [];
    }
    const out: Event[] = [];
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      try {
        const parsed = EventSchema.safeParse(JSON.parse(line));
        if (parsed.success) out.push(parsed.data);
      } catch {
        // uszkodzona linia — pomijamy
      }
    }
    return out;
  }
}

/** data/profiles/jan-kowalski.json → data/logs/jan-kowalski.events.jsonl */
export function defaultLogPath(profilePath: string): string {
  const name = basename(profilePath).replace(/\.json$/i, "");
  return join(dirname(profilePath), "..", "logs", `${name}.events.jsonl`);
}
