import bundle from "./study-pilot-print-data.json" with { type: "json" };

type PrintAsset = { data: string; inserts: number[][] };
type PrintBundle = { shared: string[]; sheets: Record<string, PrintAsset> };
const printAssets: PrintBundle = bundle;

function decode(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}

/** Returns one private, self-contained A4 PDF. Call only after authorizing its audience. */
export async function getPilotPdf(id: string, key: boolean): Promise<Uint8Array<ArrayBuffer> | null> {
  const asset = printAssets.sheets[id + (key ? "-key" : "-sheet")];
  if (!asset) return null;
  const stream = new Blob([decode(asset.data)]).stream().pipeThrough(new DecompressionStream("gzip"));
  const unique = new Uint8Array(await new Response(stream).arrayBuffer());
  const inserts = asset.inserts.map(([offset, index]) => ({ offset, bytes: decode(printAssets.shared[index]) }));
  const size = inserts.reduce((length, insert) => length + insert.bytes.length, unique.length);
  const pdf = new Uint8Array(size);
  let source = 0;
  let destination = 0;
  for (const { offset, bytes } of inserts) {
    pdf.set(unique.subarray(source, offset), destination);
    destination += offset - source;
    pdf.set(bytes, destination);
    destination += bytes.length;
    source = offset;
  }
  pdf.set(unique.subarray(source), destination);
  return pdf;
}
