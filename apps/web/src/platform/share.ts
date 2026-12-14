// Pictures to share: an SVG drawn to a PNG and handed to the system share
// sheet, or saved where there is none. Nothing leaves the browser, and a share
// never names anyone's person.
import { svgSrc } from "../ui/parts/Ornament.tsx";

/** The picture shared is this wide; its height follows the design's card (4:5 for the 2026 designs). */
export const SHARE_WIDTH = 1080;

const loadImage = async (svg: string): Promise<HTMLImageElement> => {
  const img = new Image();
  img.src = svgSrc(svg);
  await img.decode();
  return img;
};

const toBlob = (canvas: HTMLCanvasElement): Promise<Blob> => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("The picture could not be made."))), "image/png"));

/** One SVG as a PNG, SHARE_WIDTH wide. */
export async function svgToPng(svg: string): Promise<Blob> {
  const img = await loadImage(svg);
  const box = /viewBox="[\d.]+ [\d.]+ ([\d.]+) ([\d.]+)"/.exec(svg);
  const ratio = box ? Number(box[2]) / Number(box[1]) : 5 / 4;
  const canvas = document.createElement("canvas");
  canvas.width = SHARE_WIDTH;
  canvas.height = Math.round(SHARE_WIDTH * ratio);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return toBlob(canvas);
}

/** The most ornaments a tree picture hangs; the newest. */
export const TREE_MAX = 12;
const COLUMNS = 3;
const CARD_W = 290;
const CARD_H = 363;
const GAP = 40;

/**
 * "My tree": the newest ornaments on the app's plum, with the nickname and
 * the app's name. It carries a nickname the person chose, never an address.
 */
export async function treePng(svgs: readonly string[], who: string): Promise<Blob> {
  const items = svgs.slice(-TREE_MAX);
  const imgs = await Promise.all(items.map(loadImage));
  const rows = Math.max(1, Math.ceil(imgs.length / COLUMNS));
  const head = 230;
  const foot = 130;
  const canvas = document.createElement("canvas");
  canvas.width = SHARE_WIDTH;
  canvas.height = head + rows * (CARD_H + GAP) + foot;
  const c = canvas.getContext("2d")!;
  const g = c.createLinearGradient(0, 0, 0, canvas.height);
  g.addColorStop(0, "#3a1f44");
  g.addColorStop(1, "#1d0f22");
  c.fillStyle = g;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.textAlign = "center";
  c.fillStyle = "#ff7a52";
  c.font = "600 40px 'Rethink Sans Variable', system-ui, sans-serif";
  c.fillText("Blind Hat", canvas.width / 2, 120);
  c.fillStyle = "#fff6ee";
  c.font = "400 92px 'Nanum Pen Script', cursive";
  c.fillText(who ? `${who}'s keepsakes` : "My keepsakes", canvas.width / 2, 195);
  imgs.forEach((img, i) => {
    const inRow = Math.min(COLUMNS, imgs.length - Math.floor(i / COLUMNS) * COLUMNS);
    const x = (canvas.width - (inRow * CARD_W + (inRow - 1) * GAP)) / 2 + (i % COLUMNS) * (CARD_W + GAP);
    const y = head + Math.floor(i / COLUMNS) * (CARD_H + GAP);
    c.drawImage(img, x, y, CARD_W, CARD_H);
  });
  c.fillStyle = "#d3bfcf";
  c.font = "400 30px 'Rethink Sans Variable', system-ui, sans-serif";
  c.fillText(`${items.length} ${items.length === 1 ? "keepsake" : "keepsakes"} from gift draws nobody could peek at`, canvas.width / 2, canvas.height - 70);
  return toBlob(canvas);
}

/** Hands a PNG to the system share sheet; where there is none, saves it. */
export async function sharePng(blob: Blob, filename: string, text: string): Promise<"shared" | "saved" | "cancelled"> {
  const file = new File([blob], filename.replace(/[^\w .-]+/g, ""), { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text });
      return "shared";
    } catch (e) {
      if ((e as Error).name === "AbortError") return "cancelled";
      throw e;
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return "saved";
}

/** An SVG drawn to a PNG and shared. */
export async function sharePicture(svg: string, filename: string, text: string): Promise<"shared" | "saved" | "cancelled"> {
  return sharePng(await svgToPng(svg), filename, text);
}
