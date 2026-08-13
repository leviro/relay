const COUNTRY_ENDPOINT = "https://api.country.is/";
const COUNTRY_CACHE_KEY = "leviro-relay-country";

function validCountryCode(value) {
  return typeof value === "string" && /^[a-z]{2}$/i.test(value);
}

export async function detectCountryCode(fallback = "eg") {
  try {
    const cached = window.sessionStorage.getItem(COUNTRY_CACHE_KEY);
    if (validCountryCode(cached)) return cached.toLowerCase();
  } catch {
    // Storage is optional; continue with a single network lookup.
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 4_000);
  try {
    const response = await fetch(COUNTRY_ENDPOINT, {
      headers: { Accept: "application/json" },
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
    if (!response.ok) return fallback;
    const data = await response.json();
    if (!validCountryCode(data.country)) return fallback;
    const country = data.country.toLowerCase();
    try {
      window.sessionStorage.setItem(COUNTRY_CACHE_KEY, country);
    } catch {
      // A country lookup should not fail because storage is restricted.
    }
    return country;
  } catch {
    return fallback;
  } finally {
    window.clearTimeout(timeout);
  }
}
