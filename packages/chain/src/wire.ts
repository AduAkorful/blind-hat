// The protobuf wire format, which amino's binary encoding uses: fields are a
// varint key (field number << 3 | wire type), then a varint or a length and
// that many bytes.

export const VARINT = 0;
export const BYTES = 2;

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder("utf-8", { fatal: true });

export class WireError extends Error {}

export class Reader {
  private at = 0;
  private readonly b: Uint8Array;
  constructor(b: Uint8Array) {
    this.b = b;
  }

  done(): boolean {
    return this.at >= this.b.length;
  }

  uvarint(): bigint {
    let v = 0n;
    for (let shift = 0n; shift < 70n; shift += 7n) {
      if (this.at >= this.b.length) throw new WireError("a varint runs past the end");
      const c = this.b[this.at++]!;
      v |= BigInt(c & 0x7f) << shift;
      if (c < 0x80) return v;
    }
    throw new WireError("a varint is too long");
  }

  /** A signed varint as Go's binary.PutVarint writes it (zigzag). */
  varint(): bigint {
    const u = this.uvarint();
    return u & 1n ? -((u >> 1n) + 1n) : u >> 1n;
  }

  /** The next field's number and wire type, or null at the end. */
  key(): { field: number; type: number } | null {
    if (this.done()) return null;
    const k = Number(this.uvarint());
    return { field: k >>> 3, type: k & 7 };
  }

  bytes(): Uint8Array {
    const n = Number(this.uvarint());
    if (this.at + n > this.b.length) throw new WireError("a field runs past the end");
    const v = this.b.subarray(this.at, this.at + n);
    this.at += n;
    return v;
  }

  string(): string {
    return fromUtf8.decode(this.bytes());
  }

  skip(type: number): void {
    if (type === VARINT) this.uvarint();
    else if (type === BYTES) this.bytes();
    else if (type === 1) this.at += 8;
    else if (type === 5) this.at += 4;
    else throw new WireError(`unknown wire type ${type}`);
  }
}

export class Writer {
  private readonly parts: number[] = [];

  uvarint(v: bigint | number): this {
    let u = BigInt(v);
    if (u < 0n) throw new RangeError("uvarint of a negative number");
    while (u >= 0x80n) {
      this.parts.push(Number(u & 0x7fn) | 0x80);
      u >>= 7n;
    }
    this.parts.push(Number(u));
    return this;
  }

  private key(field: number, type: number): this {
    return this.uvarint((field << 3) | type);
  }

  /** A signed varint field, left out when zero as amino does. */
  varintField(field: number, v: bigint): this {
    if (v === 0n) return this;
    return this.key(field, VARINT).uvarint(v < 0n ? (-v << 1n) - 1n : v << 1n);
  }

  /** A length-prefixed field. Empty values are left out unless `always`. */
  bytesField(field: number, v: Uint8Array, always = false): this {
    if (v.length === 0 && !always) return this;
    this.key(field, BYTES).uvarint(v.length);
    for (const c of v) this.parts.push(c);
    return this;
  }

  stringField(field: number, v: string, always = false): this {
    return this.bytesField(field, utf8.encode(v), always);
  }

  finish(): Uint8Array {
    return Uint8Array.from(this.parts);
  }
}
