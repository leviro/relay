import { getDb } from "./index.js";
import { hashPassword } from "../services/auth.js";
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
}
