/**

 Copyright 2024 University of Denver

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

const itemsCommonGridItemFormModule = (function () {

    'use strict';

    let obj = {};

    // ==================== PUBLIC API ====================

    /**
     * Populates the media preview areas from an existing grid item record (used by edit module)
     * @param {Object} record - Grid item record from the API
     */
    obj.populate_media_previews = function (record) {
        itemMediaFieldsModule.populate_media_previews(record);
    };

    function get_kind_from_path() {

        const path_segments = window.location.pathname.split('/').filter(Boolean);

        if (path_segments.includes('text')) {
            return 'text';
        }

        if (path_segments.includes('media')) {
            return 'media';
        }

        return null;
    }

    function check_first_radio(radios, is_match) {

        for (let i = 0; i < radios.length; i++) {
            if (is_match(radios[i].value)) {
                radios[i].checked = true;
                break;
            }
        }
    }

    obj.set_message_selector = function (selector) {
        itemMediaFieldsModule.set_message_selector(selector);
    };

    obj.reset = function () {

        itemMediaFieldsModule.reset();

        ['layout', 'media_width'].forEach(name => {
            document.getElementsByName(name).forEach(radio => {
                radio.checked = radio.defaultChecked;
            });
        });

        domModule.set_value('#item-text-align', 'left');
        domModule.clear_field_error('#item-text-input', 'item-text-input-error');
    };

    obj.prepare = function (kind, options = {}) {

        const text_align_field = document.querySelector('#item-text-align-field');
        if (text_align_field) {
            text_align_field.hidden = kind !== 'text';
        }

        if (kind === 'text') {
            domModule.html('#is-required-text', 'Exhibit Text <span class="badge badge-required">Required</span>');
        }

        if (kind === 'media') {

            const created_meta = document.querySelector('#item-data-card #created');
            const media_card_header = document.querySelector('#item-media-card .card-header');
            if (created_meta && media_card_header) {
                media_card_header.appendChild(created_meta.closest('.btn-group') || created_meta);
            }

            const exhibit_text_label = document.querySelector('#is-required-text');
            if (exhibit_text_label) {
                exhibit_text_label.innerHTML = 'Exhibit Text';
            }

            const title_label = document.querySelector('#item-title-input-label');
            if (title_label) {
                title_label.innerHTML = 'Title';
            }
        }

        itemMediaFieldsModule.prepare(kind, options);
    };

    obj.fill = function (record, kind) {

        if (!record) {
            return;
        }

        itemMediaFieldsModule.fill(record, kind);

        domModule.set_value('#item-text-align', record.text_alignment ?? 'left');

        if (record.layout) {
            check_first_radio(document.getElementsByName('layout'), value => value === record.layout);
        }

        const media_width = parseInt(record.media_width, 10);
        if (!isNaN(media_width)) {
            check_first_radio(document.getElementsByName('media_width'), value => parseInt(value, 10) === media_width);
        }
    };

    obj.get_common_grid_item_form_fields = function () {
        return obj.collect(get_kind_from_path());
    };

    obj.collect = function (kind) {

        return itemMediaFieldsModule.collect(kind, (item, show_error) => {

            // Clear any prior field-level error state.
            domModule.clear_field_error('#item-text-input', 'item-text-input-error');

            // Validate text content for text paths
            if (kind === 'text' && item.text.length === 0) {
                show_error('Please enter "Text" for this item', '#item-text-input');
                return false;
            }

            // Get optional published status
            const published_el = document.querySelector('#is-published');

            if (published_el) {
                item.is_published = published_el.value;
            }

            // Get layout radio button selections
            item.layout = helperModule.get_checked_radio_button(document.getElementsByName('layout'));
            item.media_width = helperModule.get_checked_radio_button(document.getElementsByName('media_width'));

            if (kind === 'text') {
                item.text_alignment = domModule.get_value('#item-text-align');
            }

            return true;
        });
    };

    obj.init = async function () {

        try {

            const kind = get_kind_from_path();

            if (kind === 'text') {
                obj.prepare('text');
            }

            const token = authModule.get_user_token();
            await authModule.check_auth(token);
            navModule.init();

            domModule.on('#item-background-color-picker', 'input', () => {
                domModule.set_value('#item-background-color', domModule.get_value('#item-background-color-picker'));
            });

            domModule.on('#item-background-color', 'input', () => {
                domModule.set_value('#item-background-color-picker', domModule.get_value('#item-background-color'));
            });

            domModule.on('#item-font-color-picker', 'input', () => {
                domModule.set_value('#item-font-color', domModule.get_value('#item-font-color-picker'));
            });

            domModule.on('#item-font-color', 'input', () => {
                domModule.set_value('#item-font-color-picker', domModule.get_value('#item-font-color'));
            });

            helperModule.show_form();

            if (kind === 'media') {
                obj.prepare('media', {
                    read_only: window.location.pathname.indexOf('details') !== -1
                });
            }

        } catch (error) {
            domModule.set_alert(document.querySelector('#message'), 'danger', error.message);
        }
    };

    return obj;

}());
