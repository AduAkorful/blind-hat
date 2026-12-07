// Times a whole round: everyone registers with proofs, then everything is checked.
// Run: npm run bench -w @blind-hat/crypto -- 8 30
import {
  type Hat,
  type JoinProof,
  checkJoin,
  emptyHat,
  encodeJoinProof,
  encodePieces,
  findBadPiece,
  join,
  newSecrets,
  openPieces,
  publicKeys,
} from "../src/index.ts";

const sizes = process.argv.slice(2).map(Number).filter((n) => n > 0);
for (const n of sizes.length ? sizes : [8]) {
  const ref = { chainId: "dev", realm: "gno.land/r/bench/blindhat/v1", round: 1n };
  const members = Array.from({ length: n }, (_, i) => `g1bench${i}`);
  const secrets = members.map(() => newSecrets());
  const hats: Hat[] = [emptyHat()];
  const proofs: JoinProof[] = [];

  let t = performance.now();
  const joinTimes: number[] = [];
  members.forEach((address, i) => {
    const t0 = performance.now();
    const { hat, proof } = join({ ...ref, caller: address, step: i, redraws: 0 }, hats[i]!, address, secrets[i]!);
    joinTimes.push(performance.now() - t0);
    hats.push(hat);
    proofs.push(proof);
  });
  const made = performance.now() - t;

  t = performance.now();
  const ok = members.every((address, i) => checkJoin({ ...ref, caller: address, step: i, redraws: 0 }, hats[i]!, address, proofs[i]!, hats[i + 1]!) === null);
  const checked = performance.now() - t;

  const final = hats.at(-1)!;
  t = performance.now();
  const pieces = openPieces({ ...ref, caller: members[0]!, step: n, redraws: 0 }, final, secrets[0]!);
  const opened = performance.now() - t;
  t = performance.now();
  const piecesOk = findBadPiece({ ...ref, caller: members[0]!, step: n, redraws: 0 }, final, publicKeys(secrets[0]!).Y, pieces) === -1;
  const openChecked = performance.now() - t;

  const s = (ms: number) => (ms / 1000).toFixed(1) + " s";
  console.log(
    `n=${n}: register ${s(made / n)} on average, last ${s(joinTimes.at(-1)!)}; ` +
      `checking every registration ${s(checked)} (ok=${ok}); ` +
      `last Join proof ${(encodeJoinProof(proofs.at(-1)!).length / 1024).toFixed(0)} KB; ` +
      `one member's Open ${s(opened)} to make, ${s(openChecked)} to check, ${(encodePieces(pieces).length / 1024).toFixed(1)} KB (ok=${piecesOk})`,
  );
}
