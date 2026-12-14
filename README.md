# Blind Hat

Gift draws on gno.land that nobody can peek at, not even the host. Secret Santa is the first occasion.

Everyone's browser shuffles and locks the hat when they register, so no single person, server or realm ever knows who drew whom. You only learn your own match. After the exchange, members can guess who had them, reveal on reveal night, and keep a one-of-a-kind ornament for the round.

## Status

In development. Nothing is deployed yet.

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
| `docs` | How the parts fit together |

The TypeScript and Gno versions of the crypto and the ornament must agree byte for byte. Tests on both sides share the same vectors.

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
| Upload to Onyx (see what it would cost first) | `scripts/upload-onyx <key-name> --dry-run`, then without `--dry-run`; add `--rehearsal` for a second copy of the realm with short waits |

### Check a round yourself

The fairness of a round rests on at least one honest checker. The backend is one, and anyone can be another:

```bash
node apps/check/src/main.ts <round id> --network onyx --realm gno.land/r/<publisher>/blindhat/v1
```

It re-checks every registration, mix, leave and open from the public record. If something fails, it writes the evidence to files and prints the `gnokey` command that sends the flag. A flag that holds removes the cheater; a wrong one only costs its sender's gas.

- [Architecture](docs/architecture.md)

## License

Copyright 2026 AduAkorful. All rights reserved. The source is published for reading and evaluation. See [LICENSE](LICENSE).
