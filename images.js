// SPDX-License-Identifier: GPL-2.0-or-later
//
// images.js — checks and labels for copied images (FR-14, SEC-9).
//
// A PNG file starts with an 8-byte signature and then the IHDR chunk, which
// holds the width and height. We read those 24 bytes BEFORE decoding
// anything. Why: a small file can claim a gigantic size (a "decompression
// bomb": 2 MB of compressed zeros can decode to many gigabytes of pixels).
// Images that are too large are never decoded or stored.
//
// Pure JavaScript, no GNOME imports: unit-tested in tests/images.test.js.

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Largest width or height we accept. */
export const MAX_IMAGE_SIDE = 16384;
/** Largest total pixel count (an 8K screenshot is about 33 million). */
export const MAX_IMAGE_PIXELS = 64 * 1000 * 1000;

const readUint32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;

/**
 * @param {Uint8Array} bytes - the start of the file (at least 24 bytes)
 * @returns {{width: number, height: number}|null} null if it isn't a PNG
 *   with a valid header, or if it is larger than we allow
 */
export function pngInfo(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 24)
        return null;
    for (let i = 0; i < PNG_SIGNATURE.length; i++) {
        if (bytes[i] !== PNG_SIGNATURE[i])
            return null;
    }
    // Chunk length 13, type "IHDR".
    if (readUint32(bytes, 8) !== 13 ||
        String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]) !== 'IHDR')
        return null;

    const width = readUint32(bytes, 16);
    const height = readUint32(bytes, 20);
    if (width === 0 || height === 0 || width > MAX_IMAGE_SIDE || height > MAX_IMAGE_SIDE)
        return null;
    if (width * height > MAX_IMAGE_PIXELS)
        return null;
    return {width, height};
}

/**
 * Text shown for an image row, e.g. "Image · 1920 × 1080 · 245 KiB". Built
 * only from numbers we computed, never from clipboard content.
 *
 * @param {{width: number, height: number, size: number}} image
 * @returns {string}
 */
export function imageLabel({width, height, size}) {
    const kib = size / 1024;
    const amount = kib >= 1024
        ? `${(kib / 1024).toFixed(1)} MiB`
        : `${Math.max(1, Math.round(kib))} KiB`;
    return `Image · ${width} × ${height} · ${amount}`;
}
