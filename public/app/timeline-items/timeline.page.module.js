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

const timelinePageModule = (function () {

    'use strict';

    const EXHIBITS_ENDPOINTS = endpointsModule.get_exhibits_endpoints();
    const DELETE_MODAL = '#timeline-item-delete-modal';
    const DELETE_MESSAGE = '#timeline-item-delete-message';
    const PAGE_MESSAGE = '#message';
    const LIST_MESSAGE = '#timeline-items-message';
    const SUCCESS_MESSAGE_DELAY = 3000;

    const obj = {};
    let ids = { exhibit_id: null, timeline_id: null };
    let can_edit = null;
    let pending_delete = null;
    let added_item_id = null;
    let is_saving = false;
    let is_deleting = false;

    function set_hidden(selector, is_hidden) {
        const target = document.querySelector(selector);
        if (target !== null) {
            target.hidden = is_hidden;
        }
    }

    function notify(selector, type, text) {
        domModule.show_message(selector, type, text, type === 'success' ? SUCCESS_MESSAGE_DELAY : 0);
    }

    function timeline_endpoint(method) {
        return EXHIBITS_ENDPOINTS.exhibits.timeline_records[method].endpoint
            .replace(':exhibit_id', encodeURIComponent(ids.exhibit_id))
            .replace(':timeline_id', encodeURIComponent(ids.timeline_id));
    }

    function row_toggle(item_id) {
        return document.querySelector(`#timeline-item-list tr[id^="${item_id}_timelineitem_"] .item-actions-toggle`);
    }

    async function load_timeline_record() {

        try {

            const response = await httpModule.request('GET', timeline_endpoint('get'));

            if (!response || response.status !== 200 || !response.data?.data) {
                return null;
            }

            return response.data.data;

        } catch (error) {
            console.error('Error loading timeline:', error.message);
            return null;
        }
    }

    function set_created(record) {

        const created = document.querySelector('#created');

        if (created === null) {
            return;
        }

        const parts = [];

        if (record.created_by && record.created) {
            parts.push(`Created by ${record.created_by} on ${helperModule.format_date(new Date(record.created))}`);
        }

        if (record.updated_by && record.updated) {
            parts.push(`Last updated by ${record.updated_by} on ${helperModule.format_date(new Date(record.updated))}`);
        }

        created.textContent = '';

        parts.forEach((part, index) => {

            if (index > 0) {
                created.appendChild(document.createTextNode(' | '));
            }

            const em = document.createElement('em');
            em.textContent = part;
            created.appendChild(em);
        });
    }

    async function fill_form(record) {

        set_created(record);
        rteModule.set_html('timeline-text-input', record.text || '');
        domModule.set_value('#timeline-internal-name-input', helperModule.unescape(record.internal_name || ''));
        domModule.set_value('#timeline-orientation', record.orientation ?? 'vertical');

        await itemsCommonVerticalTimelineFormModule.wait_for_styles();
        itemsCommonVerticalTimelineFormModule.set_item_style(record.styles);

        domModule.set_value('#margins', record.margins ?? 'medium');
        domModule.set_value('#text-align', record.text_alignment ?? 'left');
    }

    function set_form_read_only(is_read_only) {

        document.querySelectorAll('#timeline-data-card input, #timeline-data-card select').forEach(field => {
            field.disabled = is_read_only;
        });

        rteModule.set_enabled('timeline-text-input', !is_read_only);

        set_hidden('#save-timeline-btn', is_read_only);
    }

    async function load_form() {

        const record = await load_timeline_record();

        if (record === null) {
            notify(PAGE_MESSAGE, 'danger', 'Unable to load the timeline. Please try again.');
            return false;
        }

        await fill_form(record);

        if (can_edit === null) {
            can_edit = await authModule.has_permissions(['update_item', 'update_any_item'], 'timeline', ids.exhibit_id, ids.timeline_id);
        }

        const is_published = record.is_published === 1;
        const offers_edit = is_published && can_edit;

        set_form_read_only(is_published || can_edit === false);
        set_hidden('#edit-timeline-btn', !offers_edit);
        set_hidden('#timeline-published-note', !offers_edit);
        set_hidden('#timeline-no-permission-note', can_edit);

        return true;
    }

    function edit_published_timeline() {

        set_form_read_only(false);
        set_hidden('#edit-timeline-btn', true);

        const first_field = document.querySelector('#timeline-internal-name-input');

        if (first_field !== null) {
            first_field.focus();
        }
    }

    async function save_timeline() {

        if (is_saving === true) {
            return false;
        }

        window.scrollTo(0, 0);

        const data = itemsCommonVerticalTimelineFormModule.get_common_timeline_form_fields();

        if (data === false) {
            return false;
        }

        data.updated_by = helperModule.get_user_name();
        is_saving = true;

        try {

            const response = await httpModule.request('PUT', timeline_endpoint('put'), data);

            if (response && response.status === 201) {
                await load_form();
                notify(PAGE_MESSAGE, 'success', 'Timeline record updated');
                return true;
            }

            if (response && response.status === 403) {
                notify(PAGE_MESSAGE, 'danger', 'You do not have permission to update this timeline.');
                return false;
            }

            const server_message = response?.data?.message;

            notify(PAGE_MESSAGE, 'danger', typeof server_message === 'string' && server_message.length > 0
                ? server_message
                : 'Unable to update timeline record. Please try again.');

            return false;

        } catch (error) {
            console.error('Error saving timeline:', error.message);
            notify(PAGE_MESSAGE, 'danger', 'Unable to update timeline record. Please try again.');
            return false;

        } finally {
            is_saving = false;
        }
    }

    async function add_item(event) {

        const button = event.currentTarget;
        const is_allowed = await authModule.has_permissions(['add_item', 'add_item_to_any_exhibit'], 'timeline_item', ids.exhibit_id, null);

        if (is_allowed === false) {
            notify(LIST_MESSAGE, 'danger', 'You do not have permission to add item.');
            return false;
        }

        added_item_id = null;

        return itemModalModule.open_add(() => (added_item_id === null ? null : row_toggle(added_item_id)) || button);
    }

    function request_delete(item_id, title) {

        pending_delete = { item_id: item_id };

        domModule.empty(DELETE_MESSAGE);
        domModule.set_text('#timeline-item-delete-name', title);
        $(DELETE_MODAL).modal('show');

        return true;
    }

    async function confirm_delete() {

        if (is_deleting === true || pending_delete === null) {
            return false;
        }

        const item_id = pending_delete.item_id;
        const is_still_pending = () => pending_delete !== null && pending_delete.item_id === item_id;

        is_deleting = true;

        try {

            const endpoint = EXHIBITS_ENDPOINTS.exhibits.timeline_item_records.delete.endpoint
                .replace(':exhibit_id', encodeURIComponent(ids.exhibit_id))
                .replace(':timeline_id', encodeURIComponent(ids.timeline_id))
                .replace(':item_id', encodeURIComponent(item_id));

            const response = await httpModule.request('DELETE', `${endpoint}?type=timeline_item`);

            if (response && response.status === 204) {
                if (is_still_pending()) {
                    pending_delete = null;
                    $(DELETE_MODAL).modal('hide');
                }
                await itemsTimelineModule.display_timeline_items();
                notify(LIST_MESSAGE, 'success', 'Timeline item deleted');
                return true;
            }

            let error_text = 'Unable to delete the timeline item. Please try again.';

            if (response && response.status === 403) {
                error_text = 'You do not have permission to delete this item.';
            } else if (response && response.status === 404) {
                error_text = 'Timeline item not found.';
            } else if (response && typeof response.data?.message === 'string' && response.data.message.length > 0) {
                error_text = response.data.message;
            }

            if (is_still_pending()) {
                domModule.set_alert(DELETE_MESSAGE, 'danger', error_text);
            }

            return false;

        } catch (error) {
            console.error('Error deleting timeline item:', error.message);
            if (is_still_pending()) {
                domModule.set_alert(DELETE_MESSAGE, 'danger', 'Unable to delete the timeline item. Please try again.');
            }
            return false;

        } finally {
            is_deleting = false;
        }
    }

    function on_delete_hidden() {

        const toggle = pending_delete === null ? null : row_toggle(pending_delete.item_id);

        pending_delete = null;

        if (toggle !== null) {
            toggle.focus();
            return;
        }

        const main = document.querySelector('#main');

        if (main !== null) {
            main.focus({ preventScroll: true });
        }
    }

    function on_row_action(event) {

        const target = event.target.closest('[data-action="edit-item"], [data-action="details-item"], [data-action="delete-item"]');

        if (target === null) {
            return;
        }

        event.preventDefault();

        const row = target.closest('tr');

        if (row === null || !row.id) {
            return;
        }

        const parts = row.id.split('_');
        const item_id = parts[0];
        const item_type = parts.slice(2).join('_');
        const action = target.dataset.action;
        const trigger = () => row_toggle(item_id);

        if (action === 'delete-item') {
            const title = row.querySelector('.item-title');
            request_delete(item_id, title === null ? 'Untitled timeline item' : title.textContent);
            return;
        }

        if (action === 'edit-item') {
            itemModalModule.open_edit(item_id, item_type, trigger);
            return;
        }

        itemModalModule.open_details(item_id, item_type, trigger);
    }

    async function on_item_saved(result) {

        if (result.action === 'added') {
            added_item_id = result.item_id || null;
        }

        await itemsTimelineModule.display_timeline_items();
        notify(LIST_MESSAGE, 'success', result.action === 'added' ? 'Timeline item added' : 'Timeline item saved');

        if (result.item_id && document.activeElement === document.body) {
            const toggle = row_toggle(result.item_id);
            if (toggle !== null) {
                toggle.focus();
            }
        }
    }

    obj.init = async function () {

        ids = {
            exhibit_id: helperModule.get_parameter_by_name('exhibit_id'),
            timeline_id: helperModule.get_parameter_by_name('timeline_id')
        };

        await itemsCommonVerticalTimelineFormModule.init();
        set_form_read_only(true);
        await itemsCommonVerticalTimelineFormModule.wait_for_styles();
        set_form_read_only(true);

        itemModalModule.init({
            container: 'timeline',
            exhibit_id: ids.exhibit_id,
            timeline_id: ids.timeline_id,
            on_saved: on_item_saved,
            on_load_failed: () => notify(LIST_MESSAGE, 'danger', 'Unable to load the timeline item. Please try again.')
        });

        domModule.on('#save-timeline-btn', 'click', save_timeline);
        domModule.on('#edit-timeline-btn', 'click', edit_published_timeline);
        domModule.on('#add-timeline-item-btn', 'click', add_item);
        domModule.on('#timeline-item-list', 'click', on_row_action);
        domModule.on('#timeline-item-delete-confirm-btn', 'click', confirm_delete);
        $(DELETE_MODAL).on('hidden.bs.modal', on_delete_hidden);

        await itemsTimelineModule.display_timeline_items();
        await load_form();
    };

    return obj;

}());
