import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb);

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEYLEN = 32;

/** Post-match coin conversion: 1 point = 1 coin; a negative final score is 0 coins. */
export function coinsFromScore(score) {
  const n = Number(score);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.trunc(n));
}

export function normalizeAccountName(raw) {
  return String(raw ?? "").replace(/\s+/g, "").trim();
}

export function accountNameKey(name) {
  return normalizeAccountName(name).normalize("NFKC").toLowerCase();
}

export function validateAccountName(raw) {
  const name = normalizeAccountName(raw);
  if (name.length < 2 || name.length > 16) {
    return { error: "帳號名稱須為 2 至 16 個字，不可含空格。" };
  }
  if (!/^[\p{L}\p{N}_.\-]+$/u.test(name)) {
    return { error: "帳號名稱只可用文字、數字、底線或連字號。" };
  }
  return { name };
}

export function validatePassword(raw) {
  if (typeof raw !== "string") return { error: "請輸入密碼。" };
  if (raw.length < 6 || raw.length > 72) return { error: "密碼須為 6 至 72 個字。" };
  return { password: raw };
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("hex")}$${Buffer.from(hash).toString("hex")}`;
}

export async function verifyPassword(password, stored) {
  try {
    const parts = String(stored || "").split("$");
    if (parts.length !== 6 || parts[0] !== "scrypt") return false;
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    const salt = Buffer.from(parts[4], "hex");
    const expected = Buffer.from(parts[5], "hex");
    const actual = await scrypt(password, salt, expected.length, { N, r, p });
    const actualBuf = Buffer.from(actual);
    if (actualBuf.length !== expected.length) return false;
    return timingSafeEqual(actualBuf, expected);
  } catch {
    return false;
  }
}

function publicAccount(row) {
  if (!row) return null;
  const accountName = row.name;
  const displayName = (row.displayName || row.display_name || "").trim();
  return {
    id: row.id,
    name: displayName || accountName,
    accountName,
    displayName: displayName || accountName,
    coins: Number(row.coins) || 0,
  };
}

export function newId() {
  return randomBytes(16).toString("hex");
}

export function newSessionToken() {
  return randomBytes(24).toString("base64url");
}

export class MemoryStore {
  constructor() {
    this.accounts = new Map();
    this.byName = new Map();
    this.sessions = new Map();
    this.friends = new Map(); // accountId -> Set<friendId>
  }

  async register(rawName, rawPassword) {
    const named = validateAccountName(rawName);
    if (named.error) return named;
    const pwd = validatePassword(rawPassword);
    if (pwd.error) return pwd;
    const key = accountNameKey(named.name);
    if (this.byName.has(key)) return { error: "此帳號名稱已被使用。" };
    const id = newId();
    const account = {
      id,
      name: named.name,
      nameKey: key,
      passwordHash: await hashPassword(pwd.password),
      coins: 0,
      displayName: "",
    };
    this.accounts.set(id, account);
    this.byName.set(key, id);
    const token = newSessionToken();
    this.sessions.set(token, id);
    return { token, account: publicAccount(account) };
  }

  async login(rawName, rawPassword) {
    const named = validateAccountName(rawName);
    if (named.error) return { error: "帳號名稱或密碼不正確。" };
    const pwd = validatePassword(rawPassword);
    if (pwd.error) return { error: "帳號名稱或密碼不正確。" };
    const id = this.byName.get(accountNameKey(named.name));
    const account = id ? this.accounts.get(id) : null;
    if (!account || !(await verifyPassword(pwd.password, account.passwordHash))) {
      return { error: "帳號名稱或密碼不正確。" };
    }
    const token = newSessionToken();
    this.sessions.set(token, account.id);
    return { token, account: publicAccount(account) };
  }

  async logout(token) {
    this.sessions.delete(String(token || ""));
    return { ok: true };
  }

  async accountForToken(token) {
    const id = this.sessions.get(String(token || ""));
    return publicAccount(id ? this.accounts.get(id) : null);
  }

  async getAccount(id) {
    return publicAccount(this.accounts.get(id));
  }

  async getByName(rawName) {
    const id = this.byName.get(accountNameKey(normalizeAccountName(rawName)));
    return publicAccount(id ? this.accounts.get(id) : null);
  }

  async addCoins(accountId, amount) {
    const n = Math.max(0, Math.trunc(Number(amount) || 0));
    const account = this.accounts.get(accountId);
    if (!account) return 0;
    account.coins += n;
    return account.coins;
  }

  async addFriend(accountId, friendName) {
    const me = this.accounts.get(accountId);
    if (!me) return { error: "請先登入。" };
    const named = validateAccountName(friendName);
    if (named.error) return named;
    const friendId = this.byName.get(accountNameKey(named.name));
    const friend = friendId ? this.accounts.get(friendId) : null;
    if (!friend) return { error: "找不到此帳號。" };
    if (friend.id === me.id) return { error: "不可將自己加為好友。" };
    const mine = this.friends.get(me.id) || new Set();
    if (mine.has(friend.id)) return { error: "已經是好友。" };
    mine.add(friend.id);
    this.friends.set(me.id, mine);
    const theirs = this.friends.get(friend.id) || new Set();
    theirs.add(me.id);
    this.friends.set(friend.id, theirs);
    return { ok: true, friend: publicAccount(friend) };
  }

  async setDisplayName(accountId, rawName) {
    const account = this.accounts.get(accountId);
    if (!account) return { error: "請先登入。" };
    const cleaned = String(rawName || "").trim().slice(0, 12);
    account.displayName = cleaned;
    return { ok: true, account: publicAccount(account) };
  }

  async listFriends(accountId) {
    const ids = this.friends.get(accountId);
    if (!ids) return [];
    return [...ids].map((id) => publicAccount(this.accounts.get(id))).filter(Boolean);
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  coins INTEGER NOT NULL DEFAULT 0,
  display_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS friendships (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  friend_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, friend_id),
  CHECK (account_id <> friend_id)
);
CREATE INDEX IF NOT EXISTS sessions_account_idx ON sessions(account_id);
`;

