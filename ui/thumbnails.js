// SPDX-License-Identifier: GPL-2.0-or-later
//
// ui/thumbnails.js — small previews of image items (FR-14).
//
// Decoding: GdkPixbuf reads the PNG and scales it down while loading. On
// GNOME 50 (gdk-pixbuf 2.44) the actual decoding is done by "glycin" in a
// separate, sandboxed process, so a malicious image can't crash or take
// over GNOME Shell. The image's size was already checked from its header
// (images.js) before we get here.
//
// Display: St.ImageContent keeps the aspect ratio (St.Icon would squash
// the image into a square). Same technique as GNOME's own screenshot
// notification (js/ui/screenshot.js).
//
// Each image is decoded once and cached by its content hash; the list is
// rebuilt on every history change, so without the cache every copy would
// decode every image again.

import Cogl from 'gi://Cogl';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import St from 'gi://St';

import {describeError} from '../sanitize.js';

/** Largest thumbnail, in logical pixels. */
export const THUMBNAIL_WIDTH = 240;
export const THUMBNAIL_HEIGHT = 80;

export class ThumbnailCache {
    constructor() {
        /** @type {Map<string, {width: number, height: number, content: St.ImageContent}>} */
        this._ready = new Map();
        /** @type {Map<string, Function[]>} callbacks waiting for a decode */
        this._waiting = new Map();
        this._cancellable = new Gio.Cancellable();
    }

    /**
     * Get the thumbnail for an image item. If it is ready, onReady is called
     * right away; otherwise decoding starts and onReady is called later
     * (never if decoding fails or the cache is destroyed).
     *
     * @param {import('../historyStore.js').HistoryItem} item - an image item
     * @param {(thumb: {width: number, height: number, content: St.ImageContent}) => void} onReady
     */
    get(item, onReady) {
        const ready = this._ready.get(item.hash);
        if (ready) {
            onReady(ready);
            return;
        }
        const waiting = this._waiting.get(item.hash);
        if (waiting) {
            waiting.push(onReady);
            return;
        }
        this._waiting.set(item.hash, [onReady]);
        this._decode(item);
    }

    /**
     * Forget thumbnails of images that are no longer in the history.
     *
     * @param {Set<string>} hashes - hashes still in use
     */
    retain(hashes) {
        for (const hash of this._ready.keys()) {
            if (!hashes.has(hash))
                this._ready.delete(hash);
        }
    }

    destroy() {
        this._cancellable.cancel();
        this._ready.clear();
        this._waiting.clear();
    }

    _decode(item) {
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const stream = Gio.MemoryInputStream.new_from_bytes(item.data);
        const cancellable = this._cancellable;

        GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream,
            THUMBNAIL_WIDTH * scale, THUMBNAIL_HEIGHT * scale, true, cancellable,
            (_source, result) => {
                const callbacks = this._waiting.get(item.hash) ?? [];
                this._waiting.delete(item.hash);
                if (cancellable.is_cancelled())
                    return;

                let thumb;
                try {
                    let pixbuf = GdkPixbuf.Pixbuf.new_from_stream_finish(result);
                    if (!pixbuf.has_alpha)
                        pixbuf = pixbuf.add_alpha(false, 0, 0, 0);
                    const content = St.ImageContent.new_with_preferred_size(pixbuf.width, pixbuf.height);
                    content.set_bytes(
                        global.stage.context.get_backend().get_cogl_context(),
                        pixbuf.read_pixel_bytes(),
                        Cogl.PixelFormat.RGBA_8888,
                        pixbuf.width, pixbuf.height, pixbuf.rowstride);
                    thumb = {width: pixbuf.width / scale, height: pixbuf.height / scale, content};
                } catch (e) {
                    // A broken image just has no preview; the row still works.
                    console.warn(`clipboard-panel: could not show an image preview (${describeError(e)})`);
                    return;
                }

                this._ready.set(item.hash, thumb);
                for (const callback of callbacks)
                    callback(thumb);
            });
    }
}
