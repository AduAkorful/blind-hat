package bhcrypto

import (
	"encoding/hex"
	"testing"
)

func unhex(t *testing.T, s string) []byte {
	t.Helper()
	b, err := hex.DecodeString(s)
	if err != nil {
		t.Fatalf("bad hex: %v", err)
	}
	return b
}

func pt(t *testing.T, s string) Point {
	t.Helper()
	p, ok := DecodePoint(unhex(t, s), true)
	if !ok {
		t.Fatalf("bad point %s", s)
	}
	return p
}

func hatOf(t *testing.T, s string) Hat {
	t.Helper()
	h, ok := DecodeHat(unhex(t, s))
	if !ok {
		t.Fatalf("bad hat")
	}
	return h
}

func scalarOf(t *testing.T, s string) Scalar {
	t.Helper()
	v, ok := DecodeScalar(unhex(t, s))
	if !ok {
		t.Fatalf("bad scalar %s", s)
	}
	return v
}

func TestHashToScalar(t *testing.T) {
	for _, v := range vecHashToScalar {
		got := HashToScalar(unhex(t, v.msg))
		if hex.EncodeToString(got[:]) != v.want {
			t.Errorf("HashToScalar(%s) = %x, want %s", v.msg, got, v.want)
		}
	}
}

func TestNamePoint(t *testing.T) {
	for _, v := range vecNames {
		got := NamePoint(vecRef, v.address)
		if hex.EncodeToString(got[:]) != v.want {
			t.Errorf("NamePoint(%s) differs from packages/crypto", v.address)
		}
	}
}

func TestPlanFrom(t *testing.T) {
	seed := unhex(t, vecPlan.seed)
	plan := planFrom(seed, len(vecPlan.perm))
	for i, p := range vecPlan.perm {
		if plan.perm[i] != p {
			t.Fatalf("perm = %v, want %v", plan.perm, vecPlan.perm)
		}
	}
	if one := permFrom(seed, 1); len(one) != 1 || one[0] != vecPlan.perm1[0] {
		t.Errorf("perm of one = %v", one)
	}
	for k, r := range vecPlan.rho {
		if plan.rho[k] != scalarOf(t, r) {
			t.Errorf("rho[%d] differs", k)
		}
	}
	if plan.s != scalarOf(t, vecPlan.s) {
		t.Errorf("s differs")
	}
}

func TestPointArithmetic(t *testing.T) {
	g, p := pt(t, vecPoints.g), pt(t, vecPoints.p)
	if g != Generator() {
		t.Errorf("generator differs")
	}
	if Neg(p) != pt(t, vecPoints.negP) {
		t.Errorf("Neg differs")
	}
	if Add(p, Neg(p)) != (Point{}) {
		t.Errorf("p + (−p) is not the identity")
	}
	if Add(p, g) != pt(t, vecPoints.sum) {
		t.Errorf("Add differs")
	}
	if Mul(p, scalarOf(t, vecPoints.scalar)) != pt(t, vecPoints.prod) {
		t.Errorf("Mul differs")
	}
	if Neg(Point{}) != (Point{}) {
		t.Errorf("−identity is not the identity")
	}
}

func TestDecodeRejects(t *testing.T) {
	g := Generator()
	offCurve := g
	offCurve[63] = 3
	if _, ok := DecodePoint(offCurve[:], false); ok {
		t.Errorf("accepted a point off the curve")
	}
	unreduced := g
	copy(unreduced[:32], fieldOrder[:])
	unreduced[31]++
	if _, ok := DecodePoint(unreduced[:], false); ok {
		t.Errorf("accepted an unreduced coordinate")
	}
	if _, ok := DecodePoint(make([]byte, 64), false); ok {
		t.Errorf("accepted the identity where it is not allowed")
	}
	if _, ok := DecodePoint(make([]byte, 64), true); !ok {
		t.Errorf("rejected the identity where it is allowed")
	}
	if _, ok := DecodePoint(g[:63], false); ok {
		t.Errorf("accepted 63 bytes")
	}
	if _, ok := DecodeScalar(groupOrder[:]); ok {
		t.Errorf("accepted a scalar equal to the group order")
	}
	below := groupOrder
	below[31]--
	if _, ok := DecodeScalar(below[:]); !ok {
		t.Errorf("rejected r − 1")
	}
	hat := unhex(t, vecHats[1].hat)
	if _, ok := DecodeHat(hat[:len(hat)-1]); ok {
		t.Errorf("accepted a short hat")
	}
	if _, ok := DecodeHat(append(append([]byte{}, hat...), 0)); ok {
		t.Errorf("accepted a hat with trailing bytes")
	}
	wrongVersion := append([]byte{2}, hat[1:]...)
	if _, ok := DecodeHat(wrongVersion); ok {
		t.Errorf("accepted another format version")
	}
}

