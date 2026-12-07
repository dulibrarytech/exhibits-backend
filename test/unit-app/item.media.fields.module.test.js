// @vitest-environment jsdom

'use strict';

const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const MODULE_PATH = resolve(__dirname, '../../public/app/item.media.fields.module.js');
const APP_PATH = '/exhibits-dashboard';

function load_module() {
    (0, eval)(readFileSync(MODULE_PATH, 'utf8').replace(
        /^const\s+itemMediaFieldsModule\s*=/m,
        'globalThis.itemMediaFieldsModule =',
    ));
    return globalThis.itemMediaFieldsModule;
}

function build_form() {
    document.body.innerHTML = `
        <div id="message"></div>
        <div id="item-media-card">
            <div id="item-media-display"></div>
            <span id="item-media-filename-display"></span>
            <a href="#" id="item-media-trash" style="display:none"></a>
            <input type="hidden" id="item-media-uuid" />
            <input type="hidden" id="item-media-uuid-prev" />
            <input type="hidden" id="item-media-type" />
            <input type="hidden" id="item-mime-type" />
            <button type="button" id="pick-item-media-btn"></button>
            <div id="item-media-name-display-group" style="display:none">
                <input type="text" id="item-media-name-display" />
            </div>
            <div id="thumbnail-image-display"></div>
            <span id="thumbnail-filename-display"></span>
            <a href="#" id="thumbnail-trash" style="display:none"></a>
            <input type="hidden" id="thumbnail-media-uuid" />
            <input type="hidden" id="thumbnail-media-uuid-prev" />
            <button type="button" id="pick-thumbnail-btn"></button>
            <div id="is-media-only-caption" style="display: none">
                <textarea id="item-caption-input"></textarea>
            </div>
            <div id="embed-item-group">
                <input type="checkbox" id="embed-item" />
            </div>
        </div>
        <input type="text" id="item-title-input" />
        <input type="text" id="item-text-input" />
        <div id="is-media-only-description" style="display: none">
            <input type="text" id="item-description-input" />
        </div>
    `;
}

const value_of = (selector) => document.querySelector(selector).value;
const display_of = (selector) => document.querySelector(selector).style.display;
const text_of = (selector) => document.querySelector(selector).textContent;
const media_img = () => document.querySelector('#item-media-display img');
const media_placeholder = () => document.querySelector('#item-media-display .media-placeholder');

