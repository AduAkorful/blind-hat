# Blind Hat

Gift draws on gno.land that nobody can peek at, not even the host. Secret Santa is the first occasion.

Everyone's browser shuffles and locks the hat when they register, so no single person, server or realm ever knows who drew whom. You only learn your own match. After the exchange, members can guess their Santa, reveal on reveal night, and keep a one-of-a-kind ornament for the round.

## Status

In development. Nothing is deployed yet.

## Layout

| Path | What it is |
| --- | --- |
| `realms/blindhat` | The realm: rounds, invitations, the hat, flags, redraws, pots, keepsakes, profiles |
| `realms/lib/bhcrypto` | Checks key, reveal and flagged proofs on BN254 inside the realm |
| `realms/lib/ornament` | Draws a keepsake ornament as SVG from its seed |
| `realms/editions/y2026` | The 2026 ornament parts. Each year is a new package |
| `packages/crypto` | The draw's cryptography in TypeScript: cards, mixes, proofs |
| `packages/ornament` | The same ornament generator in TypeScript |
| `packages/chain` | Realm paths, call encoding and RPC reads |
| `apps/web` | The app |
| `apps/backend` | Checks every mix, indexes rounds, keeps notifications, relays requests, renders share images. It holds no secrets of the draw |
| `apps/check` | `blindhat-check`: verify a round yourself from the public record |
| `scripts` | Realm tests and the deployable bundle |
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
| Run the backend | `npm run dev -w @blind-hat/backend` |
| Realm tests and lint | `GNO=… GNOROOT=… scripts/test-realms` |
| Deployable realms for a publisher | `scripts/prepare-realms <publisher-address> <out-dir>` |

- [Architecture](docs/architecture.md)

## License

Copyright 2026 AduAkorful. All rights reserved. The source is published for reading and evaluation. See [LICENSE](LICENSE).
