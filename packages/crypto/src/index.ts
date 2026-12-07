// The draw's cryptography on BN254 G1: keys, cards, locks, mixes, open pieces,
// reveals and their proofs. The realm checks key, reveal and flagged proofs with
// crypto/bn254, so every hash and encoding here must match realms/lib/bhcrypto.

export {
  type Point,
  type Rng,
  BlindHatCryptoError,
  FIELD_ORDER,
  G,
  GROUP_ORDER,
  IDENTITY,
  decodePoint,
  decodeScalar,
  encodePoint,
  encodeScalar,
  randomScalar,
} from "./curve.ts";
export {
  type Card,
  type Context,
  type Hat,
  type MixPlan,
  type RoundRef,
  Transcript,
  hashToScalar,
  hatHash,
  namePoint,
  permFrom,
  planFrom,
} from "./hash.ts";
export { type SigmaProof, type Statement, proveSigma, verifySigma } from "./sigma.ts";
export {
  type PublicKeys,
  type Secrets,
  findOwnCard,
  newSecrets,
  proveKeys,
  publicKeys,
  verifyKeys,
} from "./keys.ts";
export {
  type MixOpening,
  type MixProof,
  MIX_ROUNDS,
  applyMix,
  findBadMixRound,
  mixBits,
  proveMix,
  randomPlan,
  verifyMix,
  verifyMixRound,
} from "./mix.ts";
export {
  type Fault,
  type JoinProof,
  type LeaveProof,
  type Lock,
  type Unlock,
  applyLeave,
  checkJoin,
  checkLeave,
  emptyHat,
  join,
  joinMixInput,
  leave,
  mixAgain,
  verifyLock,
  verifyUnlock,
} from "./hat.ts";
export { type Piece, findBadPiece, openPieces, readRecipient, verifyPiece } from "./open.ts";
export { type RevealProof, proveReveal, verifyReveal } from "./reveal.ts";
export {
  FORMAT_VERSION,
  decodeHat,
  decodeJoinProof,
  decodeKeyProof,
  decodeLeaveProof,
  decodeMixCall,
  decodeMixProof,
  decodePieces,
  decodeReveal,
  encodeHat,
  encodeJoinProof,
  encodeKeyProof,
  encodeLeaveProof,
  encodeLock,
  encodeMixCall,
  encodeMixOpening,
  encodeMixProof,
  encodePiece,
  encodePieces,
  encodeReveal,
  encodeSigma,
  encodeUnlock,
  fromBase64,
  toBase64,
} from "./codec.ts";
export { type LinkKey, newLinkKey, requestMessage, signRequest, verifyRequest } from "./link.ts";
