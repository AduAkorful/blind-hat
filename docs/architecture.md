# Architecture

## The parts

```
 browser (apps/web, packages/client)   backend (apps/backend, on Render)
 ├─ makes keys, mixes, opens           ├─ checks each mix as it lands
 ├─ uses packages/crypto               ├─ flags a failing proof
 └─ signs: wallet or session key       ├─ indexes rounds, keeps notifications
            │                          ├─ relays link requests for wallets with no GNOT
            ▼                          └─ (later) web push, share images
 realm (realms/blindhat) ◄─────────────┘ reads the chain, holds no draw secrets
 ├─ rounds, members, the current hat (older ones by hash), dates, pots
 ├─ checks key, reveal and flagged proofs (realms/lib/bhcrypto, BN254)
 ├─ keepsakes and awards: GRC721, drawn as SVG on read
 └─ lists of occasions and designs the publisher extends
            │
            ▼
 design realms (realms/designs/*): each draws its tokens from the
 realm's KeepsakeInput / AwardInput, through realms/lib/design

 anyone: apps/check re-checks a round from the public record
```

## Who knows what

- **A member** knows only who they give to.
- **The realm** stores public cards, locks and hashes. It cannot read any pick.
- **The backend** sees only public data. It cannot read or change any pick. If it is down or dishonest, anyone can run `blindhat-check` and flag a bad mix.
- **The host** chooses who is in the round, but sees no picks.

## Shared code

`packages/crypto` and `realms/lib/bhcrypto` must hash and encode the same way. `packages/ornament` and `realms/lib/ornament` with `realms/designs/*` must draw the same SVG. The TypeScript side writes test vectors that the Gno tests check.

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

### Keepsakes, awards and designs

The realm stores a token's inputs, not its picture, and the SVG is drawn when it is read. That keeps each token small and lets charms and facts change without a transaction.

- **The toolkit** (`packages/ornament/src/toolkit.ts`, `realms/lib/ornament`) holds what every design shares:
  - the `Input`: seed, round seed, name, occasion, design, theme, award key, title, charms, facts and bare;
  - **facts**, numbers from the holder's public record (rounds kept, hosted and finished, watchdog flags, sparks, Santas named, the group's size, the year, the first year): a design may show them, so the same token grows with its holder;
  - seeded bytes from SHA-256, integer trig tables, XML escaping and initials.
- **A design** holds palettes, themes and parts, and offers `Render`, `Traits` and its theme list:
  - `secretsanta2026`, op-art ornaments (`packages/ornament/src/designs/secretsanta2026.ts`, `realms/designs/secretsanta2026`);
  - `awards2026`, the award medals;
  - `birthday2026`, a birthday design in a realm of its own.

  A published design never changes. A new one is a new package.
- **The design helper** (`realms/lib/design`) serves a design's pages: `keepsake/<id>.svg` and `.json`, `award/<id>.svg` and `.json`, `themes.json` and `preview/<theme>.svg`. The main realm serves its built-in designs with it, and a design realm's `Render` is one call to it.

Both sides use integers only and build one SVG string, so the app's preview is byte for byte what the chain draws.

```bash
npm run vectors -w @blind-hat/ornament   # regenerate the toolkit and design vectors
npm run sheet -w @blind-hat/ornament -- sheet.html   # a sample sheet of every design to look at
```

#### Occasions and designs after launch

A realm cannot change once it is published, so the lists are in the realm and only the publisher extends them:

- `AddOccasion(key, label)` adds an occasion, such as `birthday`;
- `AddDesign(id, path, kind, occasions, from, until)` registers a design drawn by the realm at `path`, for keepsakes of some occasions or for awards; `from` and `until` limit it to rounds whose exchange day falls in that window;
- `SetDefaultDesign(occasion, id)` sets what a round gets when its host picks nothing, and `RetireDesign(id)` stops new rounds from choosing one; its tokens still draw.

A host picks the design and a theme in `Create`, and can change them with `SetLook` until Start. A theme is a curated palette the design offers; an unknown key falls back to the colours the round seed picks.

To add a design: write it in `packages/ornament` and as a design realm like `realms/designs/birthday2026`, with shared vectors; publish the realm; then call `AddDesign`. Its tokens read `blindhat.KeepsakeInput(id)` or `blindhat.AwardInput(id)`, and the main realm points `TokenURI` at the design realm.

#### Awards

Awards are NFTs the protocol issues to reward players, apart from keepsakes. They cannot be transferred, and a wallet holds each once. Their token id is `<address>-<key>`.

