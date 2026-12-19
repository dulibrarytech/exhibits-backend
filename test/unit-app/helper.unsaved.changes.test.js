// @vitest-environment jsdom

'use strict';

const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const MODULE_PATH = resolve(__dirname, '../../public/app/utils/helper.module.js');

function load_fresh_helper() {
    const src = readFileSync(MODULE_PATH, 'utf8');
    const patched = src.replace(/^const\s+helperModule\s*=/m, 'globalThis.helperModule =');
    (0, eval)(patched);
    return globalThis.helperModule;
}

function build_page() {
    document.body.innerHTML = `
        <input type="text" id="title" value="">
        <input type="hidden" id="media-uuid" value="">
        <select id="margins">
            <option value="small">Small</option>
            <option value="medium" selected>Medium</option>
        </select>
        <input type="checkbox" id="is-featured">
        <textarea id="description"></textarea>
        <div id="item-text-input" data-rte="full"></div>
        <div class="modal" id="media-picker-modal">
            <input type="text" id="picker-search" value="">
        </div>
    `;
}

describe('helperModule.has_unsaved_changes', () => {

    let helper;
    let editor_html;

    beforeAll(() => {
        const createDOMPurify = require('dompurify');
        globalThis.DOMPurify = createDOMPurify(window);
    });

    beforeEach(() => {
        build_page();
        editor_html = { 'item-text-input': '<p>Saved text</p>' };
        globalThis.rteModule = { get_html: id => editor_html[id] ?? '' };
        helper = load_fresh_helper();
    });

    afterEach(() => {
        delete globalThis.rteModule;
    });

    it('reports nothing before the user first clicks or presses a key', () => {
        document.querySelector('#title').value = 'Filled in by the page';

        expect(helper.has_unsaved_changes()).toBe(false);
    });

    it('does not start tracking on a click or key press made by a script', () => {
        document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        document.dispatchEvent(new Event('keydown', { bubbles: true }));
        document.dispatchEvent(new Event('beforeinput', { bubbles: true }));
        document.querySelector('#title').value = 'Filled in by the page';

        expect(helper.has_unsaved_changes()).toBe(false);
    });

    it('reports nothing when the fields still match the last save', () => {
        helper.mark_form_saved();

        expect(helper.has_unsaved_changes()).toBe(false);
    });

    it('reports typed text, and nothing once it is typed back', () => {
        helper.mark_form_saved();

        document.querySelector('#title').value = 'New title';
        expect(helper.has_unsaved_changes()).toBe(true);

        document.querySelector('#title').value = '';
        expect(helper.has_unsaved_changes()).toBe(false);
    });

    it('reports a changed dropdown', () => {
        helper.mark_form_saved();

        document.querySelector('#margins').value = 'small';

        expect(helper.has_unsaved_changes()).toBe(true);
    });

    it('reports a ticked checkbox', () => {
        helper.mark_form_saved();

        document.querySelector('#is-featured').checked = true;

        expect(helper.has_unsaved_changes()).toBe(true);
    });

    it('reports a changed hidden field, as when media is picked or removed', () => {
        helper.mark_form_saved();

        document.querySelector('#media-uuid').value = 'a1b2c3';

        expect(helper.has_unsaved_changes()).toBe(true);
    });

    it('reports a change made in a text editor', () => {
        helper.mark_form_saved();

        editor_html['item-text-input'] = '<p><strong>Saved</strong> text</p>';

        expect(helper.has_unsaved_changes()).toBe(true);
    });

    it('ignores fields inside a pop-up window', () => {
        helper.mark_form_saved();

        document.querySelector('#picker-search').value = 'train';

        expect(helper.has_unsaved_changes()).toBe(false);
    });

    it('reports nothing after a save that follows a change', () => {
        helper.mark_form_saved();
        document.querySelector('#title').value = 'New title';

        helper.mark_form_saved();

        expect(helper.has_unsaved_changes()).toBe(false);
    });

    it('works on a page without text editors', () => {
        delete globalThis.rteModule;
        helper = load_fresh_helper();
        helper.mark_form_saved();

        document.querySelector('#description').value = 'More detail';

        expect(helper.has_unsaved_changes()).toBe(true);
    });
});
