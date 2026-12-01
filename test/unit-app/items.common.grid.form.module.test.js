// @vitest-environment jsdom
//
// Unit tests for public/app/grid-items/items.common.grid.form.module.js.
//
// Covers the three public methods that have observable behavior outside
// of init() — get_common_grid_form_fields, set_item_style, wait_for_styles.
// init() and the closure-private fetch_and_populate_styles are async/http-
// bound and belong in integration coverage.

'use strict';

const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const MODULE_PATH = resolve(
    __dirname,
    '../../public/app/grid-items/items.common.grid.form.module.js',
);

function build_form() {
    document.body.innerHTML = `
        <div id="message"></div>
        <input type="text" id="grid-text-input" />
        <input type="text" id="grid-internal-name-input" value="Staff grid name" />
        <select id="grid-columns">
            <option value="2">2</option>
            <option value="3">3</option>
            <option value="4" selected>4</option>
        </select>
        <small id="grid-columns-hint">Select the number of columns to display (2–4).</small>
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
            <label class="item-style-option"><input type="radio" name="styles" id="item-style-none" value="" checked> None</label>
            <label class="item-style-option"><input type="radio" name="styles" id="item-style-item1" value="item1"> Item Style 1</label>
            <label class="item-style-option"><input type="radio" name="styles" id="item-style-item2" value="item2"> Item Style 2</label>
            <label class="item-style-option"><input type="radio" name="styles" id="item-style-item3" value="item3"> Item Style 3</label>
            <label class="item-style-option"><input type="radio" name="styles" id="item-style-item4" value="item4"> Item Style 4</label>
        </div>
    `;
}

function set_value(selector, value) {
    document.querySelector(selector).value = value;
}

// Select a style preset by checking its radio (mirrors the swatch chooser that
// replaced the old <select>). Enforces radio-group exclusivity, which jsdom
// does not apply to programmatic .checked changes.
function select_style(value) {
    document.querySelectorAll('input[name="styles"]').forEach((radio) => {
        radio.checked = radio.value === value;
    });
}

