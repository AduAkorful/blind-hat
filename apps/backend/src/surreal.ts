// The service's index in SurrealDB, over the network, for a host that wipes its
// disk. The same data as the SQLite version, as the same methods. Everything in
// it is a copy of public chain data; the connection details are the secret and
// come only from the environment.
import { type RealmCall, type RoundView, MSG_CALL, emptyHatBytes, hatHashBytes, hatOf, roundOf, roundRef } from "@blind-hat/chain";
import { RecordId, Surreal } from "surrealdb";
import { type CheckRow, type RelayRow, type Store, isOver, now } from "./store.ts";

export interface SurrealOptions {
  url: string;
  namespace: string;
  database: string;
  username: string;
  password: string;
}

// Schemaless tables with the indexes the lookups need. Record ids are built here
// from each table's key, so a write is an upsert and a repeat changes nothing.
const SCHEMA = `
DEFINE TABLE IF NOT EXISTS cursor SCHEMALESS;
DEFINE TABLE IF NOT EXISTS calls SCHEMALESS;
DEFINE INDEX IF NOT EXISTS calls_height ON calls FIELDS height;
DEFINE INDEX IF NOT EXISTS calls_award ON calls FIELDS func, caller;
DEFINE TABLE IF NOT EXISTS hats SCHEMALESS;
DEFINE TABLE IF NOT EXISTS rounds SCHEMALESS;
DEFINE TABLE IF NOT EXISTS wallet_rounds SCHEMALESS;
DEFINE INDEX IF NOT EXISTS wallet_rounds_addr ON wallet_rounds FIELDS addr;
DEFINE INDEX IF NOT EXISTS wallet_rounds_round ON wallet_rounds FIELDS round;
DEFINE TABLE IF NOT EXISTS checks SCHEMALESS;
DEFINE INDEX IF NOT EXISTS checks_round ON checks FIELDS round;
DEFINE INDEX IF NOT EXISTS checks_status ON checks FIELDS status;
DEFINE TABLE IF NOT EXISTS relays SCHEMALESS;
DEFINE INDEX IF NOT EXISTS relays_ip ON relays FIELDS ip, at;
DEFINE INDEX IF NOT EXISTS relays_round ON relays FIELDS round, at;
`;

/**
 * Connects and signs in as a user of this one database (what Surreal Cloud and a
 * careful setup give), and failing that as a root or namespace user. The sign-in
 * details are kept by the client, so it signs in again after a dropped connection
 * or an expired token, which a service that runs for weeks needs.
 */
export async function connectSurreal(o: SurrealOptions): Promise<Surreal> {
  const levels = [
    { namespace: o.namespace, database: o.database, username: o.username, password: o.password },
    { username: o.username, password: o.password },
  ];
  let failure: unknown = null;
  for (const authentication of levels) {
    const db = new Surreal();
    try {
      await db.connect(o.url, { namespace: o.namespace, database: o.database, authentication });
      return db;
    } catch (e) {
      failure = e;
      await closeSurreal(db);
    }
  }
  throw failure;
}

/**
 * Closes a connection without waiting for the server to say goodbye. On Surreal Cloud
 * `close()` takes about a minute to return, longer than a host gives a service to stop.
 */
export async function closeSurreal(db: Surreal, waitMs = 3000): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([db.close().catch(() => {}), new Promise<void>((done) => (timer = setTimeout(done, waitMs)))]);
  clearTimeout(timer);
}

type Row = Record<string, unknown>;

export class SurrealStore implements Store {
  private readonly db: Surreal;
  private readonly chainId: string;
  private readonly realm: string;

  private constructor(db: Surreal, chainId: string, realm: string) {
    this.db = db;
    this.chainId = chainId;
    this.realm = realm;
  }

  /** Connects and makes the tables. */
  static async open(o: SurrealOptions, chainId: string, realm: string): Promise<SurrealStore> {
    const db = await connectSurreal(o);
    try {
      const store = new SurrealStore(db, chainId, realm);
      await db.query(SCHEMA).collect();
      return store;
    } catch (e) {
      await closeSurreal(db);
      throw e;
    }
  }

  async close(): Promise<void> {
    await closeSurreal(this.db);
  }

