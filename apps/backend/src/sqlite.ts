// The service's index in SQLite, on a local disk. Used in development and
// tests, and as the fallback when no SurrealDB is set.
import { DatabaseSync } from "node:sqlite";
import { type RealmCall, type RoundView, MSG_CALL, emptyHatBytes, hatHashBytes, hatOf, roundOf, roundRef } from "@blind-hat/chain";
import { type CheckRow, type RelayRow, type Store, isOver, now } from "./store.ts";

const SCHEMA = `
create table if not exists cursor (id integer primary key check (id = 1), height integer not null);
create table if not exists calls (
  height integer not null, tx_index integer not null, msg_index integer not null,
  time integer not null, hash text not null, func text not null, caller text not null,
  round integer, msg text not null,
  primary key (height, tx_index, msg_index)
);
create index if not exists calls_round on calls (round, func);
create table if not exists hats (round integer not null, hash text not null, bytes blob not null, primary key (round, hash));
create table if not exists rounds (id integer primary key, json text not null, height integer not null, at integer not null);
create table if not exists wallet_rounds (addr text not null, round integer not null, role text not null, primary key (addr, round, role));
create table if not exists checks (
  round integer not null, key text not null, status text not null, finding text, error text,
  ms real not null default 0, flag_tx text, flag_error text, at integer not null,
  primary key (round, key)
);
create table if not exists relays (
  id integer primary key autoincrement, round integer not null, who text not null, ip text not null,
  at integer not null, status text not null, tx text, error text
);
create index if not exists relays_ip on relays (ip, at);
create index if not exists relays_round on relays (round, at);
`;

export class SqliteStore implements Store {
  readonly db: DatabaseSync;
  private readonly chainId: string;
  private readonly realm: string;

  constructor(path: string, chainId: string, realm: string) {
    this.db = new DatabaseSync(path);
    this.db.exec("pragma journal_mode = wal; pragma synchronous = normal;");
    this.db.exec(SCHEMA);
    this.chainId = chainId;
    this.realm = realm;
  }

  async close(): Promise<void> {
    this.db.close();
  }

  /** Runs f in one transaction. */
  private tx<T>(f: () => T): T {
    this.db.exec("begin");
    try {
      const out = f();
      this.db.exec("commit");
      return out;
    } catch (e) {
      this.db.exec("rollback");
      throw e;
    }
  }

  async cursor(): Promise<number | null> {
    const row = this.db.prepare("select height from cursor where id = 1").get() as { height: number } | undefined;
    return row ? row.height : null;
  }

  private setCursor(height: number): void {
    this.db.prepare("insert into cursor (id, height) values (1, ?) on conflict (id) do update set height = excluded.height").run(height);
  }

  /** Stores a block's realm calls, and the hat each hat-changing call carried. */
  async addCalls(calls: RealmCall[]): Promise<void> {
    this.insertCalls(calls);
  }

  async commitBlock(calls: RealmCall[], height: number): Promise<void> {
    this.tx(() => {
      this.insertCalls(calls);
      this.setCursor(height);
    });
  }

  private insertCalls(calls: RealmCall[]): void {
    const ins = this.db.prepare(
      "insert or ignore into calls (height, tx_index, msg_index, time, hash, func, caller, round, msg) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    for (const c of calls) {
      const round = roundOf(c.msg);
      ins.run(c.height, c.txIndex, c.msgIndex, c.time, c.txHash, c.msg.func, c.msg.caller, round, JSON.stringify(c.msg));
      const hat = hatOf(c.msg);
      if (round !== null && hat) this.addHat(round, hat);
    }
  }

  /** The award keys a wallet has claimed, from its indexed ClaimAward calls. */
  async claimedAwards(addr: string): Promise<Set<string>> {
    const rows = this.db.prepare("select msg from calls where func = 'ClaimAward' and caller = ?").all(addr) as { msg: string }[];
    return new Set(rows.map((r) => (JSON.parse(r.msg) as { args: string[] }).args[0] ?? ""));
  }

  private addHat(round: number, bytes: Uint8Array): string | null {
    let hash: string;
    try {
      hash = hatHashBytes(roundRef(this.chainId, this.realm, round), bytes);
    } catch {
      return null; // too malformed to hash; no change can have recorded it
    }
    this.db.prepare("insert or ignore into hats (round, hash, bytes) values (?, ?, ?)").run(round, hash, bytes);
    return hash;
  }

  async hat(round: number, hash: string): Promise<Uint8Array | null> {
    const row = this.db.prepare("select bytes from hats where round = ? and hash = ?").get(round, hash) as { bytes: Uint8Array } | undefined;
    return row ? new Uint8Array(row.bytes) : null;
  }

