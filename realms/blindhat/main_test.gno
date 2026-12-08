package blindhat

import (
	"chain/runtime"
	"encoding/hex"
	"strconv"
	"strings"
	"testing"

	"gno.land/p/nt/grc721/v0"
	"gno.land/p/nt/uassert/v0"
	"gno.land/p/nt/urequire/v0"
)

// TestMainRound replays a whole round: six register (frank through a link),
// frank leaves, five start, erin misses the draw, the host redraws, the four
// left mix again and start, then open, guess, reveal and claim.
func TestMainRound(cur realm, t *testing.T) {
	fx := fxMain
	setTime(t0)
	nextID = fx.ID - 1
	testing.SetRealm(user("alice"))
	fund(11_000_000)
	id := Create(cross(cur), occasionSecretSanta, "", "", "Office party", "Keep it under 20 GNOT.", t0+3*day, t0+5*day, t0+10*day, t0+12*day, 1_000_000, 4_000_000, "")
	testing.SetOriginSend(nil)
	urequire.Equal(t, fx.ID, id)
	r := mustRound(id)
	uassert.Equal(t, int64(7_000_000), r.GasPot)
	uassert.Equal(t, int64(4_000_000), r.DetectivePot)

	// Invitations: five wallets get the starter amount; frank comes through a link.
	testing.SetRealm(user("alice"))
	Invite(cross(cur), id, wallets("alice", "bob", "carol", "dave", "erin"), []byte(fx.LinkKey))
	uassert.Equal(t, int64(1_000_000), balance(addr("bob")))
	testing.SetRealm(user("relay"))
	Request(cross(cur), id, addr("frank"), "frank", []byte(fx.LinkKey), []byte(fx.LinkSig))
	uassert.Equal(t, relayFee, balance(addr("relay")))
	uassert.AbortsWithMessage(t, cur, "This link has been used.", func() {
		Request(cross(cur), id, addr("frank"), "frank", []byte(fx.LinkKey), []byte(fx.LinkSig))
	})
	testing.SetRealm(user("frank"))
	uassert.AbortsWithMessage(t, cur, "This wallet is not invited to this round.", func() {
		f := fx.Joins[5]
		Join(cross(cur), id, "frank", "", saltHash(f.Salt), []byte(f.Hat), []byte(f.Proof))
	})
	testing.SetRealm(user("alice"))
	Approve(cross(cur), id, addr("frank"))
	uassert.Equal(t, int64(1_000_000), balance(addr("frank")))
	uassert.Equal(t, int64(7_000_000-6_000_000-relayFee), r.GasPot)

	// Registration, in order. A join built on another hat is refused.
	setTime(t0 + hr)
	uassert.AbortsWithMessage(t, cur, "The new hat must have one card more than the current one.", func() {
		joinFx(cur, id, fx.Joins[1])
	})
	for _, c := range fx.Joins {
		joinFx(cur, id, c)
	}
	uassert.Equal(t, hatHashOf(r, fx.Joins[5].Hat), r.hatHash)
	uassert.AbortsWithMessage(t, cur, "Your card is already in the hat.", func() {
		joinFx(cur, id, fx.Joins[0])
	})
	setTime(t0 + 2*hr)
	moved := fx.Leave
	moved.Hat = moved.Hat[:1] + moved.Hat[65:129] + moved.Hat[65:]
	uassert.AbortsWithMessage(t, cur, "A leave keeps the hat's base.", func() {
		leaveFx(cur, id, moved)
	})
	leaveFx(cur, id, fx.Leave)
	uassert.Equal(t, outLeft, mem(r, "frank").Out)
	uassert.Equal(t, uint32(7), r.step)

	// Flags that do not hold change nothing.
	notHeld := "That part checks out. The flag does not hold."
	uassert.AbortsWithMessage(t, cur, notHeld, func() { flagFx(cur, id, "lock", 1, fx.Joins[1].Hat, fx.Joins[2]) })
	uassert.AbortsWithMessage(t, cur, notHeld, func() { flagFx(cur, id, "mix", 7, fx.Joins[1].Hat, fx.Joins[2]) })
	uassert.AbortsWithMessage(t, cur, notHeld, func() { flagFx(cur, id, "hat", 0, fx.Joins[3].Hat, fx.Joins[4]) })
	uassert.AbortsWithMessage(t, cur, notHeld, func() { flagFx(cur, id, "unlock", 0, fx.Joins[5].Hat, fx.Leave) })
	uassert.AbortsWithMessage(t, cur, notHeld, func() { flagFx(cur, id, "unlock", 5, fx.Joins[5].Hat, fx.Leave) })
	uassert.AbortsWithMessage(t, cur, "That is not the hat the change built on.", func() {
		flagFx(cur, id, "lock", 0, fx.Joins[0].Hat, fx.Joins[2])
	})
	uassert.AbortsWithMessage(t, cur, "That part cannot be flagged on a leave.", func() {
		flagFx(cur, id, "lock", 0, fx.Joins[5].Hat, fx.Leave)
	})
	uassert.AbortsWithMessage(t, cur, "No such lock.", func() { flagFx(cur, id, "lock", 2, fx.Joins[1].Hat, fx.Joins[2]) })
	uassert.Equal(t, 0, len(r.flags))

	// Start waits for the checking window.
	testing.SetRealm(user("alice"))
	uassert.AbortsWithMessage(t, cur, "The hat changed less than 30 minutes ago. Wait for the checks.", func() {
		Start(cross(cur), id)
	})
	setTime(t0 + 3*hr)
	testing.SetRealm(user("bob"))
	uassert.AbortsWithMessage(t, cur, "Only the host can do this.", func() { Start(cross(cur), id) })
	testing.SetRealm(user("alice"))
	Start(cross(cur), id)
	uassert.Equal(t, t0+3*hr, r.StartedAt)

	// Four open; erin does not. A piece that holds cannot be flagged.
	setTime(t0 + day)
	testing.SetRealm(user("alice"))
	uassert.AbortsWithMessage(t, cur, "The salt does not match the one you committed to.", func() {
		Open(cross(cur), id, []byte(fx.FirstOpens[1].Salt), []byte(fx.FirstOpens[0].Pieces))
	})
	for _, o := range fx.FirstOpens {
		testing.SetRealm(user(o.Who))
		Open(cross(cur), id, []byte(o.Salt), []byte(o.Pieces))
	}
	uassert.True(t, runtime.ChainHeight() > 0)
	uassert.Equal(t, runtime.ChainHeight(), mem(r, "alice").OpenedAt)
	uassert.True(t, strings.Contains(Render("api/round/"+idStr(id)), `"openHeight":`+strconv.FormatInt(runtime.ChainHeight(), 10)))
	testing.SetRealm(user("watch"))
	uassert.AbortsWithMessage(t, cur, "That piece checks out. The flag does not hold.", func() {
		FlagOpen(cross(cur), id, addr("alice"), 2, []byte(fx.FirstOpens[0].Pieces))
	})
	uassert.Equal(t, "", r.RoundSeed)

	// The host redraws after "draw by": erin is out and the hat goes back to
	// after dave's registration.
	testing.SetRealm(user("alice"))
	uassert.AbortsWithMessage(t, cur, "Draw by has not passed yet.", func() { Redraw(cross(cur), id, t0+7*day) })
	setTime(t0 + 5*day + hr)
	Redraw(cross(cur), id, t0+7*day)
	uassert.Equal(t, outAbsent, mem(r, "erin").Out)
	uassert.True(t, r.waiting)
	uassert.Equal(t, int64(0), r.StartedAt)
	uassert.Equal(t, uint32(1), r.redraws)
	uassert.AbortsWithMessage(t, cur, "The hat is waiting for a wind-back to be restored.", func() {
		mixFx(cur, id, fx.Mixes[0])
	})
	testing.SetRealm(user("anyone"))
	uassert.AbortsWithMessage(t, cur, "That is not the hat the wind-back needs.", func() {
		Restore(cross(cur), id, []byte(fx.Joins[2].Hat))
	})
	Restore(cross(cur), id, []byte(fx.Joins[3].Hat))

	// Everyone left mixes once more before the next Start.
	setTime(t0 + 5*day + 2*hr)
	testing.SetRealm(user("alice"))
	uassert.AbortsWithMessage(t, cur, "alice still has to register again.", func() { Start(cross(cur), id) })
	for _, c := range fx.Mixes {
		mixFx(cur, id, c)
	}
	uassert.AbortsWithMessage(t, cur, "You do not owe a mix.", func() { mixFx(cur, id, fx.Mixes[0]) })
	uassert.AbortsWithMessage(t, cur, notHeld, func() { flagFx(cur, id, "mix", 3, fx.Mixes[0].Hat, fx.Mixes[1]) })
	setTime(t0 + 5*day + 3*hr)
	testing.SetRealm(user("alice"))
	Start(cross(cur), id)

	setTime(t0 + 5*day + 4*hr)
	for _, o := range fx.Opens {
		testing.SetRealm(user(o.Who))
		Open(cross(cur), id, []byte(o.Salt), []byte(o.Pieces))
	}
	urequire.Equal(t, fx.RoundSeed, r.RoundSeed)

	// Exchange day: guesses and keepsakes.
	supply := Keepsakes().TotalSupply()
	testing.SetRealm(user("alice"))
	uassert.AbortsWithMessage(t, cur, "Guesses run from exchange day until reveal night.", func() {
		Guess(cross(cur), id, addr("bob"))
	})
	uassert.AbortsWithMessage(t, cur, "Flags close on exchange day.", func() {
		setTime(t0 + 10*day)
		flagFx(cur, id, "mix", 3, fx.Mixes[0].Hat, fx.Mixes[1])
	})
	setTime(t0 + 10*day + hr)
	for who, santa := range fx.Guesses {
		testing.SetRealm(user(who))
		Guess(cross(cur), id, addr(santa))
	}
	testing.SetRealm(user("dave"))
	Keep(cross(cur), id)
	uassert.AbortsWithMessage(t, cur, "You have your keepsake already.", func() { Keep(cross(cur), id) })
	testing.SetRealm(user("erin"))
	uassert.AbortsWithMessage(t, cur, "You are not a member of this round.", func() { Keep(cross(cur), id) })
	for _, n := range fx.Names[:4] {
		uassert.NotEqual(t, "", mem(r, n).Keepsake)
	}
	uassert.Equal(t, 1, readStats(addr("alice")).Finished)

	// Reveal night.
	testing.SetRealm(user("alice"))
	uassert.AbortsWithMessage(t, cur, "Reveals open on reveal night.", func() {
		Reveal(cross(cur), id, []byte(fx.Reveals[0].Proof))
	})
	setTime(t0 + 12*day + hr)
	testing.SetRealm(user("bob"))
	uassert.AbortsWithMessage(t, cur, "The reveal proof does not hold.", func() {
		Reveal(cross(cur), id, []byte(fx.Reveals[0].Proof))
	})
	named := map[string]int{}
	for _, n := range fx.Names[:4] {
		named[n] = readStats(addr(n)).Detective
	}
	for _, rv := range fx.Reveals {
		testing.SetRealm(user(rv.Who))
		Reveal(cross(cur), id, []byte(rv.Proof))
		uassert.Equal(t, rv.Card, mem(r, rv.Who).Card)
	}
	for _, c := range fx.Charms {
		got := mustRound(id).charms(mem(r, c.Who))
		uassert.Equal(t, len(c.Charms), len(got), c.Who)
		for i := range c.Charms {
			uassert.Equal(t, c.Charms[i], got[i], c.Who)
		}
	}

	// Every correct guess counted once, for the guesser.
	for _, c := range fx.Charms {
		want := 0
		if len(c.Charms) > 0 && c.Charms[0] == "detective" {
			want = 1
		}
		uassert.Equal(t, named[c.Who]+want, readStats(addr(c.Who)).Detective, c.Who)
	}

	// Keepsakes stay where they are: every write to the token fails.
	tid := mem(r, "alice").Keepsake
	uassert.Equal(t, "1-1", tid)
	in := KeepsakeInput(tid)
	uassert.Equal(t, "secret-santa-2026", in.Design)
	uassert.Equal(t, "Office party", in.Title)
	facts := map[string]int{}
	for _, f := range in.Facts {
		facts[f.Key] = f.Value
	}
	uassert.Equal(t, 4, facts["group"])
	uassert.Equal(t, 2026, facts["year"])
	uassert.Equal(t, 2026, facts["since"])
	uassert.True(t, facts["kept"] >= 1)
	// A group of four earns no round awards.
	testing.SetRealm(user("alice"))
	uassert.AbortsWithMessage(t, cur, "You have not earned that award.", func() { ClaimAward(cross(cur), "host", id) })
	uassert.AbortsWithMessage(t, cur, "You have not earned that award.", func() { ClaimAward(cross(cur), "detective", id) })
	testing.SetRealm(user("alice"))
	uassert.ErrorIs(t, Keepsakes().TransferFrom(0, cur, addr("alice"), addr("bob"), grc721.TokenID(tid)), errNotTradeable)
	uassert.ErrorIs(t, Keepsakes().Approve(0, cur, addr("bob"), grc721.TokenID(tid)), errNotTradeable)

	// The Detective prize, from a week after reveal night.
	testing.SetRealm(user("alice"))
	uassert.AbortsWithMessage(t, cur, "Prizes can be claimed from a week after reveal night, for a week.", func() {
		ClaimPrize(cross(cur), id)
	})
	setTime(t0 + 19*day + hr)
	var detectives []string
	for _, c := range fx.Charms {
		if len(c.Charms) > 0 && c.Charms[0] == "detective" {
			detectives = append(detectives, c.Who)
		}
	}
	urequire.True(t, len(detectives) > 0)
	share := int64(4_000_000) / int64(len(detectives))
	for _, n := range detectives {
		before := balance(addr(n))
		testing.SetRealm(user(n))
		ClaimPrize(cross(cur), id)
		uassert.Equal(t, before+share, balance(addr(n)))
		uassert.AbortsWithMessage(t, cur, "You have claimed your prize.", func() { ClaimPrize(cross(cur), id) })
	}
	testing.SetRealm(user("bob"))
	uassert.AbortsWithMessage(t, cur, "You have no prize in this round.", func() { ClaimPrize(cross(cur), id) })

	// The host takes back the rest after the round ends, and the realm holds
	// nothing for this round.
	testing.SetRealm(user("alice"))
	uassert.AbortsWithMessage(t, cur, "The round has not ended yet.", func() { Refund(cross(cur), id) })
	setTime(t0 + 26*day + hr)
	before := balance(addr("alice"))
	Refund(cross(cur), id)
	uassert.Equal(t, before+7_000_000-6_000_000-relayFee+4_000_000-share*int64(len(detectives)), balance(addr("alice")))
	uassert.Equal(t, int64(0), r.GasPot+r.DetectivePot)
	uassert.Equal(t, "Finished", phase(r))

	// What the app and wallets read.
	owner, err := Keepsakes().OwnerOf(grc721.TokenID(tid))
	urequire.NoError(t, err)
	uassert.Equal(t, addr("alice"), owner)
	uassert.Equal(t, realmPath+":keepsake/"+tid+".json", TokenURI(tid))
	n, err := Keepsakes().BalanceOf(addr("alice"))
	urequire.NoError(t, err)
	uassert.Equal(t, int64(1), n)
	uassert.Equal(t, int64(4), Keepsakes().TotalSupply()-supply)
	_, err = Keepsakes().OwnerOf("1-5")
	uassert.ErrorIs(t, err, grc721.ErrInvalidTokenId)
	meta := Render("keepsake/" + tid + ".json")
	uassert.True(t, strings.HasPrefix(meta, `{"name":"Office party · alice","description":`), meta)
	uassert.True(t, strings.Contains(meta, `"image":"`+realmPath+`:keepsake/`+tid+`.svg"`))
	uassert.True(t, strings.Contains(meta, `{"trait_type":"Charm","value":"detective"}`))
	svg := Render("keepsake/" + tid + ".svg")
	uassert.True(t, strings.HasPrefix(svg, "<svg") && strings.HasSuffix(svg, "</svg>"))
	uassert.True(t, strings.Contains(Render("keepsake/"+tid), "Charms: detective, host"))
	page := Render("round/" + idStr(id))
	uassert.True(t, strings.Contains(page, "# Office party") && strings.Contains(page, "**Finished**"))
	uassert.True(t, strings.Contains(page, "- erin (absent)") && strings.Contains(page, "- frank (left)"))
	api := Render("api/round/" + idStr(id))
	uassert.True(t, strings.HasPrefix(api, `{"id":1,"host":"`+addr("alice").String()+`"`) && strings.HasSuffix(api, "}"))
	uassert.True(t, strings.Contains(api, `"roundSeed":"`+hex.EncodeToString([]byte(fx.RoundSeed))+`"`))
	uassert.True(t, strings.Contains(Render("profile/"+addr("alice").String()), "Host level: **Host**"))
}
