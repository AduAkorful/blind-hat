package y2026

import (
	"crypto/sha256"
	"strings"

	"gno.land/p/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/blindhat/ornament/v1"
)

// Year is the edition's year.
const Year = 2026

type palette struct {
	base, band, accent, light string
}

type family struct {
	name, bg, snow string
	palettes       []palette
}

// Curated palettes in families. A round keeps one family, so its wreath matches.
var families = []family{
	{"Classic", "#13231c", "#e9f1ea", []palette{{"#b3261e", "#f3e7d3", "#1e6b4e", "#e8c468"}, {"#1e6b4e", "#f3e7d3", "#b3261e", "#e8c468"}, {"#f3e7d3", "#b3261e", "#1e6b4e", "#e8c468"}, {"#7a1712", "#e8c468", "#f3e7d3", "#1e6b4e"}}},
	{"Nordic", "#0d1a2b", "#dfe9f3", []palette{{"#1f3a5f", "#e8eef4", "#c8553d", "#9cc3e4"}, {"#e8eef4", "#1f3a5f", "#c8553d", "#9cc3e4"}, {"#9cc3e4", "#ffffff", "#1f3a5f", "#f5d6ba"}, {"#c8553d", "#e8eef4", "#1f3a5f", "#f5d6ba"}}},
	{"Candy", "#24132b", "#ffe3ef", []palette{{"#e85d9b", "#fff1f6", "#2f9e90", "#ffd166"}, {"#2f9e90", "#fff1f6", "#e85d9b", "#ffd166"}, {"#ffd166", "#e85d9b", "#2f9e90", "#fff1f6"}, {"#fff1f6", "#2f9e90", "#e85d9b", "#ffd166"}}},
	{"Midnight", "#0b0a22", "#d9d2ff", []palette{{"#2b2d6e", "#c9b6ff", "#f2c14e", "#f7f3e3"}, {"#5b2a86", "#f7f3e3", "#f2c14e", "#c9b6ff"}, {"#0f4c5c", "#f7f3e3", "#fb8b24", "#f2c14e"}, {"#f7f3e3", "#2b2d6e", "#fb8b24", "#c9b6ff"}}},
	{"Forest", "#141d0e", "#eef0e0", []palette{{"#2d5016", "#f0ead2", "#a3333d", "#dda15e"}, {"#6b4226", "#f0ead2", "#2d5016", "#dda15e"}, {"#a3333d", "#dda15e", "#f0ead2", "#2d5016"}, {"#f0ead2", "#2d5016", "#a3333d", "#dda15e"}}},
}

var gold = palette{"#b8860b", "#f6e3a1", "#7a5200", "#fff4cc"}

// Bauble bodies, drawn in a 200 x 260 box, centre (100, 150), top near y 82.
var shapeNames = []string{"round", "onion", "teardrop", "finial", "disc"}

var shapes = map[string]string{
	"round":    `<circle cx="100" cy="154" r="72"/>`,
	"onion":    `<path d="M100 78C116 98 172 110 172 158C172 204 136 228 100 228C64 228 28 204 28 158C28 110 84 98 100 78Z"/>`,
	"teardrop": `<path d="M100 82C144 82 170 114 170 150C170 190 130 214 100 244C70 214 30 190 30 150C30 114 56 82 100 82Z"/>`,
	"finial":   `<path d="M100 82C134 82 154 108 152 140C150 176 124 196 114 220L100 252L86 220C76 196 50 176 48 140C46 108 66 82 100 82Z"/>`,
	"disc":     `<ellipse cx="100" cy="152" rx="76" ry="60"/>`,
}

// Where bands may sit on each shape: top and bottom y of the body.
var spans = map[string][2]int{"round": {86, 222}, "onion": {100, 224}, "teardrop": {86, 236}, "finial": {86, 230}, "disc": {96, 208}}

var (
	grounds   = []string{"plain", "meridians", "diagonal", "dots", "checks"}
	bandKinds = []string{"star", "snow", "heart", "diamond", "tree", "candy", "dot", "zigzag", "scallop"}
	caps      = []string{"ridged", "crown", "dome", "bow"}
	occasions = map[string]string{"secret-santa": "SECRET SANTA"}
)

