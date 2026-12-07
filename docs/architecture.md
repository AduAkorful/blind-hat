# Architecture

## The parts

```
 browser (apps/web)                    backend (apps/backend, on Render)
 ├─ makes keys, mixes, opens           ├─ checks each mix as it lands
 ├─ uses packages/crypto               ├─ flags a failing proof
 └─ signs with the member's wallet     ├─ indexes rounds, keeps notifications
            │                          ├─ relays link requests for wallets with no GNOT
            ▼                          └─ turns ornament SVG into share images
 realm (realms/blindhat) ◄─────────────┘ reads the chain, holds no draw secrets
 ├─ rounds, members, the hat (stored by hash), dates, pots
 ├─ checks key, reveal and flagged proofs (realms/lib/bhcrypto, BN254)
 └─ keepsakes: GRC721, drawn as SVG on read (realms/lib/ornament)

 anyone: apps/check re-checks a round from the public record
```

## Who knows what

- **A member** knows only who they give to.
- **The realm** stores public cards, locks and hashes. It cannot read any pick.
- **The backend** sees only public data. It cannot read or change any pick. If it is down or dishonest, anyone can run `blindhat-check` and flag a bad mix.
- **The host** chooses who is in the round, but sees no picks.

## Shared code

`packages/crypto` and `realms/lib/bhcrypto` must hash and encode the same way. `packages/ornament` and `realms/lib/ornament` must draw the same SVG. The TypeScript side writes test vectors that the Gno tests check.

### The draw's cryptography

Everything runs on BN254 G1, because Gno has native `crypto/bn254`.

- **`packages/crypto`** does all of it:
  - keys;
  - joining, which locks every card, adds your own and mixes;
  - leaving, opening and reading your recipient;
  - revealing;
  - checking every proof.

  It runs in the browser, in the backend and in `blindhat-check`.
- **`realms/lib/bhcrypto`** only checks proofs. At Join it checks the key proof, at Reveal the reveal proof, and on a flag the one part named: a single lock, unlock, open piece or cut-and-choose round.

Every proof is bound to the chain, realm, round, caller, hat version and redraw count, so it cannot be replayed elsewhere. The mix proof is cut-and-choose with 80 rounds. Each round's plan comes from a seed, and the realm expands that seed the same way, so it can redo any single round.

```bash
npm run vectors -w @blind-hat/crypto   # regenerate realms/lib/bhcrypto/vectors_test.gno
npm run bench -w @blind-hat/crypto -- 8 30   # time a whole round
```

CI regenerates the vectors and fails if they differ from the committed file.

## Networks

Gno sources use gnodev's default test1 address, so tests run in place. `scripts/prepare-realms` rewrites it to the publisher's address for a deployment.