  private async rows<T = Row>(sql: string, vars: Record<string, unknown> = {}): Promise<T[]> {
    const [rows] = await this.db.query<[T[]]>(sql, vars).collect();
    return rows ?? [];
  }

  private async exec(sql: string, vars: Record<string, unknown> = {}): Promise<void> {
    await this.db.query(sql, vars).collect();
  }

  async cursor(): Promise<number | null> {
    const rows = await this.rows<{ height: number }>("SELECT height FROM $id", { id: new RecordId("cursor", "main") });
    return rows[0] ? Number(rows[0].height) : null;
  }

  async commitBlock(calls: RealmCall[], height: number): Promise<void> {
    const { callRows, hatRows } = this.callParts(calls);
    // One transaction: the calls and the cursor are both there after a restart, or neither.
    await this.exec(
      `BEGIN TRANSACTION;
       INSERT IGNORE INTO calls $calls;
       INSERT IGNORE INTO hats $hats;
       UPSERT $cursor CONTENT { height: $height };
       COMMIT TRANSACTION;`,
      { calls: callRows, hats: hatRows, cursor: new RecordId("cursor", "main"), height },
    );
  }

  async addCalls(calls: RealmCall[]): Promise<void> {
    const { callRows, hatRows } = this.callParts(calls);
    await this.exec("INSERT IGNORE INTO calls $calls; INSERT IGNORE INTO hats $hats;", { calls: callRows, hats: hatRows });
  }

  private callParts(calls: RealmCall[]): { callRows: Row[]; hatRows: Row[] } {
    const callRows: Row[] = [];
    const hatRows: Row[] = [];
    for (const c of calls) {
      const round = roundOf(c.msg);
      callRows.push({
        id: new RecordId("calls", `${c.height}-${c.txIndex}-${c.msgIndex}`),
        height: c.height,
        tx_index: c.txIndex,
        msg_index: c.msgIndex,
        time: c.time,
        hash: c.txHash,
        func: c.msg.func,
        caller: c.msg.caller,
        round,
        msg: JSON.stringify(c.msg),
      });
      const hat = hatOf(c.msg);
      if (round !== null && hat) {
        const row = this.hatRow(round, hat);
        if (row) hatRows.push(row);
      }
    }
    return { callRows, hatRows };
  }

  private hatRow(round: number, bytes: Uint8Array): Row | null {
    let hash: string;
    try {
      hash = hatHashBytes(roundRef(this.chainId, this.realm, round), bytes);
    } catch {
      return null; // too malformed to hash; no change can have recorded it
    }
    return { id: new RecordId("hats", `${round}-${hash}`), round, hash, bytes };
  }

  async claimedAwards(addr: string): Promise<Set<string>> {
    const rows = await this.rows<{ msg: string }>("SELECT msg FROM calls WHERE func = 'ClaimAward' AND caller = $addr", { addr });
    return new Set(rows.map((r) => (JSON.parse(r.msg) as { args: string[] }).args[0] ?? ""));
  }

  async hat(round: number, hash: string): Promise<Uint8Array | null> {
    const rows = await this.rows<{ bytes: Uint8Array }>("SELECT bytes FROM $id", { id: new RecordId("hats", `${round}-${hash}`) });
    return rows[0] ? new Uint8Array(rows[0].bytes) : null;
  }

  async callsAt(height: number): Promise<RealmCall[]> {
    const rows = await this.rows<{ height: number; tx_index: number; msg_index: number; time: number; hash: string; msg: string }>(
      "SELECT height, tx_index, msg_index, time, hash, msg FROM calls WHERE height = $height ORDER BY tx_index, msg_index",
      { height },
    );
    return rows.map((r) => ({ height: Number(r.height), time: Number(r.time), txIndex: Number(r.tx_index), msgIndex: Number(r.msg_index), txHash: r.hash, msg: { ...JSON.parse(r.msg), typeUrl: MSG_CALL } }));
  }