// About 1 in 500 glass and 1 in 50 gold, out of 65,536.
const (
	glassBelow = 131
	goldBelow  = 131 + 1311
)

type band struct {
	kind   string
	edging bool
	h      int
}

type traits struct {
	family    family
	palette   int
	p         palette
	finish    string
	shape     string
	ground    string
	bands     []band
	medallion bool
	monogram  string
	cap       string
	id        string
}

var itoa = ornament.Itoa

func div(a, b int) int { return a / b }

func pick(in ornament.Input) traits {
	fam := families[ornament.NewRand("family", in.RoundSeed).Int(len(families))]
	r := ornament.NewRand("ornament", in.Seed)
	roll := r.U16()
	finish := "matte"
	if roll < glassBelow {
		finish = "glass"
	} else if roll < goldBelow {
		finish = "gold"
	}
	t := traits{family: fam, finish: finish}
	t.shape = shapeNames[r.Int(len(shapeNames))]
	t.palette = r.Int(len(fam.palettes))
	t.ground = grounds[r.Int(len(grounds))]
	count := 1 + r.Int(3)
	for i := 0; i < count; i++ {
		kind := bandKinds[r.Int(len(bandKinds))]
		edging := r.Int(2) == 1
		t.bands = append(t.bands, band{kind: kind, edging: edging, h: 20 + 4*r.Int(4)})
	}
	// The outer bands mirror each other.
	if count == 3 {
		t.bands[2].kind = t.bands[0].kind
	}
	t.monogram = ornament.Initials(in.Name)
	t.medallion = r.Int(3) != 0 || t.monogram != ""
	t.cap = caps[r.Int(len(caps))]
	if finish == "gold" {
		t.p = gold
	} else {
		t.p = fam.palettes[t.palette]
	}
	h := sha256.Sum256(in.Seed)
	t.id = "o" + ornament.HexPrefix(h[:], 4)
	return t
}

func motif(kind string, x, y, s int, fill, stroke string) string {
	switch kind {
	case "dot":
		return `<circle cx="` + itoa(x) + `" cy="` + itoa(y) + `" r="` + itoa(div(s, 3)) + `" fill="` + fill + `"/>`
	case "star":
		d := ""
		for k := 0; k < 10; k++ {
			r := s
			if k%2 != 0 {
				r = div(s*42, 100)
			}
			j := k * 2
			if k == 0 {
				d += "M"
			} else {
				d += "L"
			}
			d += itoa(x+div(ornament.C20[j]*r, 1000)) + " " + itoa(y+div(ornament.S20[j]*r, 1000))
		}
		return `<path d="` + d + `Z" fill="` + fill + `"/>`
	case "snow":
		d := ""
		for k := 0; k < 12; k += 2 {
			ex := x + div(ornament.C12[k]*s, 1000)
			ey := y + div(ornament.S12[k]*s, 1000)
			mx := x + div(ornament.C12[k]*s*6, 10000)
			my := y + div(ornament.S12[k]*s*6, 10000)
			a := (k + 1) % 12
			b := (k + 11) % 12
			t := div(s, 3)
			d += "M" + itoa(x) + " " + itoa(y) + "L" + itoa(ex) + " " + itoa(ey) +
				"M" + itoa(mx) + " " + itoa(my) + "L" + itoa(mx+div(ornament.C12[a]*t, 1000)) + " " + itoa(my+div(ornament.S12[a]*t, 1000)) +
				"M" + itoa(mx) + " " + itoa(my) + "L" + itoa(mx+div(ornament.C12[b]*t, 1000)) + " " + itoa(my+div(ornament.S12[b]*t, 1000))
		}
		return `<path d="` + d + `" stroke="` + stroke + `" stroke-width="2" stroke-linecap="round" fill="none"/>`
	case "heart":
		h := div(s, 2)
		return `<path d="M` + itoa(x) + " " + itoa(y+s) + "C" + itoa(x-s-h) + " " + itoa(y) + " " + itoa(x-h) + " " + itoa(y-s) + " " + itoa(x) + " " + itoa(y-h) +
			"C" + itoa(x+h) + " " + itoa(y-s) + " " + itoa(x+s+h) + " " + itoa(y) + " " + itoa(x) + " " + itoa(y+s) + `Z" fill="` + fill + `"/>`
	case "diamond":
		return `<path d="M` + itoa(x) + " " + itoa(y-s) + "L" + itoa(x+div(s*7, 10)) + " " + itoa(y) + "L" + itoa(x) + " " + itoa(y+s) + "L" + itoa(x-div(s*7, 10)) + " " + itoa(y) + `Z" fill="` + fill + `"/>`
	case "tree":
		return `<path d="M` + itoa(x) + " " + itoa(y-s) + "L" + itoa(x+div(s*8, 10)) + " " + itoa(y+div(s*7, 10)) + "L" + itoa(x-div(s*8, 10)) + " " + itoa(y+div(s*7, 10)) + `Z" fill="` + fill + `"/>` +
			`<rect x="` + itoa(x-2) + `" y="` + itoa(y+div(s*7, 10)) + `" width="4" height="` + itoa(div(s, 3)) + `" fill="` + stroke + `"/>`
	case "candy":
		return `<path d="M` + itoa(x-3) + " " + itoa(y+s) + "L" + itoa(x-3) + " " + itoa(y-div(s, 3)) + "C" + itoa(x-3) + " " + itoa(y-s-4) + " " + itoa(x+s) + " " + itoa(y-s-4) + " " + itoa(x+s) + " " + itoa(y-div(s, 3)) +
			`" stroke="` + fill + `" stroke-width="5" stroke-linecap="round" fill="none"/>`
	}
	return ""
}

