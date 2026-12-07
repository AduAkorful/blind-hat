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
 ├─ rounds, members, the current hat (older ones by hash), dates, pots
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

`packages/crypto` and `realms/lib/bhcrypto` must hash and encode the same way. `packages/ornament` and `realms/lib/ornament` with `realms/editions/*` must draw the same SVG. The TypeScript side writes test vectors that the Gno tests check.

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

### The keepsake ornament

The realm stores a keepsake's inputs, not its picture, and draws the SVG when it is read. That keeps each token small and lets badge charms appear without a new transaction.

- **The toolkit** (`packages/ornament/src/toolkit.ts`, `realms/lib/ornament`) holds what every year shares:
  - the `Input` (seed, round seed, name, occasion, charms, bare);
  - seeded bytes from SHA-256;
  - integer trig tables, XML escaping and initials.
- **An edition** (`packages/ornament/src/editions/y2026.ts`, `realms/editions/y2026`) holds one year's palettes and parts, and offers `Render` and `Traits`. A published edition never changes; a new year is a new package.

Both sides use integers only and build one SVG string, so the app's preview is byte for byte what the realm draws.

```bash
npm run vectors -w @blind-hat/ornament   # regenerate the toolkit and y2026 vectors
npm run sheet -w @blind-hat/ornament -- sheet.html   # a sample sheet of ornaments to look at
```

### The realm

`realms/blindhat` keeps the rules: who is in a round, when each step may happen, what was sent, and who gets paid. Binary arguments are `[]byte`, which arrive as base64 and are decoded by the chain before the call, so the realm pays nothing to read them.

- **What it stores:** the current hat as one byte string, and for every change to it a history entry: the step, the hashes of the hat before and after, the hash of the proof, who sent it and when. Proofs and older hats stay in their transactions, where anyone can fetch them.
- **How it stores it:** each round is one small struct. Its members, history entries, flags and link requests are packed into one string each (`codec.gno`), and its invitations and links are plain maps. Profiles and wallet records sit in 32 maps chosen by the address's last character. Storage deposit is the realm's main cost, and on gno.land every tree node or struct of its own costs 1–2 KB whatever it holds, while a packed string costs little more than its bytes. A call unpacks the members it needs and packs them back before it returns.
- **What it checks itself:**
  - at Join, the key proof, and that the new hat has one more card and the right lock sum;
  - at Leave, the leaver's own card, one card fewer and the lock sum;
  - at Open, the salt against the hash committed at Join;
  - at Reveal, the reveal proof;
  - on a flag, the one part named: a lock, a cut-and-choose round of a mix, an unlock, an open piece or a malformed card. The evidence is the transaction's own bytes, matched against the stored hashes.
- **What it leaves to checkers:** whole mix proofs. Anyone who finds a failing part calls `Flag`. A flag that holds removes and bars the cheater and winds the hat back; a false one fails and costs only its sender's gas.
- **Winding back:** a removal before Start, an upheld flag and a redraw all name the hat version to return to. `Restore` takes those bytes from the old transaction and checks them against the stored hash. Everyone who registered later rejoins, and after a redraw everyone else mixes once more.
- **Money:** `Create` takes the host's GNOT into a gas pot and an optional Detective pot. Invitations and approvals send each member a starter amount, a relayed link request pays its relayer a fixed fee, Detectives share their pot from a week after reveal night, and the host takes back the rest.
- **Keepsakes** mint on a member's first Guess, Reveal or Keep from exchange day. They cannot be transferred. A keepsake lives in its member's record: its id is `<round>-<place>`, and it keeps only the edition year, the name and the time it was minted. `Keepsakes()` is a read-only GRC721 teller worked out from those records, so a mint adds no ledger entries, and every write to it fails. `TokenURI` points at a JSON page in the usual NFT shape, whose image is the SVG drawn on read with the live badge charms.
- **Pages:** `Render` serves the home page, each round, each profile, each keepsake's page, SVG and metadata, and a JSON view of a round (`api/round/<id>`) for the app and the backend.

```bash
npm run fixtures -w @blind-hat/chain   # regenerate realms/blindhat/fixtures_test.gno
```

The realm tests play whole rounds from these fixtures: one honest round from `Create` to `Refund`, and one where every kind of cheat is flagged and removed. CI regenerates the fixtures and fails if they differ.

## Networks

Gno sources use gnodev's default test1 address, so tests run in place. `scripts/prepare-realms` rewrites it to the publisher's address for a deployment.
