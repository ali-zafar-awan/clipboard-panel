// SPDX-License-Identifier: GPL-2.0-or-later
//
// clipboardMonitor.js — notice clipboard changes and read new text safely.
//
// Concept: Meta.Selection is Mutter's (the compositor's) record of who owns
// each selection. On Wayland, apps can't see each other's clipboard, but
// the compositor can; that's why this must run inside GNOME Shell.
//
// Event-driven, never polling: Mutter emits "owner-changed" whenever an app
// takes ownership of a selection (i.e. someone copied something).
//
// For every change we run cheap checks first and only then read bytes:
//   1. Is it the CLIPBOARD (not the middle-click PRIMARY selection)?
//   2. Is the screen locked?             -> don't record
//   3. Is private mode on?               -> don't record
//   4. Is the focused app ignored?       -> don't record
//   5. Is it marked sensitive (password managers)? -> don't record
//   6. Is there a text format we accept? Otherwise, if images are enabled,
//      is there a PNG?
//   7. Read at most max-text-kib (or max-image-kib) + 1 bytes. Got more?
//      -> too big, drop it.
//   8. Images only: check the PNG header (size limits) before anyone
//      decodes it; see images.js.
//
// Why Meta.Selection.transfer_async and not St.Clipboard.get_text?
// get_text() always reads the WHOLE clipboard into memory before we could
// check its size; a 500 MB copy would land in GNOME Shell's memory.
// transfer_async() takes a byte limit, so memory use is bounded.
//
// Privacy: this module never logs clipboard content, only error codes.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {pngInfo} from './images.js';
import {hasSensitiveHint, pickImageMimetype, pickTextMimetype} from './mimeTypes.js';
import {describeError} from './sanitize.js';

const KIB = 1024;

// An app that owns the clipboard sends its data through a pipe. If it hangs,
// give up after this long instead of keeping the read open forever.
const TRANSFER_TIMEOUT_SECONDS = 5;

export class ClipboardMonitor {
    #settings;
    #onText;
    #onImage;
    #selection = null;
    #ownerChangedId = 0;
    #cancellable = null;
    #timeoutId = 0;
    // fatal: invalid UTF-8 throws instead of turning into U+FFFD, so we
    // never store something different from what was copied.
    #decoder = new TextDecoder('utf-8', {fatal: true});

    /**
     * @param {object} params
     * @param {Gio.Settings} params.settings - the extension's settings
     * @param {(text: string) => void} params.onText - called with new text
     * @param {(image: object) => void} [params.onImage] - called with a new
     *   image: {data: GLib.Bytes, mimeType, hash, width, height, size}
     */
    constructor({settings, onText, onImage = () => {}}) {
        this.#settings = settings;
        this.#onText = onText;
        this.#onImage = onImage;
    }

