package design

import (
	"strings"
	"testing"

	"gno.land/p/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/blindhat/ornament/v1"
)

func testArt() Art {
	return Art{
		ID:       "test-art",
		Occasion: "secret-santa",
		Themes:   []ornament.Theme{{Key: "red", Name: "Red"}, {Key: "blue", Name: "Blue"}},
		Render: func(in ornament.Input) string {
			return "<svg>" + in.Theme + "|" + in.Title + "|" + strings.Join(in.Charms, ",") + "</svg>"
		},
		Traits: func(in ornament.Input) []ornament.Attribute {
			return []ornament.Attribute{{Key: "Design", Value: "test-art"}, {Key: "Theme", Value: in.Theme}}
		},
	}
}

func TestTokenPath(t *testing.T) {
	cases := []struct {
		path, kind, tid, ext string
		ok                   bool
	}{
		{"keepsake/1-2.svg", "keepsake", "1-2", ".svg", true},
		{"award/g1abc-first-round.json", "award", "g1abc-first-round", ".json", true},
		{"keepsake/.svg", "", "", "", false},
		{"keepsake/1-2", "", "", "", false},
		{"other/1-2.svg", "", "", "", false},
		{"keepsake/a/b.svg", "", "", "", false},
	}
	for _, c := range cases {
		kind, tid, ext, ok := TokenPath(c.path)
		if kind != c.kind || tid != c.tid || ext != c.ext || ok != c.ok {
			t.Errorf("TokenPath(%q) = %q %q %q %v", c.path, kind, tid, ext, ok)
		}
	}
}

func TestServe(t *testing.T) {
	keepsake := func(tid string) ornament.Input {
		if tid != "1-2" {
			panic("No such keepsake.")
		}
		return ornament.Input{Title: "Office \"party\"", Name: "Ada", Theme: "red", Charms: []string{"host", "detective"}}
	}
	art := testArt()
	if got := Serve("themes.json", "gno.land/r/x", art, keepsake, nil); got != `[{"key":"red","name":"Red"},{"key":"blue","name":"Blue"}]` {
		t.Errorf("themes.json = %s", got)
	}
	if got := Serve("keepsake/1-2.svg", "gno.land/r/x", art, keepsake, nil); got != "<svg>red|Office \"party\"|host,detective</svg>" {
		t.Errorf("svg = %s", got)
	}
	want := `{"name":"Office \"party\" · Ada","description":"A Blind Hat keepsake for finishing a round. It cannot be traded.","image":"gno.land/r/x:keepsake/1-2.svg","attributes":[{"trait_type":"Design","value":"test-art"},{"trait_type":"Theme","value":"red"},{"trait_type":"Charm","value":"detective"},{"trait_type":"Charm","value":"host"}]}`
	if got := Serve("keepsake/1-2.json", "gno.land/r/x", art, keepsake, nil); got != want {
		t.Errorf("json = %s", got)
	}
	if got := Serve("award/g1x-host.svg", "gno.land/r/x", art, keepsake, nil); got != "# Not found\n" {
		t.Errorf("award with no reader = %q", got)
	}
	if got := Serve("preview/blue.svg", "gno.land/r/x", art, nil, nil); got != "<svg>blue||</svg>" {
		t.Errorf("preview = %s", got)
	}
	if got := Serve("", "gno.land/r/x", art, nil, nil); !strings.Contains(got, "- Blue (`blue`)") {
		t.Errorf("home = %s", got)
	}
}

func TestQuote(t *testing.T) {
	cases := []struct{ in, want string }{
		{"", `""`},
		{"plain ünï 🎁", `"plain ünï 🎁"`},
		{`say "hi" \ bye`, `"say \"hi\" \\ bye"`},
		{"a\nb\t\x01\x7f", `"a\u000ab\u0009\u0001` + "\x7f" + `"`},
		{"\"\"\"\"\"\"\"\"\"\"", `"\"\"\"\"\"\"\"\"\"\""`},
	}
	for _, c := range cases {
		if got := Quote(c.in); got != c.want {
			t.Errorf("Quote(%q) = %s, want %s", c.in, got, c.want)
		}
	}
}

func TestJSON(t *testing.T) {
	j := NewJSON()
	j.Open('{')
	j.S("name", `A "B"`)
	j.Plain("hex", "00ff")
	j.I("n", -3)
	j.U("u", 7)
	j.B("ok", true)
	j.Key("list")
	j.Open('[')
	j.Item("x")
	j.Open('{')
	j.Close('}')
	j.Close(']')
	j.Key("empty")
	j.Open('[')
	j.Close(']')
	j.Close('}')
	want := `{"name":"A \"B\"","hex":"00ff","n":-3,"u":7,"ok":true,"list":["x",{}],"empty":[]}`
	if got := j.String(); got != want {
		t.Errorf("got %s, want %s", got, want)
	}
	big := NewJSON()
	big.Open('[')
	for i := 0; i < 3000; i++ {
		big.Item("abcdefghij")
	}
	big.Close(']')
	if len(big.String()) != 2+3000*13-1 {
		t.Errorf("long document has %d bytes", len(big.String()))
	}
}
