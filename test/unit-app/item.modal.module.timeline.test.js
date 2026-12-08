// @vitest-environment jsdom

'use strict';

const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const MODULE_PATH = resolve(__dirname, '../../public/app/item.modal.module.js');
const ITEMS_TEMPLATE = '/exhibits-dashboard/api/v1/exhibits/:exhibit_id/timelines/:timeline_id/items';
const ITEMS_URL = '/exhibits-dashboard/api/v1/exhibits/exhibit-1/timelines/timeline-1/items';
const IDS = { exhibit_id: 'exhibit-1', timeline_id: 'timeline-1', item_id: 'item-1' };

const RECORD = {
    uuid: 'item-1',
    title: 'Gold found',
    item_type: 'text',
    is_published: 1,
    is_locked: 1,
    locked_by_user: 7,
    created_by: 'Ana',
    created: '2026-01-02T03:04:05.000Z',
};

function build_page() {
    document.body.innerHTML = `
        <button type="button" id="opener">Add timeline item</button>
        <div class="modal" id="timeline-item-modal" tabindex="-1">
            <h2 id="timeline-item-modal-label"></h2>
            <button type="button" id="timeline-item-modal-close-btn"></button>
            <div class="modal-body">
                <div id="timeline-item-modal-message"></div>
                <p id="timeline-item-modal-meta"></p>
                <ul id="timeline-item-tabs">
                    <li><button type="button" id="timeline-item-tab-media"></button></li>
                    <li><button type="button" id="timeline-item-tab-text"></button></li>
                </ul>
                <div id="timeline-item-pane-media">
                    <div id="timeline-item-form">
                        <div id="item-media-card">
                            <button type="button" id="pick-item-media-btn"></button>
                            <button type="button" id="pick-thumbnail-btn"></button>
                        </div>
                        <input type="date" id="item-date-input" />
                        <div id="embed-item-group"><input type="checkbox" id="embed-item" /></div>
                    </div>
                </div>
                <div id="timeline-item-pane-text"></div>
            </div>
            <span id="timeline-item-modal-published-note" hidden></span>
            <button type="button" id="timeline-item-unlock-btn" hidden></button>
            <button type="button" id="timeline-item-edit-btn" hidden></button>
            <button type="button" id="timeline-item-save-btn"></button>
            <button type="button" id="timeline-item-cancel-btn">Cancel</button>
        </div>
        <div class="modal" id="media-picker-modal"></div>
    `;
}

function install_jquery() {

    const handlers = [];

    const fire = (target, event) => {
        handlers.filter((entry) => entry.target === target && entry.event === event)
            .forEach((entry) => entry.handler());
    };

    globalThis.$ = (selector) => {

        const target = document.querySelector(selector);

        return {
            on: (event, handler) => {
                handlers.push({ target, event, handler });
            },
            modal: (action) => {
                if (action === 'show') {
                    target.classList.add('show');
                }
                if (action === 'hide' && target.classList.contains('show')) {
                    target.classList.remove('show');
                    fire(target, 'hidden.bs.modal');
                }
            },
            tab: (action) => {
                if (action === 'show') {
                    fire(target, 'show.bs.tab');
                }
            },
        };
    };

    return (selector, event) => fire(document.querySelector(selector), event);
}

const settle = () => new Promise((resolve_tick) => setTimeout(resolve_tick, 0));
const deferred = () => {
    let resolve_reply;
    const promise = new Promise((resolve_promise) => {
        resolve_reply = resolve_promise;
    });
    return { promise, resolve: (value) => resolve_reply(value) };
};
const text_of = (selector) => document.querySelector(selector).textContent;
const is_open = () => document.querySelector('#timeline-item-modal').classList.contains('show');

