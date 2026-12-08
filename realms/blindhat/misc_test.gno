package blindhat

import (
	"chain"
	"strconv"
	"strings"
	"testing"

	"gno.land/p/nt/grc721/v0"
	"gno.land/p/nt/uassert/v0"
	"gno.land/p/nt/urequire/v0"
)

func TestCreateChecks(cur realm, t *testing.T) {
	setTime(t0)
	nextID = 9
	testing.SetRealm(user("hana"))
	type tc struct {
		msg                                    string
		occasion, design, theme, title         string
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
		{msg: "That occasion is not on the list.", occasion: "wedding", registerBy: t0 + day, drawBy: t0 + 2*day, exchangeAt: t0 + 3*day},
		{msg: "That design does not serve this occasion.", design: "awards-2026", registerBy: t0 + day, drawBy: t0 + 2*day, exchangeAt: t0 + 3*day},
		{msg: "That design does not serve this occasion.", design: "nothing", registerBy: t0 + day, drawBy: t0 + 2*day, exchangeAt: t0 + 3*day},
		{msg: "The theme may use only a-z, 0-9 and -.", theme: "Neon!", registerBy: t0 + day, drawBy: t0 + 2*day, exchangeAt: t0 + 3*day},
		{msg: "The theme must be 1 to 24 characters.", theme: strings.Repeat("x", 25), registerBy: t0 + day, drawBy: t0 + 2*day, exchangeAt: t0 + 3*day},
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
			Create(cross(cur), c.occasion, c.design, c.theme, c.title, "", c.registerBy, c.drawBy, c.exchangeAt, c.reveal, 0, c.detective, c.referrer)
		}, c.msg)
	}

	// Coins other than ugnot are refused before anything else.
	testing.SetOriginSend(chain.Coins{{Denom: "uatom", Amount: 5}})
	uassert.AbortsWithMessage(t, cur, "Send only ugnot.", func() {
		Create(cross(cur), occasionSecretSanta, "", "", "Team", "", t0+day, t0+2*day, t0+3*day, 0, 0, 0, "")
	})
	testing.SetOriginSend(nil)

	// A referrer is credited with a spark.
	sparks := readStats(addr("spark")).Spark
	hosted := readStats(addr("hana")).Hosted
	id := Create(cross(cur), occasionSecretSanta, "", "", "Team", "", t0+day, t0+2*day, t0+3*day, 0, 0, 0, addr("spark"))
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

