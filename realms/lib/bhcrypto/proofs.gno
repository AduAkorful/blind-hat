package bhcrypto

// VerifyKeys checks the key proof sent with Join: the caller knows x and y
// behind X and Y, and their new card's tag is x·B for the hat's current base.
// proof is e | z_x | z_y.
func VerifyKeys(ctx Context, X, Y, base, tag Point, proof []byte) bool {
	g := Generator()
	var none Point
	return verifySigma(statement{
		kind:    "key",
		ctx:     ctx,
		index:   noIndex,
		bases:   [][]Point{{g, none}, {base, none}, {none, g}},
		publics: []Point{X, tag, Y},
	}, proof)
}

// VerifyReveal checks a reveal: card index of the hat is the caller's, because
// the same x is behind X and its tag. proof is index | e | z.
func VerifyReveal(ctx Context, X Point, h Hat, proof []byte) (int, bool) {
	return verifyOwnership("reveal", ctx, X, h, proof)
}

// VerifyOwnCard checks the first part of a leave proof: which card is the leaver's.
// proof is index | e | z, the same layout as a reveal.
func VerifyOwnCard(ctx Context, X Point, h Hat, proof []byte) (int, bool) {
	return verifyOwnership("own", ctx, X, h, proof)
}

func verifyOwnership(kind string, ctx Context, X Point, h Hat, proof []byte) (int, bool) {
	if len(proof) != 4+64 {
		return 0, false
	}
	k := int(uint32(proof[0])<<24 | uint32(proof[1])<<16 | uint32(proof[2])<<8 | uint32(proof[3]))
	if k < 0 || k >= len(h.Cards) {
		return 0, false
	}
	ok := verifySigma(statement{
		kind:    kind,
		ctx:     ctx,
		index:   uint32(k),
		bases:   [][]Point{{Generator()}, {h.Base}},
		publics: []Point{X, h.Cards[k].Tag},
	}, proof[4:])
	return k, ok
}

// VerifyLock checks one lock from a registration: card k changed only by y·c1.
// lock is c2 | e | z, as in the Join proof.
func VerifyLock(ctx Context, Y Point, k int, before Card, lock []byte) bool {
	if len(lock) != 64+64 {
		return false
	}
	c2, ok := DecodePoint(lock[:64], false)
	if !ok {
		return false
	}
	return verifyLockLike("lock", ctx, Y, k, before.C1, Add(c2, Neg(before.C2)), lock[64:])
}

// VerifyUnlock checks one unlock piece from a leave: U = y·c1 for card k.
// unlock is U | e | z, as in the Leave proof.
func VerifyUnlock(ctx Context, Y Point, k int, card Card, unlock []byte) bool {
	if len(unlock) != 64+64 {
		return false
	}
	U, ok := DecodePoint(unlock[:64], false)
	if !ok {
		return false
	}
	return verifyLockLike("unlock", ctx, Y, k, card.C1, U, unlock[64:])
}

func verifyLockLike(kind string, ctx Context, Y Point, k int, c1, added Point, proof []byte) bool {
	if k < 0 {
		return false
	}
	return verifySigma(statement{
		kind:    kind,
		ctx:     ctx,
		index:   uint32(k),
		bases:   [][]Point{{Generator()}, {c1}},
		publics: []Point{Y, added},
	}, proof)
}

// VerifyPiece checks one open piece for card k of the final hat:
// D = r·B and E = r·T − y·c1, where T is the tag on card k−1.
// piece is D | E | e | z_y | z_r, as in the Open proof.
func VerifyPiece(ctx Context, Y Point, k int, h Hat, piece []byte) bool {
	n := len(h.Cards)
	if len(piece) != 2*64+3*32 || k < 0 || k >= n {
		return false
	}
	D, ok := DecodePoint(piece[:64], false)
	if !ok {
		return false
	}
	E, ok := DecodePoint(piece[64:128], false)
	if !ok {
		return false
	}
	var none Point
	T := h.Cards[(k-1+n)%n].Tag
	return verifySigma(statement{
		kind:    "open",
		ctx:     ctx,
		index:   uint32(k),
		bases:   [][]Point{{Generator(), none}, {none, h.Base}, {Neg(h.Cards[k].C1), T}},
		publics: []Point{Y, D, E},
	}, piece[128:])
}
