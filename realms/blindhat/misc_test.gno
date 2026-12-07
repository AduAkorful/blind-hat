package blindhat

import (
	"chain"
	"strings"
	"testing"

	"gno.land/p/nt/uassert/v0"
)

func TestCreateChecks(cur realm, t *testing.T) {
	setTime(t0)
	nextID = 9
	testing.SetRealm(user("hana"))
	type tc struct {
		msg                                    string
		occasion, title                        string
		registerBy, drawBy, exchangeAt, reveal int64
		detective                              int64
		referrer                               address
	}
	ok := func(c tc) tc {
		if c.occasion == "" {
			c.occasion = occasionSecretSanta
		}
		if c.title == "" {
			c.title = "Team"
		}
		return c
	}
	cases := []tc{
		{msg: "Secret Santa is the only occasion for now.", occasion: "birthday", registerBy: t0 + day, drawBy: t0 + 2*day, exchangeAt: t0 + 3*day},
		{msg: "The title is too long.", title: strings.Repeat("x", maxTitle+1), registerBy: t0 + day, drawBy: t0 + 2*day, exchangeAt: t0 + 3*day},
		{msg: "The title is not valid text.", title: "\xff", registerBy: t0 + day, drawBy: t0 + 2*day, exchangeAt: t0 + 3*day},
		{msg: "Register by must be in the future.", registerBy: t0, drawBy: t0 + 2*day, exchangeAt: t0 + 3*day},
		{msg: "Dates must run register by, draw by, then exchange day.", registerBy: t0 + 2*day, drawBy: t0 + day, exchangeAt: t0 + 3*day},
		{msg: "Reveal night must not be before exchange day.", registerBy: t0 + day, drawBy: t0 + 2*day, exchangeAt: t0 + 3*day, reveal: t0 + 2*day},
		{msg: "The amounts do not add up.", registerBy: t0 + day, drawBy: t0 + 2*day, exchangeAt: t0 + 3*day, reveal: t0 + 4*day, detective: 1},
		{msg: "The referrer must be a valid wallet other than yours.", registerBy: t0 + day, drawBy: t0 + 2*day, exchangeAt: t0 + 3*day, referrer: addr("hana")},
	}
	for _, c := range cases {
		c = ok(c)
		uassert.AbortsWithMessage(t, cur, c.msg, func() {
			Create(cross(cur), c.occasion, c.title, "", c.registerBy, c.drawBy, c.exchangeAt, c.reveal, 0, c.detective, c.referrer)
		}, c.msg)
	}

	// Coins other than ugnot are refused before anything else.
	testing.SetOriginSend(chain.Coins{{Denom: "uatom", Amount: 5}})
	uassert.AbortsWithMessage(t, cur, "Send only ugnot.", func() {
		Create(cross(cur), occasionSecretSanta, "Team", "", t0+day, t0+2*day, t0+3*day, 0, 0, 0, "")
	})
	testing.SetOriginSend(nil)

	// A referrer is credited with a spark.
	sparks := readStats(addr("spark")).Spark
	hosted := readStats(addr("hana")).Hosted
	id := Create(cross(cur), occasionSecretSanta, "Team", "", t0+day, t0+2*day, t0+3*day, 0, 0, 0, addr("spark"))
	uassert.Equal(t, uint64(10), id)
	uassert.Equal(t, sparks+1, readStats(addr("spark")).Spark)
	uassert.Equal(t, hosted+1, readStats(addr("hana")).Hosted)
	uassert.Equal(t, int64(0), mustRound(id).RevealAt)
	uassert.Equal(t, mustRound(id).ExchangeAt, mustRound(id).end())
}

func TestDatesAndCancel(cur realm, t *testing.T) {
	setTime(t0)
	r := create(cur, t, 11, "hana", t0+day, t0+2*day, t0+3*day, t0+4*day)
	id := r.ID
	testing.SetRealm(user("bob"))
	uassert.AbortsWithMessage(t, cur, "Only the host can do this.", func() {
		SetDates(cross(cur), id, t0+day, t0+2*day, t0+3*day, t0+4*day)
	})
	testing.SetRealm(user("hana"))
	uassert.AbortsWithMessage(t, cur, "Dates can only move later: draw by.", func() {
		SetDates(cross(cur), id, t0+day, t0+day, t0+3*day, t0+4*day)
	})
	uassert.AbortsWithMessage(t, cur, "Reveal night cannot be turned on or off.", func() {
		SetDates(cross(cur), id, t0+day, t0+2*day, t0+3*day, 0)
	})
	SetDates(cross(cur), id, t0+day, t0+3*day, t0+5*day, t0+6*day)
	uassert.Equal(t, t0+5*day, r.ExchangeAt)

	setTime(t0 + day + hr)
	uassert.AbortsWithMessage(t, cur, "This date has passed and cannot change: register by.", func() {
		SetDates(cross(cur), id, t0+2*day, t0+3*day, t0+5*day, t0+6*day)
	})
	uassert.AbortsWithMessage(t, cur, "Registration has closed.", func() {
		Invite(cross(cur), id, wallets("bob"), nil)
	})
	uassert.Equal(t, "Waiting to start", phase(r))

	Cancel(cross(cur), id)
	uassert.Equal(t, "Cancelled", phase(r))
	uassert.AbortsWithMessage(t, cur, "This round was cancelled.", func() { Start(cross(cur), id) })
	uassert.AbortsWithMessage(t, cur, "This round was cancelled.", func() { Cancel(cross(cur), id) })
	uassert.AbortsWithMessage(t, cur, "Nothing is left to refund.", func() { Refund(cross(cur), id) })

	// Exchange day is too late to cancel.
	r2 := create(cur, t, 12, "hana", t0+2*day, t0+3*day, t0+4*day, 0)
	setTime(t0 + 4*day)
	testing.SetRealm(user("hana"))
	uassert.AbortsWithMessage(t, cur, "A round cannot be cancelled from exchange day on.", func() {
		Cancel(cross(cur), r2.ID)
	})
}