- **Launch awards** are claimed with `ClaimAward(key, round)`, under rules the realm checks from the public record: `first-round` (kept a keepsake), `watchdog` (an upheld flag), `spark` (three rounds started from your referral), and two that need a round of at least six members, `detective` (you named your Santa) and `host` (your round reached exchange day). Six is the floor so farming one costs six wallets of the farmer's own money.
- **Later awards** are granted by a campaign realm: the publisher calls `AddAward(key, label, design, granter)`, and only the realm at `granter` may call `Grant(key, who)`. The campaign checks its own rule, for example from `blindhat.Facts(who)`.

`Awards()` is a read-only GRC721 teller, like `Keepsakes()`. `api/wallet/<address>` lists a wallet's facts, awards and the awards it can claim now, and `api/designs` lists the occasions, designs and awards.

### The realm

`realms/blindhat` keeps the rules: who is in a round, when each step may happen, what was sent, and who gets paid. Binary arguments are `[]byte`, which arrive as base64 and are decoded by the chain before the call, so the realm pays nothing to read them.

- **What it stores:** the current hat as one byte string, and for every change to it a history entry: the step, the hashes of the hat before and after, the hash of the proof, who sent it and when. Proofs and older hats stay in their transactions, where anyone can fetch them.
- **How it stores it:** each round is one small struct. Its members, history entries, flags and link requests are packed into one string each (`codec.gno`), and its invitations and links are plain maps. Profiles and wallet records sit in 32 maps chosen by the address's last character. Storage deposit is the realm's main cost, and on gno.land every tree node or struct of its own costs 1–2 KB whatever it holds, while a packed string costs little more than its bytes. A call unpacks the members it needs and packs them back before it returns.
- **What it checks itself:**
  - at Join, the key proof, and that the new hat has one more card and the right lock sum;
  - at Leave, the leaver's own card, one card fewer, the lock sum, and that the hat's base is unchanged (no flag looks at the base);
  - at Open, the salt against the hash committed at Join;
  - at Reveal, the reveal proof;
  - on a flag, the one part named: a lock, a cut-and-choose round of a mix, an unlock, an open piece or a malformed card. The evidence is the transaction's own bytes, matched against the stored hashes.
- **What it leaves to checkers:** whole mix proofs. Anyone who finds a failing part calls `Flag`. A flag that holds removes and bars the cheater and winds the hat back; a false one fails and costs only its sender's gas.
- **Winding back:** a removal before Start, an upheld flag and a redraw all name the hat version to return to. `Restore` takes those bytes from the old transaction and checks them against the stored hash. Everyone who registered later rejoins, and after a redraw everyone else mixes once more.
- **Money:** `Create` takes the host's GNOT into a gas pot and an optional Detective pot. Invitations and approvals send each member a starter amount, a relayed link request pays its relayer a fixed fee (60,000 ugnot, set from the measured cost of relaying one), Detectives share their pot from a week after reveal night, and the host takes back the rest.
- **Keepsakes** mint on a member's first Guess, Reveal or Keep from exchange day. They cannot be transferred. A keepsake lives in its member's record: its id is `<round>-<place>`, and it keeps only the name and the time it was minted; the round holds its design and theme. `Keepsakes()` is a read-only GRC721 teller worked out from those records, so a mint adds no ledger entries, and every write to it fails. `TokenURI` points at a JSON page in the usual NFT shape, served by the realm that draws the round's design, whose image is the SVG drawn on read with the live charms and facts.
- **Pages:** `Render` serves the home page, each round, each profile, each keepsake's and award's page, the built-in designs' SVG and metadata, and JSON for the app and the backend: `api/round/<id>`, `api/wallet/<address>` and `api/designs`. Gno's `append` grows a full slice only by what is asked, so building a long string piece by piece copies it every time; the realm's JSON writer keeps a buffer it doubles and writes each field in one call. A 100-member round's page, about 250 KB, reads in about 0.7 billion gas, under a quarter of the 3 billion query cap (measured in a test round).

```bash
npm run fixtures -w @blind-hat/chain   # regenerate realms/blindhat/fixtures_test.gno
```

The realm tests play whole rounds from these fixtures: one honest round from `Create` to `Refund`, and one where every kind of cheat is flagged and removed. CI regenerates the fixtures and fails if they differ.

## Checking a round

The realm checks only what it must. Whole mix proofs, every unlock and every open piece are checked offchain, by the backend and by anyone running `blindhat-check`. Both use one checker in `packages/chain`.