  async putRound(view: RoundView, height: number): Promise<void> {
    const people: Row[] = [];
    const add = (addr: string, role: string) => people.push({ id: new RecordId("wallet_rounds", `${addr}-${view.id}-${role}`), addr, round: view.id, role });
    add(view.host, "host");
    for (const m of view.members) add(m.addr, "member");
    for (const i of view.invited) add(i.addr, "invited");
    for (const q of view.requests) add(q.addr, "requested");
    const empty = this.hatRow(view.id, emptyHatBytes());
    // The round, its hat and who is in it change together.
    await this.exec(
      `BEGIN TRANSACTION;
       UPSERT $rid CONTENT { rid: $id, json: $json, height: $height, at: $at };
       DELETE wallet_rounds WHERE round = $id;
       INSERT IGNORE INTO wallet_rounds $people;
       ${empty ? "INSERT IGNORE INTO hats $empty;" : ""}
       COMMIT TRANSACTION;`,
      { rid: new RecordId("rounds", String(view.id)), id: view.id, json: JSON.stringify(view), height, at: now(), people, empty: empty ? [empty] : [] },
    );
  }

  async round(id: number): Promise<RoundView | null> {
    const rows = await this.rows<{ json: string }>("SELECT json FROM $rid", { rid: new RecordId("rounds", String(id)) });
    return rows[0] ? (JSON.parse(rows[0].json) as RoundView) : null;
  }

  async activeRoundIds(): Promise<number[]> {
    const rows = await this.rows<{ rid: number; json: string }>("SELECT rid, json FROM rounds");
    return rows.filter((r) => !isOver((JSON.parse(r.json) as RoundView).phase)).map((r) => Number(r.rid));
  }

  async roundsOf(addr: string): Promise<{ round: RoundView; roles: string[] }[]> {
    const rows = await this.rows<{ round: number; role: string }>("SELECT round, role FROM wallet_rounds WHERE addr = $addr", { addr });
    const roles = new Map<number, string[]>();
    for (const r of rows) roles.set(Number(r.round), [...(roles.get(Number(r.round)) ?? []), r.role]);
    const out: { round: RoundView; roles: string[] }[] = [];
    for (const id of [...roles.keys()].sort((a, b) => b - a)) {
      const round = await this.round(id);
      if (round) out.push({ round, roles: roles.get(id)! });
    }
    return out;
  }

  async check(round: number, key: string): Promise<CheckRow | null> {
    const rows = await this.rows("SELECT * FROM $id", { id: new RecordId("checks", `${round}-${key}`) });
    return rows[0] ? toCheck(rows[0]) : null;
  }

  async checks(round: number): Promise<CheckRow[]> {
    return (await this.rows("SELECT * FROM checks WHERE round = $round ORDER BY key", { round })).map(toCheck);
  }

  async putCheck(c: Omit<CheckRow, "at">): Promise<void> {
    await this.exec("UPSERT $id CONTENT $row", {
      id: new RecordId("checks", `${c.round}-${c.key}`),
      row: {
        round: c.round,
        key: c.key,
        status: c.status,
        finding: c.finding === null ? null : JSON.stringify(c.finding),
        error: c.error,
        ms: c.ms,
        flag_tx: c.flagTx,
        flag_error: c.flagError,
        at: now(),
      },
    });
  }

  async pendingChecks(): Promise<number> {
    const rows = await this.rows<{ n: number }>("SELECT count() AS n FROM checks WHERE status = 'pending' GROUP ALL");
    return Number(rows[0]?.n ?? 0);
  }

  async addRelay(r: RelayRow): Promise<void> {
    await this.exec("CREATE relays CONTENT $row", { row: { round: r.round, who: r.who, ip: r.ip, at: r.at, status: r.status, tx: r.tx, error: r.error } });
  }

  async relaysSince(since: number, by: { ip: string } | { round: number }): Promise<number> {
    const where = "ip" in by ? "ip = $v" : "round = $v";
    const rows = await this.rows<{ n: number }>(`SELECT count() AS n FROM relays WHERE ${where} AND at >= $since AND status != 'refused' GROUP ALL`, { v: "ip" in by ? by.ip : by.round, since });
    return Number(rows[0]?.n ?? 0);
  }
}

function toCheck(r: Row): CheckRow {
  return {
    round: Number(r.round),
    key: r.key as string,
    status: r.status as CheckRow["status"],
    finding: r.finding === null || r.finding === undefined ? null : JSON.parse(r.finding as string),
    error: (r.error as string | null | undefined) ?? null,
    ms: Number(r.ms),
    flagTx: (r.flag_tx as string | null | undefined) ?? null,
    flagError: (r.flag_error as string | null | undefined) ?? null,
    at: Number(r.at),
  };
}
