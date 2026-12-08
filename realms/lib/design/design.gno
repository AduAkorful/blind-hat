package design

import (
	"crypto/sha256"
	"strconv"
	"strings"

	"gno.land/p/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/blindhat/ornament/v1"
)

// Art is one design: its id, the occasion its previews show, its themes, and
// how it draws. Build it in a function, not a package variable, so a realm
// never stores the function values.
type Art struct {
	ID       string
	Occasion string // shown in previews; empty for award designs
	Themes   []ornament.Theme
	Render   func(in ornament.Input) string
	Traits   func(in ornament.Input) []ornament.Attribute
}

// InputFunc reads the input a token is drawn from, by token id. It panics
// for a token that does not exist.
type InputFunc func(tid string) ornament.Input

// Serve answers a design realm's paths:
//
//	""                    the design and its themes
//	keepsake/<tid>.svg    a keepsake's picture
//	keepsake/<tid>.json   its metadata, where blindhat's TokenURI points
//	award/<tid>.svg       an award's picture
//	award/<tid>.json      its metadata, where blindhat's AwardURI points
//	themes.json           the themes a host can pick
//	preview/<theme>.svg   a sample, for the app's picker
//
// self is the realm's own path. keepsake or award may be nil when the design
// draws only one kind.
func Serve(path, self string, art Art, keepsake, award InputFunc) string {
	switch {
	case path == "":
		return Home(art)
	case path == "themes.json":
		return ThemesJSON(art)
	case strings.HasPrefix(path, "preview/") && strings.HasSuffix(path, ".svg"):
		return art.Render(PreviewInput(art, strings.TrimSuffix(strings.TrimPrefix(path, "preview/"), ".svg")))
	}
	kind, tid, ext, ok := TokenPath(path)
	if !ok {
		return "# Not found\n"
	}
	read := keepsake
	if kind == "award" {
		read = award
	}
	if read == nil {
		return "# Not found\n"
	}
	in := read(tid)
	if ext == ".svg" {
		return art.Render(in)
	}
	return Metadata(kind, tid, self, art, in)
}

// TokenPath splits "keepsake/<tid>.svg" or "award/<tid>.json".
func TokenPath(path string) (kind, tid, ext string, ok bool) {
	i := strings.IndexByte(path, '/')
	if i < 0 {
		return "", "", "", false
	}
	kind = path[:i]
	if kind != "keepsake" && kind != "award" {
		return "", "", "", false
	}
	rest := path[i+1:]
	for _, e := range []string{".svg", ".json"} {
		if strings.HasSuffix(rest, e) && len(rest) > len(e) && !strings.Contains(rest, "/") {
			return kind, strings.TrimSuffix(rest, e), e, true
		}
	}
	return "", "", "", false
}

// Home is a short page about the design.
func Home(art Art) string {
	var b strings.Builder
	b.WriteString("# " + art.ID + "\n\nA Blind Hat design.")
	if len(art.Themes) > 0 {
		b.WriteString(" Hosts can pick a theme:\n\n")
		for _, t := range art.Themes {
			b.WriteString("- " + t.Name + " (`" + t.Key + "`)\n")
		}
	} else {
		b.WriteString("\n")
	}
	return b.String()
}

// PreviewInput is the sample a theme's preview is drawn from.
func PreviewInput(art Art, theme string) ornament.Input {
	h := sha256.Sum256([]byte("preview/" + theme))
	return ornament.Input{
		Seed:      h[:],
		RoundSeed: h[:],
		Occasion:  art.Occasion,
		Design:    art.ID,
		Theme:     theme,
	}
}

// ThemesJSON lists the themes, in order: [{"key":…,"name":…},…].
func ThemesJSON(art Art) string {
	j := NewJSON()
	j.Open('[')
	for _, t := range art.Themes {
		j.Open('{')
		j.S("key", t.Key)
		j.S("name", t.Name)
		j.Close('}')
	}
	j.Close(']')
	return j.String()
}

// Metadata is a token's metadata in the usual NFT shape. Its picture is drawn
// by self, with the owner's live charms and facts.
func Metadata(kind, tid, self string, art Art, in ornament.Input) string {
	name := in.Title
	if in.Name != "" {
		name += " · " + in.Name
	}
	desc := "A Blind Hat keepsake for finishing a round. It cannot be traded."
	if kind == "award" {
		desc = "A Blind Hat award. It cannot be traded."
	}
	j := NewJSON()
	j.Open('{')
	j.S("name", name)
	j.S("description", desc)
	j.S("image", self+":"+kind+"/"+tid+".svg")
	j.Key("attributes")
	j.Open('[')
	for _, a := range art.Traits(in) {
		j.Open('{')
		j.S("trait_type", a.Key)
		j.S("value", a.Value)
		j.Close('}')
	}
	for _, c := range ornament.CharmsInOrder(in.Charms) {
		j.Open('{')
		j.S("trait_type", "Charm")
		j.S("value", c)
		j.Close('}')
	}
	j.Close(']')
	j.Close('}')
	return j.String()
}

// JSON writes JSON by hand; first tracks whether a comma is due.
type JSON struct {
	buf   strings.Builder
	first bool
}

// NewJSON starts an empty document.
func NewJSON() *JSON { return &JSON{first: true} }

func (j *JSON) item() {
	if !j.first {
		j.buf.WriteByte(',')
	}
	j.first = false
}

// Open starts an object or array.
func (j *JSON) Open(c byte) {
	j.item()
	j.buf.WriteByte(c)
	j.first = true
}

// Close ends an object or array.
func (j *JSON) Close(c byte) {
	j.buf.WriteByte(c)
	j.first = false
}

// Key writes an object key; the value follows.
func (j *JSON) Key(k string) {
	j.item()
	j.Str(k)
	j.buf.WriteByte(':')
	j.first = true
}

// S writes a string field.
func (j *JSON) S(k, v string) { j.Key(k); j.item(); j.Str(v) }

// I writes a number field.
func (j *JSON) I(k string, v int64) {
	j.Key(k)
	j.item()
	j.buf.WriteString(strconv.FormatInt(v, 10))
}

// B writes a true or false field.
func (j *JSON) B(k string, v bool) {
	j.Key(k)
	j.item()
	j.buf.WriteString(strconv.FormatBool(v))
}

// Item writes a string in an array.
func (j *JSON) Item(s string) { j.item(); j.Str(s) }

// Str writes a JSON string. Only quotes, backslashes and control characters
// need escaping in valid UTF-8.
func (j *JSON) Str(s string) {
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

// String is the document so far.
func (j *JSON) String() string { return j.buf.String() }
