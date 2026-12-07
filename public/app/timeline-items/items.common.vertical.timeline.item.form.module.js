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

const itemsCommonVerticalTimelineItemFormModule = (function () {

    'use strict';

    let obj = {};

    // ==================== PUBLIC API ====================

    obj.set_message_selector = function (selector) {
        itemMediaFieldsModule.set_message_selector(selector);
    };

    obj.reset = function () {

        itemMediaFieldsModule.reset();

        const date_input = document.querySelector('#item-date-input');
        if (date_input !== null) {
            date_input.value = '';
        }

        domModule.clear_field_error('#item-date-input', 'item-date-input-error');
    };

    obj.prepare = function (kind, options) {
        itemMediaFieldsModule.prepare(kind, options);
    };

    obj.fill = function (record, kind) {

        if (!record) {
            return;
        }

        itemMediaFieldsModule.fill(record, kind);

        const date_input = document.querySelector('#item-date-input');
        if (date_input !== null) {
            date_input.value = record.date ? String(record.date).split('T')[0] : '';
        }
    };

    obj.collect = function (kind) {

        return itemMediaFieldsModule.collect(kind, (item, show_error) => {

            domModule.clear_field_error('#item-date-input', 'item-date-input-error');

            item.date = document.querySelector('#item-date-input')?.value?.trim() ?? '';

            // Validate required date field
            if (!item.date || item.date.length === 0) {
                show_error('Please enter a timeline date', '#item-date-input');
                return false;
            }

            // Validate date format (YYYY-MM-DD)
            const date_pattern = /^\d{4}-\d{2}-\d{2}$/;
            if (!date_pattern.test(item.date)) {
                show_error('Please enter a valid date format (YYYY-MM-DD)', '#item-date-input');
                return false;
            }

            // Validate date is a real date
            const date_obj = new Date(item.date);
            if (isNaN(date_obj.getTime())) {
                show_error('Please enter a valid date', '#item-date-input');
                return false;
            }

            return true;
        });
    };

    return obj;

}());
