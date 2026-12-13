// SPDX-License-Identifier: GPL-2.0-or-later
//
// Unit tests for images.js and the image parts of mimeTypes.js (FR-14, SEC-9).

import {imageLabel, MAX_IMAGE_SIDE, pngInfo} from '../images.js';
import {pickImageMimetype} from '../mimeTypes.js';
import {test, assertEqual} from './harness.js';

// The first 24 bytes of a PNG: signature, IHDR length (13), "IHDR", w, h.
function pngHeader(width, height, {signature = true, type = 'IHDR', length = 13} = {}) {
    const b = new Uint8Array(33);
    if (signature)
        b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const view = new DataView(b.buffer);
    view.setUint32(8, length);
    b.set([...type].map(c => c.charCodeAt(0)), 12);
    view.setUint32(16, width);
    view.setUint32(20, height);
    return b;
}

test('images: reads width and height from a PNG header', () => {
    assertEqual(pngInfo(pngHeader(1920, 1080)), {width: 1920, height: 1080});
    assertEqual(pngInfo(pngHeader(1, 1)), {width: 1, height: 1});
});

test('images: rejects non-PNG data and broken headers', () => {
    assertEqual(pngInfo(pngHeader(10, 10, {signature: false})), null);
    assertEqual(pngInfo(pngHeader(10, 10, {type: 'IDAT'})), null);
    assertEqual(pngInfo(pngHeader(10, 10, {length: 12})), null);
    assertEqual(pngInfo(pngHeader(10, 10).slice(0, 20)), null);
    assertEqual(pngInfo(null), null);
    assertEqual(pngInfo([0x89, 0x50]), null);
});

test('images: rejects zero and oversized dimensions (decompression bombs)', () => {
    assertEqual(pngInfo(pngHeader(0, 10)), null);
    assertEqual(pngInfo(pngHeader(MAX_IMAGE_SIDE + 1, 10)), null);
    assertEqual(pngInfo(pngHeader(10000, 10000)), null); // 100 million pixels
    assertEqual(pngInfo(pngHeader(0xffffffff, 0xffffffff)), null);
    assertEqual(pngInfo(pngHeader(7680, 4320)), {width: 7680, height: 4320}); // 8K is fine
});

test('images: label shows size and dimensions', () => {
    assertEqual(imageLabel({width: 1920, height: 1080, size: 250_000}), 'Image · 1920 × 1080 · 244 KiB');
    assertEqual(imageLabel({width: 4, height: 4, size: 70}), 'Image · 4 × 4 · 1 KiB');
    assertEqual(imageLabel({width: 8000, height: 4000, size: 3 * 1024 * 1024}), 'Image · 8000 × 4000 · 3.0 MiB');
});

test('mime: picks PNG only, case-insensitively, keeping the owner spelling', () => {
    assertEqual(pickImageMimetype(['text/html', 'image/png']), 'image/png');
    assertEqual(pickImageMimetype(['IMAGE/PNG']), 'IMAGE/PNG');
    assertEqual(pickImageMimetype(['image/jpeg', 'image/bmp']), null);
    assertEqual(pickImageMimetype(null), null);
    assertEqual(pickImageMimetype([7, null]), null);
});
