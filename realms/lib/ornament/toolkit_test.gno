package ornament

import (
	"encoding/hex"
	"testing"
)

func TestRandStreams(t *testing.T) {
	for _, v := range vecStreams {
		seed, _ := hex.DecodeString(v.seed)
		r := NewRand(v.label, seed)
		got := make([]byte, 80)
		for i := range got {
			got[i] = byte(r.Byte())
		}
		if hex.EncodeToString(got) != v.first80 {
			t.Errorf("Rand(%q, %s) = %x, want %s", v.label, v.seed, got, v.first80)
		}
	}
}

func TestInitials(t *testing.T) {
	for _, v := range vecInitials {
		if got := Initials(v.name); got != v.want {
			t.Errorf("Initials(%q) = %q, want %q", v.name, got, v.want)
		}
	}
}

func TestEscapeXML(t *testing.T) {
	for _, v := range vecEscapes {
		if got := EscapeXML(v.in); got != v.want {
			t.Errorf("EscapeXML(%q) = %q, want %q", v.in, got, v.want)
		}
	}
}

func TestRandInt(t *testing.T) {
	r := NewRand("range", []byte{1})
	for i := 0; i < 500; i++ {
		if v := r.Int(7); v < 0 || v >= 7 {
			t.Fatalf("Int(7) = %d", v)
		}
	}
}

func TestCharmsInOrder(t *testing.T) {
	got := CharmsInOrder([]string{"host", "unknown", "detective", "host"})
	if len(got) != 2 || got[0] != "detective" || got[1] != "host" {
		t.Errorf("CharmsInOrder = %v", got)
	}
}

func TestHexPrefix(t *testing.T) {
	if got := HexPrefix([]byte{0x0a, 0xff, 0x10}, 2); got != "0aff" {
		t.Errorf("HexPrefix = %q", got)
	}
}

func TestTextPath(t *testing.T) {
	for _, v := range vecTexts {
		if got := TextPath(v.text, v.x, v.y, v.s); got != v.want {
			t.Errorf("TextPath(%q) = %q, want %q", v.text, got, v.want)
		}
	}
}

func TestFactOf(t *testing.T) {
	in := Input{Facts: []Fact{{"kept", 3}}}
	if in.FactOf("kept") != 3 || in.FactOf("hosted") != 0 {
		t.Errorf("FactOf = %d, %d", in.FactOf("kept"), in.FactOf("hosted"))
	}
}
