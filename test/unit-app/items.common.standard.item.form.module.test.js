// @vitest-environment jsdom
//
// Unit tests for public/app/standard-items/items.common.standard.item.form.module.js.
//
// Covers get_common_standard_item_form_fields — the text-path vs
// media-path field sets (selected from window.location.pathname via
// history.pushState), required-field validation, the inverted
// media_padding / wrap_text checkbox semantics, and the PDF
// open-to-page fallback — plus set_item_style, wait_for_styles, and the
// order in which init() fetches style presets and reveals the form.

'use strict';

const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const MODULE_PATH = resolve(
    __dirname,
    '../../public/app/standard-items/items.common.standard.item.form.module.js',
);
const HELPER_PATH = resolve(__dirname, '../../public/app/utils/helper.module.js');

function navigate(pathname) {
    window.history.pushState({}, '', pathname);
}

function build_form({ media = false } = {}) {
    document.body.innerHTML = `
        <div id="message"></div>
        <input type="text" id="item-text-input" value="Item text" />
        <select id="margins">
            <option value="small">Small</option>
            <option value="medium" selected>Medium</option>
        </select>
        <select id="text-align">
            <option value="left" selected>Left</option>
            <option value="center">Center</option>
        </select>
        <div role="radiogroup">
            <input type="radio" name="layout" value="media_top" checked>
            <input type="radio" name="layout" value="media_only">
        </div>
        <div role="radiogroup">
            <input type="radio" name="media_width" value="50" checked>
            <input type="radio" name="media_width" value="100">
        </div>
        <div id="item-style-options" role="radiogroup">
            <label class="item-style-option"><input type="radio" name="styles" id="item-style-item1" value="item1" checked> Item Style 1</label>
            <label class="item-style-option"><input type="radio" name="styles" id="item-style-item2" value="item2"> Item Style 2</label>
        </div>
        ${media ? `
        <input type="hidden" id="item-media-uuid" value="media-uuid-1" />
        <input type="hidden" id="item-media-type" value="image" />
        <input type="hidden" id="item-mime-type" value="image/jpeg" />
        <input type="hidden" id="thumbnail-media-uuid" value="thumb-uuid-1" />
        <input type="text" id="item-description-input" value="Pop-up description" />
        <input type="text" id="item-caption-input" value="A caption" />
        <input type="checkbox" id="embed-item" />
        <input type="checkbox" id="media-padding" />
        <input type="checkbox" id="wrap-text" checked />
        <input type="number" id="pdf-open-to-page" value="1" />
        ` : ''}
    `;
}

function set_value(selector, value) {
    document.querySelector(selector).value = value;
}

function select_style(value) {
    document.querySelectorAll('input[name="styles"]').forEach((radio) => {
        radio.checked = radio.value === value;
    });
}

