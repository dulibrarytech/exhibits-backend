// @vitest-environment jsdom

'use strict';

const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const MODULE_PATH = resolve(__dirname, '../../public/app/utils/dom.module.js');

describe('domModule.set_alert once the session has expired', () => {

    let target;

    beforeAll(() => {
        const createDOMPurify = require('dompurify');
        globalThis.DOMPurify = createDOMPurify(window);
        const src = readFileSync(MODULE_PATH, 'utf8');
        (0, eval)(src.replace(/^const\s+domModule\s*=/m, 'globalThis.domModule ='));
    });

    beforeEach(() => {
        document.body.innerHTML = '<div id="target"><p>Earlier message</p></div>';
        target = document.querySelector('#target');
    });

    afterEach(() => {
        delete globalThis.authModule;
    });

    it('shows the alert and says so while the session is good', () => {
        globalThis.authModule = { is_session_expired: () => false };

        expect(domModule.set_alert(target, 'danger', 'Something failed')).toBe(true);
        expect(target.textContent).toContain('Something failed');
    });

    it('still works on pages without the sign-in module', () => {
        expect(domModule.set_alert('#target', 'danger', 'Something failed')).toBe(true);
        expect(target.textContent).toContain('Something failed');
    });

    it.each(['danger', 'warning', undefined])('holds back a %s alert and leaves the area as it was', (type) => {
        globalThis.authModule = { is_session_expired: () => true };

        expect(domModule.set_alert(target, type, 'Unauthorized request')).toBe(false);
        expect(target.innerHTML).toBe('<p>Earlier message</p>');
    });

    it.each(['success', 'info'])('still shows a %s alert', (type) => {
        globalThis.authModule = { is_session_expired: () => true };

        expect(domModule.set_alert(target, type, 'Done')).toBe(true);
        expect(target.textContent).toContain('Done');
    });

    it('says nothing was shown when the area is missing', () => {
        expect(domModule.set_alert('#missing', 'danger', 'Something failed')).toBe(false);
    });
});
