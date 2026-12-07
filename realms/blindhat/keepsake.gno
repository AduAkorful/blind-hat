package blindhat

import (
	"chain"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"strconv"
	"strings"
	"time"

	"gno.land/p/nt/grc721/v0"

	"gno.land/p/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/blindhat/bhcrypto/v1"
	"gno.land/p/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/blindhat/editions/y2026"
	"gno.land/p/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/blindhat/ornament/v1"
)

// seedLabel prefixes the hash an ornament's seed is drawn from.
const seedLabel = "blindhat/v1/keepsake"

const (
	keepsakeName   = "Blind Hat Keepsake"
	keepsakeSymbol = "BHKS"
)

var errNotTradeable = errors.New("keepsakes cannot be transferred")

var (
	self   string // this realm's path
	minted int64  // keepsakes made

	// editions maps a year to the realm that draws it. This realm draws 2026;
	// a later year is drawn by a renderer realm that reads KeepsakeInput.
	editions map[int]string // year -> render path ("" for this realm)
)

func init(cur realm) {
	self = cur.PkgPath()
	editions = map[int]string{y2026.Year: ""}
}

// Guess names who the caller thinks their Santa is. Guesses run from exchange
// day until reveal night and can change until then.
func Guess(cur realm, id uint64, santa address) {
	r := mustRound(id)
	defer r.save()
	m := r.mustDrawnMember(cur)
	now := time.Now().Unix()
	if r.RevealAt == 0 || now < r.ExchangeAt || now >= r.RevealAt {
		panic("Guesses run from exchange day until reveal night.")
	}
	g := r.member(santa)
	if g == nil || g.Out != "" || santa == m.Addr {
		panic("Guess another member of this round.")
	}
	m.Guess = santa
	r.mint(m)
	chain.Emit("Guess", "id", idStr(id), "who", m.Addr.String())
}

// Reveal shows which card is the caller's, from reveal night on. proof is
// index | ownership proof for that card.
func Reveal(cur realm, id uint64, proof []byte) {
	r := mustRound(id)
	defer r.save()
	m := r.mustDrawnMember(cur)
	if r.RevealAt == 0 || time.Now().Unix() < r.RevealAt {
		panic("Reveals open on reveal night.")
	}
	if m.Card >= 0 {
		panic("You have revealed already.")
	}
	k, ok := bhcrypto.OwnershipIndex(proof)
	n, _ := bhcrypto.HatSize(r.hat)
	if !ok || k < 0 || k >= n {
		panic("The reveal proof is malformed.")
	}
	card := mustCard(r.hat, k)
	if !bhcrypto.VerifyRevealAt(r.ctx(cur, m.Addr), point(m.X), r.base(), card.Tag, proof) {
		panic("The reveal proof does not hold.")
	}
	m.Card = k
	r.mint(m)
	chain.Emit("Reveal", "id", idStr(id), "who", m.Addr.String(), "card", strconv.Itoa(k))
}

// Keep mints the caller's keepsake without guessing or revealing.
func Keep(cur realm, id uint64) {
	r := mustRound(id)
	defer r.save()
	m := r.mustDrawnMember(cur)
	if time.Now().Unix() < r.ExchangeAt {
		panic("Keepsakes are made from exchange day.")
	}
	if m.Keepsake != "" {
		panic("You have your keepsake already.")
	}
	r.mint(m)
}

// AddEdition names the realm that draws a later year. Only the publisher may
// add one, once per year.
func AddEdition(cur realm, year int, path string) {
	if cur.Previous().Address() != publisher {
		panic("Only the publisher can add an edition.")
	}
	if _, ok := editions[year]; ok || year <= y2026.Year {
		panic("That year cannot be added.")
	}
	if !strings.HasPrefix(path, "gno.land/r/") || len(path) > 200 {
		panic("The renderer must be a realm path.")
	}
	editions[year] = path
	chain.Emit("AddEdition", "year", strconv.Itoa(year), "path", path)
}

// KeepsakeInput is what keepsake tid is drawn from, charms included, for the
// realm that draws its edition.
func KeepsakeInput(tid string) (ornament.Input, int) {
	r, m := mustKeepsake(tid)
	return r.input(m), m.KeptYear
}

// TokenURI is keepsake tid's metadata: a JSON page whose image is the
// ornament, drawn with the live charms.
func TokenURI(tid string) string {
	_, m := mustKeepsake(tid)
	return renderPathOf(m.KeptYear) + ":keepsake/" + tid + ".json"
}

// Keepsakes is the keepsake token, read-only.
func Keepsakes() grc721.Teller { return teller{} }

// teller is the keepsake token as GRC721 reads it. A keepsake's owner is the
// member whose record holds it, so minting stores no ledger entry, and every
// write fails because keepsakes stay with whoever earned them.
type teller struct{}

func (teller) GetName() string    { return keepsakeName }
func (teller) GetSymbol() string  { return keepsakeSymbol }
func (teller) ID() string         { return self + "." + keepsakeSymbol }
func (teller) TotalSupply() int64 { return minted }

func (teller) BalanceOf(owner address) (int64, error) {
	if !owner.IsValid() {
		return 0, grc721.ErrInvalidAddress
	}
	return int64(readStats(owner).Kept), nil
}

func (teller) OwnerOf(tid grc721.TokenID) (address, error) {
	_, m, ok := findKeepsake(string(tid))
	if !ok {
		return "", grc721.ErrInvalidTokenId
	}
	return m.Addr, nil
}

func (teller) GetApproved(tid grc721.TokenID) (address, error) {
	if _, _, ok := findKeepsake(string(tid)); !ok {
		return "", grc721.ErrInvalidTokenId
	}
	return "", grc721.ErrTokenIdNotApproved
}

