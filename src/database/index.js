/**
 * Database Module
 *
 * SQLite database initialization and management
 */

import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("database");

let db = null;

/**
 * Get database instance
 */
export function getDb() {
  if (!db) {
    throw new Error("Database not initialized. Call initDatabase() first.");
  }
  return db;
}

/**
 * Initialize the database
 */
export async function initDatabase() {
  // Ensure data directory exists
  const dataDir = path.dirname(config.databasePath);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  }

  // Create database connection
  db = new Database(config.databasePath, {
    verbose: config.isDev ? logger.debug.bind(logger) : null,
  });

  // Enable WAL mode for better performance
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");

  // Run migrations
  await runMigrations();

  logger.info("Database initialized successfully");
  return db;
}

/**
 * Run database migrations
 */
async function runMigrations() {
  // Create migrations table if not exists
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Define migrations
  const migrations = [
    {
      name: "001_create_admin_users",
      sql: `
        CREATE TABLE IF NOT EXISTS admin_users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          last_login DATETIME
        );
        CREATE INDEX IF NOT EXISTS idx_admin_users_username ON admin_users(username);
      `,
    },
    {
      name: "002_create_sessions",
      sql: `
        CREATE TABLE IF NOT EXISTS wa_sessions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          session_id TEXT NOT NULL UNIQUE DEFAULT 'default',
          status TEXT NOT NULL DEFAULT 'disconnected',
          phone_number TEXT,
          name TEXT,
          data TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_wa_sessions_status ON wa_sessions(status);
      `,
    },
    {
      name: "003_create_contacts",
      sql: `
        CREATE TABLE IF NOT EXISTS contacts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          jid TEXT NOT NULL UNIQUE,
          lid TEXT,
          name TEXT,
          phone_number TEXT,
          type TEXT NOT NULL DEFAULT 'user',
          notify TEXT,
          status TEXT,
          img_url TEXT,
          is_business INTEGER DEFAULT 0,
          last_updated DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_contacts_jid ON contacts(jid);
        CREATE INDEX IF NOT EXISTS idx_contacts_type ON contacts(type);
        CREATE INDEX IF NOT EXISTS idx_contacts_lid ON contacts(lid);
      `,
    },
    {
      name: "004_create_groups",
      sql: `
        CREATE TABLE IF NOT EXISTS groups (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          jid TEXT NOT NULL UNIQUE,
          name TEXT,
          subject TEXT,
          description TEXT,
          owner TEXT,
          creation_time INTEGER,
          participants_count INTEGER DEFAULT 0,
          is_announce INTEGER DEFAULT 0,
          is_restrict INTEGER DEFAULT 0,
          last_updated DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_groups_jid ON groups(jid);
      `,
    },
    {
      name: "005_create_channels",
      sql: `
        CREATE TABLE IF NOT EXISTS channels (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          jid TEXT NOT NULL UNIQUE,
          name TEXT,
          description TEXT,
          subscriber_count INTEGER DEFAULT 0,
          role TEXT,
          is_verified INTEGER DEFAULT 0,
          last_updated DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_channels_jid ON channels(jid);
      `,
    },
    {
      name: "006_create_message_queue",
      sql: `
        CREATE TABLE IF NOT EXISTS message_queue (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          job_id TEXT NOT NULL UNIQUE,
          jid TEXT NOT NULL,
          type TEXT NOT NULL DEFAULT 'text',
          media_path TEXT,
          media_url TEXT,
          text TEXT,
          caption TEXT,
          schedule_at DATETIME,
          attempts INTEGER DEFAULT 0,
          max_attempts INTEGER DEFAULT 5,
          status TEXT NOT NULL DEFAULT 'pending',
          last_error TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          processed_at DATETIME
        );
        CREATE INDEX IF NOT EXISTS idx_message_queue_status ON message_queue(status);
        CREATE INDEX IF NOT EXISTS idx_message_queue_schedule_at ON message_queue(schedule_at);
        CREATE INDEX IF NOT EXISTS idx_message_queue_job_id ON message_queue(job_id);
      `,
    },
    {
      name: "007_create_logs",
      sql: `
        CREATE TABLE IF NOT EXISTS logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          event_type TEXT NOT NULL,
          level TEXT NOT NULL DEFAULT 'info',
          message TEXT,
          metadata TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_logs_event_type ON logs(event_type);
        CREATE INDEX IF NOT EXISTS idx_logs_level ON logs(level);
        CREATE INDEX IF NOT EXISTS idx_logs_created_at ON logs(created_at);
      `,
    },
    {
      name: "008_create_api_keys",
      sql: `
        CREATE TABLE IF NOT EXISTS api_keys (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          key_hash TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          permissions TEXT DEFAULT '["send"]',
          is_active INTEGER DEFAULT 1,
          last_used DATETIME,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          expires_at DATETIME,
          usage_count INTEGER DEFAULT 0,
          max_requests INTEGER,
          allowed_origins TEXT,
          rate_limit INTEGER DEFAULT 100,
          created_by INTEGER REFERENCES admin_users(id)
        );
        CREATE INDEX IF NOT EXISTS idx_api_keys_key_hash ON api_keys(key_hash);
        CREATE INDEX IF NOT EXISTS idx_api_keys_is_active ON api_keys(is_active);
      `,
    },
    {
      name: "009_create_baileys_auth",
      sql: `
        CREATE TABLE IF NOT EXISTS baileys_auth (
          key TEXT PRIMARY KEY,
          value TEXT
        );
      `,
    },
    {
      name: "010_create_message_templates",
      sql: `
        CREATE TABLE IF NOT EXISTS message_templates (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          type TEXT NOT NULL DEFAULT 'text',
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_templates_type ON message_templates(type);
      `,
    },
    {
      name: "011_create_local_contacts",
      sql: `
        CREATE TABLE IF NOT EXISTS local_contacts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          phone_number TEXT NOT NULL UNIQUE,
          notes TEXT,
          validated INTEGER DEFAULT 0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_local_contacts_phone ON local_contacts(phone_number);
        CREATE INDEX IF NOT EXISTS idx_local_contacts_validated ON local_contacts(validated);
      `,
    },
    {
      name: "012_create_local_groups",
      sql: `
        CREATE TABLE IF NOT EXISTS local_groups (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS local_group_members (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          group_id INTEGER NOT NULL,
          contact_id INTEGER NOT NULL,
          FOREIGN KEY (group_id) REFERENCES local_groups(id) ON DELETE CASCADE,
          FOREIGN KEY (contact_id) REFERENCES local_contacts(id) ON DELETE CASCADE,
          UNIQUE(group_id, contact_id)
        );
        CREATE INDEX IF NOT EXISTS idx_lgm_group ON local_group_members(group_id);
        CREATE INDEX IF NOT EXISTS idx_lgm_contact ON local_group_members(contact_id);
      `,
    },
    {
      name: "013_add_queue_columns",
      sql: `
        ALTER TABLE message_queue ADD COLUMN recurrence TEXT;
        ALTER TABLE message_queue ADD COLUMN ptt INTEGER DEFAULT 0;
      `,
    },
    {
      name: "014_create_channels_list",
      sql: `
        CREATE TABLE IF NOT EXISTS channels_list (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          jid TEXT NOT NULL UNIQUE,
          name TEXT,
          role TEXT,
          subscriber_count INTEGER DEFAULT 0,
          is_verified INTEGER DEFAULT 0,
          invite_code TEXT,
          image TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_channels_list_jid ON channels_list(jid);
        CREATE INDEX IF NOT EXISTS idx_channels_list_role ON channels_list(role);
      `,
    },
    {
      name: "015_add_security_columns",
      sql: `
        ALTER TABLE admin_users ADD COLUMN last_login_ip TEXT;
        ALTER TABLE admin_users ADD COLUMN password_changed_at DATETIME;
      `,
    },
    {
      name: "016_add_channels_list_columns",
      sql: `
        ALTER TABLE channels_list ADD COLUMN description TEXT;
        ALTER TABLE channels_list ADD COLUMN is_muted INTEGER DEFAULT 0;
      `,
    },
    {
      name: "017_add_api_keys_prefix",
      sql: `
        ALTER TABLE api_keys ADD COLUMN key_prefix TEXT;
      `,
    },
    {
      name: "018_add_message_queue_source",
      sql: `
        ALTER TABLE message_queue ADD COLUMN source TEXT DEFAULT 'dashboard';
      `,
    },
    {
      name: "019_add_template_media_path",
      sql: `
        ALTER TABLE message_templates ADD COLUMN media_path TEXT;
      `,
    },
    {
      name: "020_add_group_user_admin_status",
      sql: `
        ALTER TABLE groups ADD COLUMN user_is_admin INTEGER DEFAULT 0;
        ALTER TABLE groups ADD COLUMN can_send INTEGER DEFAULT 1;
      `,
    },
    {
      name: "021_add_message_key",
      sql: `
        ALTER TABLE message_queue ADD COLUMN message_key TEXT;
      `,
    },
    {
      name: "022_add_status_deleted",
      sql: `
        ALTER TABLE message_queue ADD COLUMN status_deleted INTEGER DEFAULT 0;
        ALTER TABLE message_queue ADD COLUMN status_deleted_at DATETIME;
      `,
    },
  ];

  // Apply pending migrations
  const appliedMigrations = db
    .prepare("SELECT name FROM migrations")
    .all()
    .map((m) => m.name);

  for (const migration of migrations) {
    if (!appliedMigrations.includes(migration.name)) {
      logger.info(`Running migration: ${migration.name}`);
      db.exec(migration.sql);
      db.prepare("INSERT INTO migrations (name) VALUES (?)").run(
        migration.name,
      );
      logger.info(`Migration completed: ${migration.name}`);
    }
  }
}

/**
 * Close database connection
 */
export function closeDatabase() {
  if (db) {
    db.close();
    db = null;
    logger.info("Database connection closed");
  }
}

export default { initDatabase, getDb, closeDatabase };