describe('itemsCommonStandardGridFormModule', () => {

    beforeAll(() => {
        const src = readFileSync(MODULE_PATH, 'utf8');
        const patched = src.replace(
            /^const\s+itemsCommonStandardGridFormModule\s*=/m,
            'globalThis.itemsCommonStandardGridFormModule =',
        );
        // eslint-disable-next-line no-eval
        (0, eval)(patched);
    });

    beforeEach(() => {
        // Rich text fields read through rteModule; back the stub with the
        // same DOM elements the fixtures populate via .value.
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
        // The methods reach for domModule.set_alert when reporting validation
        // failures, and for set_field_error / clear_field_error (added in
        // Phase 3b) to associate the error message with the offending input
        // via aria-invalid + aria-describedby. All stubbed per-test so we
        // can assert calls.
        globalThis.domModule = {
            set_alert: vi.fn(),
            set_field_error: vi.fn(),
            clear_field_error: vi.fn(),
        };
        // The style-preset chooser (swatch radios) is read via
        // helperModule.get_checked_radio_button and written via
        // check_item_style_option. Stub both to mirror the real
        // helper.module implementations.
        globalThis.helperModule = {
            get_checked_radio_button: (radios) => {
                if (!radios || !radios.length) return null;
                const checked = Array.from(radios).find((b) => b && b.checked);
                if (!checked) return null;
                const v = String(checked.value);
                return v === '' || v === 'undefined' ? null : v;
            },
            check_item_style_option: (value) => {
                const radios = document.getElementsByName('styles');
                if (!radios || !radios.length) return;
                const target = value || '';
                for (const r of radios) { if (r.value === target) { r.checked = true; return; } }
                for (const r of radios) { if (r.value === '') { r.checked = true; return; } }
            },
        };
        build_form();
    });

    describe('get_common_grid_form_fields', () => {

        it('defaults to 4 columns when the form is untouched', () => {
            const result = globalThis.itemsCommonStandardGridFormModule
                .get_common_grid_form_fields();

            expect(result).toMatchObject({ columns: '4' });
        });

        it('returns false and shows an alert when a legacy record left no option selected', () => {
            // The only empty-selection state: a legacy out-of-range value
            // inserted the disabled placeholder via set_grid_columns.
            globalThis.itemsCommonStandardGridFormModule.set_grid_columns(6);

            const result = globalThis.itemsCommonStandardGridFormModule
                .get_common_grid_form_fields();

            expect(result).toBe(false);
            expect(globalThis.domModule.set_alert).toHaveBeenCalledWith(
                document.querySelector('#message'),
                'danger',
                'Please select the number of columns',
            );
        });

        it('returns false when columns is outside the allowed set (2-4)', () => {
            // The real <select> only offers 2/3/4; a rogue option simulates a
            // tampered DOM (dev tools) or a stale cached form.
            for (const bad of ['1', '5', '12', 'abc']) {
                build_form();
                const rogue = document.createElement('option');
                rogue.value = bad;
                document.querySelector('#grid-columns').appendChild(rogue);
                set_value('#grid-columns', bad);

                const result = globalThis.itemsCommonStandardGridFormModule
                    .get_common_grid_form_fields();

                expect(result, `expected '${bad}' to be rejected`).toBe(false);
            }
            expect(globalThis.domModule.set_alert).toHaveBeenCalledWith(
                expect.anything(),
                'danger',
                'Please select 2, 3, or 4 columns',
            );
        });

        it('accepts every value the dropdown offers (2, 3, 4)', () => {
            for (const good of ['2', '3', '4']) {
                build_form();
                set_value('#grid-columns', good);

                const result = globalThis.itemsCommonStandardGridFormModule
                    .get_common_grid_form_fields();

                expect(result, `expected '${good}' to be accepted`).toMatchObject({ columns: good });
            }
        });

        it('returns the assembled grid object on a fully valid form', () => {
            set_value('#grid-text-input', 'Some grid copy');
            set_value('#grid-columns', '4');
            set_value('#margins', 'large');
            set_value('#text-align', 'center');
            select_style('item2');

            const result = globalThis.itemsCommonStandardGridFormModule
                .get_common_grid_form_fields();

            expect(result).toEqual({
                text: 'Some grid copy',
                internal_name: 'Staff grid name',
                columns: '4',
                styles: 'item2',
                margins: 'large',
                text_alignment: 'center',
            });
        });

        it('returns false and flags the field when internal name is empty', () => {
            for (const empty of ['', '   ', '\t\n']) {
                build_form();
                set_value('#grid-internal-name-input', empty);

                const result = globalThis.itemsCommonStandardGridFormModule
                    .get_common_grid_form_fields();

                expect(result, `expected '${JSON.stringify(empty)}' to be rejected`).toBe(false);
            }
            expect(globalThis.domModule.set_alert).toHaveBeenCalledWith(
                expect.anything(),
                'danger',
                'Please enter an internal name',
            );
            expect(globalThis.domModule.set_field_error).toHaveBeenCalledWith(
                '#grid-internal-name-input',
                'grid-internal-name-input-error',
                'Please enter an internal name',
            );
        });

        it('trims surrounding whitespace from internal name', () => {
            set_value('#grid-internal-name-input', '  Homesteading grid  ');

            const result = globalThis.itemsCommonStandardGridFormModule
                .get_common_grid_form_fields();

            expect(result.internal_name).toBe('Homesteading grid');
        });

        it('serializes columns as a string (server coerces to number)', () => {
            set_value('#grid-columns', '2');

            const result = globalThis.itemsCommonStandardGridFormModule
                .get_common_grid_form_fields();

            expect(typeof result.columns).toBe('string');
            expect(result.columns).toBe('2');
        });

        it('sets styles to null when no preset is selected (empty option)', () => {
            set_value('#grid-columns', '3');
            select_style('');

            const result = globalThis.itemsCommonStandardGridFormModule
                .get_common_grid_form_fields();

            expect(result.styles).toBeNull();
        });

        it('trims surrounding whitespace from text', () => {
            set_value('#grid-text-input', '\tspacey text\n');
            set_value('#grid-columns', '3');

            const result = globalThis.itemsCommonStandardGridFormModule
                .get_common_grid_form_fields();

            expect(result.text).toBe('spacey text');
        });

        it('returns false and renders an alert when an unexpected error is thrown', () => {
            // Force the rich text read to throw after the form is in the DOM
            globalThis.rteModule.get_html = vi.fn(() => {
                throw new Error('boom');
            });

            const result = globalThis.itemsCommonStandardGridFormModule
                .get_common_grid_form_fields();

            expect(result).toBe(false);
            expect(console.error).toHaveBeenCalled();
            expect(globalThis.domModule.set_alert).toHaveBeenCalledWith(
                expect.anything(),
                'danger',
                'boom',
            );
        });
    });

    describe('set_item_style', () => {

        it('checks the radio that matches the saved key', () => {
            globalThis.itemsCommonStandardGridFormModule.set_item_style('item2');

            expect(document.querySelector('#item-style-item2').checked).toBe(true);
        });

        it('falls back to "None" when the saved key has no matching option', () => {
            globalThis.itemsCommonStandardGridFormModule.set_item_style('item999');

            expect(document.querySelector('#item-style-none').checked).toBe(true);
        });

        it('is a no-op when the style options are missing', () => {
            document.getElementById('item-style-options').remove();
            expect(() =>
                globalThis.itemsCommonStandardGridFormModule.set_item_style('item1'),
            ).not.toThrow();
        });

        it('selects "None" when styles_value is falsy', () => {
            expect(() => {
                globalThis.itemsCommonStandardGridFormModule.set_item_style(null);
                globalThis.itemsCommonStandardGridFormModule.set_item_style('');
                globalThis.itemsCommonStandardGridFormModule.set_item_style(undefined);
            }).not.toThrow();
            expect(document.querySelector('#item-style-none').checked).toBe(true);
        });
    });

    describe('set_grid_columns', () => {

        it('selects the saved value when it is one of the allowed options', () => {
            globalThis.itemsCommonStandardGridFormModule.set_grid_columns(3);

            expect(document.querySelector('#grid-columns').value).toBe('3');
        });

        it('accepts string values (record.columns may arrive either way)', () => {
            globalThis.itemsCommonStandardGridFormModule.set_grid_columns('2');

            expect(document.querySelector('#grid-columns').value).toBe('2');
        });

        it('inserts a disabled placeholder and explains via the hint for legacy values', () => {
            globalThis.itemsCommonStandardGridFormModule.set_grid_columns(6);

            const select_el = document.querySelector('#grid-columns');
            const placeholder_el = select_el.querySelector('option[value=""]');

            expect(select_el.value).toBe('');
            expect(placeholder_el).not.toBeNull();
            expect(placeholder_el.disabled).toBe(true);
            expect(placeholder_el.selected).toBe(true);
            expect(document.querySelector('#grid-columns-hint').textContent)
                .toMatch(/saved with 6 columns.*no longer supported/i);
        });

        it('does not duplicate the placeholder when called twice for legacy values', () => {
            globalThis.itemsCommonStandardGridFormModule.set_grid_columns(6);
            globalThis.itemsCommonStandardGridFormModule.set_grid_columns(5);

            const placeholders = document.querySelectorAll('#grid-columns option[value=""]');

            expect(placeholders.length).toBe(1);
            expect(document.querySelector('#grid-columns-hint').textContent)
                .toMatch(/saved with 5 columns/i);
        });

        it('keeps the default selection and hint when columns is null', () => {
            const default_hint = document.querySelector('#grid-columns-hint').textContent;

            globalThis.itemsCommonStandardGridFormModule.set_grid_columns(null);

            expect(document.querySelector('#grid-columns').value).toBe('4');
            expect(document.querySelector('#grid-columns option[value=""]')).toBeNull();
            expect(document.querySelector('#grid-columns-hint').textContent).toBe(default_hint);
        });

        it('is a no-op when the select is missing from the DOM', () => {
            document.getElementById('grid-columns').remove();

            expect(() =>
                globalThis.itemsCommonStandardGridFormModule.set_grid_columns(3),
            ).not.toThrow();
        });
    });

    describe('wait_for_styles', () => {

        it('resolves immediately when no fetch is in flight', async () => {
            // styles_promise is closure-private and starts as null. Until
            // init() kicks off fetch_and_populate_styles, wait_for_styles()
            // falls through to Promise.resolve().
            await expect(
                globalThis.itemsCommonStandardGridFormModule.wait_for_styles(),
            ).resolves.toBeUndefined();
        });

        it('returns a thenable each time it is called', () => {
            const p1 = globalThis.itemsCommonStandardGridFormModule.wait_for_styles();
            const p2 = globalThis.itemsCommonStandardGridFormModule.wait_for_styles();
            expect(typeof p1.then).toBe('function');
            expect(typeof p2.then).toBe('function');
        });
    });
});
