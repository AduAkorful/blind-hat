package secretsanta2026

import (
	"crypto/sha256"
	"encoding/hex"
	"testing"

	"gno.land/p/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/blindhat/ornament/v1"
)

func vecInput(t *testing.T, i int) ornament.Input {
	v := vecCases[i]
	seed, err := hex.DecodeString(v.seed)
	if err != nil {
		t.Fatal(err)
	}
	round, err := hex.DecodeString(v.roundSeed)
	if err != nil {
		t.Fatal(err)
	}
	return ornament.Input{
		Seed:      seed,
		RoundSeed: round,
		Name:      v.name,
		Occasion:  v.occasion,
		Design:    ID,
		Theme:     v.theme,
		Award:     v.award,
		Title:     v.title,
		Charms:    v.charms,
		Facts:     v.facts,
		Bare:      v.bare,
	}
}

func TestRenderMatchesTypeScript(t *testing.T) {
	for i, v := range vecCases {
		svg := Render(vecInput(t, i))
		h := sha256.Sum256([]byte(svg))
		if hex.EncodeToString(h[:]) == v.svgHash && len(svg) == v.svgLen {
			continue
		}
		t.Errorf("case %d (%s): SVG differs: %d bytes, want %d", i, v.label, len(svg), v.svgLen)
		if want, ok := vecFull[i]; ok {
			for k := 0; k < len(svg) && k < len(want); k++ {
				if svg[k] != want[k] {
					lo := k - 60
					if lo < 0 {
						lo = 0
					}
					t.Errorf("first difference at byte %d:\n got  …%s\n want …%s", k, svg[lo:min(k+60, len(svg))], want[lo:min(k+60, len(want))])
					break
				}
			}
		} else {
			t.Logf("got: %s", svg)
		}
	}
}

func TestFullSVGs(t *testing.T) {
	for i, want := range vecFull {
		if got := Render(vecInput(t, i)); got != want {
			t.Errorf("case %d: SVG differs", i)
		}
	}
}

func TestTraitsMatchTypeScript(t *testing.T) {
	for i, v := range vecCases {
		got := Traits(vecInput(t, i))
		if len(got) != len(v.traits) {
			t.Fatalf("case %d: %d traits, want %d", i, len(got), len(v.traits))
		}
		for k, a := range got {
			if a.Key+"="+a.Value != v.traits[k] {
				t.Errorf("case %d: trait %q=%q, want %q", i, a.Key, a.Value, v.traits[k])
			}
		}
	}
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
