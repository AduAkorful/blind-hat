package bhcrypto

import (
	"bytes"
	"crypto/ed25519"
	"encoding/hex"
	"testing"
)

func hexOf(b []byte) string { return hex.EncodeToString(b) }

func TestHatReaders(t *testing.T) {
	for i, v := range vecHats {
		b := unhex(t, v.hat)
		h := hatOf(t, v.hat)
		n, ok := HatSize(b)
		if !ok || n != len(h.Cards) {
			t.Fatalf("hat %d: size %d %v", i, n, ok)
		}
		if got := HatHashBytes(vecRef, b); hexOf(got[:]) != v.hash {
			t.Errorf("hat %d: hash from bytes differs", i)
		}
		if base, ok := HatBase(b); !ok || base != h.Base {
			t.Errorf("hat %d: base", i)
		}
		if sum, ok := HatLockSum(b); !ok || sum != h.LockSum {
			t.Errorf("hat %d: lock sum", i)
		}
		for k, want := range h.Cards {
			if c, ok := HatCard(b, k); !ok || c != want {
				t.Errorf("hat %d: card %d", i, k)
			}
		}
		if _, ok := HatCard(b, n); ok {
			t.Errorf("hat %d: card past the end accepted", i)
		}
	}
	b := unhex(t, vecHats[2].hat)
	if _, ok := HatSize(b[:len(b)-1]); ok {
		t.Error("short hat accepted")
	}
	wrong := append([]byte{}, b...)
	wrong[0] = 2
	if _, ok := HatSize(wrong); ok {
		t.Error("other version accepted")
	}
	// A card that is not a point passes HatSize and fails HatCard, as a flag needs.
	bad := append([]byte{}, b...)
	bad[hatHead+64+63] ^= 1
	if _, ok := HatSize(bad); !ok {
		t.Error("HatSize read a point")
	}
	if _, ok := HatCard(bad, 0); ok {
		t.Error("malformed card accepted")
	}
}

func TestDecodeJoin(t *testing.T) {
	v := vecCalls
	b := unhex(t, v.join)
	p, ok := DecodeJoin(b)
	if !ok {
		t.Fatal("join rejected")
	}
	if p.X != pt(t, v.joinX) || p.Y != pt(t, v.joinY) || p.Tag != pt(t, v.joinTag) || p.Locks() != v.joinLocks {
		t.Fatal("join header differs")
	}
	if hexOf(p.Lock(1)) != v.joinLock1 {
		t.Error("lock 1 differs")
	}
	prev := hatOf(t, vecHats[3].hat)
	if !VerifyKeys(vecLockCtx, p.X, p.Y, prev.Base, p.Tag, p.KeyProof) {
		t.Error("key proof from the parts fails")
	}
	if !VerifyLock(vecLockCtx, p.Y, 1, prev.Cards[1], p.Lock(1)) {
		t.Error("lock from the parts fails")
	}
	in, ok := JoinMixInput(vecRef, prev, v.joinAddr, p)
	if !ok {
		t.Fatal("mix input rejected")
	}
	if got := HatHash(vecRef, in); hexOf(got[:]) != v.joinInHash {
		t.Fatal("mix input differs")
	}
	out := hatOf(t, vecHats[4].hat)
	for r := 0; r < MixRounds; r++ {
		if !VerifyMixRound(vecLockCtx, in, out, p.Mix().Commits, r, p.Mix().Opening(r)) {
			t.Fatalf("mix round %d from the parts fails", r)
		}
	}
	for _, cut := range []int{1, 200, len(b) - 1} {
		if _, ok := DecodeJoin(b[:cut]); ok {
			t.Errorf("join cut at %d accepted", cut)
		}
	}
	if _, ok := DecodeJoin(append(append([]byte{}, b...), 0)); ok {
		t.Error("trailing byte accepted")
	}
}

