import { parseProfile, type Profile } from "@kotwica/core";
// Jedno źródło prawdy: syntetyczny profil z data/ (Metro widzi cały monorepo).
// TODO(A2): profil z lokalnego storage / sync, ten plik tylko jako profil startowy.
import rawProfile from "../../../data/profiles/jan-kowalski.json";

export const demoProfile: Profile = parseProfile(rawProfile);