- **Reading the chain** (`packages/chain`): a small protobuf codec for gno.land's `std.Tx` and `vm.MsgCall` (`wire.ts`, `tx.ts`), secp256k1 keys and signing (`key.ts`), a JSON-RPC client (`rpc.ts`), and the round's JSON view (`realm.ts`). The realm records the block height of every change and every Open, so a proof is fetched from that one block and matched by its hash (`fetch.ts`).
- **The checker** (`check.ts`, `checkround.ts`) takes bytes and returns findings, with no network calls of its own. Each finding is the exact call that proves it: `Flag` with a part (`lock`, `mix`, `unlock`, `hat`) and index, or `FlagOpen` with a piece. A change that fails in a way no flag can show, which the realm's own checks should make impossible, is reported as unflaggable. Live changes are checked in step order, then the Opens after Start. A transaction that can't be read leaves only the checks that need it undone.
- **`blindhat-check <round>`** (`apps/check`) prints one line per change and Open, and for each finding writes the evidence to files and prints the `gnokey maketx call` that would flag it. It sends nothing and holds no key. Exit code 0 means every check passed, 1 a finding, 2 a usage or network error.
- **The backend** (`apps/backend`) follows the chain block by block and keeps an index, all of it rebuildable from the chain. The store (`src/store.ts`) has two versions: SQLite on a local disk (`src/sqlite.ts`, the default, for development and tests) and SurrealDB over the network (`src/surreal.ts`, chosen when `SURREAL_URL` and its four companions are set), so a host that wipes its disk loses nothing and the service resumes from its saved block. A block's calls and the cursor are written together. The database holds only public chain data; its connection settings are secrets that live in the host's environment:
  - it checks each change and Open in a worker thread seconds after it lands;
  - on a finding it sends the flag from its own wallet, after simulating it. Nothing is sent from exchange day on, when the realm stops taking flags, and a flag that fails is recorded, not retried;
  - when a wind-back waits for an old hat, it sends `Restore` with the bytes from the transaction that made it;
  - it relays link requests (`POST /relay`) after checking them offline, with limits per address and per round;
  - it works out each wallet's in-app notifications from public data (`GET /wallets/<addr>/notifications`), so reading them needs no signature. The rules live in `packages/client` (`notify.ts`), so the app works out the same list itself when there is no service.

  The rest of its API: `GET /healthz`, `/rounds/<id>` (the round with each change's check status and the checker's address), `/rounds/<id>/changes/<step>` (that change's transaction), `/rounds/<id>/hats/<hash>`, and `/wallets/<addr>/rounds`. Its settings are listed in `apps/backend/.env.example`; without `CHECKER_KEY` it checks but sends nothing.

```bash
npm run key -w @blind-hat/backend      # make the backend's wallet key in apps/backend/.env; prints the address to fund
npm run dev -w @blind-hat/backend      # follow a local gnodev and serve on port 8787
npm run secrets -w @blind-hat/backend -- <instance>   # for a host: wallet key and a SurrealDB user for one database, in apps/backend/.env.render.local
node apps/check/src/main.ts 1          # check round 1 on a local gnodev
node apps/check/src/main.ts 1 --network onyx --realm gno.land/r/<publisher>/blindhat/v1
```

## The app's client

`packages/client` is everything the app does, without screens: plain TypeScript with no React and no DOM, so the same code plays a round in the browser, in unit tests against a fake chain, and in Node against gnodev. The browser-only parts come in through small interfaces that `apps/web/src/platform` fills: the vault (IndexedDB) and the crypto jobs (a Web Worker).

- **Configuration** (`config.ts`): network, RPC node, chain id, realm path, an optional checking service, and the realm's waiting times. The app must work without the service, so every read and step has a chain-only path. A read gives up on the service after six seconds, since a free host sleeps, and "Your hats" adds the rounds this browser knows that the service hasn't read yet.
- **Signers** (`signer.ts`, `adena.ts`, `session.ts`): one `Signer` interface over three kinds:
  - Adena, for calls that move GNOT or are small and rare;
  - a session key, for `Join`, `Mix`, `Leave`, `Open`, `Guess`, `Reveal` and `Keep`, so Adena never has to display a hat or a proof. There is one key per wallet for this realm, kept across rounds, allowed only `vm/exec:<realm>`, with no expiry until revoked and a daily spend limit. If the key is missing, spent or revoked, the step goes to the wallet;
  - a plain key, for Node and tests.
- **Reads** (`reads.ts`, `store.ts`): the round, designs, wallet, balance and block time from the chain. The service's check states, rounds and notifications are used when there is one. `watch` follows new blocks and reports which rounds they touched.
- **Secrets** (`secrets.ts`, `vault.ts`): each wallet's draw secrets for a round come from a 16-byte seed, saved before anything is sent. The seed is shown once as a recovery code (`BH1-…`, Crockford base32), which brings it back in another browser.
- **Flows** (`flows.ts`): one function per thing a person does, from creating a round to claiming an award. Each reads the round fresh, refuses in plain words what the realm would refuse, does the crypto in the jobs, and sends. A hat change that races another is worked out again once. Registering waits while the service reports a fault that no flag has removed yet.
- **The rest:** keepsakes and awards drawn in the browser from the realm's input (`pictures.ts`), "check it yourself" with the shared checker (`check.ts`: the list of checks first, then a result for each, and the evidence as JSON when one fails; bytes from the checking service count only when they match the hashes on the chain), invitation links (`links.ts`), and a calendar file, share text, a pot preview and the redraw risk (`extras.ts`).
- **The practice round** (`practice.ts`, its own entry `@blind-hat/client/practice`): a local table that stands in for the realm, and a `Practice` that plays a whole round on it with five practice guests. The people around the table use the real flows and crypto: every shuffle is checked by the shared checker, every open by `checkOpen`, and every reveal proof as the realm checks it. It is the one place the client mirrors the realm's rules, and it decides nothing real. The flow tests run against the same table, so a rule the flows rely on cannot drift there without a test failing.

`apps/web/dev.html` is a plain developer page with a button per flow. It is served by the dev server and left out of the production build.

## The app

`apps/web` is React with no state library and no router package. It looks the same for every occasion: an occasion brings only its words ("your Santa", "your secret giver") and its keepsake design.

- **Look:** you look down into a hat full of folded paper slips, and yours is on top. `src/ui/tokens.css` holds the colours, type scale, spacing and motion times as CSS custom properties; each part and screen has its own CSS Module. Layouts change at 760 px and 1100 px. From 1100 px a screen is one of three layouts: split (the picture beside the words), centre (one card, for private moments) or wide (a main column and a side column). Every animation stops under `prefers-reduced-motion`.
- **Fonts:** Rethink Sans for the app and Nanum Pen Script for what is written on paper, self-hosted from the Fontsource packages under the SIL Open Font License; the licences are served at `/licenses/`.
- **Shared parts** (`src/ui/parts`): `Screen`, `InHat` (the pile of slips, a picture rendered beforehand, so the app carries no 3D library), `Slip` (your folded card, which unfolds to show your person), `Paper` (a slip lying open; text on it turns to ink), `Ornament` (drawn in the browser by the same generator the realm uses, shown as an image so the SVG runs nothing), `ProofPips`, `DealtTable` (the waiting room's slips, one per person), `Button`, `Sheet` (a native modal dialog: from the bottom on a phone, from the right on a desktop), `Toast`, `DateLine` (dates in the reader's time zone) and `PublicNote`. `vite dev` serves them all on one page at `/parts`.
- **Addresses** (`src/app/routes.ts`): `/` (the landing page, for everyone), `/hats`, `/practice`, `/how`, `/new`, `/r/<id>`, `/r/<id>/host`, `/r/<id>/ornament`, `/r/<id>/check`, `/me` and `/notices`, over the History API. An invitation key travels as `/r/<id>#k=…`, in the fragment, so it never reaches a server.
- **State** (`src/app/services.ts`, `context.tsx`): one `Services` object builds the client once (config, vault, worker jobs, reads) and keeps the wallet, the rounds on screen and the notices in the client's `Store`s. Hooks read them with `useSyncExternalStore`: `useWallet`, `useRound(id)` (kept fresh by `watch`), `useNotices` and `useJob` (a long step with its progress). After a page load, a wallet that connected here before reconnects by itself when Adena still answers with the same address; nothing pops up, and otherwise the page offers "Reconnect".
- **A round's page** (`src/screens/round/`): `/r/<id>` shows whichever screen the round and the connected wallet call for. `stageOf` (`src/app/stage.ts`) works that out from the round as the realm shows it: one pure function, tested without a browser, that only picks what to show, because the realm decides everything. A newcomer sees the invitation first, connected or not, and connects only when they choose to join. A member then goes through their name and wish, allowing this browser to sign, shuffling their card in (80 proof pips, one per trial mix of the proof, reported by `packages/crypto`), the recovery code, the waiting room, opening their card and unfolding it to see their person. Steps that need the round's secret ask for the recovery code when this browser lacks it. A notice above the waiting room says why cards came out of the hat (someone left or was taken out, a caught cheat, a redraw). When a screen replaces the button that led to it, focus moves to the new heading.
- **Starting a hat** (`src/screens/host/NewHat.tsx`, `src/app/draft.ts`): `/new` is a form in three steps (the round, the people, the fees and prize) and a review. The round step has the occasion from the realm's list, the budget, the rules, the four dates, reveal night and a theme picker drawn by the keepsake generator, "Surprise us" first. The budget is kept as the first line of the round's rules, because the realm has no field for it. Sending is two wallet approvals, `Create` and then `Invite`. The share screen shows each link until it is copied, with a message and a calendar file to send with them. The draft is kept in the tab's session storage, with the round's id once `Create` went through, so a reload neither loses the form nor makes the round twice. `/new#again=<id>` starts from a finished round with the same people and new dates.
- **The host room** (`src/screens/host/HostRoom.tsx`): `/r/<id>/host` follows the round. Before Start it shows the dealt table, who is in and who was invited, link requests to let in or turn away, more invitations, taking someone out (and winding the hat back when their card was in it), changing dates, and Start with the reason it is locked. The host plays too, so the room points them to their own card when it isn't in or isn't open. After Start it counts the opens, and once "open your card by" has passed it offers a redraw without the people who didn't open. At the end it shows what the fees left and a refund, and "Run it again". Cancelling is offered until exchange day. The realm decides all of it; the room only shows its refusals in the app's voice.
- **Exchange day and reveal night** (`src/screens/round/Exchange.tsx`): once every card is open, `stageOf` follows the round's dates. Before exchange day a member sees their person. From exchange day until reveal night they guess their giver by picking a name from the group (the people they could have drawn, less themselves and the person they give to), or keep their ornament without guessing; either makes the keepsake. A round with no reveal night only offers keeping it. On reveal night a member reveals their card with one tap, and a ring of names (`src/ui/parts/Circle.tsx`) fills in as others reveal, each card giving to the next one round. It then shows who their giver was, whether they guessed right, their ornament with its charms (Detective, Ghost, Host), and the Detective prize once claims open. A list of who gave to whom stands beside the ring for anyone who can't see it. Guessing, keeping and reading reveal night need no round secret, so a browser without the recovery code can still take part; revealing your card does.
- **An ornament's page** (`src/screens/round/Keepsake.tsx`): `/r/<id>/ornament` shows a member's keepsake large, with its theme, finish, charms and the date it was made. Share draws it to a 1080 px picture and hands it to the system share sheet, or saves it where there is none. The share text names the round, never the person you gave to.
- **The practice round** (`src/screens/practice/`): `/practice` plays a whole round in the tab, with no wallet and nothing sent or saved. You give your name; your browser does the real shuffle in the worker, with the proof pips; five practice guests shuffle in one by one, so the dealt table fills; their host starts the draw; you open your card, unfold it, guess or keep on exchange day, and reveal on reveal night as the ring fills in. "Skip to exchange day" and "Skip to reveal night" stand in for the dates. The end shows who you gave to, who gave to you, your charms and a practice ornament labelled as not a keepsake, with "Start a hat" and "Practise again". Opened from an invitation (`/practice#occasion=…&from=<id>`, with the link key when there is one), it plays that round's occasion and ends with "Join the real draw". Every screen says it is practice. The screen and the practice table load only when someone opens it.
- **Your hats** (`src/screens/Hats.tsx`, `src/app/hats.ts`): `/hats`, linked from the top bar once a wallet is known; the logo always leads to the landing page, and How it works is in the top bar too. Each round the wallet is in gets one line from `hatLine`, built on `stageOf`, so it never disagrees with the round's own page. The hat that needs the wallet most gets a card of its own: its dates as a timeline, a slip per person (filled once they are in), and the one step to take (`nextStep`), with the host room beside it for a host. Other hats in play follow, then finished and cancelled ones. The side column hangs the latest keepsakes and links to How it works. Without the checking service the list holds the rounds this browser has opened, and the page says so; when a service that should answer doesn't, the page says the list may be short instead of saying there are no hats. A round is remembered whenever the connected wallet is its host, a member, invited or has asked to join. With no hats it is `NoHats.tsx`: start one, the wallet address to send a host, and how a hat goes.
- **Profile** (`src/screens/Profile.tsx`, `/me`): the tree of ornaments by year, with a quiet gap for a year missed; awards, with a Claim for each the wallet can claim now (the realm's own list, plus Detective and Host, which need a round named; `claimable` in `packages/client/src/returning.ts`); a nickname and a standing wishlist saved together by `SetProfile`; and whether this browser can sign, with "Turn off", which has Adena revoke the key on the chain before the browser forgets it. When the realm's record counts more ornaments than the rounds this browser knows, the page says how many are missing.
- **Sending a new hat** (`src/screens/host/Review.tsx`): making the hat and sending the invitations are two approvals. Each transaction's hash is saved with the draft as soon as Adena hands it over, and the page follows it until it lands, even after a reload, so nobody is asked to approve the same step twice. When the page has no hash (another tab sent it, or the draft was typed again), it looks for this exact hat in the network's queue and among the realm's newest rounds (`packages/client/src/earlier.ts`), when the review opens, once a minute, and always before asking for an approval. Sending is refused while the network makes no blocks.
- **Notices** (`src/screens/NoticeList.tsx`, `src/app/notices.ts`, a sheet from the bell, also at `/notices`): the client's `notices` says what is true; `noticeWords` says it in the app's voice, with the occasion's word for the giver, and `noticePath` says where it leads. A bell in the top bar counts the notices not seen yet; they stay marked as new while the page is open and are seen when it closes. What was seen is kept in the vault per wallet, trimmed to the ids still in the list. Anything that asks something stays until it is done; news older than 30 days drops out. A notice carries only public chain data, so one can be shown on a lock screen, and none names anyone's person.
- **Browser notifications** (`Services.setBrowserNotify`): opt-in per wallet, with one browser permission prompt. While a Blind Hat tab is open, a new notice that asks something shows as a notification if that tab is in the background; what was waiting when the app opened, or when it was turned on, is not announced. Reminders with every tab closed need web push (a service worker, a subscription kept by the checking service and VAPID keys) and are not built.
- **Share pictures** (`src/platform/share.ts`): an ornament, an award or "My tree" is drawn to a PNG in the browser and handed to the system share sheet, or saved where there is none. The tree picture carries the nickname the person chose, never an address, and the words that go with a share name nobody and no round (`treeShareText`, `awardShareText`).
- **Groups** (`src/screens/round/Group.tsx`, `/r/<id>/group`): nothing onchain names a group, so one is worked out from this round: finished rounds the wallet played that share at least four people and at least half of the larger round (`groupOf`). Each shows its circle as far as it was revealed. "Run it again" starts a hat with the same people, rules and look, hosted by whoever presses it (`draftFrom`).
- **Check it yourself** (`src/screens/round/Check.tsx`, `/r/<id>/check`): the checker runs in a worker of its own (`src/platform/check.worker.ts`), so it never delays a shuffle, and leaving the page stops it. Every shuffle and opened card is listed first, then ticked as its proof is read. "Doesn't match its proof" and "Couldn't check" are separate results. When a proof fails, the evidence downloads as a file with the `Flag` or `FlagOpen` call that proves it. The page sends nothing.
- **How it works** (`src/screens/How.tsx`, `/how`): how the draw stays sealed, what anyone can see, what nobody can, and what it can't promise. Opened from an invitation, it leads back to it.
- **When a screen breaks** (`src/screens/Crash.tsx`): `CrashGuard` shows a screen with a reload, the way to the start and the error's message, and tries again when the address changes. `LastGuard` around the whole app falls back to plain words and a button.
- **Words** (`src/ui/words.ts`): the client's plain sentences become the app's voice there, so the client keeps sentences that read well in logs and tests.
- **Local play:** with `VITE_TEST_KEYS=1`, `vite dev` on the local network adds a switch to sign as one of nine throwaway keys kept in the browser, each with a `gnokey` line to fund it from test1. Production builds never contain it; a test builds the app with the variable set and fails if the switch or `/parts` is in the output. `VITE_TIMING` (for example `checkWindow=0,drawLead=0`) tells the app about a test copy of the realm that cuts its waiting times, so its checks and dates match that copy.

## Networks

Gno sources use gnodev's default test1 address, so tests run in place. `scripts/prepare-realms` rewrites it to the publisher's address for a deployment. `scripts/upload-realms` uploads that copy to Onyx or mainnet; the network is always named, and `packages/chain` knows both (`onyx-1`, `gnoland-1`).
