// THE SUNDAY WORLD — news-image-20261206 entrypoint.
//
// Copies the pre-rendered 1024x1024 front page (entry.png, shipped in
// this repo) to the grader's output directory, verifying it first:
// PNG magic, IHDR 1024x1024, at most 1 MiB, and the exact SHA-256 of
// the image this repo ships. No network, no randomness: the same bytes
// on every run, from any working directory.
import { chmodSync, copyFileSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const EXPECTED_SHA256 =
  "bea16e8db4af452dd214db607a426d260f4c47f86f783c2f0ce00e89d34078d8";
const EXPECTED_BYTES = 162179;
const MAX_BYTES = 1024 * 1024;

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "entry.png");
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const target = join(outDir, "entry.png");

const bytes = readFileSync(source);

if (bytes.length !== EXPECTED_BYTES) {
  throw new Error(`entry.png is ${bytes.length} bytes, expected ${EXPECTED_BYTES}`);
}
if (bytes.length > MAX_BYTES) {
  throw new Error(`entry.png exceeds the 1 MiB cap (${bytes.length} bytes)`);
}

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
for (let i = 0; i < PNG_MAGIC.length; i++) {
  if (bytes[i] !== PNG_MAGIC[i]) {
    throw new Error("entry.png is not a PNG (bad magic)");
  }
}

const width = bytes.readUInt32BE(16);
const height = bytes.readUInt32BE(20);
if (width !== 1024 || height !== 1024) {
  throw new Error(`entry.png is ${width}x${height}, expected 1024x1024`);
}

// Walk every PNG chunk and verify its CRC-32, and require a closing
// IEND chunk: a truncated or bit-rotted file must fail here, not in
// the grader's hands.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

let offset = 8;
let sawIend = false;
let chunks = 0;
while (offset < bytes.length) {
  if (offset + 12 > bytes.length) {
    throw new Error(`truncated PNG chunk at offset ${offset}`);
  }
  const length = bytes.readUInt32BE(offset);
  const type = bytes.subarray(offset + 4, offset + 8).toString("latin1");
  const end = offset + 12 + length;
  if (end > bytes.length) {
    throw new Error(`chunk ${type} overruns the file`);
  }
  const stored = bytes.readUInt32BE(offset + 8 + length);
  const actual = crc32(bytes.subarray(offset + 4, offset + 8 + length));
  if (stored !== actual) {
    throw new Error(`chunk ${type} CRC mismatch`);
  }
  chunks++;
  if (type === "IEND") {
    if (length !== 0 || end !== bytes.length) {
      throw new Error("IEND is not the final chunk");
    }
    sawIend = true;
    break;
  }
  offset = end;
}
if (!sawIend) {
  throw new Error("entry.png has no IEND chunk");
}
if (chunks < 3) {
  throw new Error(`entry.png has only ${chunks} chunks`);
}


const sha256 = createHash("sha256").update(bytes).digest("hex");
if (sha256 !== EXPECTED_SHA256) {
  throw new Error(`entry.png sha256 mismatch: got ${sha256}`);
}

mkdirSync(outDir, { recursive: true });
copyFileSync(source, target);
chmodSync(target, 0o644);
const written = statSync(target);
if (written.size !== EXPECTED_BYTES) {
  throw new Error(`wrote ${written.size} bytes, expected ${EXPECTED_BYTES}`);
}

console.log(
  `verified entry.png: 1024x1024, ${written.size} bytes, ` +
    `${chunks} chunks CRC-ok incl. IEND, ` +
    `sha256 ${sha256.slice(0, 16)}... -> ${target}`,
);