export class PostgresStore {
  constructor(pool) {
    this.pool = pool;
  }

  async migrate() {
    await this.pool.query(SCHEMA);
    await this.pool.query("ALTER TABLE accounts ADD COLUMN IF NOT EXISTS display_name TEXT NOT NULL DEFAULT ''");
  }

  async register(rawName, rawPassword) {
    const named = validateAccountName(rawName);
    if (named.error) return named;
    const pwd = validatePassword(rawPassword);
    if (pwd.error) return pwd;
    const key = accountNameKey(named.name);
    const id = newId();
    const passwordHash = await hashPassword(pwd.password);
    const token = newSessionToken();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query("SELECT id FROM accounts WHERE name_key = $1", [key]);
      if (existing.rowCount) {
        await client.query("ROLLBACK");
        return { error: "此帳號名稱已被使用。" };
      }
      await client.query(
        "INSERT INTO accounts (id, name, name_key, password_hash, coins) VALUES ($1, $2, $3, $4, 0)",
        [id, named.name, key, passwordHash],
      );
      await client.query("INSERT INTO sessions (token, account_id) VALUES ($1, $2)", [token, id]);
      await client.query("COMMIT");
      return { token, account: publicAccount({ id, name: named.name, coins: 0, display_name: "" }) };
    } catch (err) {
      try { await client.query("ROLLBACK"); } catch { /* ignore */ }
      if (err && err.code === "23505") return { error: "此帳號名稱已被使用。" };
      throw err;
    } finally {
      client.release();
    }
  }

  async login(rawName, rawPassword) {
    const named = validateAccountName(rawName);
    if (named.error) return { error: "帳號名稱或密碼不正確。" };
    const pwd = validatePassword(rawPassword);
    if (pwd.error) return { error: "帳號名稱或密碼不正確。" };
    const key = accountNameKey(named.name);
    const { rows } = await this.pool.query(
      "SELECT id, name, coins, display_name, password_hash FROM accounts WHERE name_key = $1",
      [key],
    );
    const row = rows[0];
    if (!row || !(await verifyPassword(pwd.password, row.password_hash))) {
      return { error: "帳號名稱或密碼不正確。" };
    }
    const token = newSessionToken();
    await this.pool.query("INSERT INTO sessions (token, account_id) VALUES ($1, $2)", [token, row.id]);
    return { token, account: publicAccount(row) };
  }

  async logout(token) {
    await this.pool.query("DELETE FROM sessions WHERE token = $1", [String(token || "")]);
    return { ok: true };
  }

  async accountForToken(token) {
    const { rows } = await this.pool.query(
      `SELECT a.id, a.name, a.coins, a.display_name
         FROM sessions s JOIN accounts a ON a.id = s.account_id
        WHERE s.token = $1`,
      [String(token || "")],
    );
    return publicAccount(rows[0]);
  }

  async getAccount(id) {
    const { rows } = await this.pool.query("SELECT id, name, coins, display_name FROM accounts WHERE id = $1", [id]);
    return publicAccount(rows[0]);
  }

  async getByName(rawName) {
    const { rows } = await this.pool.query(
      "SELECT id, name, coins, display_name FROM accounts WHERE name_key = $1",
      [accountNameKey(normalizeAccountName(rawName))],
    );
    return publicAccount(rows[0]);
  }

  async addCoins(accountId, amount) {
    const n = Math.max(0, Math.trunc(Number(amount) || 0));
    if (!n) {
      const acc = await this.getAccount(accountId);
      return acc ? acc.coins : 0;
    }
    const { rows } = await this.pool.query(
      "UPDATE accounts SET coins = coins + $2 WHERE id = $1 RETURNING coins",
      [accountId, n],
    );
    return rows[0] ? Number(rows[0].coins) : 0;
  }

  async addFriend(accountId, friendName) {
    const me = await this.getAccount(accountId);
    if (!me) return { error: "請先登入。" };
    const named = validateAccountName(friendName);
    if (named.error) return named;
    const friend = await this.getByName(named.name);
    if (!friend) return { error: "找不到此帳號。" };
    if (friend.id === me.id) return { error: "不可將自己加為好友。" };
    const existing = await this.pool.query(
      "SELECT 1 FROM friendships WHERE account_id = $1 AND friend_id = $2",
      [me.id, friend.id],
    );
    if (existing.rowCount) return { error: "已經是好友。" };
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "INSERT INTO friendships (account_id, friend_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [me.id, friend.id],
      );
      await client.query(
        "INSERT INTO friendships (account_id, friend_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [friend.id, me.id],
      );
      await client.query("COMMIT");
    } catch (err) {
      try { await client.query("ROLLBACK"); } catch { /* ignore */ }
      throw err;
    } finally {
      client.release();
    }
    return { ok: true, friend };
  }

  async setDisplayName(accountId, rawName) {
    const cleaned = String(rawName || "").trim().slice(0, 12);
    const { rows } = await this.pool.query(
      "UPDATE accounts SET display_name = $2 WHERE id = $1 RETURNING id, name, coins, display_name",
      [accountId, cleaned],
    );
    if (!rows[0]) return { error: "請先登入。" };
    return { ok: true, account: publicAccount(rows[0]) };
  }

  async listFriends(accountId) {
    const { rows } = await this.pool.query(
      `SELECT a.id, a.name, a.coins, a.display_name
         FROM friendships f JOIN accounts a ON a.id = f.friend_id
        WHERE f.account_id = $1
        ORDER BY a.name`,
      [accountId],
    );
    return rows.map(publicAccount);
  }
}

export function usePostgres() {
  return Boolean(process.env.DATABASE_URL) && process.env.NODE_ENV === "production";
}

export function createMemoryService() {
  return new MemoryStore();
}

export async function openAccountService() {
  if (!usePostgres()) return new MemoryStore();
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 5,
  });
  // Avoid logging the connection string or any secret on failure.
  let lastErr;
  for (let attempt = 1; attempt <= 8; attempt++) {
    try {
      const store = new PostgresStore(pool);
      await store.migrate();
      console.log("accounts: postgres ready");
      return store;
    } catch (err) {
      lastErr = err;
      console.error(`accounts: postgres connect failed (attempt ${attempt})`);
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  throw lastErr;
}