    /** Start listening. Safe to call once; later calls do nothing. */
    start() {
        if (this.#selection)
            return;
        this.#selection = global.display.get_selection();
        this.#ownerChangedId = this.#selection.connect('owner-changed',
            (_selection, selectionType, source) => this.#onOwnerChanged(selectionType, source));
    }

    /** Stop listening, cancel any read in flight, drop all references. */
    destroy() {
        this.#cancelPendingRead();
        if (this.#selection && this.#ownerChangedId)
            this.#selection.disconnect(this.#ownerChangedId);
        this.#ownerChangedId = 0;
        this.#selection = null;
        this.#settings = null;
        this.#onText = null;
        this.#onImage = null;
    }

    #onOwnerChanged(selectionType, source) {
        if (selectionType !== Meta.SelectionType.SELECTION_CLIPBOARD)
            return;

        // A new owner makes any read still in progress out of date.
        this.#cancelPendingRead();

        // source is null when the clipboard is simply cleared.
        if (!source || !this.#shouldRecord())
            return;

        const offered = this.#selection.get_mimetypes(Meta.SelectionType.SELECTION_CLIPBOARD) ?? [];
        if (hasSensitiveHint(offered))
            return;

        const textType = pickTextMimetype(offered);
        if (textType) {
            this.#read(textType, this.#settings.get_int('max-text-kib') * KIB,
                bytes => this.#handleText(bytes));
            return;
        }

        if (!this.#settings.get_boolean('images-enabled'))
            return;
        const imageType = pickImageMimetype(offered);
        if (imageType) {
            this.#read(imageType, this.#settings.get_int('max-image-kib') * KIB,
                bytes => this.#handleImage(bytes));
        }
    }

    #shouldRecord() {
        // The extension is disabled while locked anyway; this is a second
        // line of defence in case GNOME ever changes that.
        if (Main.sessionMode.isLocked)
            return false;
        if (this.#settings.get_boolean('private-mode'))
            return false;
        if (this.#focusedAppIsIgnored())
            return false;
        return true;
    }

    // Best effort: Wayland doesn't say which app set the clipboard, so we use
    // the app that has keyboard focus at the moment of the copy. That is the
    // copying app for normal Ctrl+C / menu copies.
    #focusedAppIsIgnored() {
        const ignored = this.#settings.get_strv('ignored-apps');
        if (ignored.length === 0)
            return false;

        const window = global.display.focus_window;
        if (!window)
            return false;

        const appId = Shell.WindowTracker.get_default().get_window_app(window)?.get_id();
        return Boolean(appId) && ignored.includes(appId);
    }

    // Read the clipboard in one format, at most maxBytes; then call handle()
    // with the bytes, unless the read was cancelled, failed or was too big.
    #read(mimetype, maxBytes, handle) {
        const cancellable = new Gio.Cancellable();
        const output = Gio.MemoryOutputStream.new_resizable();

        this.#cancellable = cancellable;
        this.#timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT,
            TRANSFER_TIMEOUT_SECONDS, () => {
                this.#timeoutId = 0;
                cancellable.cancel();
                return GLib.SOURCE_REMOVE;
            });

        // Ask for ONE byte more than allowed: receiving it means "too big".
        this.#selection.transfer_async(
            Meta.SelectionType.SELECTION_CLIPBOARD,
            mimetype,
            maxBytes + 1,
            output,
            cancellable,
            (selection, result) => this.#onTransferDone(selection, result, output, cancellable, maxBytes, handle));
    }

    #onTransferDone(selection, result, output, cancellable, maxBytes, handle) {
        let bytes = null;
        try {
            selection.transfer_finish(result);
            output.close(null);
            bytes = output.steal_as_bytes();
        } catch (e) {
            if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                console.warn(`clipboard-panel: could not read the clipboard (${describeError(e)})`);
        } finally {
            // Only clean up if this read is still the current one; a newer
            // copy may already have replaced it.
            if (this.#cancellable === cancellable)
                this.#clearPendingRead();
        }

        // Cancelled (newer copy, timeout or destroy()) or failed: ignore.
        if (!bytes || cancellable.is_cancelled() || !this.#onText)
            return;

        const size = bytes.get_size();
        if (size === 0 || size > maxBytes)
            return; // empty, or larger than the limit: not recorded at all

        handle(bytes);
    }

    #handleText(bytes) {
        let text;
        try {
            text = this.#decoder.decode(bytes.toArray());
        } catch {
            return; // not valid UTF-8; we don't guess
        }

        // Some X11 apps append NUL terminators; they aren't part of the text.
        text = text.replace(/\0+$/, '');
        if (text.trim() === '')
            return;

        this.#onText(text);
    }

    #handleImage(bytes) {
        const size = bytes.get_size();
        // Only the 24-byte header is copied into JS for the check.
        const header = GLib.Bytes.new_from_bytes(bytes, 0, Math.min(size, 24)).toArray();
        const info = pngInfo(header);
        if (!info)
            return; // not a PNG we accept (broken, or too many pixels)

        this.#onImage({
            data: bytes,
            mimeType: 'image/png',
            hash: GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, bytes),
            width: info.width,
            height: info.height,
            size,
        });
    }

    #cancelPendingRead() {
        this.#cancellable?.cancel();
        this.#clearPendingRead();
    }

    #clearPendingRead() {
        if (this.#timeoutId) {
            GLib.source_remove(this.#timeoutId);
            this.#timeoutId = 0;
        }
        this.#cancellable = null;
    }
}