// drawBand draws a band across the body: a strip, optional edging, then a row of motifs, a zigzag or scallops.
func drawBand(r *ornament.Rand, y, h int, p palette, kind string, edging bool) string {
	o := `<rect x="0" y="` + itoa(y) + `" width="200" height="` + itoa(h) + `" fill="` + p.band + `"/>`
	if edging {
		o += `<rect x="0" y="` + itoa(y+2) + `" width="200" height="2" fill="` + p.accent + `"/><rect x="0" y="` + itoa(y+h-4) + `" width="200" height="2" fill="` + p.accent + `"/>`
	}
	mid := y + div(h, 2)
	if kind == "zigzag" {
		d := ""
		step := 10 + 2*r.Int(4)
		amp := div(h, 2) - 5
		for x, k := 0, 0; x <= 200; x, k = x+step, k+1 {
			if k == 0 {
				d += "M"
			} else {
				d += "L"
			}
			yy := mid + amp
			if k%2 == 0 {
				yy = mid - amp
			}
			d += itoa(x) + " " + itoa(yy)
		}
		return o + `<path d="` + d + `" stroke="` + p.accent + `" stroke-width="3" fill="none" stroke-linejoin="round"/>`
	}
	if kind == "scallop" {
		d := ""
		w := 12 + 2*r.Int(3)
		for x := 0; x < 200; x += w {
			d += "M" + itoa(x) + " " + itoa(y+4) + "A" + itoa(div(w, 2)) + " " + itoa(div(w, 2)) + " 0 0 0 " + itoa(x+w) + " " + itoa(y+4)
		}
		return o + `<path d="` + d + `" stroke="` + p.accent + `" stroke-width="2.5" fill="none"/>`
	}
	gap := 22 + 4*r.Int(4)
	size := div(h*36, 100)
	count := div(200, gap) + 1
	start := 100 - div(gap*(count-1), 2)
	for i := 0; i < count; i++ {
		o += motif(kind, start+i*gap, mid, size, p.accent, p.accent)
	}
	return o
}

// drawGround draws the whole-body background under the bands.
func drawGround(w *strings.Builder, kind string, p palette) {
	switch kind {
	case "meridians":
		for x := 10; x < 200; x += 18 {
			w.WriteString(`<rect x="` + itoa(x) + `" y="0" width="5" height="260" fill="` + p.light + `" opacity=".35"/>`)
		}
	case "diagonal":
		for x := -260; x < 200; x += 22 {
			w.WriteString(`<path d="M` + itoa(x) + ` 260L` + itoa(x+260) + ` 0" stroke="` + p.light + `" stroke-width="7" opacity=".3"/>`)
		}
	case "dots":
		for y, row := 70, 0; y < 260; y, row = y+16, row+1 {
			x := 14
			if row%2 == 0 {
				x = 6
			}
			for ; x < 200; x += 16 {
				w.WriteString(`<circle cx="` + itoa(x) + `" cy="` + itoa(y) + `" r="2.5" fill="` + p.light + `" opacity=".45"/>`)
			}
		}
	case "checks":
		for y, row := 70, 0; y < 260; y, row = y+20, row+1 {
			x := 20
			if row%2 == 0 {
				x = 0
			}
			for ; x < 200; x += 40 {
				w.WriteString(`<rect x="` + itoa(x) + `" y="` + itoa(y) + `" width="20" height="20" fill="` + p.light + `" opacity=".22"/>`)
			}
		}
	}
}