func TestDecodeLeave(t *testing.T) {
	b := unhex(t, vecCalls.leave)
	p, ok := DecodeLeave(b)
	if !ok || p.Index != vecCalls.leaveIndex {
		t.Fatal("leave rejected")
	}
	if hexOf(p.Unlock(2)) != vecCalls.leaveUnl2 {
		t.Error("unlock 2 differs")
	}
	h := hatOf(t, vecLeave.hat)
	if p.Unlocks() != len(h.Cards) {
		t.Error("unlock count")
	}
	k, ok := OwnershipIndex(p.Own)
	if !ok || k != p.Index {
		t.Fatal("ownership index")
	}
	X := pt(t, vecLeave.X)
	if !VerifyOwnCardAt(vecLeave.ctx, X, h.Base, h.Cards[k].Tag, p.Own) {
		t.Error("own card at the named card fails")
	}
	if VerifyOwnCardAt(vecLeave.ctx, X, h.Base, h.Cards[(k+1)%len(h.Cards)].Tag, p.Own) {
		t.Error("own card accepted for another card's tag")
	}
	if VerifyRevealAt(vecLeave.ctx, X, h.Base, h.Cards[k].Tag, p.Own) {
		t.Error("a leave proof passed as a reveal")
	}
	if _, ok := DecodeLeave(b[:len(b)-1]); ok {
		t.Error("short leave accepted")
	}
}

func TestPieces(t *testing.T) {
	b := unhex(t, vecCalls.pieces)
	n, ok := PiecesSize(b)
	if !ok || n != 4 {
		t.Fatalf("pieces size %d %v", n, ok)
	}
	if hexOf(PieceAt(b, 1)) != vecOpen.piece1 {
		t.Fatal("piece 1 differs")
	}
	h := hatOf(t, vecLeave.hat)
	Y := pt(t, vecOpen.Y)
	for k := 0; k < n; k++ {
		if !VerifyPieceAt(vecOpen.ctx, Y, k, h.Base, h.Cards[k], h.Cards[(k+n-1)%n].Tag, PieceAt(b, k)) {
			t.Errorf("piece %d at its cards fails", k)
		}
	}
	if VerifyPieceAt(vecOpen.ctx, Y, 1, h.Base, h.Cards[1], h.Cards[1].Tag, PieceAt(b, 1)) {
		t.Error("piece accepted with the wrong previous tag")
	}
	if _, ok := PiecesSize(b[:len(b)-1]); ok {
		t.Error("short pieces accepted")
	}
}

func TestMixCall(t *testing.T) {
	v := vecCalls
	in := hatOf(t, vecLeave.hat)
	out := hatOf(t, v.mixOut)
	b := unhex(t, v.mixCall)
	m, ok := DecodeMixCall(b, len(out.Cards))
	if !ok {
		t.Fatal("mix call rejected")
	}
	if !VerifyMixRound(v.mixCtx, in, out, m.Commits, v.mixRound, m.Opening(v.mixRound)) {
		t.Error("mix round fails")
	}
	bumped := v.mixCtx
	bumped.Redraws = 0
	if VerifyMixRound(bumped, in, out, m.Commits, v.mixRound, m.Opening(v.mixRound)) {
		t.Error("mix round accepted before the redraw")
	}
	if _, ok := DecodeMixCall(b, len(out.Cards)+1); ok {
		t.Error("mix call for another size accepted")
	}
	if _, ok := DecodeMixCall(b[1:], len(out.Cards)); ok {
		t.Error("mix call without a version accepted")
	}
}

func TestRequestMessage(t *testing.T) {
	v := vecRequest
	msg := RequestMessage(vecRef, v.address, v.name)
	if hexOf(msg) != v.msg {
		t.Fatal("request message differs")
	}
	pub, sig := unhex(t, v.pub), unhex(t, v.sig)
	if !ed25519.Verify(pub, msg, sig) {
		t.Error("signature fails")
	}
	if ed25519.Verify(pub, RequestMessage(vecRef, v.address, v.name+"!"), sig) {
		t.Error("signature accepted for another name")
	}
	if bytes.Equal(RequestMessage(vecRef, "g1ab", "c"), RequestMessage(vecRef, "g1a", "bc")) {
		t.Error("address and name run together")
	}
}
