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

const itemsTimelineModule = (function () {

    'use strict';

    const EXHIBITS_ENDPOINTS = endpointsModule.get_exhibits_endpoints();
    const LIST_MESSAGE = '#timeline-items-message';
    let obj = {};
    let timeline_item_table = null;
    let add_item_button = null;
    let is_list_wired = false;

    /**
     * Get timeline items from API
     *
     * @param {string} exhibit_id - The exhibit ID
     * @param {string} timeline_id - The timeline ID
     * @returns {Promise<Array|null>} Array of timeline items on success, null on error
     */
    async function get_timeline_items(exhibit_id, timeline_id) {

        try {
            // Validate input parameters
            if (!exhibit_id) {
                throw new Error('Exhibit ID is required');
            }

            if (!timeline_id) {
                throw new Error('Timeline ID is required');
            }

            // Validate parameter types
            if (typeof exhibit_id !== 'string' && typeof exhibit_id !== 'number') {
                throw new Error('Exhibit ID must be a string or number');
            }

            if (typeof timeline_id !== 'string' && typeof timeline_id !== 'number') {
                throw new Error('Timeline ID must be a string or number');
            }

            // Get endpoints configuration
            const EXHIBITS_ENDPOINTS = endpointsModule.get_exhibits_endpoints();

            // Validate endpoint configuration exists
            if (!EXHIBITS_ENDPOINTS?.exhibits?.timeline_item_records?.get?.endpoint) {
                throw new Error('Timeline item records endpoint not configured');
            }

            // Get authentication token
            const token = authModule.get_user_token();

            // Validate token
            if (!token || token === false) {
                console.error('No authentication token available');
                authModule.redirect_to_auth();
                return null;
            }

            // Build endpoint URL with proper encoding
            const endpoint = build_timeline_endpoint(
                EXHIBITS_ENDPOINTS.exhibits.timeline_item_records.get.endpoint,
                exhibit_id,
                timeline_id
            );

            // Make API request with timeout
            const response = await httpModule.req({
                method: 'GET',
                url: endpoint,
                headers: {
                    'Content-Type': 'application/json',
                    'x-access-token': token
                },
                timeout: 30000
            });

            // Validate response exists
            if (!response) {
                throw new Error('No response received from server');
            }

            // Validate status code
            if (response.status !== 200) {
                throw new Error(`Server returned status ${response.status}`);
            }

            // Validate response structure
            if (!response.data || typeof response.data !== 'object') {
                throw new Error('Invalid response data structure');
            }

            // Check if data exists
            if (!response.data.data) {
                console.warn('Response data.data is missing or empty');
                return [];
            }

            // Validate data is an array
            if (!Array.isArray(response.data.data)) {
                console.error('Response data.data is not an array');
                return [];
            }

            // Log success
            console.debug(`Retrieved ${response.data.data.length} timeline items`);

            return response.data.data;

        } catch (error) {
            console.error('Error getting timeline items:', error);

            // Display safe error message
            const message_element = document.querySelector('#message');
            if (message_element) {
                display_error_message(
                    message_element,
                    error.message || 'Unable to retrieve timeline items'
                );
            }

            return null;
        }
    }

    /**
     * Build timeline endpoint URL with proper parameter encoding
     *
     * @param {string} endpoint_template - Endpoint template with placeholders
     * @param {string|number} exhibit_id - Exhibit ID
     * @param {string|number} timeline_id - Timeline ID
     * @returns {string} Complete endpoint URL
     */
    function build_timeline_endpoint(endpoint_template, exhibit_id, timeline_id) {
        // Convert IDs to strings
        const exhibit_id_str = String(exhibit_id);
        const timeline_id_str = String(timeline_id);

        // Replace placeholders with encoded values
        let endpoint = endpoint_template
            .replace(':exhibit_id', encodeURIComponent(exhibit_id_str))
            .replace(':timeline_id', encodeURIComponent(timeline_id_str));

        return endpoint;
    }

    /**
     * Display error message
     *
     * @param {HTMLElement} element - The message container element
     * @param {string} message - The message text
     */
    function display_error_message(element, message) {
        domModule.set_alert(element, 'danger', message);
    }

    /**
     * Validates UUID format
     * @param {string} value - Value to validate
     * @returns {boolean} True if valid UUID format
     */
    function is_valid_uuid(value) {

        if (typeof value !== 'string' || value.length === 0) {
            return false;
        }

        const uuid_pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        return uuid_pattern.test(value);
    }

    /**
     * Displays timeline items for the current exhibit and timeline
     * @returns {Promise<boolean>} Success status
     */
    obj.display_timeline_items = async function () {

        try {
            return await draw_timeline_items();
        } catch (error) {
            console.error('Error displaying timeline items:', error);
            display_error_message(document.querySelector('#message'), 'Unable to retrieve timeline items');
            return false;
        }
    };

    async function draw_timeline_items() {

        const exhibit_id = helperModule.get_parameter_by_name('exhibit_id');
        const timeline_id = helperModule.get_parameter_by_name('timeline_id');
        const timeline_items_table = document.querySelector('#timeline-items');
        const card_element = document.querySelector('#item-card');
        const is_first_draw = timeline_item_table === null;

        if (!is_valid_uuid(exhibit_id) || !is_valid_uuid(timeline_id)) {
            display_error_message(document.querySelector('#message'), 'Invalid exhibit or timeline identifier');
            return false;
        }

        if (is_first_draw) {

            if (timeline_items_table !== null) {
                timeline_items_table.style.visibility = 'hidden';
            }

            if (card_element !== null) {
                card_element.style.minHeight = '200px';
            }

            domModule.set_loading('#message', 'Loading timeline items...');

            await exhibitsModule.set_exhibit_title(exhibit_id);
        }

        const items = await get_timeline_items(exhibit_id, timeline_id);

        if (items === null) {

            if (timeline_items_table !== null) {
                timeline_items_table.style.visibility = 'visible';
            }

            return false;
        }

        if (is_first_draw) {
            domModule.empty('#message');
        }

        const rows = await Promise.all(items.map(item => itemsListDisplayModule.display_timeline_items(item)));
        const saved_search = timeline_item_table === null ? '' : timeline_item_table.search();
        const saved_order = timeline_item_table === null ? [[1, 'asc']] : timeline_item_table.order();

        if (timeline_item_table !== null) {
            timeline_item_table.destroy();
            timeline_item_table = null;
        }

        const timeline_item_list = document.querySelector('#timeline-item-list');
        const timeline_template = document.createElement('template');
        timeline_template.innerHTML = rows.join('');
        timeline_item_list.textContent = '';
        timeline_item_list.appendChild(timeline_template.content);

        if (add_item_button === null) {
            add_item_button = document.querySelector('#add-timeline-item-btn');
        }

        timeline_item_table = new DataTable('#timeline-items', {
            paging: false,
            order: saved_order,
            search: { search: saved_search },
            columnDefs: [
                {
                    target: 1,
                    visible: false,
                    searchable: true
                }
            ],
            language: {
                emptyTable: 'No timeline items found',
                zeroRecords: 'No matching timeline items found',
                info: 'Showing _START_ - _END_ of _TOTAL_ results',
                infoEmpty: 'No timeline items available',
                infoFiltered: '(filtered from _MAX_ total timeline items)',
                search: 'Search timeline items:'
            },
            layout: {
                topEnd: add_item_button === null ? 'search' : ['search', add_item_button]
            }
        });

        if (add_item_button !== null) {
            add_item_button.hidden = false;
        }

        const table_body = document.querySelector('#timeline-items tbody');

        if (table_body !== null && is_list_wired === false) {
            is_list_wired = true;
            table_body.addEventListener('click', on_status_click);
        }

        if (timeline_items_table !== null) {
            timeline_items_table.style.visibility = 'visible';
        }

        if (card_element !== null) {
            card_element.style.minHeight = '';
        }

        return true;
    }

    async function on_status_click(event) {

        const target = event.target.closest('.publish-item, .suppress-item');

        if (target === null) {
            return;
        }

        event.preventDefault();

        const uuid = target.getAttribute('id');

        if (uuid === null) {
            return;
        }

        if (target.classList.contains('publish-item')) {
            await publish_timeline_item(uuid);
        } else {
            await suppress_timeline_item(uuid);
        }
    }

    function status_endpoint(action, uuid) {
        return EXHIBITS_ENDPOINTS.exhibits.timeline_item_records[`timeline_item_${action}`].post.endpoint
            .replace(':exhibit_id', encodeURIComponent(helperModule.get_parameter_by_name('exhibit_id')))
            .replace(':timeline_id', encodeURIComponent(helperModule.get_parameter_by_name('timeline_id')))
            .replace(':timeline_item_id', encodeURIComponent(uuid));
    }

    function show_failure(response, fallback) {

        const failure_message = response?.data?.message;

        domModule.show_message(LIST_MESSAGE, 'danger', typeof failure_message === 'string' && failure_message.length > 0
            ? failure_message
            : fallback);
    }

    async function publish_timeline_item(uuid) {

        try {

            const response = await httpModule.request('POST', `${status_endpoint('publish', uuid)}?type=timeline_item`);

            if (response && response.status === 200) {
                await obj.display_timeline_items();
                return true;
            }

            if (response && response.status === 403) {
                domModule.show_message(LIST_MESSAGE, 'danger', 'You do not have permission to publish this record.', 5000);
                return false;
            }

            if (response && response.status === 422) {
                domModule.show_message(LIST_MESSAGE, 'warning', response.data?.message ?? 'Unable to publish timeline item');
                return false;
            }

            show_failure(response, 'Unable to publish the timeline item. Please try again.');
            return false;

        } catch (error) {
            domModule.show_message(LIST_MESSAGE, 'danger', error.message);
            return false;
        }
    }

    async function suppress_timeline_item(uuid) {

        try {

            const response = await httpModule.request('POST', `${status_endpoint('suppress', uuid)}?type=timeline_item`);

            if (response && response.status === 200) {
                await obj.display_timeline_items();
                return true;
            }

            if (response && response.status === 403) {
                domModule.show_message(LIST_MESSAGE, 'danger', 'You do not have permission to unpublish this record.', 5000);
                return false;
            }

            if (response && response.status === 422) {
                domModule.show_message(LIST_MESSAGE, 'warning', response.data?.message ?? 'Unable to unpublish timeline item');
                return false;
            }

            show_failure(response, 'Unable to unpublish the timeline item. Please try again.');
            return false;

        } catch (error) {
            domModule.show_message(LIST_MESSAGE, 'danger', error.message);
            return false;
        }
    }

    return obj;

}());
