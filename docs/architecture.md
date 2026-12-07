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

## Networks

Gno sources use gnodev's default test1 address, so tests run in place. `scripts/prepare-realms` rewrites it to the publisher's address for a deployment.
