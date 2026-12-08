// The flow tests' chain: the practice table (src/practice.ts) under the local
// realm's path. The flows run against the same table the practice round uses,
// so the practice round cannot drift from what the flows expect.
import { TEST1, realmPath } from "@blind-hat/chain";
import { type Config, makeConfig } from "../src/index.ts";
import { PracticeTable } from "../src/practice.ts";

export const CFG: Config = makeConfig({ network: "local", realm: realmPath(TEST1) });

export type { Sent } from "../src/practice.ts";

export class FakeChain extends PracticeTable {
  constructor() {
    super(CFG);
  }
}