// TestDesigns adds an occasion and designs as the publisher would after
// deployment, then chooses and changes a round's look.
func TestDesigns(cur realm, t *testing.T) {
	setTime(t0)
	testing.SetRealm(user("hana"))
	uassert.AbortsWithMessage(t, cur, "Only the publisher can do this.", func() {
		AddOccasion(cross(cur), "birthday", "Birthday")
	})
	testing.SetRealm(testing.NewUserRealm(publisher))
	uassert.AbortsWithMessage(t, cur, "The occasion may use only a-z, 0-9 and -.", func() {
		AddOccasion(cross(cur), "Birthday", "Birthday")
	})
	uassert.AbortsWithMessage(t, cur, "That occasion exists already.", func() {
		AddOccasion(cross(cur), occasionSecretSanta, "Again")
	})
	AddOccasion(cross(cur), "birthday", "Birthday")

	// An occasion with no design yet cannot be chosen.
	testing.SetRealm(user("hana"))
	uassert.AbortsWithMessage(t, cur, "That occasion has no design yet.", func() {
		Create(cross(cur), "birthday", "", "", "Ama turns 30", "", t0+day, t0+2*day, t0+3*day, 0, 0, 0, "")
	})

	const bday = "gno.land/r/demo/birthday2026"
	testing.SetRealm(testing.NewUserRealm(publisher))
	for _, c := range []struct{ msg, id, path, kind, occasions string }{
		{"The design must be drawn by another realm.", "birthday-2026", "gno.land/p/demo/birthday2026", kindKeepsake, "birthday"},
		{"The design must be drawn by another realm.", "birthday-2026", realmPath, kindKeepsake, "birthday"},
		{"That occasion is not on the list: wedding.", "birthday-2026", bday, kindKeepsake, "birthday,wedding"},
		{"A keepsake design must serve an occasion.", "birthday-2026", bday, kindKeepsake, ""},
		{"An award design serves no occasion.", "birthday-2026", bday, kindAward, "birthday"},
		{"A design is a keepsake or an award.", "birthday-2026", bday, "poster", "birthday"},
		{"That design exists already.", "secret-santa-2026", bday, kindKeepsake, "birthday"},
	} {
		uassert.AbortsWithMessage(t, cur, c.msg, func() {
			AddDesign(cross(cur), c.id, c.path, c.kind, c.occasions, 0, 0)
		}, c.msg)
	}
	uassert.AbortsWithMessage(t, cur, "The design's window is not valid.", func() {
		AddDesign(cross(cur), "birthday-2026", bday, kindKeepsake, "birthday", t0+day, t0)
	})
	AddDesign(cross(cur), "birthday-2026", bday, kindKeepsake, "birthday", 0, 0)
	uassert.AbortsWithMessage(t, cur, "That design cannot be the default for this occasion.", func() {
		SetDefaultDesign(cross(cur), "birthday", "secret-santa-2026")
	})
	SetDefaultDesign(cross(cur), "birthday", "birthday-2026")
	// A seasonal design serves both occasions, for exchange days in its window.
	AddDesign(cross(cur), "winter-2027", "gno.land/r/demo/winter2027", kindKeepsake, "secret-santa,birthday", t0+30*day, t0+120*day)

	testing.SetRealm(user("hana"))
	nextID = 30
	id := Create(cross(cur), "birthday", "", "party", "Ama turns 30", "", t0+day, t0+2*day, t0+3*day, 0, 0, 0, "")
	r := mustRound(id)
	uassert.Equal(t, "birthday-2026", r.Design)
	uassert.Equal(t, "party", r.Theme)
	api := Render("api/round/" + idStr(id))
	uassert.True(t, strings.Contains(api, `"occasion":"birthday","design":"birthday-2026","theme":"party","designPath":"`+bday+`"`), api)

	uassert.AbortsWithMessage(t, cur, "That design is not available for this exchange day.", func() {
		SetLook(cross(cur), id, "winter-2027", "")
	})
	uassert.AbortsWithMessage(t, cur, "That design does not serve this occasion.", func() {
		SetLook(cross(cur), id, "secret-santa-2026", "")
	})
	uassert.AbortsWithMessage(t, cur, "The theme may use only a-z, 0-9 and -.", func() {
		SetLook(cross(cur), id, "", "Bad Theme")
	})
	SetDates(cross(cur), id, t0+40*day, t0+41*day, t0+42*day, 0)
	SetLook(cross(cur), id, "winter-2027", "")
	uassert.Equal(t, "winter-2027", mustRound(id).Design)
	uassert.Equal(t, "", mustRound(id).Theme)
	uassert.AbortsWithMessage(t, cur, "That design is not available for this exchange day.", func() {
		SetDates(cross(cur), id, t0+40*day, t0+41*day, t0+200*day, 0)
	})
	testing.SetRealm(user("ivy"))
	uassert.AbortsWithMessage(t, cur, "Only the host can do this.", func() {
		SetLook(cross(cur), id, "", "")
	})

	// Retiring stops new rounds choosing a design; rounds that chose it keep it.
	testing.SetRealm(testing.NewUserRealm(publisher))
	uassert.AbortsWithMessage(t, cur, "That design is an occasion's default.", func() {
		RetireDesign(cross(cur), "birthday-2026")
	})
	RetireDesign(cross(cur), "winter-2027")
	uassert.AbortsWithMessage(t, cur, "That design is retired already.", func() {
		RetireDesign(cross(cur), "winter-2027")
	})
	testing.SetRealm(user("hana"))
	uassert.AbortsWithMessage(t, cur, "That design is retired.", func() {
		Create(cross(cur), "birthday", "winter-2027", "", "Kofi turns 40", "", t0+day, t0+2*day, t0+50*day, 0, 0, 0, "")
	})
	uassert.Equal(t, "winter-2027", mustRound(id).Design)

	list := Render("api/designs")
	uassert.True(t, strings.Contains(list, `{"key":"birthday","label":"Birthday","default":"birthday-2026"}`), list)
	uassert.True(t, strings.Contains(list, `{"id":"winter-2027","path":"gno.land/r/demo/winter2027","kind":"keepsake","occasions":["secret-santa","birthday"],"from":`+strconv.FormatInt(t0+30*day, 10)), list)
	uassert.True(t, strings.Contains(list, `"retired":true`))
	uassert.True(t, strings.Contains(list, `{"key":"first-round","label":"First round","design":"awards-2026","granter":""}`), list)

	// The built-in designs answer the design contract's paths.
	uassert.True(t, strings.HasPrefix(Render("design/secret-santa-2026/themes.json"), `[{"key":"`))
	uassert.True(t, strings.HasPrefix(Render("design/secret-santa-2026/preview/acid.svg"), "<svg"))
	uassert.True(t, strings.HasPrefix(Render("design/secret-santa-2026"), "# secret-santa-2026"))
	uassert.PanicsWithMessage(t, cur, "This is drawn by "+bday+".", func() { Render("design/birthday-2026/themes.json") })
}

