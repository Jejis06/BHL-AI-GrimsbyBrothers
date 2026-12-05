import { parseProfile, type Profile } from "@kotwica/core";
// Jedno źródło prawdy: syntetyczny profil z data/ (Metro widzi cały monorepo).
// Profil startowy; bieżący profil trzyma src/store/appStore.ts (plik w Documents, później sync).
import rawProfile from "../../../data/profiles/jan-kowalski.json";

export const demoProfile: Profile = parseProfile(rawProfile);