describe('itemsCommonStandardItemFormModule', () => {

    let helper_module;

    beforeAll(() => {
        const helper_src = readFileSync(HELPER_PATH, 'utf8');
        (0, eval)(helper_src.replace(/^const\s+helperModule\s*=/m, 'globalThis.helperModule ='));
        helper_module = globalThis.helperModule;
        // The IIFE reads endpointsModule.get_app_path() at eval time —
        // stub it before loading the module.
        globalThis.endpointsModule = {
            get_app_path: () => '/exhibits-dashboard',
        };
        const src = readFileSync(MODULE_PATH, 'utf8');
        const patched = src.replace(
            /^const\s+itemsCommonStandardItemFormModule\s*=/m,
            'globalThis.itemsCommonStandardItemFormModule =',
        );
        // eslint-disable-next-line no-eval
        (0, eval)(patched);
    });

    beforeEach(() => {
        globalThis.rteModule = {
            get_html: (id) => document.getElementById(id)?.value?.trim() ?? '',
            set_html: (id, html) => {
                const el = document.getElementById(id);
                if (el) el.value = html;
            },
            is_empty: (id) => (document.getElementById(id)?.value?.trim() ?? '') === '',
            init: () => null,
            init_all: () => {},
            set_enabled: () => {},
            set_all_enabled: () => {},
            on_change: () => {},
            is_dirty: () => false,
        };
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
        globalThis.domModule = {
            set_alert: vi.fn(),
            set_field_error: vi.fn(),
            clear_field_error: vi.fn(),
        };
        globalThis.helperModule = { ...helper_module };
        navigate('/items/standard/text');
        build_form();
    });

    describe('text path', () => {

        it('assembles a text item with default type, mime type, and radio selections', () => {
            select_style('item2');

            const result = globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields();

            expect(result).toMatchObject({
                text: 'Item text',
                item_type: 'text',
                mime_type: 'text/plain',
                layout: 'media_top',
                media_width: '50',
                styles: 'item2',
                margins: 'medium',
                text_alignment: 'left',
            });
            expect(result).not.toHaveProperty('media_uuid');
        });

        it('sets styles to null when the exhibit has no style presets', () => {
            document.getElementById('item-style-options').innerHTML = '';

            const result = globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields();

            expect(result.styles).toBeNull();
        });

        it('refuses to save and asks for a style when the exhibit has presets but none is picked', () => {
            select_style('');

            const result = globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields();

            expect(result).toBe(false);
            expect(globalThis.domModule.set_field_error).toHaveBeenCalledWith(
                '#item-style-options', 'item-style-options-error', 'Please select item style',
            );
        });

        it('returns false and flags the field when text is empty on the text path', () => {
            set_value('#item-text-input', '');

            const result = globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields();

            expect(result).toBe(false);
            expect(globalThis.domModule.set_alert).toHaveBeenCalledWith(
                document.querySelector('#message'),
                'danger',
                'Please enter "Text" for this item',
            );
            expect(globalThis.domModule.set_field_error).toHaveBeenCalledWith(
                '#item-text-input',
                'item-text-input-error',
                'Please enter "Text" for this item',
            );
        });

        it('includes is_published only when the hidden input is present', () => {
            const without = globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields();
            expect(without).not.toHaveProperty('is_published');

            const published_input = document.createElement('input');
            published_input.id = 'is-published';
            published_input.value = '1';
            document.body.appendChild(published_input);

            const with_flag = globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields();
            expect(with_flag.is_published).toBe('1');
        });
    });

    describe('media path', () => {

        beforeEach(() => {
            navigate('/items/standard/media');
            build_form({ media: true });
        });

        it('allows empty text on the media path', () => {
            set_value('#item-text-input', '');

            const result = globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields();

            expect(result).not.toBe(false);
        });

        it('returns false and flags the picker when no media is selected', () => {
            set_value('#item-media-uuid', '');

            const result = globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields();

            expect(result).toBe(false);
            expect(globalThis.domModule.set_alert).toHaveBeenCalledWith(
                document.querySelector('#message'),
                'danger',
                'Please select a media item',
            );
        });

        it('assembles the media item from the picker hidden inputs', () => {
            const result = globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields();

            expect(result).toMatchObject({
                media_uuid: 'media-uuid-1',
                thumbnail_media_uuid: 'thumb-uuid-1',
                item_type: 'image',
                mime_type: 'image/jpeg',
                description: 'Pop-up description',
                caption: 'A caption',
            });
        });

        it('serializes media_padding inverted: checked means no padding (0)', () => {
            document.querySelector('#media-padding').checked = true;
            const padded_off = globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields();
            expect(padded_off.media_padding).toBe(0);

            document.querySelector('#media-padding').checked = false;
            const padded_on = globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields();
            expect(padded_on.media_padding).toBe(1);
        });

        it('serializes wrap_text inverted: unchecked means no wrap (0)', () => {
            document.querySelector('#wrap-text').checked = false;
            const no_wrap = globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields();
            expect(no_wrap.wrap_text).toBe(0);

            document.querySelector('#wrap-text').checked = true;
            const wrap = globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields();
            expect(wrap.wrap_text).toBe(1);
        });

        it('serializes the embed checkbox to 1/0', () => {
            document.querySelector('#embed-item').checked = true;
            expect(globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields().is_embedded).toBe(1);

            document.querySelector('#embed-item').checked = false;
            expect(globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields().is_embedded).toBe(0);
        });

        it('collects pdf_open_to_page for PDF media, defaulting bad values to 1', () => {
            set_value('#item-media-type', 'pdf');

            set_value('#pdf-open-to-page', '12');
            expect(globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields().pdf_open_to_page).toBe(12);

            for (const bad of ['0', '-3', 'abc', '']) {
                set_value('#pdf-open-to-page', bad);
                expect(
                    globalThis.itemsCommonStandardItemFormModule
                        .get_common_standard_item_form_fields().pdf_open_to_page,
                    `expected '${bad}' to fall back to 1`,
                ).toBe(1);
            }
        });

        it('forces pdf_open_to_page to 1 for non-PDF media', () => {
            set_value('#pdf-open-to-page', '7');

            const result = globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields();

            expect(result.pdf_open_to_page).toBe(1);
        });
    });

    describe('set_item_style', () => {

        it('checks the radio that matches the saved key', () => {
            globalThis.itemsCommonStandardItemFormModule.set_item_style('item2');

            expect(document.querySelector('#item-style-item2').checked).toBe(true);
        });

        it('clears the choice when the saved key has no matching option', () => {
            select_style('item2');

            globalThis.itemsCommonStandardItemFormModule.set_item_style('item999');

            expect(document.querySelector('input[name="styles"]:checked')).toBeNull();
        });
    });

    describe('wait_for_styles', () => {

        it('resolves immediately when no fetch is in flight', async () => {
            await expect(
                globalThis.itemsCommonStandardItemFormModule.wait_for_styles(),
            ).resolves.toBeUndefined();
        });
    });

    describe('error handling', () => {

        it('returns false and alerts when an unexpected error is thrown', () => {
            globalThis.rteModule.get_html = vi.fn(() => {
                throw new Error('boom');
            });

            const result = globalThis.itemsCommonStandardItemFormModule
                .get_common_standard_item_form_fields();

            expect(result).toBe(false);
            expect(globalThis.domModule.set_alert).toHaveBeenCalledWith(
                document.querySelector('#message'),
                'danger',
                'boom',
            );
        });
    });

    /*
     * init() fetches the exhibit's style presets alongside the auth check and
     * holds the card reveal until they settle (capped at 1500 ms), so the
     * preset swatches in the Styles card above Item Data are built before the
     * form shows and the card does not grow afterwards.
     */
    describe('init — style presets and form reveal', () => {

        const PRESET_RESPONSE = {
            status: 200,
            data: { data: { styles: JSON.stringify({ exhibit: { item1: { color: '#303030' } } }) } },
        };

        /* a promise the test settles by hand */
        function deferred() {
            let resolve;
            const promise = new Promise((r) => { resolve = r; });
            return { promise, resolve };
        }

        async function flush_microtasks() {
            for (let i = 0; i < 10; i++) await Promise.resolve();
        }

        let exhibit_get;
        let auth_check;
        let reveal_log;

        beforeEach(() => {
            document.body.insertAdjacentHTML(
                'afterbegin',
                '<div id="item-styles-card" class="card" style="display: none;"></div>',
            );

            exhibit_get = deferred();
            auth_check = deferred();
            reveal_log = [];

            vi.spyOn(console, 'info').mockImplementation(() => {});
            globalThis.authModule = {
                get_user_token: () => 'test-token',
                check_auth: vi.fn(() => auth_check.promise),
            };
            globalThis.navModule = { init: vi.fn() };
            globalThis.httpModule = { req: vi.fn(() => exhibit_get.promise) };
            globalThis.endpointsModule.get_exhibits_endpoints = () => ({
                exhibits: { exhibit_records: { endpoints: { get: { endpoint: '/api/v1/exhibits/:exhibit_id' } } } },
            });
            Object.assign(globalThis.helperModule, {
                get_parameter_by_name: () => 'exhibit-uuid-1',
                build_item_style_swatch_options: vi.fn(),
                bind_item_style_theme: vi.fn(),
                /* records how many times the swatches had been built when the cards were revealed */
                show_form: vi.fn(() => {
                    reveal_log.push(globalThis.helperModule.build_item_style_swatch_options.mock.calls.length);
                }),
            });
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        it('requests the presets before the auth check resolves', async () => {
            const init = globalThis.itemsCommonStandardItemFormModule.init();

            expect(globalThis.httpModule.req).toHaveBeenCalledTimes(1);
            expect(globalThis.httpModule.req.mock.calls[0][0].url).toBe('/api/v1/exhibits/exhibit-uuid-1');
            expect(globalThis.authModule.check_auth).toHaveBeenCalledWith('test-token');

            exhibit_get.resolve(PRESET_RESPONSE);
            auth_check.resolve(true);
            await init;
        });

        it('makes wait_for_styles wait for the fetch while the auth check is still pending', async () => {
            const init = globalThis.itemsCommonStandardItemFormModule.init();
            let waited = false;
            const wait = globalThis.itemsCommonStandardItemFormModule.wait_for_styles()
                .then(() => { waited = true; });

            await flush_microtasks();
            expect(waited).toBe(false);

            exhibit_get.resolve(PRESET_RESPONSE);
            await wait;
            expect(globalThis.helperModule.build_item_style_swatch_options).toHaveBeenCalledTimes(1);

            auth_check.resolve(true);
            await init;
        });

        it('reveals the form only after the preset swatches are built', async () => {
            const init = globalThis.itemsCommonStandardItemFormModule.init();
            auth_check.resolve(true);

            await flush_microtasks();
            expect(globalThis.navModule.init).toHaveBeenCalledTimes(1);
            expect(globalThis.helperModule.show_form).not.toHaveBeenCalled();

            exhibit_get.resolve(PRESET_RESPONSE);
            await init;

            expect(reveal_log).toEqual([1]);
            expect(globalThis.domModule.set_alert).not.toHaveBeenCalled();
        });

        it('reveals the form without the swatches after 1500 ms when the presets request hangs', async () => {
            vi.useFakeTimers();
            const init = globalThis.itemsCommonStandardItemFormModule.init();
            auth_check.resolve(true);
            await flush_microtasks();

            await vi.advanceTimersByTimeAsync(1499);
            expect(globalThis.helperModule.show_form).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(1);
            await init;
            expect(reveal_log).toEqual([0]);

            /* settle the hung request so no pending promise leaks into later tests */
            exhibit_get.resolve({ status: 500 });
            await globalThis.itemsCommonStandardItemFormModule.wait_for_styles();
        });

        it('does not wait for the presets on a page without a Styles card (details pages)', async () => {
            document.getElementById('item-styles-card').remove();

            const init = globalThis.itemsCommonStandardItemFormModule.init();
            auth_check.resolve(true);
            await init;

            expect(globalThis.helperModule.show_form).toHaveBeenCalledTimes(1);

            exhibit_get.resolve(PRESET_RESPONSE);
            await globalThis.itemsCommonStandardItemFormModule.wait_for_styles();
        });
    });
});
