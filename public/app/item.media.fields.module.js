/**

 Copyright 2026 University of Denver

 Licensed under the Apache License, Version 2.0 (the "License");
 you may not use this file except in compliance with the License.
 You may obtain a copy of the License at

 http://www.apache.org/licenses/LICENSE-2.0

 Unless required by applicable law or agreed to in writing, software
 distributed under the License is distributed on an "AS IS" BASIS,
 WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 See the License for the specific language governing permissions and
 limitations under the License.

 */

const itemMediaFieldsModule = (function () {

    'use strict';

    const APP_PATH = endpointsModule.get_app_path();

    const MEDIA_TYPE_ICONS = {
        'image': 'fa-file-image-o',
        'video': 'fa-file-video-o',
        'audio': 'fa-file-audio-o',
        'pdf': 'fa-file-pdf-o',
        'moving image': 'fa-file-video-o',
        'sound': 'fa-file-audio-o'
    };

    let obj = {};
    let is_media_wired = false;
    let message_selector = '#message';
    let _caption_autofill_enabled = false;
    let _caption_user_edited = false;

    function decode_html_entities(str) {
        if (!str || typeof str !== 'string') return str;
        const textarea = document.createElement('textarea');
        textarea.innerHTML = str;
        return textarea.value;
    }

    function strip_html_tags(str) {
        if (!str || typeof str !== 'string') return str;
        const div = document.createElement('div');
        div.innerHTML = str;
        return div.textContent || div.innerText || '';
    }

    function set_value(selector, value) {
        const el = document.querySelector(selector);
        if (el) el.value = value;
    }

    function build_thumbnail_url(media) {

        if (!media || !media.uuid) return '';

        const token = authModule.get_user_token();

        if (media.ingest_method === 'kaltura' && media.kaltura_thumbnail_url) {
            let url = decode_html_entities(media.kaltura_thumbnail_url);
            if (url.startsWith('http://')) {
                url = url.replace('http://', 'https://');
            }
            return url;
        }

        if (media.ingest_method === 'repository' && media.repo_uuid) {
            return `${APP_PATH}/api/v1/media/library/repo/thumbnail?uuid=${encodeURIComponent(media.repo_uuid)}&token=${encodeURIComponent(token)}`;
        }

        if (media.thumbnail_path) {
            return `${APP_PATH}/api/v1/media/library/thumbnail/${encodeURIComponent(media.uuid)}?token=${encodeURIComponent(token)}`;
        }

        return '';
    }

    function get_media_type_icon(media_type) {
        return MEDIA_TYPE_ICONS[(media_type || '').toLowerCase()] || 'fa-file-o';
    }

    function show_media_type_placeholder(display_el, media) {
        display_el.innerHTML = '';
        const placeholder = document.createElement('div');
        placeholder.className = 'media-placeholder';
        placeholder.style.color = '#007bff';
        const icon = document.createElement('i');
        icon.className = `fa ${get_media_type_icon(media.media_type)}`;
        icon.style.fontSize = '3rem';
        const label = document.createElement('span');
        label.textContent = media.media_type || 'Media';
        placeholder.appendChild(icon);
        placeholder.appendChild(label);
        display_el.appendChild(placeholder);
    }

    function update_media_preview(display_selector, filename_selector, trash_selector, media) {
        const display_el = document.querySelector(display_selector);
        const filename_el = document.querySelector(filename_selector);
        const trash_el = document.querySelector(trash_selector);

        if (!display_el) return;

        const thumb_url = build_thumbnail_url(media);
        const display_name = strip_html_tags(media.name || media.original_filename || 'Untitled');

        if (thumb_url) {
            const img = document.createElement('img');
            img.src = thumb_url;
            img.alt = display_name;
            img.onerror = function () {
                if (img.parentNode === display_el) {
                    show_media_type_placeholder(display_el, media);
                }
            };
            display_el.innerHTML = '';
            display_el.appendChild(img);
        } else {
            show_media_type_placeholder(display_el, media);
        }

        if (filename_el) {
            filename_el.textContent = display_name;
        }

        if (trash_el) {
            trash_el.style.display = 'inline';
        }
    }

    function reset_media_preview(display_selector, filename_selector, trash_selector, placeholder_icon, placeholder_text) {
        const display_el = document.querySelector(display_selector);
        const filename_el = document.querySelector(filename_selector);
        const trash_el = document.querySelector(trash_selector);

        if (display_el) {
            display_el.innerHTML = '';
            const placeholder = document.createElement('div');
            placeholder.className = 'media-placeholder';
            const icon = document.createElement('i');
            icon.className = `fa ${placeholder_icon}`;
            const label = document.createElement('span');
            label.textContent = placeholder_text;
            placeholder.appendChild(icon);
            placeholder.appendChild(label);
            display_el.appendChild(placeholder);
        }

        if (filename_el) {
            filename_el.textContent = '';
        }

        if (trash_el) {
            trash_el.style.display = 'none';
        }
    }

    function toggle_media_name_display(media) {
        const group = document.querySelector('#item-media-name-display-group');
        if (!group) return;

        const display_el = document.querySelector('#item-media-name-display');
        const name = decode_html_entities((media && media.name) || '').trim();

        if (name.length > 0) {
            if (display_el) display_el.value = name;
            group.style.display = '';
        } else {
            if (display_el) display_el.value = '';
            group.style.display = 'none';
        }

        helperModule.toggle_media_deleted_warning('item-media-name-display', media);
    }

    function autofill_caption_from_media(media, previous_media_uuid) {
        if (!_caption_autofill_enabled || _caption_user_edited) {
            return;
        }
        if (((media && media.uuid) || '') === (previous_media_uuid || '')) {
            return;
        }
        const caption_el = document.querySelector('#item-caption-input');
        if (!caption_el) {
            return;
        }
        caption_el.value = decode_html_entities((media && media.description) || '');
    }

    function handle_item_media_selected(media) {
        const previous_media_uuid = (document.querySelector('#item-media-uuid') || {}).value || '';

        set_value('#item-media-uuid', media.uuid || '');
        set_value('#item-media-uuid-prev', media.uuid || '');
        set_value('#item-media-type', media.media_type || '');
        set_value('#item-mime-type', media.mime_type || '');

        update_media_preview(
            '#item-media-display',
            '#item-media-filename-display',
            '#item-media-trash',
            media
        );

        toggle_media_name_display(media);

        autofill_caption_from_media(media, previous_media_uuid);
    }

    function handle_thumbnail_selected(media) {
        set_value('#thumbnail-media-uuid', media.uuid || '');
        set_value('#thumbnail-media-uuid-prev', media.uuid || '');

        update_media_preview(
            '#thumbnail-image-display',
            '#thumbnail-filename-display',
            '#thumbnail-trash',
            media
        );
    }

    function clear_item_media() {
        const previous_media_uuid = (document.querySelector('#item-media-uuid') || {}).value || '';

        const exhibit_uuid = helperModule.get_parameter_by_name('exhibit_id');
        const prev_uuid_el = document.querySelector('#item-media-uuid-prev');
        const prev_uuid = prev_uuid_el ? prev_uuid_el.value : null;

        if (exhibit_uuid && prev_uuid && typeof mediaPickerModule !== 'undefined') {
            mediaPickerModule.remove_exhibit_association(prev_uuid, exhibit_uuid, 'item_media');
        }

        set_value('#item-media-uuid', '');
        set_value('#item-media-uuid-prev', '');
        set_value('#item-media-type', '');
        set_value('#item-mime-type', '');

        reset_media_preview(
            '#item-media-display',
            '#item-media-filename-display',
            '#item-media-trash',
            'fa-file-o',
            'No media selected'
        );

        toggle_media_name_display(null);

        autofill_caption_from_media(null, previous_media_uuid);
    }

    function clear_thumbnail() {
        const exhibit_uuid = helperModule.get_parameter_by_name('exhibit_id');
        const prev_uuid_el = document.querySelector('#thumbnail-media-uuid-prev');
        const prev_uuid = prev_uuid_el ? prev_uuid_el.value : null;

        if (exhibit_uuid && prev_uuid && typeof mediaPickerModule !== 'undefined') {
            mediaPickerModule.remove_exhibit_association(prev_uuid, exhibit_uuid, 'thumbnail');
        }

        set_value('#thumbnail-media-uuid', '');
        set_value('#thumbnail-media-uuid-prev', '');

        reset_media_preview(
            '#thumbnail-image-display',
            '#thumbnail-filename-display',
            '#thumbnail-trash',
            'fa-picture-o',
            'No image selected'
        );
    }

    function init_media_picker_buttons() {

        if (typeof mediaPickerModule === 'undefined') {
            console.error('FATAL: init_media_picker_buttons requires mediaPickerModule to be loaded');
            return;
        }

        _caption_autofill_enabled = true;
        const caption_input = document.querySelector('#item-caption-input');
        if (caption_input) {
            caption_input.addEventListener('input', function () {
                _caption_user_edited = true;
            });
        }

        const pick_media_btn = document.querySelector('#pick-item-media-btn');
        if (pick_media_btn) {
            pick_media_btn.addEventListener('click', function () {
                const prev_el = document.querySelector('#item-media-uuid-prev');
                mediaPickerModule.open({
                    role: 'item_media',
                    exhibit_uuid: helperModule.get_parameter_by_name('exhibit_id') || null,
                    previous_media_uuid: prev_el ? prev_el.value || null : null,
                    media_type_filter: null,
                    create_exhibit_binding: false,
                    on_select: handle_item_media_selected
                });
            });
        }

        const pick_thumb_btn = document.querySelector('#pick-thumbnail-btn');
        if (pick_thumb_btn) {
            pick_thumb_btn.addEventListener('click', function () {
                const prev_el = document.querySelector('#thumbnail-media-uuid-prev');
                mediaPickerModule.open({
                    role: 'thumbnail',
                    exhibit_uuid: helperModule.get_parameter_by_name('exhibit_id') || null,
                    previous_media_uuid: prev_el ? prev_el.value || null : null,
                    media_type_filter: 'image',
                    create_exhibit_binding: false,
                    on_select: handle_thumbnail_selected
                });
            });
        }

        const media_trash = document.querySelector('#item-media-trash');
        if (media_trash) {
            media_trash.addEventListener('click', function (e) {
                e.preventDefault();
                clear_item_media();
            });
        }

        const thumb_trash = document.querySelector('#thumbnail-trash');
        if (thumb_trash) {
            thumb_trash.addEventListener('click', function (e) {
                e.preventDefault();
                clear_thumbnail();
            });
        }
    }

    function set_media_only_fields_visible(is_visible) {
        ['#is-media-only-description', '#is-media-only-caption', '#embed-item-group'].forEach(selector => {
            const field = document.querySelector(selector);
            if (field) field.style.display = is_visible ? '' : 'none';
        });
    }

    obj.populate_media_previews = function (record) {

        if (!record) return;

        if (record.media_uuid) {
            set_value('#item-media-uuid', record.media_uuid);
            set_value('#item-media-uuid-prev', record.media_uuid);
            set_value('#item-media-type', record.item_type || '');
            set_value('#item-mime-type', record.mime_type || '');

            const media_obj = {
                uuid: record.media_uuid,
                media_type: record.item_type || '',
                mime_type: record.mime_type || '',
                name: record.media_name || record.media_filename || record.title || '',
                ingest_method: record.media_ingest_method || null,
                kaltura_thumbnail_url: record.media_kaltura_thumbnail_url || null,
                repo_uuid: record.media_repo_uuid || null,
                thumbnail_path: record.media_thumbnail_path || null,
                is_deleted: record.media_is_deleted ?? null,
                alt_text: record.media_alt_text || null,
                is_alt_text_decorative: record.media_is_alt_text_decorative ?? null
            };

            update_media_preview(
                '#item-media-display',
                '#item-media-filename-display',
                '#item-media-trash',
                media_obj
            );

            toggle_media_name_display(media_obj);
        }

        if (record.thumbnail_media_uuid) {
            set_value('#thumbnail-media-uuid', record.thumbnail_media_uuid);
            set_value('#thumbnail-media-uuid-prev', record.thumbnail_media_uuid);

            const thumb_obj = {
                uuid: record.thumbnail_media_uuid,
                media_type: 'image',
                name: record.thumbnail_media_name || record.thumbnail_filename || 'Thumbnail',
                ingest_method: record.thumb_ingest_method || record.thumbnail_ingest_method || null,
                kaltura_thumbnail_url: record.thumb_kaltura_thumbnail_url || null,
                repo_uuid: record.thumbnail_repo_uuid || null,
                thumbnail_path: record.thumb_thumbnail_path || record.thumbnail_media_thumbnail_path || null
            };

            update_media_preview(
                '#thumbnail-image-display',
                '#thumbnail-filename-display',
                '#thumbnail-trash',
                thumb_obj
            );
        }
    };

    obj.set_message_selector = function (selector) {
        message_selector = selector || '#message';
    };

    obj.reset = function () {

        ['item-title-input', 'item-text-input', 'item-description-input'].forEach(id => {
            rteModule.set_html(id, '');
        });

        [
            '#item-caption-input',
            '#item-media-uuid',
            '#item-media-uuid-prev',
            '#item-media-type',
            '#item-mime-type',
            '#thumbnail-media-uuid',
            '#thumbnail-media-uuid-prev'
        ].forEach(selector => {
            set_value(selector, '');
        });

        reset_media_preview(
            '#item-media-display',
            '#item-media-filename-display',
            '#item-media-trash',
            'fa-file-o',
            'No media selected'
        );

        reset_media_preview(
            '#thumbnail-image-display',
            '#thumbnail-filename-display',
            '#thumbnail-trash',
            'fa-picture-o',
            'No image selected'
        );

        toggle_media_name_display(null);

        const embed_item_el = document.getElementById('embed-item');
        if (embed_item_el) {
            embed_item_el.checked = false;
            embed_item_el.dispatchEvent(new Event('change'));
        }

        domModule.clear_field_error('#item-media-uuid', 'item-media-uuid-error');

        _caption_user_edited = false;
    };

    obj.prepare = function (kind, options = {}) {

        if (kind === 'text') {
            set_media_only_fields_visible(false);
            return;
        }

        if (kind !== 'media') {
            return;
        }

        if (options.read_only !== true && is_media_wired === false) {
            init_media_picker_buttons();
            is_media_wired = true;
        }

        set_media_only_fields_visible(true);

        helperModule.bind_embed_description('embed-item', 'item-description-input');
    };

    obj.fill = function (record, kind) {

        if (!record) {
            return;
        }

        rteModule.set_html('item-title-input', record.title || '');
        rteModule.set_html('item-text-input', record.text || '');

        if (kind === 'media') {
            obj.populate_media_previews(record);
            rteModule.set_html('item-description-input', record.description || '');

            const caption = document.querySelector('#item-caption-input');
            if (caption !== null) {
                caption.value = helperModule.unescape(record.caption) || '';
            }
        }

        const embed_item_el = document.getElementById('embed-item');
        if (embed_item_el) {
            embed_item_el.checked = record.is_embedded === 1;
            embed_item_el.dispatchEvent(new Event('change'));
        }
    };

    obj.collect = function (kind, add_fields) {

        try {

            const item = { styles: {} };

            const get_element_value = (selector) => document.querySelector(selector)?.value?.trim() ?? '';

            const show_error = (message, field_selector) => {
                const message_el = document.querySelector(message_selector);
                if (message_el) {
                    domModule.set_alert(message_el, 'danger', message);
                }
                if (field_selector) {
                    const error_id = field_selector.replace('#', '') + '-error';
                    domModule.set_field_error(field_selector, error_id, message);
                }
            };

            domModule.clear_field_error('#item-media-uuid', 'item-media-uuid-error');

            item.title = rteModule.get_html('item-title-input');
            item.text = rteModule.get_html('item-text-input');

            if (typeof add_fields === 'function' && add_fields(item, show_error) === false) {
                return false;
            }

            if (kind === 'media') {

                item.media_uuid = get_element_value('#item-media-uuid');
                item.item_type = get_element_value('#item-media-type');
                item.mime_type = get_element_value('#item-mime-type');
                item.thumbnail_media_uuid = get_element_value('#thumbnail-media-uuid');
                item.description = rteModule.get_html('item-description-input');
                item.caption = (document.querySelector('#item-caption-input') || {}).value || '';

                if (!item.media_uuid) {
                    show_error('Please select a media item', '#item-media-uuid');
                    return false;
                }

            } else {
                item.item_type = 'text';
                item.mime_type = 'text/plain';
            }

            const embed_item_el = document.getElementById('embed-item');
            if (embed_item_el) {
                item.is_embedded = embed_item_el.checked ? 1 : 0;
            }

            return item;

        } catch (error) {
            console.error('Error collecting the item form fields:', error.message);
            const message_el = document.querySelector(message_selector);
            if (message_el) {
                domModule.set_alert(message_el, 'danger', error.message);
            }
            return false;
        }
    };

    return obj;

}());
