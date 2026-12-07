// @vitest-environment jsdom

'use strict';

const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const MODULE_PATH = resolve(
    __dirname,
    '../../public/app/timeline-items/items.common.vertical.timeline.item.form.module.js',
);

const REQUIRED_LABEL = 'Exhibit Text <span class="badge badge-required">Required</span>';

function load_module() {
    const src = readFileSync(MODULE_PATH, 'utf8');
    const patched = src.replace(
        /^const\s+itemsCommonVerticalTimelineItemFormModule\s*=/m,
        'globalThis.itemsCommonVerticalTimelineItemFormModule =',
    );
    (0, eval)(patched);
    return globalThis.itemsCommonVerticalTimelineItemFormModule;
}

function build_form() {
    document.body.innerHTML = `
        <div id="message"></div>
        <input type="date" id="other-date-input" value="1999-12-31" />
        <div id="item-media-card" class="card">
            <div class="card-header"></div>
            <div id="item-media-display"></div>
            <span id="item-media-filename-display"></span>
            <a href="#" id="item-media-trash" style="display:none"></a>
            <input type="hidden" id="item-media-uuid" />
            <input type="hidden" id="item-media-uuid-prev" />
            <input type="hidden" id="item-media-type" />
            <input type="hidden" id="item-mime-type" />
            <button type="button" id="pick-item-media-btn"></button>
            <div id="thumbnail-image-display"></div>
            <span id="thumbnail-filename-display"></span>
            <a href="#" id="thumbnail-trash" style="display:none"></a>
            <input type="hidden" id="thumbnail-media-uuid" />
            <input type="hidden" id="thumbnail-media-uuid-prev" />
            <button type="button" id="pick-thumbnail-btn"></button>
            <div id="is-media-only-caption" style="display: none">
                <textarea id="item-caption-input"></textarea>
            </div>
            <div id="embed-item-group" class="form-group">
                <input type="checkbox" id="embed-item" />
            </div>
        </div>
        <div id="item-data-card" class="card">
            <div class="card-header">
                <div class="btn-group"><span id="created"></span></div>
            </div>
            <span id="item-title-input-label">Title</span>
            <input type="text" id="item-title-input" />
            <input type="date" id="item-date-input" />
            <span id="item-text-input-label">${REQUIRED_LABEL}</span>
            <input type="text" id="item-text-input" />
            <div id="is-media-only-description" style="display: none">
                <input type="text" id="item-description-input" />
            </div>
        </div>
    `;
}

const value_of = (selector) => document.querySelector(selector).value;
const display_of = (selector) => document.querySelector(selector).style.display;
const set_value = (selector, value) => {
    document.querySelector(selector).value = value;
};

const MEDIA_RECORD = {
    title: 'Photo',
    text: '<p>Body</p>',
    date: '2024-01-15T07:00:00.000Z',
    description: '<p>About</p>',
    caption: 'Tom &amp; Jerry',
    media_uuid: 'media-1',
    item_type: 'image',
    mime_type: 'image/jpeg',
    media_thumbnail_path: '/thumbs/a.jpg',
    thumbnail_media_uuid: 'thumb-1',
    is_embedded: 1,
};

