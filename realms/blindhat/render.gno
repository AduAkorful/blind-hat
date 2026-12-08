package blindhat

import (
	"encoding/base64"
	"encoding/hex"
	"strconv"
	"strings"
	"time"

	"gno.land/p/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/blindhat/design/v1"
)

// Render serves:
//
//	""                           recent rounds
//	round/<id>                   a round
//	api/round/<id>               a round as JSON, hat included, for the app and checkers
//	api/designs                  occasions, designs and awards
//	api/wallet/<address>         a wallet's profile, facts and awards
//	keepsake/<tid>               a keepsake
//	award/<tid>                  an award
//	keepsake|award/<tid>.svg     its picture, for the designs this realm draws
//	keepsake|award/<tid>.json    its metadata, where TokenURI and AwardURI point
//	design/<id>                  a built-in design, with themes.json and preview/<theme>.svg
//	profile/<address>            a wallet's profile and badges
func Render(path string) string {
	if kind, tid, _, ok := design.TokenPath(path); ok {
		return design.Serve(path, self, mustArt(tokenDesign(kind, tid)), KeepsakeInput, AwardInput)
	}
	parts := strings.Split(path, "/")
	switch {
	case path == "":
		return renderHome()
	case len(parts) == 2 && parts[0] == "round":
		return renderRound(mustRound(parseID(parts[1])))
	case len(parts) == 3 && parts[0] == "api" && parts[1] == "round":
		return roundJSON(mustRound(parseID(parts[2])))
	case path == "api/designs":
		return designsJSON()
	case len(parts) == 3 && parts[0] == "api" && parts[1] == "wallet":
		return walletJSON(address(parts[2]))
	case len(parts) == 2 && parts[0] == "keepsake":
		r, m := mustKeepsake(parts[1])
		return renderKeepsake(r, m)
	case len(parts) == 2 && parts[0] == "award":
		return renderAward(parts[1])
	case len(parts) >= 2 && parts[0] == "design":
		rest := strings.Join(parts[2:], "/")
		if rest == "" || rest == "themes.json" || strings.HasPrefix(rest, "preview/") {
			return design.Serve(rest, self, mustArt(parts[1]), nil, nil)
		}
	case len(parts) == 2 && parts[0] == "profile":
		return renderProfile(address(parts[1]))
	}
	return "# Not found\n"
}

// tokenDesign is the design a keepsake or award is drawn in.
func tokenDesign(kind, tid string) string {
	if kind == "award" {
		_, h := mustAward(tid)
		return mustAwardKind(h.Key).Design
	}
	r, _ := mustKeepsake(tid)
	return r.Design
}

func renderHome() string {
	var b strings.Builder
	b.WriteString("# Blind Hat\n\nGift draws nobody can peek at.\n\n## Recent rounds\n\n")
	count := 0
	rounds.ReverseIterate("", "", func(_ string, v any) bool {
		r := wrap(v.(*state))
		b.WriteString("- [" + md(r.Title) + "](:round/" + idStr(r.ID) + "): " + phase(r) + "\n")
		count++
		return count >= 20
	})
	if count == 0 {
		b.WriteString("No rounds yet.\n")
	}
	return b.String()
}

func renderRound(r *round) string {
	var b strings.Builder
	b.WriteString("# " + md(r.Title) + "\n\n")
	b.WriteString("**" + phase(r) + "** · hosted by " + r.Host.String() + "\n\n")
	if r.Rules != "" {
		b.WriteString(md(r.Rules) + "\n\n")
	}
	b.WriteString("| Date | When |\n|---|---|\n")
	b.WriteString("| Register by | " + when(r.RegisterBy) + " |\n")
	b.WriteString("| Draw by | " + when(r.DrawBy) + " |\n")
	b.WriteString("| Exchange day | " + when(r.ExchangeAt) + " |\n")
	if r.RevealAt != 0 {
		b.WriteString("| Reveal night | " + when(r.RevealAt) + " |\n")
	}
	b.WriteString("\nGas pot: " + gnot(r.GasPot) + " · Detective pot: " + gnot(r.DetectivePot) + "\n\n## Members\n\n")
	for _, m := range r.all() {
		line := "- " + md(m.Name)
		switch {
		case m.Out != "":
			line += " (" + m.Out + ")"
		case r.StartedAt != 0 && m.Opened:
			line += " (opened)"
		case !r.done(m):
			line += " (to register)"
		}
		if m.Keepsake != "" {
			line += " · [keepsake](:keepsake/" + m.Keepsake + ")"
		}
		b.WriteString(line + "\n")
	}
	if len(r.flags) > 0 {
		b.WriteString("\n## Flags upheld\n\n")
		for i := range r.flags {
			f := r.flagAt(i)
			b.WriteString("- " + f.Offender.String() + ": " + f.Part + ", flagged by " + f.By.String() + "\n")
		}
	}
	return b.String()
}

