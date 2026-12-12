import fs from "fs";
import path from "path";
import { RETRO_REWIND_ROOT } from "./config.js";

// Retro Rewind's own costume names, the ones its character select shows, read from
// Assets/ReplacedAssets.szs (Yaz0-compressed U8 archive) -> message/CharaRR.bmg.
// Message ids: character * 0x10000 + 0x6a00 + costume is the name, + 0x7a00 its author,
// in the same character order as the game (Mario 0 ... Rosalina 23): 0x176a07 = Samus Aran.
const ARCHIVE = ["Assets", "ReplacedAssets.szs"];
const MESSAGE = "message/CharaRR.bmg";
const NAME_BASE = 0x6a00;

function yaz0(src) {
  if (src.toString("latin1", 0, 4) !== "Yaz0") return src;
  const out = Buffer.alloc(src.readUInt32BE(4));
  let s = 16, d = 0;
  while (d < out.length) {
    const flags = src[s++];
    for (let bit = 7; bit >= 0 && d < out.length; bit--) {
      if (flags & (1 << bit)) { out[d++] = src[s++]; continue; }
      const b1 = src[s++], b2 = src[s++];
      const back = d - (((b1 & 0x0f) << 8) | b2) - 1;
      let n = b1 >> 4;
      n = n === 0 ? src[s++] + 0x12 : n + 2;
      for (let i = 0; i < n; i++) out[d++] = out[back + i];
    }
  }
  return out;
}

// the bytes of one file in a U8 archive, by its path
function u8File(buf, want) {
  if (buf.readUInt32BE(0) !== 0x55aa382d) return null;
  const nodes = buf.readUInt32BE(4);
  const count = buf.readUInt32BE(nodes + 8);
  const strings = nodes + count * 12;
  const name = (i) => {
    const at = strings + (buf.readUInt32BE(nodes + i * 12) & 0xffffff);
    return buf.toString("latin1", at, buf.indexOf(0, at));
  };
  const walk = (first, end, prefix) => {
    for (let i = first; i < end;) {
      const isDir = buf[nodes + i * 12] === 1;
      const p = prefix ? `${prefix}/${name(i)}` : name(i);
      if (isDir) {
        const next = buf.readUInt32BE(nodes + i * 12 + 8);
        const found = walk(i + 1, next, p);
        if (found) return found;
        i = next;
      } else {
        if (p.replace(/^\.\//, "") === want) {
          const off = buf.readUInt32BE(nodes + i * 12 + 4);
          return buf.subarray(off, off + buf.readUInt32BE(nodes + i * 12 + 8));
        }
        i++;
      }
    }
    return null;
  };
  return walk(1, count, "");
}

// every message of a UTF-16 BMG with a MID1 id table, as id -> text
function bmgMessages(buf) {
  const sections = {};
  let pos = 0x20;
  for (let i = 0; i < buf.readUInt32BE(12); i++) {
    sections[buf.toString("latin1", pos, pos + 4)] = pos;
    pos += buf.readUInt32BE(pos + 4);
  }
  const { INF1: inf, DAT1: dat, MID1: mid } = sections;
  const out = new Map();
  if (inf === undefined || dat === undefined || mid === undefined) return out;
  const count = buf.readUInt16BE(inf + 8), size = buf.readUInt16BE(inf + 10);
  for (let i = 0; i < count; i++) {
    let q = dat + 8 + buf.readUInt32BE(inf + 16 + i * size);
    const chars = [];
    for (;;) {
      const c = buf.readUInt16BE(q);
      if (c === 0) break;
      if (c === 0x1a) { q += buf[q + 2]; continue; }   // escape sequences (colors, icons)
      chars.push(c); q += 2;
    }
    out.set(buf.readUInt32BE(mid + 16 + i * 4), String.fromCharCode(...chars).trim());
  }
  return out;
}

let cache = { mtime: -1, names: new Map() };

function messages() {
  const file = path.join(RETRO_REWIND_ROOT, ...ARCHIVE);
  try {
    const mtime = fs.statSync(file).mtimeMs;
    if (mtime !== cache.mtime) {
      const bmg = u8File(yaz0(fs.readFileSync(file)), MESSAGE);
      cache = { mtime, names: bmg ? bmgMessages(bmg) : new Map() };
    }
  } catch (_) {
    cache = { mtime: -1, names: new Map() };
  }
  return cache.names;
}

/**
 * retroRewindCostumeName: Retro Rewind's name for a character's costume, or null
 * @param {number} character the game's character number (Mario 0 ... Rosalina 23)
 * @param {number} costume the costume number, as in the file names (rs-7)
 */
export function retroRewindCostumeName(character, costume) {
  if (!(character >= 0 && character < 24 && costume >= 1 && costume < 0x100)) return null;
  return messages().get(character * 0x10000 + NAME_BASE + costume) || null;
}