describe('itemModalModule for a timeline', () => {

    let modal;
    let trigger;
    let form;
    let on_saved;

    beforeEach(() => {
        delete globalThis.itemsCommonGridItemFormModule;
        delete globalThis.itemsCommonContentBlockGridItemFormModule;

        build_page();
        trigger = install_jquery();

        globalThis.endpointsModule = {
            get_exhibits_endpoints: () => ({
                exhibits: {
                    timeline_item_record: { get: { endpoint: `${ITEMS_TEMPLATE}/:item_id` } },
                    timeline_item_records: {
                        post: { endpoint: ITEMS_TEMPLATE },
                        put: { endpoint: `${ITEMS_TEMPLATE}/:item_id` },
                    },
                },
            }),
        };
        globalThis.httpModule = {
            request: vi.fn(async (method) => (method === 'GET'
                ? { status: 200, data: { data: { ...RECORD } } }
                : { status: 201, data: { data: 'new-item' } })),
        };
        globalThis.authModule = {
            get_user_profile_data: () => ({ uid: '7' }),
            get_user_token: () => 'token',
            get_user_role: vi.fn(async () => 'Administrator'),
            has_permissions: vi.fn(async () => true),
            set_unsaved_check: vi.fn(),
        };
        globalThis.lockModule = { release_item: vi.fn(async () => true) };
        globalThis.mediaPickerModule = { init: vi.fn() };
        globalThis.helperModule = {
            format_date: (date) => date.toISOString(),
            get_user_name: () => 'Ana',
            get_owner: () => 12,
        };
        globalThis.rteModule = { set_enabled: vi.fn(), get_html: () => '' };
        globalThis.domModule = {
            on: (selector, event, handler) => document.querySelector(selector)?.addEventListener(event, handler),
            set_alert: (selector, type, text) => {
                document.querySelector(selector).textContent = `${type}: ${text}`;
            },
            empty: (selector) => {
                document.querySelector(selector).textContent = '';
            },
        };

        form = {
            prepare: vi.fn(),
            fill: vi.fn(),
            collect: vi.fn(() => ({ title: 'Gold found', date: '1858-07-01', item_type: 'text', is_published: 'true' })),
            reset: vi.fn(),
            set_message_selector: vi.fn(),
        };
        globalThis.itemsCommonVerticalTimelineItemFormModule = form;

        const src = readFileSync(MODULE_PATH, 'utf8');
        (0, eval)(src.replace(/^const\s+itemModalModule\s*=/m, 'globalThis.itemModalModule ='));
        modal = globalThis.itemModalModule;

        on_saved = vi.fn();
        modal.init({ container: 'timeline', exhibit_id: 'exhibit-1', timeline_id: 'timeline-1', on_saved });
    });

    it('starts on Media with the timeline form, and sends the form messages to the pop-up', () => {
        expect(form.set_message_selector).toHaveBeenCalledWith('#timeline-item-modal-message');
        expect(form.prepare).toHaveBeenCalledWith('media');
        expect(globalThis.mediaPickerModule.init).toHaveBeenCalledTimes(1);
    });

    it('opens an item for editing from the timeline address, with the timeline permission', async () => {
        expect(await modal.open_edit('item-1', 'text')).toBe(true);

        expect(globalThis.authModule.has_permissions).toHaveBeenCalledWith(
            ['update_item', 'update_any_item'], 'timeline_item', 'exhibit-1', 'item-1',
        );
        expect(globalThis.httpModule.request).toHaveBeenCalledWith('GET', `${ITEMS_URL}/item-1?type=edit&uid=7`);
        expect(form.fill).toHaveBeenCalledWith(expect.objectContaining({ uuid: 'item-1' }), 'text');
        expect(text_of('#timeline-item-modal-label')).toBe('Edit timeline item');
        expect(text_of('#timeline-item-modal-meta')).toBe('Created by Ana on 2026-01-02T03:04:05.000Z');
        expect(document.querySelector('#timeline-item-pane-text #timeline-item-form')).not.toBeNull();
        expect(document.querySelector('#item-media-card').hidden).toBe(true);
        expect(document.querySelector('#timeline-item-tab-media').closest('li').hidden).toBe(true);
        expect(document.querySelector('#timeline-item-modal-published-note').hidden).toBe(false);
        expect(is_open()).toBe(true);
    });

    it('saves an edit to the timeline address and releases the timeline lock', async () => {
        await modal.open_edit('item-1', 'text');

        document.querySelector('#timeline-item-save-btn').click();
        await settle();

        expect(globalThis.httpModule.request).toHaveBeenLastCalledWith(
            'PUT', `${ITEMS_URL}/item-1`, expect.objectContaining({ title: 'Gold found', updated_by: 'Ana' }),
        );
        expect(globalThis.lockModule.release_item).toHaveBeenCalledWith('timeline', IDS);
        expect(on_saved).toHaveBeenCalledWith({ action: 'updated', item_id: 'item-1' });
        expect(is_open()).toBe(false);
        expect(form.reset).toHaveBeenCalled();
    });

    it('adds an item to the timeline without a published flag', async () => {
        modal.open_add();

        expect(text_of('#timeline-item-modal-label')).toBe('Add timeline item');

        document.querySelector('#timeline-item-save-btn').click();
        await settle();

        const [method, url, item] = globalThis.httpModule.request.mock.calls[0];

        expect(method).toBe('POST');
        expect(url).toBe(ITEMS_URL);
        expect(item).toMatchObject({ created_by: 'Ana', owner: 12 });
        expect(item).not.toHaveProperty('is_published');
        expect(on_saved).toHaveBeenCalledWith({ action: 'added', item_id: 'new-item' });
        expect(globalThis.lockModule.release_item).not.toHaveBeenCalled();
    });

    it('names the timeline when adding is refused', async () => {
        globalThis.httpModule.request = vi.fn(async () => ({ status: 403, data: {} }));
        modal.open_add();

        document.querySelector('#timeline-item-save-btn').click();
        await settle();

        expect(text_of('#timeline-item-modal-message'))
            .toBe('danger: You do not have permission to add items to this timeline.');
        expect(is_open()).toBe(true);
    });

    it('turns Embed item off when the Text tab is chosen', () => {
        modal.open_add();
        const embed = document.querySelector('#embed-item');
        const on_change = vi.fn();
        embed.checked = true;
        embed.addEventListener('change', on_change);

        trigger('#timeline-item-tab-text', 'show.bs.tab');

        expect(form.prepare).toHaveBeenLastCalledWith('text');
        expect(embed.checked).toBe(false);
        expect(on_change).toHaveBeenCalledTimes(1);
        expect(document.querySelector('#item-media-card').hidden).toBe(true);
    });

    it('opens a record locked by someone else read-only, and unlocks it through the timeline lock', async () => {
        globalThis.httpModule.request = vi.fn(async () => ({
            status: 200,
            data: { data: { ...RECORD, locked_by_user: 9 } },
        }));

        await modal.open_edit('item-1', 'text');
        await settle();

        expect(document.querySelector('#item-date-input').disabled).toBe(true);
        expect(document.querySelector('#timeline-item-unlock-btn').hidden).toBe(false);

        document.querySelector('#timeline-item-unlock-btn').click();
        await settle();

        expect(globalThis.lockModule.release_item).toHaveBeenCalledWith('timeline', IDS, { force: true });
    });

    it('asks before discarding changes to a timeline item', () => {
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
        modal.open_add();
        document.querySelector('#item-date-input').value = '1858-07-01';

        document.querySelector('#timeline-item-cancel-btn').click();

        expect(confirm).toHaveBeenCalledWith('Discard the changes to this timeline item?');
        expect(is_open()).toBe(true);
    });

    it('clears the form before it fills it again for Edit', async () => {
        await modal.open_details('item-1', 'text');
        const resets = form.reset.mock.calls.length;

        document.querySelector('#timeline-item-edit-btn').click();
        await settle();

        expect(form.fill).toHaveBeenCalledTimes(2);
        expect(form.reset).toHaveBeenCalledTimes(resets + 1);
        expect(form.reset.mock.invocationCallOrder.at(-1)).toBeLessThan(form.fill.mock.invocationCallOrder.at(-1));
    });

    it('ignores an Edit reply that comes after Cancel, and releases the lock it took', async () => {
        await modal.open_details('item-1', 'text');
        const reply = deferred();
        globalThis.httpModule.request = vi.fn(() => reply.promise);

        document.querySelector('#timeline-item-edit-btn').click();
        await settle();
        document.querySelector('#timeline-item-cancel-btn').click();
        const fills = form.fill.mock.calls.length;

        reply.resolve({ status: 200, data: { data: { ...RECORD } } });
        await settle();

        expect(is_open()).toBe(false);
        expect(form.fill).toHaveBeenCalledTimes(fills);
        expect(text_of('#timeline-item-modal-message')).toBe('');
        expect(globalThis.lockModule.release_item).toHaveBeenCalledTimes(1);
        expect(globalThis.lockModule.release_item).toHaveBeenCalledWith('timeline', IDS);
    });

    it('opens Add empty when an earlier Edit reply comes late, and releases the lock that reply took', async () => {
        const reply = deferred();
        globalThis.httpModule.request = vi.fn(() => reply.promise);

        const opening = modal.open_edit('item-1', 'text');
        await settle();
        const resets = form.reset.mock.calls.length;
        modal.open_add();

        reply.resolve({ status: 200, data: { data: { ...RECORD } } });

        expect(await opening).toBe(false);
        expect(form.reset).toHaveBeenCalledTimes(resets + 1);
        expect(form.fill).not.toHaveBeenCalled();
        expect(text_of('#timeline-item-modal-label')).toBe('Add timeline item');
        expect(globalThis.lockModule.release_item).toHaveBeenCalledWith('timeline', IDS);
        expect(is_open()).toBe(true);
    });

    it('shows only the later of two quick Edit clicks, and releases the lock the earlier one took', async () => {
        const first = deferred();
        globalThis.httpModule.request = vi.fn()
            .mockImplementationOnce(() => first.promise)
            .mockImplementation(async () => ({ status: 200, data: { data: { ...RECORD, uuid: 'item-2', title: 'Second' } } }));

        const opening_first = modal.open_edit('item-1', 'text');
        await settle();

        expect(await modal.open_edit('item-2', 'text')).toBe(true);

        first.resolve({ status: 200, data: { data: { ...RECORD } } });

        expect(await opening_first).toBe(false);
        expect(form.fill).toHaveBeenCalledTimes(1);
        expect(form.fill).toHaveBeenCalledWith(expect.objectContaining({ uuid: 'item-2' }), 'text');
        expect(globalThis.lockModule.release_item).toHaveBeenCalledTimes(1);
        expect(globalThis.lockModule.release_item).toHaveBeenCalledWith('timeline', IDS);
        expect(is_open()).toBe(true);
    });
});