func renderKeepsake(r *round, m *member) string {
	path := designPath(r.Design)
	var b strings.Builder
	b.WriteString("# " + md(m.KeptName) + "'s keepsake\n\n")
	b.WriteString("From [" + md(r.Title) + "](:round/" + idStr(r.ID) + "), in the " + md(r.Design) + " design.\n\n")
	b.WriteString("Held by " + m.Addr.String() + ". Keepsakes cannot be traded.\n\n")
	if charms := r.charms(m); len(charms) > 0 {
		b.WriteString("Charms: " + strings.Join(charms, ", ") + "\n\n")
	}
	b.WriteString("[Picture](" + linkTo(path, "keepsake/"+m.Keepsake+".svg") + ")\n")
	return b.String()
}

func renderAward(tid string) string {
	who, h := mustAward(tid)
	a := mustAwardKind(h.Key)
	var b strings.Builder
	b.WriteString("# " + md(a.Label) + "\n\n")
	b.WriteString("A Blind Hat award held by [" + who.String() + "](:profile/" + who.String() + "), issued " + when(h.At) + ". Awards cannot be traded.\n\n")
	b.WriteString("[Picture](" + linkTo(designPath(a.Design), "award/"+tid+".svg") + ")\n")
	return b.String()
}

// linkTo is a gnoweb link to path in realm pkg: relative when it is this realm.
func linkTo(pkg, path string) string {
	if pkg == self {
		return ":" + path
	}
	return "/" + strings.TrimPrefix(pkg, "gno.land/") + ":" + path
}

func renderProfile(who address) string {
	if !who.IsValid() {
		return "# Not a wallet address\n"
	}
	p := profileOf(who)
	s := readStats(who)
	var b strings.Builder
	name := p.Nickname
	if name == "" {
		name = who.String()
	}
	b.WriteString("# " + md(name) + "\n\n")
	if p.Wishlist != "" {
		b.WriteString(md(p.Wishlist) + "\n\n")
	}
	b.WriteString("- Rounds hosted: " + strconv.Itoa(s.Hosted) + "\n")
	b.WriteString("- Rounds finished as host: " + strconv.Itoa(s.Finished) + "\n")
	b.WriteString("- Flags upheld: " + strconv.Itoa(s.Watchdog) + "\n")
	b.WriteString("- Rounds sparked: " + strconv.Itoa(s.Spark) + "\n")
	b.WriteString("- Keepsakes: " + strconv.Itoa(s.Kept) + "\n")
	b.WriteString("- Santas named: " + strconv.Itoa(s.Detective) + "\n")
	if l := perkLevel(s); l != "" {
		b.WriteString("\nHost level: **" + l + "**\n")
	}
	if held := heldBy(who); len(held) > 0 {
		b.WriteString("\n## Awards\n\n")
		for _, h := range held {
			a, _ := awardKindOf(h.Key)
			b.WriteString("- [" + md(a.Label) + "](:award/" + awardID(who, h.Key) + ")\n")
		}
	}
	return b.String()
}

// phase names where a round stands.
func phase(r *round) string {
	now := time.Now().Unix()
	switch {
	case r.Cancelled:
		return "Cancelled"
	case r.waiting:
		return "Winding back"
	case r.StartedAt == 0 && now <= r.RegisterBy:
		return "Registering"
	case r.StartedAt == 0:
		return "Waiting to start"
	case r.RoundSeed == "":
		return "Opening"
	case now < r.ExchangeAt:
		return "Drawn"
	case r.RevealAt != 0 && now < r.RevealAt:
		return "Guessing"
	case now < r.end():
		return "Revealing"
	}
	return "Finished"
}

