// @vitest-environment jsdom

'use strict';

const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const MODULE_PATH = resolve(__dirname, '../../public/app/utils/auth.module.js');
const SOURCE = readFileSync(MODULE_PATH, 'utf8').replace(/^const\s+authModule\s*=/m, 'globalThis.authModule =');
const GRID_PAGE = '/exhibits-dashboard/items/grid/items?exhibit_id=e1&grid_id=g1';
const PLAIN_TEXT = 'Your session has expired. Sign in again to continue.';
const UNSAVED_TEXT = 'Your session has expired, so your changes were not saved.';
const HINT_TEXT = 'Copy any text you want to keep, then sign in again.';

function make_storage(entries = {}) {
    const map = new Map(Object.entries(entries));
    return {
        getItem: (key) => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => { map.set(key, String(value)); },
        removeItem: (key) => { map.delete(key); },
    };
}

function jwt(claims) {
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}.signature`;
}

function store_token(token) {
    window.sessionStorage.setItem('exhibits_token', JSON.stringify({ token: token }));
}

function click(link) {
    let was_prevented = null;
    const record = (event) => {
        was_prevented = event.defaultPrevented;
        event.preventDefault();
    };
    link.addEventListener('click', record);
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    link.removeEventListener('click', record);
    return was_prevented;
}

const page_notice = () => document.querySelector('main > .session-notice');
const modal_notice = (selector = '.modal') => document.querySelector(`${selector} .modal-body > .session-notice`);

describe('authModule session expiry', () => {

    beforeEach(() => {
        Object.defineProperty(window, 'sessionStorage', { configurable: true, value: make_storage() });
        Object.defineProperty(window, 'localStorage', { configurable: true, value: make_storage() });
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
        globalThis.endpointsModule = {
            get_app_path: () => '/exhibits-dashboard',
            init: () => ({}),
        };
        (0, eval)(SOURCE);
        vi.spyOn(console, 'error').mockImplementation(() => {});
        window.history.replaceState({}, '', `${GRID_PAGE}&t=old-token`);
        window.confirm = vi.fn(() => true);
        document.body.innerHTML = '<main id="main"><div id="message"></div><h1>Grid</h1></main>';
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('session_expired', () => {

        it('is not set until a session expires', () => {
            expect(authModule.is_session_expired()).toBe(false);

            authModule.session_expired();

            expect(authModule.is_session_expired()).toBe(true);
        });

        it('shows one notice at the top of the page with a Sign in link', () => {
            document.body.insertAdjacentHTML('afterbegin', '<nav class="fixed-top"></nav>');
            document.querySelector('nav').getBoundingClientRect = () => ({ height: 52 });

            authModule.session_expired();
            const shown = page_notice().firstChild;
            authModule.session_expired();

            const notice = page_notice();
            const link = notice.querySelector('a');

            expect(document.querySelectorAll('.session-notice')).toHaveLength(1);
            expect(document.querySelector('main').firstElementChild).toBe(notice);
            expect(notice.firstChild).toBe(shown);
            expect(notice.querySelector('[role="alert"]').textContent).toContain(PLAIN_TEXT);
            expect(link.textContent.trim()).toBe('Sign in');
            expect(link.getAttribute('href')).toBe('/exhibits-dashboard/auth/login');
            expect(notice.style.position).toBe('sticky');
            expect(notice.style.top).toBe('52px');
        });

        it('sticks to the very top on a page without a header', () => {
            authModule.session_expired();

            expect(page_notice().style.top).toBe('0px');
        });

        it('also shows it at the top of an open pop-up', () => {
            document.body.insertAdjacentHTML('beforeend',
                '<div class="modal show"><div class="modal-body"><div id="popup-message"></div><input></div></div>');

            authModule.session_expired();

            const notice = modal_notice();

            expect(document.querySelector('.modal-body').firstElementChild).toBe(notice);
            expect(notice.textContent).toContain(PLAIN_TEXT);
            expect(notice.textContent).not.toContain(UNSAVED_TEXT);
        });

        it('leaves closed pop-ups alone', () => {
            document.body.insertAdjacentHTML('beforeend', '<div class="modal"><div class="modal-body"></div></div>');

            authModule.session_expired();

            expect(modal_notice()).toBeNull();
            expect(page_notice()).not.toBeNull();
        });

        it('says the changes were not saved when the open pop-up has unsaved changes', () => {
            document.body.insertAdjacentHTML('beforeend', '<div class="modal show"><div class="modal-body"></div></div>');
            authModule.set_unsaved_check(() => true);

            authModule.session_expired();

            expect(modal_notice().textContent).toContain(UNSAVED_TEXT);
            expect(modal_notice().textContent).toContain(HINT_TEXT);
            expect(page_notice().textContent).toContain(PLAIN_TEXT);
        });

        it('switches to the unsaved wording when changes appear later', () => {
            document.body.insertAdjacentHTML('beforeend', '<div class="modal show"><div class="modal-body"></div></div>');
            let has_changes = false;
            authModule.set_unsaved_check(() => has_changes);

            authModule.session_expired();
            expect(modal_notice().textContent).toContain(PLAIN_TEXT);

            has_changes = true;
            authModule.session_expired();
            expect(modal_notice().textContent).toContain(UNSAVED_TEXT);
        });

        it('uses the pop-up opened last when two are open', () => {
            document.body.insertAdjacentHTML('beforeend',
                '<div id="first" class="modal show"><div class="modal-body"></div></div>'
                + '<div id="second" class="modal show"><div class="modal-body"></div></div>');

            authModule.session_expired();

            expect(modal_notice('#first')).toBeNull();
            expect(modal_notice('#second')).not.toBeNull();
        });

        it('scrolls the pop-up to the top only when the notice first appears', () => {
            document.body.insertAdjacentHTML('beforeend', '<div class="modal show"><div class="modal-body"></div></div>');
            const body = document.querySelector('.modal-body');

            body.scrollTop = 200;
            authModule.session_expired();
            expect(body.scrollTop).toBe(0);

            body.scrollTop = 150;
            authModule.session_expired();
            expect(body.scrollTop).toBe(150);
        });
    });

    describe('Sign in link', () => {

        it('remembers the page, without a sign-in token, and goes to sign in', () => {
            authModule.session_expired();

            const was_prevented = click(page_notice().querySelector('a'));

            expect(was_prevented).toBe(false);
            expect(window.confirm).not.toHaveBeenCalled();
            expect(window.sessionStorage.getItem('exhibits_return_to')).toBe(GRID_PAGE);
        });

        it('asks before leaving unsaved changes and stays when the person cancels', () => {
            authModule.set_unsaved_check(() => true);
            window.confirm = vi.fn(() => false);
            authModule.session_expired();

            const was_prevented = click(page_notice().querySelector('a'));

            expect(window.confirm).toHaveBeenCalledWith('Leave without saving your changes?');
            expect(was_prevented).toBe(true);
            expect(window.sessionStorage.getItem('exhibits_return_to')).toBeNull();
        });

        it('leaves when the person confirms', () => {
            authModule.set_unsaved_check(() => true);
            authModule.session_expired();

            const was_prevented = click(page_notice().querySelector('a'));

            expect(window.confirm).toHaveBeenCalledTimes(1);
            expect(was_prevented).toBe(false);
            expect(window.sessionStorage.getItem('exhibits_return_to')).toBe(GRID_PAGE);
        });
    });

    describe('take_saved_page', () => {

        it('returns the saved dashboard page once', () => {
            window.sessionStorage.setItem('exhibits_return_to', GRID_PAGE);

            expect(authModule.take_saved_page()).toBe(GRID_PAGE);
            expect(window.sessionStorage.getItem('exhibits_return_to')).toBeNull();
            expect(authModule.take_saved_page()).toBeNull();
        });

        it.each([
            '//evil.example/exhibits-dashboard/items',
            'https://evil.example/exhibits-dashboard/items',
            'javascript:alert(1)',
            '/other-app/page',
            '/exhibits-dashboard',
        ])('refuses %s and forgets it', (saved) => {
            window.sessionStorage.setItem('exhibits_return_to', saved);

            expect(authModule.take_saved_page()).toBeNull();
            expect(window.sessionStorage.getItem('exhibits_return_to')).toBeNull();
        });

        it('returns nothing when no page was saved', () => {
            expect(authModule.take_saved_page()).toBeNull();
        });
    });

    describe('when the person comes back to the tab', () => {

        it('shows the notice once the session has ended', () => {
            store_token(jwt({ exp: Math.floor(Date.now() / 1000) - 60 }));

            document.dispatchEvent(new Event('visibilitychange'));

            expect(page_notice().textContent).toContain(PLAIN_TEXT);
            expect(authModule.is_session_expired()).toBe(true);
        });

        it('also checks when the window gets focus again', () => {
            store_token(jwt({ exp: Math.floor(Date.now() / 1000) - 60 }));

            window.dispatchEvent(new Event('focus'));

            expect(page_notice()).not.toBeNull();
        });

        it('stays quiet while the session is still good', () => {
            store_token(jwt({ exp: Math.floor(Date.now() / 1000) + 3600 }));

            document.dispatchEvent(new Event('visibilitychange'));
            window.dispatchEvent(new Event('focus'));

            expect(page_notice()).toBeNull();
            expect(authModule.is_session_expired()).toBe(false);
        });

        it.each([
            ['a token it cannot read', () => store_token('not-a-jwt')],
            ['no token', () => {}],
            ['a token without an end time', () => store_token(jwt({ sub: 'someone' }))],
        ])('stays quiet with %s', (_label, setup) => {
            setup();

            window.dispatchEvent(new Event('focus'));

            expect(page_notice()).toBeNull();
        });

        it('does not check while the tab is hidden', () => {
            store_token(jwt({ exp: Math.floor(Date.now() / 1000) - 60 }));
            Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });

            document.dispatchEvent(new Event('visibilitychange'));

            expect(page_notice()).toBeNull();
        });
    });
});