func TestInvitesAndLinks(cur realm, t *testing.T) {
	setTime(t0)
	r := create(cur, t, 13, "hana", t0+day, t0+2*day, t0+3*day, 0)
	id := r.ID
	key := []byte(fxMain.LinkKey)
	testing.SetRealm(user("hana"))
	uassert.AbortsWithMessage(t, cur, "Not a wallet address: nobody", func() {
		Invite(cross(cur), id, "nobody", nil)
	})
	uassert.AbortsWithMessage(t, cur, "Link keys must be 32 bytes each.", func() {
		Invite(cross(cur), id, "", key[1:])
	})
	Invite(cross(cur), id, wallets("bob", "bob", "carol")+"\n\n", key)
	uassert.Equal(t, 2, len(r.invited))
	uassert.AbortsWithMessage(t, cur, "That link key is already in this round.", func() {
		Invite(cross(cur), id, "", key)
	})

	// The link signature binds the round, so one made for another round fails.
	testing.SetRealm(user("relay"))
	uassert.AbortsWithMessage(t, cur, "The link signature does not hold.", func() {
		Request(cross(cur), id, addr("frank"), "frank", key, []byte(fxMain.LinkSig))
	})
	uassert.AbortsWithMessage(t, cur, "This link is not part of the round.", func() {
		Request(cross(cur), id, addr("frank"), "frank", make([]byte, linkKeyLen), []byte(fxMain.LinkSig))
	})
	uassert.AbortsWithMessage(t, cur, "That wallet is already invited or has asked.", func() {
		Request(cross(cur), id, addr("bob"), "bob", key, []byte(fxMain.LinkSig))
	})
	testing.SetRealm(user("hana"))
	uassert.AbortsWithMessage(t, cur, "There is no pending request from that wallet.", func() {
		Approve(cross(cur), id, addr("frank"))
	})

	// Removing an invitee bars them.
	Remove(cross(cur), id, addr("carol"))
	uassert.Equal(t, outRemoved, mem(r, "carol").Out)
	uassert.AbortsWithMessage(t, cur, "That wallet was removed from this round: "+addr("carol").String(), func() {
		Invite(cross(cur), id, wallets("carol"), nil)
	})
	uassert.AbortsWithMessage(t, cur, "That wallet is not in this round.", func() {
		Remove(cross(cur), id, addr("zed"))
	})
}

func TestEditions(cur realm, t *testing.T) {
	testing.SetRealm(user("hana"))
	uassert.AbortsWithMessage(t, cur, "Only the publisher can add an edition.", func() {
		AddEdition(cross(cur), 2027, "gno.land/r/demo/y2027")
	})
	testing.SetRealm(testing.NewUserRealm(publisher))
	uassert.AbortsWithMessage(t, cur, "That year cannot be added.", func() {
		AddEdition(cross(cur), 2026, "gno.land/r/demo/y2026")
	})
	uassert.AbortsWithMessage(t, cur, "The renderer must be a realm path.", func() {
		AddEdition(cross(cur), 2027, "gno.land/p/demo/y2027")
	})
	AddEdition(cross(cur), 2028, "gno.land/r/demo/y2028")
	uassert.AbortsWithMessage(t, cur, "That year cannot be added.", func() {
		AddEdition(cross(cur), 2028, "gno.land/r/demo/y2028b")
	})
	// A round's edition is the latest one not after its exchange day.
	uassert.Equal(t, 2026, editionYear(t0))
	uassert.Equal(t, 2026, editionYear(t0+365*day))
	uassert.Equal(t, 2028, editionYear(t0+3*365*day))
	uassert.Equal(t, "gno.land/r/demo/y2028", renderPathOf(2028))
}

func TestProfilesAndRender(cur realm, t *testing.T) {
	testing.SetRealm(user("zoe"))
	uassert.AbortsWithMessage(t, cur, "The nickname is too long.", func() {
		SetProfile(cross(cur), strings.Repeat("z", maxNickname+1), "")
	})
	SetProfile(cross(cur), "Zoe *Z*", "Books, tea")
	page := Render("profile/" + addr("zoe").String())
	uassert.True(t, strings.HasPrefix(page, `# Zoe \*Z\*`), page)
	uassert.True(t, strings.Contains(page, "Books, tea"))
	uassert.True(t, strings.Contains(page, "- Rounds hosted: 0"))
	uassert.Equal(t, "# Not a wallet address\n", Render("profile/nobody"))
	uassert.True(t, strings.HasPrefix(Render(""), "# Blind Hat"))
	uassert.Equal(t, "# Not found\n", Render("nowhere"))
	uassert.Equal(t, perkLevel(record{Finished: 3}), "Seasoned host")
	uassert.Equal(t, perkLevel(record{}), "")

	setTime(t0)
	r := create(cur, t, 14, "zoe", t0+day, t0+2*day, t0+3*day, 0)
	page = Render("round/14")
	uassert.True(t, strings.HasPrefix(page, "# Round 14\n\n**Registering**"), page)
	api := Render("api/round/14")
	uassert.True(t, strings.Contains(api, `"phase":"Registering"`), api)
	uassert.True(t, strings.Contains(api, `"step":0`))
	uassert.Equal(t, r.ID, uint64(14))
}
