import { getDb } from "./index.js";
import { hashPassword } from "../services/auth.js";
import { hashApiKey } from "../services/auth.js";
import { config } from "../lib/config.js";

export async function runSeeds() {
  const db = getDb();

  // ==========================
  // Seed Admin User
  // ==========================
  const admin = db
    .prepare("SELECT * FROM admin_users WHERE username = ?")
    .get(config.adminUsername);

  if (!admin) {
    const passwordHash = await hashPassword(config.adminPassword);

    db.prepare(
      `
      INSERT INTO admin_users (username, password_hash)
      VALUES (?, ?)
    `
    ).run(config.adminUsername, passwordHash);

    console.log("✔ Seeded default admin user (argon2)");
  }

  // ==========================
  // Seed API Key
  // ==========================
  const apiKeyExists = db
    .prepare(`SELECT * FROM api_keys WHERE name = 'Default Key'`)
    .get();

  if (!apiKeyExists) {
    const keyHash = await hashApiKey(config.apiKey);

    db.prepare(
      `
      INSERT INTO api_keys (key_hash, name, permissions)
      VALUES (?, 'Default Key', '["send"]')
    `
    ).run(keyHash);

    console.log("✔ Seeded default API key (sha256)");
  }
}