func TestHatHash(t *testing.T) {
	for i, v := range vecHats {
		got := HatHash(vecRef, hatOf(t, v.hat))
		if hex.EncodeToString(got[:]) != v.hash {
			t.Errorf("hat %d hash differs from packages/crypto", i)
		}
	}
}

func TestVerifyKeys(t *testing.T) {
	for _, v := range vecKeys {
		got := VerifyKeys(v.ctx, pt(t, v.X), pt(t, v.Y), pt(t, v.base), pt(t, v.tag), unhex(t, v.proof))
		if got != v.ok {
			t.Errorf("%s: VerifyKeys = %v, want %v", v.name, got, v.ok)
		}
	}
}

func TestVerifyLock(t *testing.T) {
	for _, v := range vecLocks {
		card := Card{C1: pt(t, v.c1), C2: pt(t, v.c2), Tag: pt(t, v.tag)}
		if got := VerifyLock(vecLockCtx, pt(t, vecLockY), v.k, card, unhex(t, v.lock)); got != v.ok {
			t.Errorf("%s: VerifyLock = %v, want %v", v.name, got, v.ok)
		}
	}
}

func TestLeave(t *testing.T) {
	v := vecLeave
	h := hatOf(t, v.hat)
	X, Y := pt(t, v.X), pt(t, v.Y)
	if _, ok := VerifyOwnCard(v.ctx, X, h, unhex(t, v.own)); !ok {
		t.Errorf("own card rejected")
	}
	if _, ok := VerifyReveal(v.ctx, X, h, unhex(t, v.own)); ok {
		t.Errorf("an own-card proof passed as a reveal")
	}
	if !VerifyUnlock(v.ctx, Y, 2, h.Cards[2], unhex(t, v.unlock2)) {
		t.Errorf("unlock rejected")
	}
	if VerifyUnlock(v.ctx, Y, 2, h.Cards[2], unhex(t, v.forged2)) {
		t.Errorf("forged unlock accepted")
	}
	if VerifyUnlock(v.ctx, pt(t, v.otherY), 2, h.Cards[2], unhex(t, v.unlock2)) {
		t.Errorf("unlock accepted under another key")
	}
	if VerifyUnlock(v.ctx, Y, 1, h.Cards[1], unhex(t, v.unlock2)) {
		t.Errorf("unlock accepted for another card")
	}
}

func TestOpenAndReveal(t *testing.T) {
	v := vecOpen
	h := hatOf(t, vecLeave.hat)
	Y := pt(t, v.Y)
	if !VerifyPiece(v.ctx, Y, 1, h, unhex(t, v.piece1)) {
		t.Errorf("piece rejected")
	}
	if VerifyPiece(v.ctx, Y, 1, h, unhex(t, v.forged1)) {
		t.Errorf("forged piece accepted")
	}
	if VerifyPiece(v.ctx, pt(t, v.otherY), 1, h, unhex(t, v.piece1)) {
		t.Errorf("piece accepted under another key")
	}
	if VerifyPiece(v.ctx, Y, 2, h, unhex(t, v.piece1)) {
		t.Errorf("piece accepted for another card")
	}
	X := pt(t, v.X)
	if _, ok := VerifyReveal(v.ctx, X, h, unhex(t, v.reveal)); !ok {
		t.Errorf("reveal rejected")
	}
	if _, ok := VerifyReveal(v.ctx, pt(t, v.otherX), h, unhex(t, v.reveal)); ok {
		t.Errorf("reveal accepted for another member")
	}
	if _, ok := VerifyReveal(v.ctx, X, h, unhex(t, v.notMine)); ok {
		t.Errorf("reveal accepted for a card that is not the member's")
	}
	other := v.ctx
	other.Caller = "g1someoneelse"
	if _, ok := VerifyReveal(other, X, h, unhex(t, v.reveal)); ok {
		t.Errorf("reveal accepted from another caller")
	}
}

func TestVerifyMixRound(t *testing.T) {
	v := vecMix
	in := hatOf(t, v.in)
	commits := make([][32]byte, len(v.commits))
	for i, c := range v.commits {
		copy(commits[i][:], unhex(t, c))
	}
	for _, c := range v.cases {
		got := VerifyMixRound(v.ctx, in, hatOf(t, c.out), commits, c.round, unhex(t, c.opening))
		if got != c.ok {
			t.Errorf("%s: VerifyMixRound = %v, want %v", c.name, got, c.ok)
		}
	}
	if VerifyMixRound(v.ctx, in, hatOf(t, v.cases[0].out), commits[1:], v.cases[0].round, unhex(t, v.cases[0].opening)) {
		t.Errorf("accepted a proof with a round missing")
	}
	other := v.ctx
	other.Step++
	if VerifyMixRound(other, in, hatOf(t, v.cases[0].out), commits, v.cases[0].round, unhex(t, v.cases[0].opening)) &&
		VerifyMixRound(other, in, hatOf(t, v.cases[1].out), commits, v.cases[1].round, unhex(t, v.cases[1].opening)) {
		t.Errorf("both rounds still pass under another step")
	}
}
