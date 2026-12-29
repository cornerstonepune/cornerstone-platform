import { inflateRawSync } from "node:zlib";

/** The text of a workbook's parts, read from the zip itself. */
export function parts(zip: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  for (let at = 0; zip.readUInt32LE(at) === 0x04034b50; ) {
    const [size, name] = [zip.readUInt32LE(at + 18), zip.readUInt16LE(at + 26)];
    const from = at + 30 + name;
    out[zip.toString("utf8", at + 30, from)] = inflateRawSync(zip.subarray(from, from + size)).toString("utf8");
    at = from + size;
  }
  return out;
}