func drawCap(kind, id, metal string) string {
	grad := "url(#" + id + "m)"
	o := `<line x1="100" y1="0" x2="100" y2="48" stroke="#d8d2c4" stroke-width="1.5"/>`
	o += `<circle cx="100" cy="56" r="8" fill="none" stroke="` + metal + `" stroke-width="3"/>`
	switch kind {
	case "ridged":
		o += `<rect x="84" y="62" width="32" height="20" rx="3" fill="` + grad + `"/>`
		for x := 88; x < 116; x += 5 {
			o += `<rect x="` + itoa(x) + `" y="64" width="2" height="16" fill="#000" opacity=".18"/>`
		}
	case "crown":
		o += `<path d="M82 84L82 68L89 74L95 63L100 72L105 63L111 74L118 68L118 84Z" fill="` + grad + `"/>`
	case "dome":
		o += `<path d="M84 84C84 66 116 66 116 84Z" fill="` + grad + `"/><rect x="82" y="80" width="36" height="5" rx="2" fill="` + grad + `"/>`
	case "bow":
		o += `<rect x="86" y="68" width="28" height="16" rx="3" fill="` + grad + `"/><path d="M100 70C84 54 72 66 82 74C88 78 96 74 100 70C104 74 112 78 118 74C128 66 116 54 100 70Z" fill="#c62f3b"/><circle cx="100" cy="70" r="4" fill="#9e1f2a"/>`
	}
	return o
}

func drawCharm(kind string, x, y int) string {
	hang := `<line x1="` + itoa(x) + `" y1="` + itoa(y-16) + `" x2="` + itoa(x) + `" y2="` + itoa(y-8) + `" stroke="#d8d2c4" stroke-width="1"/>`
	switch kind {
	case "detective":
		return hang + `<circle cx="` + itoa(x) + `" cy="` + itoa(y) + `" r="7" fill="#cfe8ff" fill-opacity=".5" stroke="#e8c468" stroke-width="2.5"/><path d="M` + itoa(x+5) + " " + itoa(y+5) + "L" + itoa(x+11) + " " + itoa(y+11) + `" stroke="#e8c468" stroke-width="3.5" stroke-linecap="round"/>`
	case "ghost":
		return hang + `<path d="M` + itoa(x-7) + " " + itoa(y+9) + "L" + itoa(x-7) + " " + itoa(y) + "C" + itoa(x-7) + " " + itoa(y-10) + " " + itoa(x+7) + " " + itoa(y-10) + " " + itoa(x+7) + " " + itoa(y) +
			"L" + itoa(x+7) + " " + itoa(y+9) + "L" + itoa(x+4) + " " + itoa(y+6) + "L" + itoa(x) + " " + itoa(y+9) + "L" + itoa(x-4) + " " + itoa(y+6) + `Z" fill="#f4f1ff"/>` +
			`<circle cx="` + itoa(x-3) + `" cy="` + itoa(y-1) + `" r="1.3" fill="#333"/><circle cx="` + itoa(x+3) + `" cy="` + itoa(y-1) + `" r="1.3" fill="#333"/>`
	case "host":
		return hang + motif("star", x, y, 9, "#f2c14e", "#f2c14e")
	}
	return ""
}

func sparkle(x, y, s int) string {
	q := div(s, 4)
	return `<path d="M` + itoa(x) + " " + itoa(y-s) + "L" + itoa(x+q) + " " + itoa(y-q) + "L" + itoa(x+s) + " " + itoa(y) + "L" + itoa(x+q) + " " + itoa(y+q) +
		"L" + itoa(x) + " " + itoa(y+s) + "L" + itoa(x-q) + " " + itoa(y+q) + "L" + itoa(x-s) + " " + itoa(y) + "L" + itoa(x-q) + " " + itoa(y-q) + `Z" fill="#fff8dc"/>`
}

