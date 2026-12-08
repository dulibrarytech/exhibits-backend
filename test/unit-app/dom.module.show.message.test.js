// @vitest-environment jsdom

'use strict';

const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const MODULE_PATH = resolve(__dirname, '../../public/app/utils/dom.module.js');

const text_of = (selector) => document.querySelector(selector).textContent.trim();
const alert_in = (selector) => document.querySelector(`${selector} .alert`);

describe('domModule.show_message', () => {

    beforeAll(() => {
        const createDOMPurify = require('dompurify');
        globalThis.DOMPurify = createDOMPurify(window);
        const src = readFileSync(MODULE_PATH, 'utf8');
        (0, eval)(src.replace(/^const\s+domModule\s*=/m, 'globalThis.domModule ='));
    });

    beforeEach(() => {
        vi.useFakeTimers();
        document.body.innerHTML = '<div id="message"></div><div id="list-message"></div>';
        globalThis.authModule = { is_session_expired: () => false };
    });

    afterEach(() => {
        vi.useRealTimers();
        delete globalThis.authModule;
    });

    it('writes the message where it is told, by selector or by element', () => {
        domModule.show_message('#list-message', 'warning', 'About the list');
        domModule.show_message(document.querySelector('#message'), 'danger', 'About the page');

        expect(text_of('#list-message')).toBe('About the list');
        expect(alert_in('#list-message').classList.contains('alert-warning')).toBe(true);
        expect(text_of('#message')).toBe('About the page');
        expect(alert_in('#message').classList.contains('alert-danger')).toBe(true);
    });

    it('removes a message after the time it is given and leaves the others', () => {
        domModule.show_message('#list-message', 'success', 'Saved', 3000);
        domModule.show_message('#message', 'danger', 'Stays');

        vi.advanceTimersByTime(2999);
        expect(text_of('#list-message')).toBe('Saved');

        vi.advanceTimersByTime(1);
        expect(text_of('#list-message')).toBe('');

        vi.advanceTimersByTime(60000);
        expect(text_of('#message')).toBe('Stays');
    });

    it('does not let a message that was held back cancel the removal of an earlier one', () => {
        domModule.show_message('#list-message', 'success', 'Saved', 3000);
        globalThis.authModule = { is_session_expired: () => true };
        domModule.show_message('#list-message', 'danger', 'Held back');

        expect(text_of('#list-message')).toBe('Saved');

        vi.advanceTimersByTime(3000);

        expect(text_of('#list-message')).toBe('');
    });

    it('does not let an earlier message take a later one away with it', () => {
        domModule.show_message('#list-message', 'success', 'First', 3000);
        vi.advanceTimersByTime(1000);
        domModule.show_message('#list-message', 'warning', 'Second');

        vi.advanceTimersByTime(5000);

        expect(text_of('#list-message')).toBe('Second');
    });

    it('does not let an earlier message take away a later one written by set_alert', () => {
        domModule.show_message('#message', 'success', 'Timeline record updated', 3000);
        vi.advanceTimersByTime(1000);
        domModule.set_alert('#message', 'danger', 'Please enter an internal name');

        vi.advanceTimersByTime(5000);

        expect(text_of('#message')).toBe('Please enter an internal name');
    });

    it('still removes a message when a later one is shown somewhere else', () => {
        domModule.show_message('#list-message', 'success', 'About the list', 3000);
        domModule.show_message('#message', 'danger', 'About the page');

        vi.advanceTimersByTime(3000);

        expect(text_of('#list-message')).toBe('');
        expect(text_of('#message')).toBe('About the page');
    });

    it('does nothing when the place for the message is missing', () => {
        document.body.innerHTML = '';

        expect(() => domModule.show_message('#list-message', 'danger', 'Nowhere to go')).not.toThrow();
        expect(() => domModule.show_message(null, 'danger', 'Nowhere to go')).not.toThrow();
    });
});