  /** The realm calls at a height, as fetch's matchers take them. */
  async callsAt(height: number): Promise<RealmCall[]> {
    const rows = this.db.prepare("select * from calls where height = ? order by tx_index, msg_index").all(height) as {
      height: number;
      tx_index: number;
      msg_index: number;
      time: number;
      hash: string;
      msg: string;
    }[];
    return rows.map((r) => ({ height: r.height, time: r.time, txIndex: r.tx_index, msgIndex: r.msg_index, txHash: r.hash, msg: { ...JSON.parse(r.msg), typeUrl: MSG_CALL } }));
  }

  async putRound(view: RoundView, height: number): Promise<void> {
    this.tx(() => {
      this.db.prepare("insert into rounds (id, json, height, at) values (?, ?, ?, ?) on conflict (id) do update set json = excluded.json, height = excluded.height, at = excluded.at").run(
        view.id,
        JSON.stringify(view),
        height,
        now(),
      );
      this.addHat(view.id, emptyHatBytes());
      this.db.prepare("delete from wallet_rounds where round = ?").run(view.id);
      const ins = this.db.prepare("insert or ignore into wallet_rounds (addr, round, role) values (?, ?, ?)");
      ins.run(view.host, view.id, "host");
      for (const m of view.members) ins.run(m.addr, view.id, "member");
      for (const i of view.invited) ins.run(i.addr, view.id, "invited");
      for (const q of view.requests) ins.run(q.addr, view.id, "requested");
    });
  }

  async round(id: number): Promise<RoundView | null> {
    const row = this.db.prepare("select json from rounds where id = ?").get(id) as { json: string } | undefined;
    return row ? (JSON.parse(row.json) as RoundView) : null;
  }

  /** Rounds that are not over, for the periodic refresh. */
  async activeRoundIds(): Promise<number[]> {
    const rows = this.db.prepare("select id, json from rounds").all() as { id: number; json: string }[];
    return rows.filter((r) => !isOver((JSON.parse(r.json) as RoundView).phase)).map((r) => r.id);
  }

  async roundsOf(addr: string): Promise<{ round: RoundView; roles: string[] }[]> {
    const rows = this.db.prepare("select round, group_concat(role) as roles from wallet_rounds where addr = ? group by round order by round desc").all(addr) as {
      round: number;
      roles: string;
    }[];
    const out: { round: RoundView; roles: string[] }[] = [];
    for (const r of rows) {
      const round = await this.round(r.round);
      if (round) out.push({ round, roles: r.roles.split(",") });
    }
    return out;
  }

  async check(round: number, key: string): Promise<CheckRow | null> {
    const row = this.db.prepare("select * from checks where round = ? and key = ?").get(round, key) as Record<string, unknown> | undefined;
    return row ? toCheck(row) : null;
  }

  async checks(round: number): Promise<CheckRow[]> {
    return (this.db.prepare("select * from checks where round = ? order by key").all(round) as Record<string, unknown>[]).map(toCheck);
  }

  async putCheck(c: Omit<CheckRow, "at">): Promise<void> {
    this.db
      .prepare(
        `insert into checks (round, key, status, finding, error, ms, flag_tx, flag_error, at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)
         on conflict (round, key) do update set status = excluded.status, finding = excluded.finding, error = excluded.error,
         ms = excluded.ms, flag_tx = excluded.flag_tx, flag_error = excluded.flag_error, at = excluded.at`,
      )
      .run(c.round, c.key, c.status, c.finding === null ? null : JSON.stringify(c.finding), c.error, c.ms, c.flagTx, c.flagError, now());
  }

  async pendingChecks(): Promise<number> {
    return (this.db.prepare("select count(*) as n from checks where status = 'pending'").get() as { n: number }).n;
  }

  async addRelay(r: RelayRow): Promise<void> {
    this.db.prepare("insert into relays (round, who, ip, at, status, tx, error) values (?, ?, ?, ?, ?, ?, ?)").run(r.round, r.who, r.ip, r.at, r.status, r.tx, r.error);
  }

  /** Relays sent or tried since a time, by IP address or by round. */
  async relaysSince(since: number, by: { ip: string } | { round: number }): Promise<number> {
    const q = "ip" in by ? "select count(*) as n from relays where ip = ? and at >= ? and status != 'refused'" : "select count(*) as n from relays where round = ? and at >= ? and status != 'refused'";
    return (this.db.prepare(q).get("ip" in by ? by.ip : by.round, since) as { n: number }).n;
  }
}

function toCheck(r: Record<string, unknown>): CheckRow {
  return {
    round: r.round as number,
    key: r.key as string,
    status: r.status as CheckRow["status"],
    finding: r.finding === null ? null : JSON.parse(r.finding as string),
    error: (r.error as string | null) ?? null,
    ms: r.ms as number,
    flagTx: (r.flag_tx as string | null) ?? null,
    flagError: (r.flag_error as string | null) ?? null,
    at: r.at as number,
  };
}
