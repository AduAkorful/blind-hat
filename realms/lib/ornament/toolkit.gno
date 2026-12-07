package ornament

import (
	"crypto/sha256"
	"encoding/binary"
	"strconv"
)

// Charms are drawn in this order, whatever order the input lists them in.
var charmOrder = []string{"detective", "ghost", "host"}

// Input is everything an ornament is drawn from. The realm stores it at mint time.
type Input struct {
	Seed      []byte   // 32 bytes: the ornament's own seed
	RoundSeed []byte   // 32 bytes: picks the palette family the round shares
	Name      string   // the member's profile name when the keepsake was minted
	Occasion  string   // the occasion key, such as "secret-santa"
	Charms    []string // badge charms: "detective", "ghost", "host"
	Bare      bool     // leave out the card background
}

// Attribute is one metadata attribute, as GRC721 metadata lists them.
type Attribute struct {
	Key   string
	Value string
}

// Rand gives seeded bytes: block i is SHA-256(label ‖ 0x00 ‖ seed ‖ u32 i), read in order.
type Rand struct {
	prefix  []byte
	counter uint32
	buf     [32]byte
	i       int
}

// NewRand starts the byte stream for a label and seed.
func NewRand(label string, seed []byte) *Rand {
	prefix := make([]byte, 0, len(label)+1+len(seed))
	prefix = append(prefix, label...)
	prefix = append(prefix, 0)
	prefix = append(prefix, seed...)
	r := &Rand{prefix: prefix}
	r.refill()
	return r
}

func (r *Rand) refill() {
	m := make([]byte, len(r.prefix)+4)
	copy(m, r.prefix)
	binary.BigEndian.PutUint32(m[len(r.prefix):], r.counter)
	r.buf = sha256.Sum256(m)
	r.i = 0
}

// Byte returns the next byte.
func (r *Rand) Byte() int {
	if r.i == 32 {
		r.counter++
		r.refill()
	}
	b := r.buf[r.i]
	r.i++
	return int(b)
}

// U16 returns the next two bytes as a big-endian number.
func (r *Rand) U16() int {
	hi := r.Byte()
	return hi*256 + r.Byte()
}

// Int returns a number below n. The bias is under n/65536, fine for art.
func (r *Rand) Int(n int) int {
	return r.U16() % n
}

// Angles from the top, clockwise, times 1000: twenty steps of 18 degrees, twelve of 30.
var (
	C20 = []int{0, 309, 588, 809, 951, 1000, 951, 809, 588, 309, 0, -309, -588, -809, -951, -1000, -951, -809, -588, -309}
	S20 = []int{-1000, -951, -809, -588, -309, 0, 309, 588, 809, 951, 1000, 951, 809, 588, 309, 0, -309, -588, -809, -951}
	C12 = []int{0, 500, 866, 1000, 866, 500, 0, -500, -866, -1000, -866, -500}
	S12 = []int{-1000, -866, -500, 0, 500, 866, 1000, 866, 500, 0, -500, -866}
)

// Itoa prints an integer in base 10.
func Itoa(n int) string { return strconv.Itoa(n) }

// EscapeXML escapes text for SVG content and attribute values.
func EscapeXML(s string) string {
	out := make([]byte, 0, len(s))
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case '&':
			out = append(out, "&amp;"...)
		case '<':
			out = append(out, "&lt;"...)
		case '>':
			out = append(out, "&gt;"...)
		case '"':
			out = append(out, "&quot;"...)
		default:
			out = append(out, s[i])
		}
	}
	return string(out)
}

// Initials takes the first character of each of the first two words, split on
// spaces. Characters are Unicode code points; only a–z are uppercased.
func Initials(name string) string {
	out := ""
	words := 0
	start := -1
	for i := 0; i <= len(name); i++ {
		if i < len(name) && name[i] != ' ' {
			if start < 0 {
				start = i
			}
			continue
		}
		if start < 0 {
			continue
		}
		first := []rune(name[start:i])[0]
		if first >= 'a' && first <= 'z' {
			first -= 'a' - 'A'
		}
		out += string(first)
		start = -1
		words++
		if words == 2 {
			break
		}
	}
	return out
}

// HexPrefix is the hex of the first n bytes.
func HexPrefix(b []byte, n int) string {
	const digits = "0123456789abcdef"
	out := make([]byte, 2*n)
	for i := 0; i < n; i++ {
		out[2*i] = digits[b[i]>>4]
		out[2*i+1] = digits[b[i]&15]
	}
	return string(out)
}

// CharmsInOrder returns the known charms in the input, once each, in the fixed order.
func CharmsInOrder(charms []string) []string {
	var out []string
	for _, c := range charmOrder {
		for _, d := range charms {
			if c == d {
				out = append(out, c)
				break
			}
		}
	}
	return out
}
