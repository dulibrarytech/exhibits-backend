// @vitest-environment jsdom
//
// Unit tests for public/app/timeline-items/items.common.vertical.timeline.form.module.js.
//
// Mirrors items.common.grid.form.module.test.js: covers the public
// methods with observable behavior outside init() —
// get_common_timeline_form_fields, set_item_style, wait_for_styles.
// init() and fetch_and_populate_styles are async/http-bound and belong
// in integration coverage.

'use strict';

const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const MODULE_PATH = resolve(
    __dirname,
    '../../public/app/timeline-items/items.common.vertical.timeline.form.module.js',
);
const HELPER_PATH = resolve(__dirname, '../../public/app/utils/helper.module.js');

function build_form() {
    document.body.innerHTML = `
        <div id="message"></div>
        <input type="text" id="timeline-text-input" />
        <input type="text" id="timeline-internal-name-input" value="Staff timeline name" />
        <select id="timeline-orientation">
            <option value="vertical" selected>Vertical</option>
            <option value="horizontal">Horizontal</option>
        </select>
        <select id="margins">
            <option value="small">Small</option>
            <option value="medium" selected>Medium</option>
            <option value="large">Large</option>
        </select>
        <select id="text-align">
            <option value="left" selected>Left</option>
            <option value="center">Center</option>
            <option value="right">Right</option>
        </select>
        <div id="item-style-options" role="radiogroup">
            <label class="item-style-option"><input type="radio" name="styles" id="item-style-item1" value="item1" checked> Item Style 1</label>
            <label class="item-style-option"><input type="radio" name="styles" id="item-style-item2" value="item2"> Item Style 2</label>
        </div>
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

describe('itemsCommonVerticalTimelineFormModule', () => {

    beforeAll(() => {
        const helper_src = readFileSync(HELPER_PATH, 'utf8');
        (0, eval)(helper_src.replace(/^const\s+helperModule\s*=/m, 'globalThis.helperModule ='));
        const src = readFileSync(MODULE_PATH, 'utf8');
        const patched = src.replace(
            /^const\s+itemsCommonVerticalTimelineFormModule\s*=/m,
            'globalThis.itemsCommonVerticalTimelineFormModule =',
        );
        // eslint-disable-next-line no-eval
        (0, eval)(patched);
    });

    beforeEach(() => {
        globalThis.rteModule = {
            get_html: (id) => document.getElementById(id)?.value ?? '',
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
        build_form();
    });

    describe('get_common_timeline_form_fields', () => {

        it('returns the assembled timeline object on a fully valid form', () => {
            set_value('#timeline-text-input', 'Timeline copy');
            set_value('#margins', 'large');
            set_value('#text-align', 'center');
            select_style('item2');

            const result = globalThis.itemsCommonVerticalTimelineFormModule
                .get_common_timeline_form_fields();

            expect(result).toEqual({
                text: 'Timeline copy',
                internal_name: 'Staff timeline name',
                orientation: 'vertical',
                styles: 'item2',
                margins: 'large',
                text_alignment: 'center',
            });
        });

        it('returns the orientation chosen in the dropdown', () => {
            set_value('#timeline-orientation', 'horizontal');

            const result = globalThis.itemsCommonVerticalTimelineFormModule
                .get_common_timeline_form_fields();

            expect(result.orientation).toBe('horizontal');
        });

        it('returns a blank orientation when the page has no orientation dropdown', () => {
            document.querySelector('#timeline-orientation').remove();

            const result = globalThis.itemsCommonVerticalTimelineFormModule
                .get_common_timeline_form_fields();

            expect(result.orientation).toBe('');
        });

        it('returns false and flags the field when internal name is empty', () => {
            for (const empty of ['', '   ', '\t\n']) {
                build_form();
                set_value('#timeline-internal-name-input', empty);

                const result = globalThis.itemsCommonVerticalTimelineFormModule
                    .get_common_timeline_form_fields();

                expect(result, `expected '${JSON.stringify(empty)}' to be rejected`).toBe(false);
            }
            expect(globalThis.domModule.set_alert).toHaveBeenCalledWith(
                document.querySelector('#message'),
                'danger',
                'Please enter an internal name',
            );
            expect(globalThis.domModule.set_field_error).toHaveBeenCalledWith(
                '#timeline-internal-name-input',
                'timeline-internal-name-input-error',
                'Please enter an internal name',
            );
        });

        it('clears prior internal-name field errors before validating', () => {
            globalThis.itemsCommonVerticalTimelineFormModule
                .get_common_timeline_form_fields();

            expect(globalThis.domModule.clear_field_error).toHaveBeenCalledWith(
                '#timeline-internal-name-input',
                'timeline-internal-name-input-error',
            );
        });

        it('trims surrounding whitespace from internal name', () => {
            set_value('#timeline-internal-name-input', '  Homesteading timeline  ');

            const result = globalThis.itemsCommonVerticalTimelineFormModule
                .get_common_timeline_form_fields();

            expect(result.internal_name).toBe('Homesteading timeline');
        });

        it('allows empty timeline text (text is optional)', () => {
            set_value('#timeline-text-input', '');

            const result = globalThis.itemsCommonVerticalTimelineFormModule
                .get_common_timeline_form_fields();

            expect(result).not.toBe(false);
            expect(result.text).toBe('');
        });

        it('sets styles to null when the exhibit has no style presets', () => {
            document.getElementById('item-style-options').innerHTML = '';

            const result = globalThis.itemsCommonVerticalTimelineFormModule
                .get_common_timeline_form_fields();

            expect(result.styles).toBeNull();
        });

        it('refuses to save and asks for a style when the exhibit has presets but none is picked', () => {
            select_style('');

            const result = globalThis.itemsCommonVerticalTimelineFormModule
                .get_common_timeline_form_fields();

            expect(result).toBe(false);
            expect(globalThis.domModule.set_alert).toHaveBeenCalledWith(
                document.querySelector('#message'), 'danger', 'Please select item style',
            );
            expect(globalThis.domModule.set_field_error).toHaveBeenCalledWith(
                '#item-style-options', 'item-style-options-error', 'Please select item style',
            );
        });

        it('returns false and renders an inline alert when an unexpected error is thrown', () => {
            globalThis.rteModule.get_html = vi.fn(() => {
                throw new Error('boom');
            });

            const result = globalThis.itemsCommonVerticalTimelineFormModule
                .get_common_timeline_form_fields();

            expect(result).toBe(false);
            expect(console.error).toHaveBeenCalled();
            expect(document.querySelector('#message').innerHTML).toContain('boom');
        });
    });

    describe('set_item_style', () => {

        it('checks the radio that matches the saved key', () => {
            globalThis.itemsCommonVerticalTimelineFormModule.set_item_style('item2');

            expect(document.querySelector('#item-style-item2').checked).toBe(true);
        });

        it('clears the choice when the saved key has no matching option', () => {
            select_style('item2');

            globalThis.itemsCommonVerticalTimelineFormModule.set_item_style('item999');

            expect(document.querySelector('input[name="styles"]:checked')).toBeNull();
        });

        it('clears the choice when styles_value is falsy', () => {
            for (const falsy of [null, '']) {
                select_style('item2');

                globalThis.itemsCommonVerticalTimelineFormModule.set_item_style(falsy);

                expect(
                    document.querySelector('input[name="styles"]:checked'),
                    `expected ${JSON.stringify(falsy)} to clear the choice`,
                ).toBeNull();
            }
        });
    });

    describe('wait_for_styles', () => {

        it('resolves immediately when no fetch is in flight', async () => {
            await expect(
                globalThis.itemsCommonVerticalTimelineFormModule.wait_for_styles(),
            ).resolves.toBeUndefined();
        });

        it('returns a thenable each time it is called', () => {
            const p1 = globalThis.itemsCommonVerticalTimelineFormModule.wait_for_styles();
            expect(typeof p1.then).toBe('function');
        });
    });
});