describe('itemsCommonVerticalTimelineItemFormModule by item kind', () => {

    let form;

    beforeEach(() => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});

        globalThis.endpointsModule = { get_app_path: () => '/exhibits-dashboard' };
        globalThis.authModule = { get_user_token: () => 'test-token' };
        globalThis.rteModule = {
            get_html: (id) => document.getElementById(id)?.value?.trim() ?? '',
            set_html: (id, html) => {
                const el = document.getElementById(id);
                if (el) el.value = html ?? '';
            },
        };
        globalThis.domModule = {
            set_alert: vi.fn(),
            set_field_error: vi.fn(),
            clear_field_error: vi.fn(),
        };
        globalThis.helperModule = {
            get_parameter_by_name: (name) => (name === 'exhibit_id' ? 'exhibit-1' : null),
            unescape: (value) => (typeof value === 'string' ? value.replace(/&amp;/g, '&') : ''),
            bind_embed_description: vi.fn(() => true),
            toggle_media_deleted_warning: vi.fn(),
        };
        globalThis.mediaPickerModule = {
            open: vi.fn(),
            remove_exhibit_association: vi.fn(),
        };

        window.history.pushState({}, '', '/exhibits-dashboard/items/timeline/items');
        build_form();
        form = load_module();
    });

    describe('prepare', () => {

        it('hides the media-only fields for a text item', () => {
            form.prepare('media');
            form.prepare('text');

            expect(display_of('#is-media-only-description')).toBe('none');
            expect(display_of('#is-media-only-caption')).toBe('none');
            expect(display_of('#embed-item-group')).toBe('none');
        });

        it('shows the media-only fields and drops the required badge for a media item', () => {
            form.prepare('media');

            expect(document.querySelector('#item-text-input-label').innerHTML).toBe('Exhibit Text');
            expect(display_of('#is-media-only-description')).toBe('');
            expect(display_of('#is-media-only-caption')).toBe('');
            expect(display_of('#embed-item-group')).toBe('');
            expect(document.querySelector('#item-media-card .card-header #created')).not.toBeNull();
            expect(globalThis.helperModule.bind_embed_description)
                .toHaveBeenCalledWith('embed-item', 'item-description-input');
        });

        it('opens the media picker once per click however often a media item is prepared', () => {
            form.prepare('media');
            form.prepare('media');

            document.querySelector('#pick-item-media-btn').click();

            expect(globalThis.mediaPickerModule.open).toHaveBeenCalledTimes(1);
            expect(globalThis.mediaPickerModule.open).toHaveBeenCalledWith(
                expect.objectContaining({ role: 'item_media', exhibit_uuid: 'exhibit-1' }),
            );
        });

        it('leaves the picker buttons unwired on a read-only form', () => {
            form.prepare('media', { read_only: true });

            document.querySelector('#pick-item-media-btn').click();
            document.querySelector('#pick-thumbnail-btn').click();

            expect(globalThis.mediaPickerModule.open).not.toHaveBeenCalled();
            expect(display_of('#is-media-only-description')).toBe('');
        });

        it('changes nothing for a kind it does not know', () => {
            form.prepare('content_block');

            expect(document.querySelector('#item-text-input-label').innerHTML).toBe(REQUIRED_LABEL);
            expect(display_of('#is-media-only-description')).toBe('none');
            expect(display_of('#embed-item-group')).toBe('');
            expect(globalThis.helperModule.bind_embed_description).not.toHaveBeenCalled();
        });
    });

    describe('fill', () => {

        it('fills a text item and leaves the media fields alone', () => {
            form.fill({ ...MEDIA_RECORD, is_embedded: 0 }, 'text');

            expect(value_of('#item-title-input')).toBe('Photo');
            expect(value_of('#item-text-input')).toBe('<p>Body</p>');
            expect(value_of('#item-date-input')).toBe('2024-01-15');
            expect(document.querySelector('#embed-item').checked).toBe(false);
            expect(value_of('#item-media-uuid')).toBe('');
            expect(value_of('#item-description-input')).toBe('');
            expect(value_of('#item-caption-input')).toBe('');
        });

        it('fills a media item with its media, description and caption', () => {
            form.fill(MEDIA_RECORD, 'media');

            expect(value_of('#item-media-uuid')).toBe('media-1');
            expect(value_of('#item-media-type')).toBe('image');
            expect(value_of('#thumbnail-media-uuid')).toBe('thumb-1');
            expect(document.querySelector('#item-media-display img')).not.toBeNull();
            expect(value_of('#item-description-input')).toBe('<p>About</p>');
            expect(value_of('#item-caption-input')).toBe('Tom & Jerry');
            expect(document.querySelector('#embed-item').checked).toBe(true);
        });

        it('keeps only the day of the stored date', () => {
            form.fill({ date: '2024-01-15' }, 'text');
            expect(value_of('#item-date-input')).toBe('2024-01-15');

            form.fill({ date: null }, 'text');
            expect(value_of('#item-date-input')).toBe('');
        });

        it('tells the embed checkbox it changed', () => {
            const on_change = vi.fn();
            document.querySelector('#embed-item').addEventListener('change', on_change);

            form.fill(MEDIA_RECORD, 'media');

            expect(on_change).toHaveBeenCalledTimes(1);
        });

        it('does nothing without a record', () => {
            form.fill(null, 'media');
            form.fill(undefined, 'text');

            expect(value_of('#item-title-input')).toBe('');
            expect(value_of('#item-media-uuid')).toBe('');
        });
    });

    describe('reset', () => {

        it('empties a filled media form, the date included', () => {
            form.fill(MEDIA_RECORD, 'media');

            form.reset();

            expect(value_of('#item-title-input')).toBe('');
            expect(value_of('#item-text-input')).toBe('');
            expect(value_of('#item-date-input')).toBe('');
            expect(value_of('#item-description-input')).toBe('');
            expect(value_of('#item-caption-input')).toBe('');
            expect(value_of('#item-media-uuid')).toBe('');
            expect(value_of('#item-media-uuid-prev')).toBe('');
            expect(value_of('#item-media-type')).toBe('');
            expect(value_of('#thumbnail-media-uuid')).toBe('');
            expect(document.querySelector('#item-media-display img')).toBeNull();
            expect(document.querySelector('#item-media-display .media-placeholder')).not.toBeNull();
            expect(display_of('#item-media-trash')).toBe('none');
            expect(document.querySelector('#embed-item').checked).toBe(false);
        });

        it('clears the date and media field errors', () => {
            form.reset();

            expect(globalThis.domModule.clear_field_error)
                .toHaveBeenCalledWith('#item-date-input', 'item-date-input-error');
            expect(globalThis.domModule.clear_field_error)
                .toHaveBeenCalledWith('#item-media-uuid', 'item-media-uuid-error');
        });

        it('leaves the media where it is linked', () => {
            form.fill(MEDIA_RECORD, 'media');

            form.reset();

            expect(globalThis.mediaPickerModule.remove_exhibit_association).not.toHaveBeenCalled();
        });

        it('lets the next item take its caption from its media again', () => {
            form.prepare('media');
            document.querySelector('#pick-item-media-btn').click();
            const pick = globalThis.mediaPickerModule.open.mock.calls[0][0].on_select;
            const caption = document.querySelector('#item-caption-input');

            caption.value = 'Typed by hand';
            caption.dispatchEvent(new Event('input'));
            pick({ uuid: 'media-2', description: 'From the first media' });
            expect(caption.value).toBe('Typed by hand');

            form.reset();
            pick({ uuid: 'media-3', description: 'From the next media' });

            expect(caption.value).toBe('From the next media');
        });
    });

    describe('set_message_selector', () => {

        it('sends the form message to the place it is given, and back to the page by default', () => {
            const popup_message = document.createElement('div');
            popup_message.id = 'popup-message';
            document.body.appendChild(popup_message);

            form.set_message_selector('#popup-message');
            form.collect('text');
            expect(globalThis.domModule.set_alert).toHaveBeenLastCalledWith(
                popup_message, 'danger', 'Please enter a timeline date',
            );

            form.set_message_selector();
            form.collect('text');
            expect(globalThis.domModule.set_alert).toHaveBeenLastCalledWith(
                document.querySelector('#message'), 'danger', 'Please enter a timeline date',
            );
        });
    });

    describe('collect', () => {

        it('reads the item date, not the first date field on the page', () => {
            set_value('#item-date-input', '2026-04-15');
            expect(form.collect('text').date).toBe('2026-04-15');

            set_value('#item-date-input', '');
            expect(form.collect('text')).toBe(false);
            expect(globalThis.domModule.set_field_error).toHaveBeenCalledWith(
                '#item-date-input', 'item-date-input-error', 'Please enter a timeline date',
            );
        });

        it('requires a date for a media item too', () => {
            set_value('#item-media-uuid', 'media-1');

            expect(form.collect('media')).toBe(false);
            expect(globalThis.domModule.set_field_error).toHaveBeenCalledWith(
                '#item-date-input', 'item-date-input-error', 'Please enter a timeline date',
            );
        });

        it('requires media for a media item whatever the page address is', () => {
            set_value('#item-date-input', '2026-04-15');

            expect(form.collect('media')).toBe(false);
            expect(globalThis.domModule.set_field_error).toHaveBeenCalledWith(
                '#item-media-uuid', 'item-media-uuid-error', 'Please select a media item',
            );
        });

        it('allows a text item with no text', () => {
            set_value('#item-date-input', '2026-04-15');

            expect(form.collect('text')).toMatchObject({ text: '', date: '2026-04-15' });
        });

        it('builds a text item', () => {
            set_value('#item-title-input', 'A title');
            set_value('#item-text-input', '<p>Body</p>');
            set_value('#item-date-input', '2026-04-15');

            const item = form.collect('text');

            expect(item).toMatchObject({
                title: 'A title',
                text: '<p>Body</p>',
                date: '2026-04-15',
                item_type: 'text',
                mime_type: 'text/plain',
                is_embedded: 0,
            });
            expect(item).not.toHaveProperty('media_uuid');
            expect(item).not.toHaveProperty('caption');
        });

        it('reads back what fill wrote for a media item', () => {
            form.fill(MEDIA_RECORD, 'media');

            expect(form.collect('media')).toMatchObject({
                title: 'Photo',
                text: '<p>Body</p>',
                date: '2024-01-15',
                description: '<p>About</p>',
                caption: 'Tom & Jerry',
                media_uuid: 'media-1',
                item_type: 'image',
                mime_type: 'image/jpeg',
                thumbnail_media_uuid: 'thumb-1',
                is_embedded: 1,
            });
        });

        it('reads back what fill wrote for a text item', () => {
            form.fill({ title: 'A title', text: '<p>Body</p>', date: '2024-01-15T07:00:00.000Z' }, 'text');

            expect(form.collect('text')).toMatchObject({
                title: 'A title',
                text: '<p>Body</p>',
                date: '2024-01-15',
                item_type: 'text',
            });
        });
    });

    describe('init on the item pages', () => {

        beforeEach(() => {
            globalThis.authModule.check_auth = vi.fn(async () => true);
            globalThis.navModule = { init: vi.fn() };
            globalThis.helperModule.show_form = vi.fn();
        });

        it('sets up a media edit page as before', async () => {
            window.history.pushState({}, '', '/exhibits-dashboard/items/vertical-timeline/item/media/edit');

            await form.init();
            document.querySelector('#pick-item-media-btn').click();

            expect(globalThis.mediaPickerModule.open).toHaveBeenCalledTimes(1);
            expect(document.querySelector('#item-media-card .card-header #created')).not.toBeNull();
            expect(document.querySelector('#item-text-input-label').innerHTML).toBe('Exhibit Text');
            expect(display_of('#is-media-only-description')).toBe('');
            expect(display_of('#is-media-only-caption')).toBe('');
        });

        it('leaves the picker alone on a media details page', async () => {
            window.history.pushState({}, '', '/exhibits-dashboard/items/vertical-timeline/item/media/details');
            delete globalThis.mediaPickerModule;

            await form.init();

            expect(console.error).not.toHaveBeenCalled();
            expect(display_of('#is-media-only-description')).toBe('');
        });

        it('leaves a text page as it is', async () => {
            window.history.pushState({}, '', '/exhibits-dashboard/items/vertical-timeline/item/text/edit');

            await form.init();

            expect(document.querySelector('#item-text-input-label').innerHTML).toBe(REQUIRED_LABEL);
            expect(document.querySelector('#item-data-card .card-header #created')).not.toBeNull();
            expect(display_of('#is-media-only-description')).toBe('none');
            expect(globalThis.helperModule.bind_embed_description).not.toHaveBeenCalled();
        });
    });
});
