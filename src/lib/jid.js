/**
 * Normalize a WhatsApp recipient identifier without importing the Baileys
 * connection service. Keeping this helper dependency-free lets queue and API
 * orchestration remain testable without booting WhatsApp.
 */
export function normalizeJid(jid) {
  if (!jid) return null;

  const value = String(jid).trim();
  if (!value) return null;
  if (value.includes("@")) return value;
  const phone = value.replace(/\D/g, "");
  return phone ? `${phone}@s.whatsapp.net` : null;
}