var sparkles = [][3]int{{48, 100, 7}, {160, 128, 5}, {150, 210, 6}, {36, 190, 4}}

func occasionLabel(occasion string) string {
	if label, ok := occasions[occasion]; ok {
		return label
	}
	return "BLIND HAT"
}

// Render draws the ornament as one SVG string.
func Render(in ornament.Input) string {
	t := pick(in)
	p := t.p
	id := t.id
	glass := t.finish == "glass"
	isGold := t.finish == "gold"
	metal, metalEdge := "#d9d4c7", "#8d8778"
	if isGold {
		metal, metalEdge = "#f6e3a1", "#8a6412"
	}
	var w strings.Builder
	w.WriteString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 300" width="240" height="300">`)
	w.WriteString(`<defs><clipPath id="` + id + `c">` + shapes[t.shape] + `</clipPath>`)
	hi, lo := ".45", ".38"
	if glass {
		hi, lo = ".75", ".15"
	}
	w.WriteString(`<radialGradient id="` + id + `h" cx="35%" cy="32%" r="70%"><stop offset="0" stop-color="#fff" stop-opacity="` + hi + `"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset=".8" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="` + lo + `"/></radialGradient>`)
	w.WriteString(`<linearGradient id="` + id + `m" x1="0" x2="1"><stop offset="0" stop-color="` + metalEdge + `"/><stop offset=".5" stop-color="` + metal + `"/><stop offset="1" stop-color="` + metalEdge + `"/></linearGradient>`)
	if isGold {
		w.WriteString(`<linearGradient id="` + id + `g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7a5200"/><stop offset=".45" stop-color="#e9c46a"/><stop offset=".6" stop-color="#fff4cc"/><stop offset="1" stop-color="#8a6412"/></linearGradient>`)
	}
	w.WriteString(`</defs>`)
	// The card: night sky and a little snow.
	if !in.Bare {
		w.WriteString(`<rect width="240" height="300" rx="18" fill="` + t.family.bg + `"/>`)
		sr := ornament.NewRand("snow", in.Seed)
		for i := 0; i < 26; i++ {
			cx := sr.Int(240)
			cy := sr.Int(300)
			rr := 1 + sr.Int(2)
			op := 3 + sr.Int(5)
			w.WriteString(`<circle cx="` + itoa(cx) + `" cy="` + itoa(cy) + `" r="` + itoa(rr) + `" fill="` + t.family.snow + `" opacity=".` + itoa(op) + `"/>`)
		}
	}
	w.WriteString(`<g transform="translate(10 -4) scale(1.1)">`)
	w.WriteString(drawCap(t.cap, id, metal))
	w.WriteString(`<g clip-path="url(#` + id + `c)">`)
	if glass {
		// A snow globe: clear glass, a sky tinted by the palette, a snowy hill with trees.
		w.WriteString(`<rect x="0" y="60" width="200" height="200" fill="` + p.base + `" fill-opacity=".22"/><rect x="0" y="60" width="200" height="200" fill="#dff1ff" fill-opacity=".14"/>`)
		gr := ornament.NewRand("glass", in.Seed)
		for i := 0; i < 34; i++ {
			cx := 20 + gr.Int(160)
			cy := 90 + gr.Int(110)
			rr := 1 + gr.Int(2)
			w.WriteString(`<circle cx="` + itoa(cx) + `" cy="` + itoa(cy) + `" r="` + itoa(rr) + `" fill="#fff" opacity=".9"/>`)
		}
		trees := 1 + gr.Int(3)
		for i := 0; i < trees; i++ {
			x := 70 + i*30 + gr.Int(12)
			h := 26 + gr.Int(16)
			w.WriteString(`<path d="M` + itoa(x) + " " + itoa(196-h) + "L" + itoa(x+div(h, 2)) + " 198L" + itoa(x-div(h, 2)) + ` 198Z" fill="` + p.accent + `"/>` +
				`<path d="M` + itoa(x) + " " + itoa(196-h) + "L" + itoa(x+div(h, 3)) + " " + itoa(186-div(h, 2)) + "L" + itoa(x-div(h, 3)) + " " + itoa(186-div(h, 2)) + `Z" fill="#fff" opacity=".85"/>`)
		}
		w.WriteString(`<path d="M20 206C60 186 140 186 180 206L180 260L20 260Z" fill="#fff"/><path d="M20 206C60 186 140 186 180 206" stroke="#cfe3f5" stroke-width="3" fill="none"/>`)
	} else {
		fill := p.base
		if isGold {
			fill = "url(#" + id + "g)"
		}
		w.WriteString(`<rect x="0" y="60" width="200" height="200" fill="` + fill + `"/>`)
		drawGround(&w, t.ground, p)
		span := spans[t.shape]
		total := 0
		for _, b := range t.bands {
			total += b.h
		}
		gap := div(span[1]-span[0]-total, len(t.bands)+1)
		y := span[0] + gap
		br := ornament.NewRand("bands", in.Seed)
		for _, b := range t.bands {
			w.WriteString(drawBand(br, y, b.h, p, b.kind, b.edging))
			y += b.h + gap
		}
	}
	if t.medallion && !glass {
		cy := 154
		if t.shape == "disc" {
			cy = 152
		}
		w.WriteString(`<circle cx="100" cy="` + itoa(cy) + `" r="25" fill="` + p.light + `" stroke="` + p.accent + `" stroke-width="3"/><circle cx="100" cy="` + itoa(cy) + `" r="20" fill="none" stroke="` + p.accent + `" stroke-width="1" stroke-dasharray="2 3"/>`)
		if t.monogram != "" {
			ink := p.accent
			if p.accent == p.light {
				ink = p.base
			}
			w.WriteString(`<text x="100" y="` + itoa(cy+9) + `" text-anchor="middle" font-family="Georgia,serif" font-size="26" font-weight="700" fill="` + ink + `">` + ornament.EscapeXML(t.monogram) + `</text>`)
		} else {
			w.WriteString(motif("star", 100, cy, 12, p.accent, p.accent))
		}
	}
	w.WriteString(`<rect x="0" y="60" width="200" height="200" fill="url(#` + id + `h)"/>`)
	if glass {
		w.WriteString(`<path d="M58 112C66 96 82 88 96 86" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none" opacity=".85"/>`)
	}
	w.WriteString(`</g>`)
	if glass {
		w.WriteString(`<g fill="none" stroke="#e8f4ff" stroke-width="2.5" opacity=".7">` + shapes[t.shape] + `</g>`)
	}
	if isGold {
		for _, s := range sparkles {
			w.WriteString(sparkle(s[0], s[1], s[2]))
		}
	}
	for i, c := range ornament.CharmsInOrder(in.Charms) {
		x := 168 - i*26
		y := 236
		w.WriteString(`<g transform="translate(` + itoa(x) + " " + itoa(y) + ") scale(1.5) translate(" + itoa(-x) + " " + itoa(-y) + `)">` + drawCharm(c, x, y) + `</g>`)
	}
	w.WriteString(`</g>`)
	if !in.Bare {
		w.WriteString(`<text x="120" y="287" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="9" letter-spacing="2.5" fill="` + t.family.snow + `" opacity=".75">` + occasionLabel(in.Occasion) + ` · ` + itoa(Year) + `</text>`)
		if isGold || glass {
			color, label := "#cfe8ff", "GLASS"
			if isGold {
				color, label = "#e9c46a", "GOLD"
			}
			w.WriteString(`<text x="222" y="24" text-anchor="end" font-family="Helvetica,Arial,sans-serif" font-size="8" letter-spacing="1.5" fill="` + color + `">` + label + `</text>`)
		}
	}
	w.WriteString(`</svg>`)
	return w.String()
}

// Traits lists the ornament's metadata attributes.
func Traits(in ornament.Input) []ornament.Attribute {
	t := pick(in)
	return []ornament.Attribute{
		{Key: "Edition", Value: itoa(Year)},
		{Key: "Occasion", Value: occasionLabel(in.Occasion)},
		{Key: "Finish", Value: t.finish},
		{Key: "Shape", Value: t.shape},
		{Key: "Family", Value: t.family.name},
		{Key: "Palette", Value: itoa(t.palette + 1)},
		{Key: "Ground", Value: t.ground},
		{Key: "Bands", Value: itoa(len(t.bands))},
		{Key: "Cap", Value: t.cap},
	}
}