func (teller) IsApprovedForAll(owner, operator address) bool { return false }

func (teller) Approve(_ int, rlm realm, to address, tid grc721.TokenID) error {
	return errNotTradeable
}

func (teller) SetApprovalForAll(_ int, rlm realm, operator address, approved bool) error {
	return errNotTradeable
}

func (teller) TransferFrom(_ int, rlm realm, from, to address, tid grc721.TokenID) error {
	return errNotTradeable
}

// mustDrawnMember is the caller, if they are still in a drawn round.
func (r *round) mustDrawnMember(cur realm) *member {
	r.mustLive()
	if r.RoundSeed == "" {
		panic("The draw is not finished.")
	}
	m := r.member(cur.Previous().Address())
	if m == nil || m.Out != "" {
		panic("You are not a member of this round.")
	}
	return m
}

// mint gives m their keepsake the first time they act from exchange day.
// Its id is the round and the member's place in it, so it needs no index.
func (r *round) mint(m *member) {
	if m.Keepsake != "" {
		return
	}
	if !r.finished {
		r.finished = true
		addStats(r.Host, func(s *record) { s.Finished++ })
	}
	minted++
	m.Keepsake = idStr(r.ID) + "-" + strconv.Itoa(m.pos+1)
	m.KeptYear = editionYear(r.ExchangeAt)
	m.KeptName = displayName(m)
	m.KeptAt = time.Now().Unix()
	addStats(m.Addr, func(s *record) { s.Kept++ })
	chain.Emit("Keepsake", "id", idStr(r.ID), "who", m.Addr.String(), "token", m.Keepsake)
}

func (r *round) input(m *member) ornament.Input {
	return ornament.Input{
		Seed:      keepsakeSeed(r.RoundSeed, m.Addr, m.KeptYear),
		RoundSeed: []byte(r.RoundSeed),
		Name:      m.KeptName,
		Occasion:  r.Occasion,
		Charms:    r.charms(m),
	}
}

func (r *round) svg(m *member) string {
	if m.KeptYear != y2026.Year {
		panic("This keepsake is drawn by " + renderPathOf(m.KeptYear) + ".")
	}
	return y2026.Render(r.input(m))
}

// traits are the ornament's attributes, for keepsakes this realm draws.
func (r *round) traits(m *member) []ornament.Attribute {
	if m.KeptYear != y2026.Year {
		return nil
	}
	return y2026.Traits(r.input(m))
}

// keepsakeSeed is SHA-256(label ‖ 0 ‖ round seed ‖ address ‖ u32 year).
func keepsakeSeed(roundSeed string, who address, year int) []byte {
	b := []byte(seedLabel)
	b = append(b, 0)
	b = append(b, roundSeed...)
	b = append(b, who.String()...)
	b = binary.BigEndian.AppendUint32(b, uint32(year))
	h := sha256.Sum256(b)
	return h[:]
}

// charms are m's badges in this round, worked out from the record.
func (r *round) charms(m *member) []string {
	var out []string
	if r.detective(m) {
		out = append(out, "detective")
	}
	if r.ghost(m) {
		out = append(out, "ghost")
	}
	if m.Addr == r.Host {
		out = append(out, "host")
	}
	return out
}

// detective: m guessed their Santa, the owner of the card before theirs.
// Both must have revealed.
func (r *round) detective(m *member) bool {
	if m.Card < 0 || m.Guess == "" {
		return false
	}
	n, _ := bhcrypto.HatSize(r.hat)
	santa := r.cardOwner((m.Card - 1 + n) % n)
	return santa != nil && santa.Addr == m.Guess
}

// ghost: m's recipient, the owner of the card after theirs, guessed someone
// else. Both must have revealed.
func (r *round) ghost(m *member) bool {
	if m.Card < 0 {
		return false
	}
	n, _ := bhcrypto.HatSize(r.hat)
	to := r.cardOwner((m.Card + 1) % n)
	return to != nil && to.Guess != "" && to.Guess != m.Addr
}

func (r *round) cardOwner(k int) *member {
	for _, m := range r.all() {
		if m.Out == "" && m.Card == k {
			return m
		}
	}
	return nil
}

// editionYear is the latest edition not after exchange day's year.
func editionYear(exchangeAt int64) int {
	year := time.Unix(exchangeAt, 0).UTC().Year()
	for ; year > y2026.Year; year-- {
		if _, ok := editions[year]; ok {
			return year
		}
	}
	return y2026.Year
}

// renderPathOf is the realm that draws year's edition.
func renderPathOf(year int) string {
	if p := editions[year]; p != "" {
		return p
	}
	return self
}

// findKeepsake reads a token id, "<round>-<place>".
func findKeepsake(tid string) (*round, *member, bool) {
	i := strings.IndexByte(tid, '-')
	if i < 0 {
		return nil, nil, false
	}
	id, err := strconv.ParseUint(tid[:i], 10, 64)
	if err != nil {
		return nil, nil, false
	}
	pos, err := strconv.Atoi(tid[i+1:])
	v := rounds.Get(roundKey(id))
	if err != nil || v == nil {
		return nil, nil, false
	}
	r := wrap(v.(*state))
	if pos < 1 || pos > len(r.members) {
		return nil, nil, false
	}
	m := r.memberAt(pos - 1)
	if m.Keepsake != tid {
		return nil, nil, false
	}
	return r, m, true
}

func mustKeepsake(tid string) (*round, *member) {
	r, m, ok := findKeepsake(tid)
	if !ok {
		panic("No such keepsake.")
	}
	return r, m
}
