import { randomBytes, createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const digest = (value) => createHash("sha256").update(value).digest("hex");
const secret = () => randomBytes(32).toString("base64url");
export const sessionSeconds = 12 * 3600;

// Grants are provisioned by the operator. No browser input supplies a role.
export function accessStore(
  file = process.env.BUILDNG_ACCESS_DB || "build/access.sqlite",
  now = Date.now,
) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS grants (
      account TEXT PRIMARY KEY,
      role TEXT NOT NULL CHECK(role IN ('paid','admin')),
      key_hash TEXT NOT NULL UNIQUE,
      expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      key_hash TEXT NOT NULL REFERENCES grants(key_hash) ON DELETE CASCADE,
      expires INTEGER NOT NULL
    ) STRICT;
  `);
  const session =
    db.prepare(`SELECT g.role, min(g.expires, s.expires) AS expires
    FROM sessions s JOIN grants g USING(key_hash)
    WHERE s.token_hash=? AND g.expires>? AND s.expires>?`);
  return {
    grant(account, role, days) {
      if (
        !account?.trim() ||
        !["admin", "paid"].includes(role) ||
        !Number.isInteger(days) ||
        days < 1 ||
        days > 3650
      )
        throw Error("Expected an account, paid or admin role and 1–3650 days");
      const key = secret();
      // Replacing an account also invalidates its previous sessions.
      db.prepare("INSERT OR REPLACE INTO grants VALUES (?,?,?,?)").run(
        account,
        role,
        digest(key),
        now() + days * 86400000,
      );
      return key;
    },
    revoke(account) {
      return db.prepare("DELETE FROM grants WHERE account=?").run(account)
        .changes;
    },
    login(key) {
      if (!/^[a-zA-Z0-9_-]{43}$/.test(key)) return;
      const token = secret(),
        time = now();
      db.prepare("DELETE FROM sessions WHERE expires<=?").run(time);
      const inserted = db
        .prepare(
          `INSERT INTO sessions SELECT ?,key_hash,min(expires,?)
        FROM grants WHERE key_hash=? AND expires>?`,
        )
        .run(digest(token), time + sessionSeconds * 1000, digest(key), time);
      if (inserted.changes) return token;
    },
    lookup(token) {
      if (!token) return;
      const time = now();
      return session.get(digest(token), time, time);
    },
    logout(token) {
      if (token)
        db.prepare("DELETE FROM sessions WHERE token_hash=?").run(
          digest(token),
        );
    },
    close() {
      db.close();
    },
  };
}

if (import.meta.main) {
  const [command, account, role, days] = process.argv.slice(2);
  const store = accessStore();
  try {
    if (command === "grant" && account && role && days) {
      console.log(
        "Save this private access key now. Issuing a new key replaces the old one.",
      );
      console.log(store.grant(account, role, Number(days)));
    } else if (command === "revoke" && account)
      console.log(
        store.revoke(account) ? "Access revoked" : "Account not found",
      );
    else
      throw Error(
        "Usage: pnpm access:key grant <account> <paid|admin> <days> or pnpm access:key revoke <account>",
      );
  } finally {
    store.close();
  }
}