func roundJSON(r *round) string {
	j := &jsonw{first: true}
	j.open('{')
	j.u("id", r.ID)
	j.s("host", r.Host.String())
	j.s("occasion", r.Occasion)
	j.s("design", r.Design)
	j.s("theme", r.Theme)
	j.s("designPath", designPath(r.Design))
	j.s("title", r.Title)
	j.s("rules", r.Rules)
	j.i("registerBy", r.RegisterBy)
	j.i("drawBy", r.DrawBy)
	j.i("exchangeAt", r.ExchangeAt)
	j.i("revealAt", r.RevealAt)
	j.i("starter", r.Starter)
	j.s("referrer", r.Referrer.String())
	j.i("createdAt", r.CreatedAt)
	j.b("cancelled", r.Cancelled)
	j.i("gasPot", r.GasPot)
	j.i("relayFee", relayFee)
	j.i("detectivePot", r.DetectivePot)
	j.i("startedAt", r.StartedAt)
	j.s("roundSeed", hex.EncodeToString([]byte(r.RoundSeed)))
	j.b("refunded", r.Refunded)
	j.s("phase", phase(r))
	j.u("step", uint64(r.step))
	j.u("redraws", uint64(r.redraws))
	j.i("mixFrom", int64(r.mixFrom))
	j.b("waiting", r.waiting)
	j.s("want", hex.EncodeToString([]byte(r.want)))
	j.i("lastChange", r.lastChange)
	j.s("hatHash", hex.EncodeToString([]byte(r.hatHash)))
	j.s("hat", base64.StdEncoding.EncodeToString(r.hat))

	j.key("invited")
	j.open('[')
	for k, v := range r.invited {
		j.open('{')
		j.s("addr", k)
		j.s("via", v)
		j.close('}')
	}
	j.close(']')

	j.key("links")
	j.open('[')
	for k, v := range r.links {
		j.open('{')
		j.s("key", hex.EncodeToString([]byte(k)))
		j.s("state", v)
		j.close('}')
	}
	j.close(']')

	j.key("requests")
	j.open('[')
	for k := range r.requests {
		q := r.request(address(k))
		j.open('{')
		j.s("addr", q.Addr.String())
		j.s("name", q.Name)
		j.s("link", hex.EncodeToString([]byte(q.Link)))
		j.s("status", q.Status)
		j.s("relayer", q.Relayer.String())
		j.i("at", q.At)
		j.close('}')
	}
	j.close(']')

	j.key("members")
	j.open('[')
	for _, m := range r.all() {
		j.open('{')
		j.s("addr", m.Addr.String())
		j.s("name", m.Name)
		j.s("wish", m.Wish)
		j.s("x", hex.EncodeToString([]byte(m.X)))
		j.s("y", hex.EncodeToString([]byte(m.Y)))
		j.s("saltHash", hex.EncodeToString([]byte(m.SaltHash)))
		j.s("salt", hex.EncodeToString([]byte(m.Salt)))
		j.i("joinPos", int64(m.joinPos))
		j.i("mixPos", int64(m.mixPos))
		j.b("done", m.Out == "" && r.done(m))
		j.b("owesMix", m.Out == "" && r.owesMix(m))
		j.s("out", m.Out)
		j.b("asked", m.Asked)
		j.b("opened", m.Opened)
		j.s("pieces", hex.EncodeToString([]byte(m.Pieces)))
		j.i("openHeight", m.OpenedAt)
		j.s("guess", m.Guess.String())
		j.i("card", int64(m.Card))
		j.s("keepsake", m.Keepsake)
		j.s("keptName", m.KeptName)
		j.i("keptAt", m.KeptAt)
		j.b("claimed", m.Claimed)
		j.close('}')
	}
	j.close(']')

	j.key("live")
	changesJSON(j, r.liveChanges())
	j.key("history")
	changesJSON(j, r.historyChanges())

	j.key("flags")
	j.open('[')
	for i := range r.flags {
		f := r.flagAt(i)
		j.open('{')
		j.s("by", f.By.String())
		j.s("offender", f.Offender.String())
		j.s("part", f.Part)
		j.i("time", f.Time)
		j.close('}')
	}
	j.close(']')

	j.key("winners")
	j.open('[')
	for _, w := range r.winners {
		j.item()
		j.str(w.String())
	}
	j.close(']')
	j.b("prizeFixed", r.prizeFixed)
	j.i("share", r.share)
	j.close('}')
	return j.buf.String()
}

