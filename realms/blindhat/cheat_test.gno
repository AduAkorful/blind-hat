package blindhat

import (
	"testing"

	"gno.land/p/nt/uassert/v0"
	"gno.land/p/nt/urequire/v0"
)

// TestCheatRound flags one bad change of each kind. Every flag holds: the
// cheater is out and barred, the flagger is credited, and the hat winds back.
func TestCheatRound(cur realm, t *testing.T) {
	fx := fxCheat
	setTime(t0)
	r := create(cur, t, fx.ID, "host", t0+3*day, t0+5*day, t0+10*day, t0+12*day)
	id := r.ID
	testing.SetRealm(user("host"))
	Invite(cross(cur), id, wallets("anna", "dora", "ezra", "fay", "ben", "cleo", "gus", "hugo"), nil)
	watchdog := readStats(addr("watch")).Watchdog

	upheld := func(who string, step uint32, hat string) {
		t.Helper()
		uassert.Equal(t, outCheated, mem(r, who).Out, who)
		uassert.Equal(t, step, r.step, who)
		uassert.Equal(t, hatHashOf(r, hat), r.hatHash, who)
		uassert.False(t, r.waiting, who)
		f := r.flagAt(len(r.flags) - 1)
		uassert.Equal(t, addr(who), f.Offender)
		uassert.Equal(t, addr("watch"), f.By)
	}

	setTime(t0 + hr)
	joinFx(cur, id, fx.Anna)

	// A bad lock in a join. The flag carries the hat before it, so the hat
	// goes back at once.
	joinFx(cur, id, fx.BadLock)
	flagFx(cur, id, "lock", fx.BadLockK, fx.Anna.Hat, fx.BadLock)
	upheld("dora", 3, fx.Anna.Hat)
	testing.SetRealm(user("dora"))
	uassert.AbortsWithMessage(t, cur, "This wallet is no longer in this round.", func() {
		c := fx.BadLock
		Join(cross(cur), id, "dora", "", saltHash(c.Salt), []byte(c.Hat), []byte(c.Proof))
	})
	uassert.AbortsWithMessage(t, cur, "That change is not part of the current hat.", func() {
		flagFx(cur, id, "lock", fx.BadLockK, fx.Anna.Hat, fx.BadLock)
	})

	// A bad mix round in a join.
	joinFx(cur, id, fx.BadMix)
	uassert.AbortsWithMessage(t, cur, "That part checks out. The flag does not hold.", func() {
		flagFx(cur, id, "mix", fx.BadMixRound+1, fx.Anna.Hat, fx.BadMix)
	})
	uassert.AbortsWithMessage(t, cur, "No such mix round.", func() {
		flagFx(cur, id, "mix", 80, fx.Anna.Hat, fx.BadMix)
	})
	flagFx(cur, id, "mix", fx.BadMixRound, fx.Anna.Hat, fx.BadMix)
	upheld("ezra", 5, fx.Anna.Hat)

	// A card that is not on the curve. The join passes, because the realm
	// reads only the base and the lock sum; the flag decodes the whole hat.
	joinFx(cur, id, fx.BadCard)
	flagFx(cur, id, "hat", 0, fx.Anna.Hat, fx.BadCard)
	upheld("fay", 7, fx.Anna.Hat)

	// A bad unlock in a leave. The flag's hat is the one before the leave,
	// but the wind-back goes to before cleo's join, so it waits for Restore.
	joinFx(cur, id, fx.Ben)
	joinFx(cur, id, fx.Cleo)
	joinFx(cur, id, fx.Gus)
	leaveFx(cur, id, fx.BadLeave)
	flagFx(cur, id, "unlock", fx.BadUnlockK, fx.Gus.Hat, fx.BadLeave)
	uassert.Equal(t, outCheated, mem(r, "cleo").Out)
	uassert.Equal(t, uint32(12), r.step)
	uassert.True(t, r.waiting)
	uassert.Equal(t, -1, mem(r, "gus").joinPos)
	testing.SetRealm(user("anyone"))
	Restore(cross(cur), id, []byte(fx.Ben.Hat))
	uassert.Equal(t, hatHashOf(r, fx.Ben.Hat), r.hatHash)

	// gus registers again, hugo joins, and the host starts.
	joinFx(cur, id, fx.GusAgain)
	joinFx(cur, id, fx.Hugo)
	setTime(t0 + 2*hr)
	testing.SetRealm(user("host"))
	Start(cross(cur), id)

	// A bad open piece, after Start: the round goes back to registration as
	// in a redraw.
	setTime(t0 + 3*hr)
	testing.SetRealm(user("hugo"))
	o := fx.HugoOpen
	Open(cross(cur), id, []byte(o.Salt), []byte(o.Pieces))
	testing.SetRealm(user("watch"))
	uassert.AbortsWithMessage(t, cur, "That piece checks out. The flag does not hold.", func() {
		FlagOpen(cross(cur), id, addr("hugo"), fx.BadPieceK+1, []byte(o.Pieces))
	})
	uassert.AbortsWithMessage(t, cur, "Those are not the pieces they sent.", func() {
		FlagOpen(cross(cur), id, addr("hugo"), fx.BadPieceK, []byte(o.Pieces[1:]))
	})
	FlagOpen(cross(cur), id, addr("hugo"), fx.BadPieceK, []byte(o.Pieces))
	uassert.Equal(t, outCheated, mem(r, "hugo").Out)
	uassert.Equal(t, int64(0), r.StartedAt)
	uassert.Equal(t, uint32(1), r.redraws)
	uassert.Equal(t, uint32(15), r.step)
	uassert.True(t, r.waiting)
	testing.SetRealm(user("anyone"))
	Restore(cross(cur), id, []byte(fx.GusAgain.Hat))
	for _, n := range []string{"anna", "ben", "gus"} {
		uassert.True(t, r.owesMix(mem(r, n)), n)
	}

	// A bad round in a mix after the redraw.
	setTime(t0 + 4*hr)
	mixFx(cur, id, fx.AnnaMix)
	mixFx(cur, id, fx.BadBenMix)
	flagFx(cur, id, "mix", fx.BadBenMixRound, fx.AnnaMix.Hat, fx.BadBenMix)
	uassert.Equal(t, outCheated, mem(r, "ben").Out)
	uassert.Equal(t, uint32(18), r.step)
	uassert.True(t, r.waiting)
	testing.SetRealm(user("anyone"))
	Restore(cross(cur), id, []byte(fx.Anna.Hat))

	// Back to anna's hat: she mixes again and gus registers again.
	uassert.True(t, r.owesMix(mem(r, "anna")))
	uassert.Equal(t, -1, mem(r, "gus").joinPos)
	urequire.Equal(t, 6, len(r.flags))
	uassert.Equal(t, watchdog+6, readStats(addr("watch")).Watchdog)
	testing.SetRealm(user("host"))
	uassert.AbortsWithMessage(t, cur, "A round needs at least four members.", func() { Start(cross(cur), id) })

	// The host removes people before Start. Someone out already stays out;
	// someone with a card is asked to leave; the host can then wind back.
	uassert.AbortsWithMessage(t, cur, "They are already out of this round.", func() {
		Remove(cross(cur), id, addr("dora"))
	})
	Remove(cross(cur), id, addr("anna"))
	uassert.True(t, mem(r, "anna").Asked)
	uassert.Equal(t, "", mem(r, "anna").Out)
	WindBack(cross(cur), id, addr("anna"))
	uassert.Equal(t, outRemoved, mem(r, "anna").Out)
	uassert.Equal(t, uint32(19), r.step)
	uassert.False(t, r.waiting)
	uassert.Equal(t, hatHashOf(r, string(emptyHat())), r.hatHash)
	uassert.AbortsWithMessage(t, cur, "That wallet was removed from this round: "+addr("anna").String(), func() {
		Invite(cross(cur), id, wallets("anna"), nil)
	})
}
