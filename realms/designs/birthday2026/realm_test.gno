package birthday2026

import (
	"strings"
	"testing"

	"gno.land/p/nt/uassert/v0"
)

func TestRender(t *testing.T) {
	uassert.Equal(t, `[{"key":"party","name":"Party"},{"key":"pastel","name":"Pastel"},{"key":"night","name":"Night"}]`, Render("themes.json"))
	uassert.True(t, strings.HasPrefix(Render("preview/night.svg"), "<svg"))
	uassert.True(t, strings.HasPrefix(Render(""), "# birthday-2026"))
	uassert.Equal(t, "# Not found\n", Render("award/x.svg"))
}