// walletJSON is a wallet's profile, facts and awards, with the launch awards
// its record lets it claim.
func walletJSON(who address) string {
	if !who.IsValid() {
		panic("Not a wallet address.")
	}
	p := profileOf(who)
	j := &jsonw{first: true}
	j.open('{')
	j.s("addr", who.String())
	j.s("nickname", p.Nickname)
	j.s("wishlist", p.Wishlist)
	j.key("facts")
	j.open('{')
	for _, f := range Facts(who) {
		j.i(f.Key, int64(f.Value))
	}
	j.close('}')
	j.key("awards")
	j.open('[')
	for _, h := range heldBy(who) {
		a, _ := awardKindOf(h.Key)
		j.open('{')
		j.s("key", h.Key)
		j.s("label", a.Label)
		j.s("token", awardID(who, h.Key))
		j.s("designPath", designPath(a.Design))
		j.s("name", h.Name)
		j.i("at", h.At)
		j.close('}')
	}
	j.close(']')
	j.key("claimable")
	j.open('[')
	for _, k := range claimable(who) {
		j.item()
		j.str(k)
	}
	j.close(']')
	j.close('}')
	return j.buf.String()
}

func changesJSON(j *jsonw, cs []*change) {
	j.open('[')
	for _, c := range cs {
		j.open('{')
		j.u("step", uint64(c.Step))
		j.u("redraws", uint64(c.Redraws))
		j.s("kind", c.Kind)
		j.s("who", c.Who.String())
		j.s("before", hex.EncodeToString([]byte(c.Before)))
		j.s("after", hex.EncodeToString([]byte(c.After)))
		j.s("proof", hex.EncodeToString([]byte(c.Proof)))
		j.i("height", c.Height)
		j.i("time", c.Time)
		j.close('}')
	}
	j.close(']')
}

// jsonw writes JSON by hand; first tracks whether a comma is due.
type jsonw struct {
	buf   strings.Builder
	first bool
}

func (j *jsonw) item() {
	if !j.first {
		j.buf.WriteByte(',')
	}
	j.first = false
}

func (j *jsonw) open(c byte) {
	j.item()
	j.buf.WriteByte(c)
	j.first = true
}

func (j *jsonw) close(c byte) {
	j.buf.WriteByte(c)
	j.first = false
}

func (j *jsonw) key(k string) {
	j.item()
	j.str(k)
	j.buf.WriteByte(':')
	j.first = true
}

func (j *jsonw) s(k, v string)       { j.key(k); j.item(); j.str(v) }
func (j *jsonw) i(k string, v int64) { j.key(k); j.item(); j.buf.WriteString(strconv.FormatInt(v, 10)) }
func (j *jsonw) u(k string, v uint64) {
	j.key(k)
	j.item()
	j.buf.WriteString(strconv.FormatUint(v, 10))
}
func (j *jsonw) b(k string, v bool) { j.key(k); j.item(); j.buf.WriteString(strconv.FormatBool(v)) }

// str writes a JSON string. Text in the realm is valid UTF-8, so only quotes,
// backslashes and control characters need escaping.
func (j *jsonw) str(s string) {
	const hexDigits = "0123456789abcdef"
	j.buf.WriteByte('"')
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch {
		case c == '"' || c == '\\':
			j.buf.WriteByte('\\')
			j.buf.WriteByte(c)
		case c < 0x20:
			j.buf.WriteString(`\u00`)
			j.buf.WriteByte(hexDigits[c>>4])
			j.buf.WriteByte(hexDigits[c&15])
		default:
			j.buf.WriteByte(c)
		}
	}
	j.buf.WriteByte('"')
}

// md escapes text people typed so it cannot add links, images or markup.
func md(s string) string {
	var b strings.Builder
	for _, c := range s {
		if strings.ContainsRune("\\`*_{}[]()<>#+-.!|~", c) {
			b.WriteByte('\\')
		}
		if c == '\n' || c == '\r' {
			b.WriteByte(' ')
			continue
		}
		b.WriteRune(c)
	}
	return b.String()
}

func when(t int64) string { return time.Unix(t, 0).UTC().Format("2006-01-02 15:04 UTC") }

func gnot(ugnot int64) string {
	whole := strconv.FormatInt(ugnot/1_000_000, 10)
	frac := strconv.FormatInt(ugnot%1_000_000+1_000_000, 10)[1:]
	return whole + "." + frac + " GNOT"
}

func parseID(s string) uint64 {
	id, err := strconv.ParseUint(s, 10, 64)
	if err != nil {
		panic("Not a round id.")
	}
	return id
}
