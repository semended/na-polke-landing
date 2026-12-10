import { Buffer } from "node:buffer";
import { crc32 } from "node:zlib";

export const maxPhotoBytes = 220 * 1024;
export const photoHashPattern = /^[0-9a-f]{64}$/;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function isWebp(data) {
  if (
    data.length < 20 ||
    data.toString("latin1", 0, 4) !== "RIFF" ||
    data.toString("latin1", 8, 12) !== "WEBP" ||
    data.readUInt32LE(4) !== data.length - 8
  )
    return false;
  let hasFrame = false;
  for (let offset = 12; offset < data.length;) {
    if (offset + 8 > data.length) return false;
    const type = data.toString("latin1", offset, offset + 4);
    const length = data.readUInt32LE(offset + 4);
    const start = offset + 8;
    offset = start + length + (length % 2);
    if (offset > data.length || type === "ANIM" || type === "ANMF")
      return false;
    if (type === "VP8 ") {
      if (
        hasFrame ||
        length <= 10 ||
        data[start] & 1 ||
        data.readUIntLE(start + 3, 3) !== 0x2a019d ||
        !(data.readUInt16LE(start + 6) & 0x3fff) ||
        !(data.readUInt16LE(start + 8) & 0x3fff) ||
        data.readUIntLE(start, 3) >>> 5 > length - 10
      )
        return false;
      hasFrame = true;
    } else if (type === "VP8L") {
      if (
        hasFrame ||
        length <= 5 ||
        data[start] !== 0x2f ||
        data[start + 4] >>> 5 !== 0
      )
        return false;
      hasFrame = true;
    }
  }
  return hasFrame;
}

function isPng(data) {
  if (!data.subarray(0, 8).equals(pngSignature)) return false;
  let hasPixels = false;
  for (let offset = 8; offset < data.length;) {
    if (offset + 12 > data.length) return false;
    const length = data.readUInt32BE(offset);
    const type = data.toString("latin1", offset + 4, offset + 8);
    const end = offset + 12 + length;
    if (end > data.length) return false;
    if (
      crc32(data.subarray(offset + 4, end - 4)) !==
      data.readUInt32BE(end - 4)
    )
      return false;
    if (offset === 8) {
      if (
        type !== "IHDR" ||
        length !== 13 ||
        !data.readUInt32BE(offset + 8) ||
        !data.readUInt32BE(offset + 12) ||
        data[offset + 18] !== 0 ||
        data[offset + 19] !== 0 ||
        data[offset + 20] > 1
      )
        return false;
    } else if (type === "IHDR") return false;
    if (type === "IDAT" && length) hasPixels = true;
    if (type === "IEND")
      return hasPixels && length === 0 && end === data.length;
    offset = end;
  }
  return false;
}

export function photoMime(data) {
  const bytes = Buffer.from(data);
  if (isWebp(bytes)) return "image/webp";
  if (isPng(bytes)) return "image/png";
  return null;
}