// TestAwards claims launch awards from the record and grants a campaign's.
func TestAwards(cur realm, t *testing.T) {
	setTime(t0)
	supply := Awards().TotalSupply()
	testing.SetRealm(user("kim"))
	uassert.AbortsWithMessage(t, cur, "You have not earned that award.", func() { ClaimAward(cross(cur), "first-round", 0) })
	uassert.AbortsWithMessage(t, cur, "No such award.", func() { ClaimAward(cross(cur), "nope", 0) })
	addStats(addr("kim"), func(s *record) { s.Kept, s.Watchdog, s.Spark, s.Since = 1, 2, 2, 2026 })
	tid := ClaimAward(cross(cur), "first-round", 0)
	uassert.Equal(t, addr("kim").String()+"-first-round", tid)
	uassert.AbortsWithMessage(t, cur, "You hold that award already.", func() { ClaimAward(cross(cur), "first-round", 0) })
	ClaimAward(cross(cur), "watchdog", 0)
	uassert.AbortsWithMessage(t, cur, "You have not earned that award.", func() { ClaimAward(cross(cur), "spark", 0) })
	uassert.True(t, strings.Contains(Render("api/wallet/"+addr("kim").String()), `"claimable":[]`))
	addStats(addr("kim"), func(s *record) { s.Spark = sparkRounds })
	wallet := Render("api/wallet/" + addr("kim").String())
	uassert.True(t, strings.Contains(wallet, `"claimable":["spark"]`), wallet)
	uassert.True(t, strings.Contains(wallet, `"facts":{"kept":1,"hosted":0,"finished":0,"watchdog":2,"spark":3,"detective":0,"since":2026}`), wallet)
	uassert.True(t, strings.Contains(wallet, `{"key":"first-round","label":"First round","token":"`+tid+`","designPath":"`+realmPath+`"`), wallet)

	// The token: read-only, owner named by the id.
	n, err := Awards().BalanceOf(addr("kim"))
	urequire.NoError(t, err)
	uassert.Equal(t, int64(2), n)
	owner, err := Awards().OwnerOf(grc721.TokenID(tid))
	urequire.NoError(t, err)
	uassert.Equal(t, addr("kim"), owner)
	_, err = Awards().OwnerOf(grc721.TokenID(addr("kim").String() + "-spark"))
	uassert.ErrorIs(t, err, grc721.ErrInvalidTokenId)
	_, err = Awards().OwnerOf("nobody-first-round")
	uassert.ErrorIs(t, err, grc721.ErrInvalidTokenId)
	uassert.ErrorIs(t, Awards().TransferFrom(0, cur, addr("kim"), addr("lee"), grc721.TokenID(tid)), errAwardNotTradeable)
	uassert.Equal(t, int64(2), Awards().TotalSupply()-supply)
	uassert.Equal(t, realmPath+":award/"+tid+".json", AwardURI(tid))
	in := AwardInput(tid)
	uassert.Equal(t, "first-round", in.Award)
	uassert.Equal(t, "First round", in.Title)
	uassert.Equal(t, "awards-2026", in.Design)
	uassert.Equal(t, 1, in.Facts[0].Value)
	uassert.True(t, strings.HasPrefix(Render("award/"+tid+".svg"), "<svg"))
	meta := Render("award/" + tid + ".json")
	uassert.True(t, strings.HasPrefix(meta, `{"name":"First round","description":"A Blind Hat award.`), meta)
	uassert.True(t, strings.Contains(Render("award/"+tid), "# First round"))
	uassert.True(t, strings.Contains(Render("profile/"+addr("kim").String()), "## Awards"))

	// The host award needs a finished round of at least six.
	setTime(t0)
	r := create(cur, t, 40, "kim", t0+day, t0+2*day, t0+3*day, 0)
	for _, name := range []string{"m1", "m2", "m3", "m4", "m5"} {
		r.add(&member{Addr: addr(name), Name: name, Card: -1})
	}
	r.save()
	testing.SetRealm(user("kim"))
	uassert.AbortsWithMessage(t, cur, "You have not earned that award.", func() { ClaimAward(cross(cur), "host", 40) })
	r = mustRound(40)
	r.finished = true
	uassert.AbortsWithMessage(t, cur, "You have not earned that award.", func() { ClaimAward(cross(cur), "host", 40) })
	r.add(&member{Addr: addr("m6"), Name: "m6", Card: -1})
	r.save()
	ClaimAward(cross(cur), "host", 40)
	testing.SetRealm(user("m1"))
	uassert.AbortsWithMessage(t, cur, "You have not earned that award.", func() { ClaimAward(cross(cur), "host", 40) })

	// A campaign realm grants the awards registered to it.
	const campaign = "gno.land/r/demo/season2027"
	testing.SetRealm(user("kim"))
	uassert.AbortsWithMessage(t, cur, "Only the publisher can do this.", func() {
		AddAward(cross(cur), "season-2027", "Season 2027", "awards-2026", campaign)
	})
	testing.SetRealm(testing.NewUserRealm(publisher))
	uassert.AbortsWithMessage(t, cur, "That design cannot draw awards.", func() {
		AddAward(cross(cur), "season-2027", "Season 2027", "secret-santa-2026", campaign)
	})
	uassert.AbortsWithMessage(t, cur, "The granter must be another realm.", func() {
		AddAward(cross(cur), "season-2027", "Season 2027", "awards-2026", "gno.land/p/demo/season2027")
	})
	AddAward(cross(cur), "season-2027", "Season 2027", "awards-2026", campaign)
	uassert.AbortsWithMessage(t, cur, "That award exists already.", func() {
		AddAward(cross(cur), "season-2027", "Again", "awards-2026", campaign)
	})
	testing.SetRealm(user("kim"))
	uassert.AbortsWithMessage(t, cur, "That award is granted by "+campaign+".", func() { ClaimAward(cross(cur), "season-2027", 0) })
	uassert.AbortsWithMessage(t, cur, "Only the award's campaign realm can grant it.", func() { Grant(cross(cur), "season-2027", addr("kim")) })
	testing.SetRealm(testing.NewCodeRealm(campaign))
	gid := Grant(cross(cur), "season-2027", addr("lee"))
	uassert.Equal(t, addr("lee").String()+"-season-2027", gid)
	uassert.AbortsWithMessage(t, cur, "You hold that award already.", func() { Grant(cross(cur), "season-2027", addr("lee")) })
	uassert.AbortsWithMessage(t, cur, "Only the award's campaign realm can grant it.", func() { Grant(cross(cur), "first-round", addr("lee")) })
	uassert.Equal(t, "Season 2027", AwardInput(gid).Title)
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
