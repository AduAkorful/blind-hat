# Blind Hat

Draw names for gifts, online, with nobody able to peek. Not the host, not the server, not the chain.

Most gift swaps have one person who knows everything: whoever made the list. Blind Hat has no list. Each person's own browser locks and shuffles the cards as they join, and everyone learns one name: who they give to. It runs on [gno.land](https://gno.land), so anyone can check that the draw was fair.

**[Watch the demo](https://youtu.be/65r_L8EM1ik)** (2 min 28 s), or **[try a practice round](https://blind-hat.vercel.app/practice)**: it takes about a minute and needs no wallet.

## How a round goes

1. **Start a hat.** The host picks the occasion, the dates and a look for the keepsakes, then invites people by wallet address or single-use link. The host pays the group's network fees.
2. **Join.** Your browser locks every card in the hat, adds yours and shuffles them all, with a proof that it did so honestly.
3. **Open.** Once the host starts the draw, everyone opens once, adding their piece of the key. When the last person has, you can read one card: the person you give to.
4. **Guess.** From exchange day, name who you think had you.
5. **Reveal night.** Everyone turns their card over and the whole circle shows for the first time.
6. **Keep it.** Everyone who finishes can keep a one-of-a-kind picture the realm draws from the round. It can't be sold or passed on.

A round needs at least four people, and nobody draws themselves. Secret Santa and birthdays are the first occasions. New ones can be added without changing the realm.

## Why nobody can peek

- **The order stays hidden as long as one person keeps their shuffle secret.** Everyone shuffles, so the host or the server alone can't work it out.
- **Every shuffle carries a proof.** A checking service reads each one as it lands, and anyone else can too, in the app or with a command.
- **Cheating is caught in the realm.** Anyone can flag a bad proof. The realm checks that one part itself and takes the cheater out.

What is public: who is in a round, their names and wishes, guesses, and who gave to whom once cards are revealed. [Architecture](docs/architecture.md) has the details.

## Status

Live on Gno.land mainnet (`gnoland-1`). It uses real GNOT and has not been audited. The same realm also runs on the Onyx testnet.

| What | Where |
| --- | --- |
| App | [blind-hat.vercel.app](https://blind-hat.vercel.app) |
| Realm | [`gno.land/r/g1k2wudgz52w4j5admxsqtsj6ke73h9sz3f6rt7m/blindhat/v1`](https://gno.land/r/g1k2wudgz52w4j5admxsqtsj6ke73h9sz3f6rt7m/blindhat/v1) (testnet copy on [Onyx](https://onyx.testnets.gno.land/r/g1k2wudgz52w4j5admxsqtsj6ke73h9sz3f6rt7m/blindhat/v1)) |
| Checking service | [blind-hat-checker.onrender.com](https://blind-hat-checker.onrender.com/healthz) |

A real round needs the [Adena](https://www.adena.app) wallet in your browser. Whole rounds have been played on a local chain, from the first invitation to the keepsakes.

## Layout

| Path | What it is |
| --- | --- |
| `realms/blindhat` | The realm: rounds, invitations, the hat, flags, redraws, pots, keepsakes, awards, profiles, and the lists of occasions and designs |
| `realms/lib/bhcrypto` | Checks key, reveal and flagged proofs on BN254 inside the realm |
| `realms/lib/ornament` | What every design shares: the `Input` a token is drawn from, seeded bytes, trig tables, escaping |
| `realms/lib/design` | What a design realm needs besides its art: its pages, NFT metadata and theme list |
| `realms/designs/*` | The art. `secretsanta2026` (op-art keepsakes) and `awards2026` are drawn by the main realm; `birthday2026` is a design realm of its own, the pattern for designs added after launch |
| `packages/crypto` | The draw's cryptography in TypeScript: cards, mixes, proofs |
| `packages/ornament` | The same toolkit and designs in TypeScript |
| `packages/chain` | Transactions, RPC, the round's JSON view, and the checker that `apps/check` and `apps/backend` share |
| `packages/client` | Everything the app does, without screens: signers and session keys, reads, secrets and the recovery code, one function per step |
| `apps/web` | The app |
| `apps/backend` | Checks every change to the hat as it lands and flags cheats, indexes rounds, works out notifications, relays link requests. It holds no secrets of the draw |
| `apps/check` | `blindhat-check`: verify a round yourself from the public record |
| `scripts` | Realm tests, the deployable bundle and the Onyx upload |
| `docs` | [How the parts fit together](docs/architecture.md) |

The TypeScript and Gno versions of the cryptography and the keepsake art must agree byte for byte. Tests on both sides share the same vectors.

## Develop

Use Node 22.18 or newer and the official **Gno v1.8.0-rc.1** tools ([release](https://github.com/gnolang/gno/releases/tag/v1.8.0-rc.1)), checked against the release checksums.

| Task | Command |
| --- | --- |
| Install | `npm install` |
| Type-check everything | `npm run typecheck` |
| TypeScript tests | `npm test` |
| Run the app | `npm run dev -w @blind-hat/web` |
| Every step on one plain page, for development | the same, then open `/dev.html` |
| Run the backend | `npm run dev -w @blind-hat/backend` |
| Realm tests and lint | `GNO=… GNOROOT=… scripts/test-realms` |
| Deployable realms for a publisher | `scripts/prepare-realms <publisher-address> <out-dir>` |
| Upload (see what it would cost first) | `scripts/upload-realms <key-name> --network onyx|mainnet --dry-run`, then without `--dry-run`; on Onyx, `--rehearsal` adds a second copy of the realm with short waits |

### Check a round yourself

The fairness of a round rests on at least one honest checker. The backend is one, and anyone can be another:

```bash
node apps/check/src/main.ts <round id> --network onyx --realm gno.land/r/g1k2wudgz52w4j5admxsqtsj6ke73h9sz3f6rt7m/blindhat/v1
```

It re-checks every registration, mix, leave and open from the public record. If something fails, it writes the evidence to files and prints the `gnokey` command that sends the flag. A flag that holds removes the cheater; a wrong one only costs its sender's gas.

## License

Copyright 2026 AduAkorful. All rights reserved. The source is published for reading and evaluation. See [LICENSE](LICENSE).