describe('itemMediaFieldsModule', () => {

    let fields;

    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {});

        globalThis.endpointsModule = { get_app_path: () => APP_PATH };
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

        build_form();
        fields = load_module();
    });

    describe('populate_media_previews', () => {

        it('reads a timeline item record', () => {
            fields.populate_media_previews({
                media_uuid: 'media-1',
                item_type: 'image',
                mime_type: 'image/jpeg',
                media_filename: 'photo.jpg',
                media_thumbnail_path: '/thumbs/a.jpg',
                thumbnail_media_uuid: 'thumb-1',
                thumbnail_filename: 'thumb.jpg',
                thumb_ingest_method: 'kaltura',
                thumb_kaltura_thumbnail_url: 'http://kaltura.example/t.jpg',
            });

            expect(value_of('#item-media-uuid')).toBe('media-1');
            expect(value_of('#item-mime-type')).toBe('image/jpeg');
            expect(text_of('#item-media-filename-display')).toBe('photo.jpg');
            expect(value_of('#item-media-name-display')).toBe('photo.jpg');
            expect(display_of('#item-media-name-display-group')).toBe('');
            expect(value_of('#thumbnail-media-uuid')).toBe('thumb-1');
            expect(text_of('#thumbnail-filename-display')).toBe('thumb.jpg');
            expect(document.querySelector('#thumbnail-image-display img').src).toBe('https://kaltura.example/t.jpg');
        });

        it('reads a grid item record', () => {
            fields.populate_media_previews({
                media_uuid: 'media-1',
                item_type: 'image',
                media_name: 'Photo',
                media_thumbnail_path: '/thumbs/a.jpg',
                thumbnail_media_uuid: 'thumb-1',
                thumbnail_media_name: 'Thumb',
                thumbnail_ingest_method: 'repository',
                thumbnail_repo_uuid: 'repo-1',
            });

            expect(text_of('#item-media-filename-display')).toBe('Photo');
            expect(text_of('#thumbnail-filename-display')).toBe('Thumb');
            expect(document.querySelector('#thumbnail-image-display img').getAttribute('src'))
                .toBe(`${APP_PATH}/api/v1/media/library/repo/thumbnail?uuid=repo-1&token=test-token`);
        });

        it('puts the media id into the thumbnail address safely', () => {
            fields.populate_media_previews({
                media_uuid: 'a b/c?d',
                media_thumbnail_path: '/thumbs/a.jpg',
            });

            expect(media_img().getAttribute('src'))
                .toBe(`${APP_PATH}/api/v1/media/library/thumbnail/a%20b%2Fc%3Fd?token=test-token`);
        });

        it('matches the media type icon whatever its case', () => {
            fields.populate_media_previews({ media_uuid: 'media-1', item_type: 'Video' });

            expect(media_placeholder().querySelector('i').className).toContain('fa-file-video-o');
            expect(media_placeholder().querySelector('span').textContent).toBe('Video');
        });

        it('calls media without a name Untitled and hides the Media Name field', () => {
            fields.populate_media_previews({ media_uuid: 'media-1', item_type: 'audio' });

            expect(text_of('#item-media-filename-display')).toBe('Untitled');
            expect(display_of('#item-media-name-display-group')).toBe('none');
        });

        it('shows the media type in place of a thumbnail that fails to load', () => {
            fields.populate_media_previews({
                media_uuid: 'media-1',
                item_type: 'video',
                media_thumbnail_path: '/thumbs/a.jpg',
            });

            media_img().dispatchEvent(new Event('error'));

            expect(media_img()).toBeNull();
            expect(media_placeholder().querySelector('i').className).toContain('fa-file-video-o');
            expect(media_placeholder().querySelector('span').textContent).toBe('video');
        });

        it('leaves a newer preview alone when an older thumbnail fails late', () => {
            fields.populate_media_previews({ media_uuid: 'media-1', item_type: 'video', media_thumbnail_path: '/a.jpg' });
            const old_img = media_img();

            fields.populate_media_previews({ media_uuid: 'media-2', item_type: 'image', media_thumbnail_path: '/b.jpg' });
            old_img.dispatchEvent(new Event('error'));

            expect(media_img().getAttribute('src')).toContain('/thumbnail/media-2?');
        });

        it('leaves an emptied form empty when a thumbnail fails after the reset', () => {
            fields.populate_media_previews({ media_uuid: 'media-1', item_type: 'video', media_thumbnail_path: '/a.jpg' });
            const old_img = media_img();

            fields.reset();
            old_img.dispatchEvent(new Event('error'));

            expect(media_placeholder().querySelector('span').textContent).toBe('No media selected');
        });

        it('flags media that has been deleted from the library', () => {
            fields.populate_media_previews({ media_uuid: 'media-1', media_name: 'Gone', media_is_deleted: 1 });

            expect(globalThis.helperModule.toggle_media_deleted_warning).toHaveBeenCalledWith(
                'item-media-name-display',
                expect.objectContaining({ name: 'Gone', is_deleted: 1 }),
            );
        });
    });

    describe('the media picker', () => {

        it('fills the media fields and the caption from the media picked', () => {
            fields.prepare('media');
            document.querySelector('#pick-item-media-btn').click();
            const options = globalThis.mediaPickerModule.open.mock.calls[0][0];

            options.on_select({
                uuid: 'media-1',
                media_type: 'image',
                mime_type: 'image/png',
                name: 'Picked',
                description: 'A &amp; B',
            });

            expect(options).toMatchObject({ role: 'item_media', exhibit_uuid: 'exhibit-1', media_type_filter: null });
            expect(value_of('#item-media-uuid')).toBe('media-1');
            expect(value_of('#item-media-type')).toBe('image');
            expect(value_of('#item-mime-type')).toBe('image/png');
            expect(value_of('#item-caption-input')).toBe('A & B');
            expect(text_of('#item-media-filename-display')).toBe('Picked');
            expect(display_of('#item-media-trash')).toBe('inline');
        });

        it('offers only images for the thumbnail', () => {
            fields.prepare('media');
            document.querySelector('#pick-thumbnail-btn').click();
            const options = globalThis.mediaPickerModule.open.mock.calls[0][0];

            options.on_select({ uuid: 'thumb-1', media_type: 'image', name: 'Thumb' });

            expect(options).toMatchObject({ role: 'thumbnail', media_type_filter: 'image' });
            expect(value_of('#thumbnail-media-uuid')).toBe('thumb-1');
            expect(text_of('#thumbnail-filename-display')).toBe('Thumb');
        });

        it('clears the media and unlinks it from the exhibit when it is removed', () => {
            fields.prepare('media');
            fields.populate_media_previews({ media_uuid: 'media-1', item_type: 'image', media_name: 'Photo' });

            document.querySelector('#item-media-trash').click();

            expect(globalThis.mediaPickerModule.remove_exhibit_association)
                .toHaveBeenCalledWith('media-1', 'exhibit-1', 'item_media');
            expect(value_of('#item-media-uuid')).toBe('');
            expect(media_placeholder().querySelector('span').textContent).toBe('No media selected');
            expect(display_of('#item-media-name-display-group')).toBe('none');
        });
    });

    describe('collect', () => {

        it('passes the title and text to the extra fields, and keeps what they add', () => {
            document.querySelector('#item-title-input').value = 'A title';
            document.querySelector('#item-text-input').value = 'Body';
            const add_fields = vi.fn((item) => {
                item.date = '2026-04-15';
                return true;
            });

            const item = fields.collect('text', add_fields);

            expect(add_fields).toHaveBeenCalledWith(
                expect.objectContaining({ title: 'A title', text: 'Body' }),
                expect.any(Function),
            );
            expect(item).toMatchObject({
                title: 'A title',
                text: 'Body',
                date: '2026-04-15',
                item_type: 'text',
                mime_type: 'text/plain',
                is_embedded: 0,
            });
        });

        it('stops when the extra fields fail, before checking the media', () => {
            const item = fields.collect('media', (item, show_error) => {
                show_error('Please enter a timeline date', '#item-date-input');
                return false;
            });

            expect(item).toBe(false);
            expect(globalThis.domModule.set_alert).toHaveBeenCalledWith(
                document.querySelector('#message'), 'danger', 'Please enter a timeline date',
            );
            expect(globalThis.domModule.set_field_error).toHaveBeenCalledTimes(1);
            expect(globalThis.domModule.set_field_error).toHaveBeenCalledWith(
                '#item-date-input', 'item-date-input-error', 'Please enter a timeline date',
            );
        });

        it('sends the media type and mime type as they are, empty or not', () => {
            document.querySelector('#item-media-uuid').value = 'media-1';

            expect(fields.collect('media')).toMatchObject({
                media_uuid: 'media-1',
                item_type: '',
                mime_type: '',
                thumbnail_media_uuid: '',
                caption: '',
            });
        });

        it('shows an unexpected error in the place it is told to', () => {
            const popup_message = document.createElement('div');
            popup_message.id = 'popup-message';
            document.body.appendChild(popup_message);
            fields.set_message_selector('#popup-message');

            const item = fields.collect('text', () => {
                throw new Error('boom');
            });

            expect(item).toBe(false);
            expect(console.error).toHaveBeenCalled();
            expect(globalThis.domModule.set_alert).toHaveBeenCalledWith(popup_message, 'danger', 'boom');
        });
    });
});
