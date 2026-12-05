/**
 * Dynamiczna część konfiguracji (reszta w app.json).
 *
 * KOTWICA_IOS_ENTITLEMENTS=1 → dodaje Extended Virtual Addressing + Increased Memory Limit
 * (zalecane przez llama.rn dla większych modeli). Wymaga PŁATNEGO konta Apple Developer —
 * darmowy Personal Team ich nie obsługuje, więc domyślnie wyłączone.
 */
module.exports = ({ config }) => {
  const withEntitlements = process.env.KOTWICA_IOS_ENTITLEMENTS === "1";
  config.plugins = (config.plugins ?? []).map((p) =>
    Array.isArray(p) && p[0] === "llama.rn" ? ["llama.rn", { ...p[1], enableEntitlements: false }] : p,
  );
  if (withEntitlements) {
    config.ios = config.ios ?? {};
    config.ios.entitlements = {
      ...(config.ios.entitlements ?? {}),
      "com.apple.developer.kernel.extended-virtual-addressing": true,
      "com.apple.developer.kernel.increased-memory-limit": true,
    };
  }
  return config;
};
