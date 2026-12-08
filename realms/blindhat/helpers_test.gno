package blindhat

import (
	"chain"
	"chain/banker"
	"chain/runtime"
	"crypto/sha256"
	"strings"
	"testing"
	"time"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"

	"gno.land/p/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/blindhat/bhcrypto/v1"
)

const (
	t0  int64 = 1796083200 // 2026-12-01 00:00 UTC
	day int64 = 24 * 60 * 60
	hr  int64 = 60 * 60
)

const realmPath = "gno.land/r/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/blindhat/v1"

var realmAddr = chain.PackageAddress(realmPath)

func addr(name string) address { return testutils.TestAddress(name) }

// user is the named test wallet. testing.SetRealm binds the caller to the
// frame that calls it, so each test or helper calls it itself:
// testing.SetRealm(user("alice")).
func user(name string) runtime.Realm { return testing.NewUserRealm(addr(name)) }

func setTime(unix int64) {
	ctx := testing.GetContext()
	ctx.Time = time.Unix(unix, 0)
	testing.SetContext(ctx)
}

func balance(who address) int64 {
	return banker.NewReadonlyBanker().GetCoins(who).AmountOf(ugnot)
}

func saltHash(salt string) []byte {
	h := sha256.Sum256([]byte(salt))
	return h[:]
}

func wallets(names ...string) string {
	var lines []string
	for _, n := range names {
		lines = append(lines, addr(n).String())
	}
	return strings.Join(lines, "\n")
}

// fund makes the next call send ugnot, as a user's transaction would. A call
// that sends coins must be made straight from the test function, because the
// origin check counts call frames.
func fund(sent int64) {
	testing.IssueCoins(realmAddr, chain.Coins{{Denom: ugnot, Amount: sent}})
	testing.SetOriginSend(chain.Coins{{Denom: ugnot, Amount: sent}})
}

// create makes an unfunded round with id, hosted by host.
func create(cur realm, t *testing.T, id uint64, host string, registerBy, drawBy, exchangeAt, revealAt int64) *round {
	t.Helper()
	nextID = id - 1
	testing.SetRealm(user(host))
	got := Create(cross(cur), occasionSecretSanta, "", "", "Round "+idStr(id), "", registerBy, drawBy, exchangeAt, revealAt, 0, 0, "")
	uassert.Equal(t, id, got)
	return mustRound(id)
}

func joinFx(cur realm, id uint64, c fxChange) {
	testing.SetRealm(user(c.Who))
	Join(cross(cur), id, c.Who, "warm socks", saltHash(c.Salt), []byte(c.Hat), []byte(c.Proof))
}

func leaveFx(cur realm, id uint64, c fxChange) {
	testing.SetRealm(user(c.Who))
	Leave(cross(cur), id, []byte(c.Hat), []byte(c.Proof))
}

func mixFx(cur realm, id uint64, c fxChange) {
	testing.SetRealm(user(c.Who))
	Mix(cross(cur), id, saltHash(c.Salt), []byte(c.Hat), []byte(c.Proof))
}

func flagFx(cur realm, id uint64, part string, k int, before string, c fxChange) {
	testing.SetRealm(user("watch"))
	Flag(cross(cur), id, c.Step, part, k, []byte(before), []byte(c.Proof), []byte(c.Hat))
}

// hatHashOf is the hash the realm stores for a hat of round r.
func hatHashOf(r *round, hat string) string {
	ref := bhcrypto.RoundRef{ChainID: "dev", Realm: realmPath, Round: r.ID}
	return string(hashOf(ref, []byte(hat)))
}

// mem is a member as stored now. A round's members are unpacked once per
// call, so a test reads them afresh after each call.
func mem(r *round, name string) *member {
	return mustRound(r.ID).member(addr(name))
}
