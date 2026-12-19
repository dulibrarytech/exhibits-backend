/**

 Copyright 2023 University of Denver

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

const helperModule = (function () {

    'use strict';

    let obj = {};

    /**
     * Gets url parameter
     * @param name
     * @param url
     */
    obj.get_parameter_by_name = function (name, url) {

        try {

            if (!name || typeof name !== 'string') {
                console.warn('Invalid or missing parameter name');
                return null;
            }

            // Use provided URL or default to current location
            const target_url = url && typeof url === 'string' ? url : window.location.href;

            if (!target_url || typeof target_url !== 'string') {
                console.warn('Invalid URL provided');
                return null;
            }

            // Use URLSearchParams for modern, reliable parsing
            try {
                const url_obj = new URL(target_url);
                const search_params = new URLSearchParams(url_obj.search);

                const param_value = search_params.get(name);

                // Return null if parameter doesn't exist
                if (param_value === null) {
                    return null;
                }

                // Return empty string if parameter exists but has no value
                if (param_value === '') {
                    return '';
                }

                // Validate parameter value is a string
                if (typeof param_value !== 'string') {
                    console.warn(`Parameter value is not a string: ${name}`);
                    return null;
                }

                // Sanitize to prevent XSS attacks
                const sanitized_value = DOMPurify.sanitize(param_value, {ALLOWED_TAGS: []});

                // Validate sanitization didn't remove content (indicates malicious input)
                if (sanitized_value !== param_value) {
                    console.warn(`Parameter contained potentially malicious content: ${name}`);
                    return null;
                }

                return sanitized_value;

            } catch (url_error) {
                // Fallback to regex parsing for edge cases or invalid URLs
                console.debug('URLSearchParams failed, using regex fallback:', url_error.message);
                return parse_parameter_regex(name, target_url);
            }

        } catch (error) {
            console.error('Error in get_parameter_by_name:', error.message);
            show_error_message(`An error occurred: ${error.message}`);
            return null;
        }
    };

    // Fallback regex-based parameter parsing
    function parse_parameter_regex(name, url) {

        try {

            if (!name || typeof name !== 'string' || !url || typeof url !== 'string') {
                return null;
            }

            // Escape special regex characters in parameter name
            const escaped_name = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

            // Create regex pattern for parameter matching
            const param_pattern = new RegExp(`[?&]${escaped_name}(=([^&#]*)|&|#|$)`, 'i');
            const matches = param_pattern.exec(url);

            // Return null if parameter not found
            if (!matches) {
                return null;
            }

            // Return empty string if parameter has no value
            if (!matches[2]) {
                return '';
            }

            // Decode and sanitize parameter value
            const decoded_value = decodeURIComponent(matches[2].replace(/\+/g, ' '));

            // Validate decoded value is a string
            if (typeof decoded_value !== 'string') {
                console.warn(`Decoded parameter value is not a string: ${name}`);
                return null;
            }

            // Sanitize to prevent XSS attacks
            const sanitized_value = DOMPurify.sanitize(decoded_value, {ALLOWED_TAGS: []});

            // Validate sanitization didn't remove content
            if (sanitized_value !== decoded_value) {
                console.warn(`Parameter contained potentially malicious content: ${name}`);
                return null;
            }

            return sanitized_value;

        } catch (error) {
            console.error('Error in parse_parameter_regex:', error.message);
            return null;
        }
    }

    // Helper function for consistent error messaging
    function show_error_message(message) {
        try {
            const message_el = document.querySelector('#message');
            if (message_el) {
                domModule.set_alert(message_el, 'danger', message);
            }
        } catch (error) {
            console.error('Error displaying message:', error.message);
        }
    }

    obj.unescape = function (data) { // _safe

        try {
            // Validate input parameter
            if (data === null || data === undefined) {
                return '';
            }

            // Convert to string if necessary
            if (typeof data !== 'string') {
                console.warn(`Data is not a string, converting from ${typeof data}`);
                data = String(data);
            }

            // Return empty string for empty input
            if (data === '' || data.trim() === '') {
                return '';
            }

            // HTML entity map for common entities
            const entity_map = {
                '&amp;': '&',
                '&lt;': '<',
                '&gt;': '>',
                '&quot;': '"',
                '&#39;': "'",
                '&#x27;': "'",
                '&#x2F;': '/',
                '&apos;': "'"
            };

            // Replace HTML entities using the map
            let unescaped_value = data;
            for (const [entity, character] of Object.entries(entity_map)) {
                unescaped_value = unescaped_value.split(entity).join(character);
            }

            // Handle numeric character references (&#123; or &#xABC;)
            unescaped_value = unescaped_value.replace(/&#(\d+);/g, (match, dec) => {

                const code = parseInt(dec, 10);

                // Validate character code is in valid range
                if (code > 0 && code <= 0x10FFFF) {
                    return String.fromCharCode(code);
                }
                return match;
            });

            // Handle hex character references (&#xABC; or &#XABC;)
            unescaped_value = unescaped_value.replace(/&#x([0-9a-fA-F]+);/g, (match, hex) => {

                const code = parseInt(hex, 16);

                // Validate character code is in valid range
                if (code > 0 && code <= 0x10FFFF) {
                    return String.fromCharCode(code);
                }
                return match;
            });

            // Validate result is a string
            if (typeof unescaped_value !== 'string') {
                console.warn('Unescaped value is not a string');
                return '';
            }

            return unescaped_value;

        } catch (error) {
            console.error('Error in unescape_safe:', error.message);
            show_error_message(`An error occurred: ${error.message}`);
            return '';
        }
    };

    obj.strip_html = function (html) {

        try {

            if (html === null || html === undefined) {
                return '';
            }

            // Convert to string if necessary
            if (typeof html !== 'string') {
                console.warn(`Input is not a string, converting from ${typeof html}`);
                html = String(html);
            }

            // Return empty string for empty input
            if (html === '' || html.trim() === '') {
                return '';
            }

            try {
                const parser = new DOMParser();
                const dom = parser.parseFromString(html, 'text/html');
                const text_content = dom.body.textContent || '';

                return text_content;

            } catch (parser_error) {
                console.debug('DOMParser failed, using regex fallback:', parser_error.message);
                return strip_html_regex(html);
            }

        } catch (error) {
            console.error('Error in strip_html:', error.message);
            show_error_message(`An error occurred: ${error.message}`);
            return '';
        }
    };

    // Fallback regex-based HTML stripping (less secure but works everywhere)
    function strip_html_regex(html) {

        try {
            // Validate input
            if (!html || typeof html !== 'string') {
                return '';
            }

            let stripped = html.replace(/<[^>]*>/g, '');

            // Remove multiple consecutive spaces
            stripped = stripped.replace(/\s+/g, ' ');

            // Trim leading and trailing whitespace
            stripped = stripped.trim();

            // Decode common HTML entities
            const entity_map = {
                '&amp;': '&',
                '&lt;': '<',
                '&gt;': '>',
                '&quot;': '"',
                '&#39;': "'",
                '&#x27;': "'",
                '&#x2F;': '/'
            };

            for (const [entity, character] of Object.entries(entity_map)) {
                stripped = stripped.split(entity).join(character);
            }

            // Handle numeric character references
            stripped = stripped.replace(/&#(\d+);/g, (match, dec) => {
                const code = parseInt(dec, 10);

                if (code > 0 && code <= 0x10FFFF) {
                    return String.fromCharCode(code);
                }
                return match;
            });

            // Handle hex character references
            stripped = stripped.replace(/&#x([0-9a-fA-F]+);/g, (match, hex) => {

                const code = parseInt(hex, 16);

                if (code > 0 && code <= 0x10FFFF) {
                    return String.fromCharCode(code);
                }
                return match;
            });

            // Validate result is a string
            if (typeof stripped !== 'string') {
                console.warn('Stripped value is not a string');
                return '';
            }

            return stripped;

        } catch (error) {
            console.error('Error in strip_html_regex:', error.message);
            return '';
        }
    }

    obj.is_valid_link_url = function (value) {

        if (typeof value !== 'string') {
            return false;
        }

        const link = value.trim();

        return /^(?:https?:|mailto:|tel:|\/(?!\/)|#)/i.test(link)
            || /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d{1,5})?(?:[/?#]\S*)?$/i.test(link);
    };

    obj.get_checked_radio_button = function (radio_buttons) {

        try {

            if (!radio_buttons) {
                console.warn('Missing radio_buttons parameter');
                return null;
            }

            // Validate input is array-like (NodeList or Array)
            if (!radio_buttons.length) {
                console.warn('radio_buttons is not array-like or is empty');
                return null;
            }

            // Ensure radio_buttons is iterable
            if (typeof radio_buttons[Symbol.iterator] !== 'function' && typeof radio_buttons.length !== 'number') {
                console.warn('radio_buttons is not iterable');
                return null;
            }

            const buttons_array = Array.from(radio_buttons);

            const checked_button = buttons_array.find(button => {
                // Validate button is an object with checked property
                if (!button || typeof button !== 'object' || !('checked' in button)) {
                    console.warn('Invalid radio button element in collection');
                    return false;
                }

                return button.checked === true;
            });

            // Return value of checked button or null if none found
            if (!checked_button) {
                console.debug('No radio button is currently checked');
                return null;
            }

            // Validate checked button has value property
            if (!('value' in checked_button)) {
                console.warn('Checked radio button does not have value property');
                return null;
            }

            // Validate value is a string
            const button_value = String(checked_button.value);

            if (button_value === '' || button_value === 'undefined') {
                console.warn('Checked radio button has empty or undefined value');
                return null;
            }

            return button_value;

        } catch (error) {
            console.error('Error in get_checked_radio_button:', error.message);
            show_error_message(`An error occurred: ${error.message}`);
            return null;
        }
    };

    /**
     * Gets current year
     */
    obj.get_current_year = function () {

        try {
            const cdate = new Date().getFullYear();
            domModule.html('#cdate', DOMPurify.sanitize(cdate));
        } catch (error) {
            domModule.set_alert(document.querySelector('#message'), 'danger', error.message);
        }
    };

    /**
     * Formats date
     * @param date
     */
    obj.format_date = function formatDate(date) {
        const month = (1 + date.getMonth()).toString().padStart(2, '0');
        const day = date.getDate().toString().padStart(2, '0');
        const year = date.getFullYear();
        const hours = date.getHours().toString().padStart(2, '0');
        const minutes = date.getMinutes().toString().padStart(2, '0');
        const seconds = date.getSeconds().toString().padStart(2, '0');
        return `${month}/${day}/${year} @ ${hours}:${minutes}:${seconds}`;
    };

    /**
     * Show form cards by making them visible
     *
     * @param {number} delay - Delay in milliseconds before showing (default: 0)
     * @param {string} selector - CSS selector for cards (default: '.card')
     * @param {boolean} use_animation - Whether to use fade-in animation (default: false)
     * @returns {boolean} True if successful, false otherwise
     */
    obj.show_form = function (delay = 0, selector = '.card', use_animation = false) {

        try {
            // Validate delay parameter
            const show_delay = validate_delay(delay);

            // Get form cards
            const form_cards = get_form_cards(selector);

            // Check if any cards found
            if (!form_cards || form_cards.length === 0) {
                console.warn(`No elements found with selector: ${selector}`);
                return false;
            }

            // Show cards immediately if no delay
            if (show_delay === 0) {
                show_cards(form_cards, use_animation);
                return true;
            }

            // Show cards after delay
            setTimeout(() => {
                show_cards(form_cards, use_animation);
            }, show_delay);

            return true;

        } catch (error) {
            console.error('Error showing form:', error);

            // Display safe error message
            const message_element = document.querySelector('#message');
            if (message_element) {
                display_error_message(
                    message_element,
                    error.message || 'Unable to show form'
                );
            }

            return false;
        }
    };

    /**
     * Validate delay parameter
     *
     * @param {number} delay - Delay value to validate
     * @returns {number} Valid delay (0 or positive integer)
     */
    function validate_delay(delay) {
        // Convert to number if string
        const delay_number = typeof delay === 'string' ? parseInt(delay, 10) : delay;

        // Validate is number
        if (typeof delay_number !== 'number' || isNaN(delay_number)) {
            console.warn('Invalid delay, using 0');
            return 0;
        }

        // Ensure non-negative
        if (delay_number < 0) {
            console.warn('Negative delay not allowed, using 0');
            return 0;
        }

        // Cap at reasonable maximum (10 seconds)
        if (delay_number > 10000) {
            console.warn('Delay too large, capping at 10 seconds');
            return 10000;
        }

        return Math.floor(delay_number);
    }

    /**
     * Get form cards using selector
     *
     * @param {string} selector - CSS selector
     * @returns {Array<HTMLElement>} Array of elements
     */
    function get_form_cards(selector) {

        try {

            // Validate selector
            if (!selector || typeof selector !== 'string') {
                console.error('Invalid selector');
                return [];
            }

            // Try querySelectorAll (more flexible)
            const elements = document.querySelectorAll(selector);

            if (!elements) {
                return [];
            }

            // Convert NodeList to Array
            return Array.from(elements);

        } catch (error) {
            console.error('Error getting form cards:', error);
            return [];
        }
    }

    /**
     * Show cards by making them visible
     *
     * @param {Array<HTMLElement>} cards - Array of card elements
     * @param {boolean} use_animation - Whether to use fade-in animation
     */
    function show_cards(cards, use_animation = false) {
        if (!cards || cards.length === 0) {
            return;
        }

        // Use requestAnimationFrame for smooth rendering
        requestAnimationFrame(() => {
            cards.forEach(card => {
                if (!card || !(card instanceof HTMLElement)) {
                    console.warn('Invalid card element, skipping');
                    return;
                }

                try {
                    if (use_animation) {
                        // Add fade-in animation class
                        show_card_with_animation(card);
                    } else {
                        // Simple visibility change
                        show_card_simple(card);
                    }
                } catch (error) {
                    console.error('Error showing card:', error);
                }
            });
        });
    }

    /**
     * Show card with simple visibility change
     *
     * @param {HTMLElement} card - Card element
     */
    function show_card_simple(card) {
        // Remove hidden class if present
        if (card.classList.contains('hidden')) {
            card.classList.remove('hidden');
        }

        // Set visibility to visible
        card.style.visibility = 'visible';

        // Also ensure display is not none
        if (card.style.display === 'none') {
            card.style.display = '';
        }

        // Set opacity to 1 if it was 0
        if (card.style.opacity === '0') {
            card.style.opacity = '1';
        }
    }

    /**
     * Show card with fade-in animation
     *
     * @param {HTMLElement} card - Card element
     */
    function show_card_with_animation(card) {
        // Set initial state
        card.style.visibility = 'visible';
        card.style.opacity = '0';
        card.style.transition = 'opacity 0.3s ease-in';

        // Remove display none if present
        if (card.style.display === 'none') {
            card.style.display = '';
        }

        // Trigger reflow to ensure transition works
        void card.offsetHeight;

        // Fade in
        requestAnimationFrame(() => {
            card.style.opacity = '1';
        });

        // Remove hidden class if present
        if (card.classList.contains('hidden')) {
            card.classList.remove('hidden');
        }
    }

    /**
     * Hide form cards (opposite of show_form)
     *
     * @param {string} selector - CSS selector for cards (default: '.card')
     * @param {boolean} use_animation - Whether to use fade-out animation (default: false)
     * @returns {boolean} True if successful, false otherwise
     */
    obj.hide_form = function (selector = '.card', use_animation = false) {

        try {

            const form_cards = get_form_cards(selector);

            if (!form_cards || form_cards.length === 0) {
                console.warn(`No elements found with selector: ${selector}`);
                return false;
            }

            hide_cards(form_cards, use_animation);
            return true;

        } catch (error) {
            console.error('Error hiding form:', error);
            return false;
        }
    };

    /**
     * Hide cards
     *
     * @param {Array<HTMLElement>} cards - Array of card elements
     * @param {boolean} use_animation - Whether to use fade-out animation
     */
    function hide_cards(cards, use_animation = false) {
        if (!cards || cards.length === 0) {
            return;
        }

        requestAnimationFrame(() => {
            cards.forEach(card => {
                if (!card || !(card instanceof HTMLElement)) {
                    return;
                }

                try {
                    if (use_animation) {
                        hide_card_with_animation(card);
                    } else {
                        hide_card_simple(card);
                    }
                } catch (error) {
                    console.error('Error hiding card:', error);
                }
            });
        });
    }

    /**
     * Hide card with simple visibility change
     *
     * @param {HTMLElement} card - Card element
     */
    function hide_card_simple(card) {
        card.style.visibility = 'hidden';
    }

    /**
     * Hide card with fade-out animation
     *
     * @param {HTMLElement} card - Card element
     */
    function hide_card_with_animation(card) {
        card.style.transition = 'opacity 0.3s ease-out';
        card.style.opacity = '0';

        // Set visibility hidden after animation completes
        setTimeout(() => {
            card.style.visibility = 'hidden';
        }, 300);
    }

    /**
     * Toggle form visibility
     *
     * @param {string} selector - CSS selector for cards (default: '.card')
     * @param {boolean} use_animation - Whether to use animation (default: false)
     * @returns {boolean} True if shown, false if hidden
     */
    obj.toggle_form = function (selector = '.card', use_animation = false) {

        try {

            const form_cards = get_form_cards(selector);

            if (!form_cards || form_cards.length === 0) {
                console.warn(`No elements found with selector: ${selector}`);
                return false;
            }

            // Check if first card is visible to determine action
            const first_card = form_cards[0];
            const is_visible = first_card.style.visibility !== 'hidden' &&
                getComputedStyle(first_card).visibility !== 'hidden';

            if (is_visible) {
                hide_cards(form_cards, use_animation);
                return false;
            } else {
                show_cards(form_cards, use_animation);
                return true;
            }

        } catch (error) {
            console.error('Error toggling form:', error);
            return false;
        }
    };

    function display_error_message(element, message) {
        if (!element) {
            return;
        }

        element.textContent = '';

        const alert_div = document.createElement('div');
        alert_div.className = 'alert alert-danger';
        alert_div.setAttribute('role', 'alert');

        const icon = document.createElement('i');
        icon.className = 'fa fa-exclamation';
        icon.setAttribute('aria-hidden', 'true');
        alert_div.appendChild(icon);

        const text = document.createTextNode(` ${message}`);
        alert_div.appendChild(text);

        element.appendChild(alert_div);
    }

    obj.get_user_name = function () {

        try {

            if (!authModule || typeof authModule.get_user_profile_data !== 'function') {
                console.error('authModule or get_user_profile_data not available');
                return null;
            }

            // Get user profile data
            const profile = authModule.get_user_profile_data();

            // Validate profile exists and has a name
            if (!profile || typeof profile !== 'object') {
                console.warn('User profile data not available');
                return null;
            }

            // Return name if it exists, otherwise return null
            return profile.name || null;

        } catch (error) {
            console.error('Error getting user name:', error);
            return null;
        }
    };

    obj.get_owner = function () {

        try {

            if (!authModule || typeof authModule.get_user_profile_data !== 'function') {
                console.error('authModule or get_user_profile_data not available');
                return null;
            }

            // Get user profile data
            const profile = authModule.get_user_profile_data();

            // Validate profile exists and has a uid
            if (!profile || typeof profile !== 'object') {
                console.warn('User profile data not available');
                return null;
            }

            if (!profile.uid) {
                console.warn('User UID not available in profile');
                return null;
            }

            // Parse UID to integer with radix
            const owner_id = parseInt(profile.uid, 10);

            // Validate parsed value is a valid number
            if (isNaN(owner_id)) {
                console.error('Invalid UID value:', profile.uid);
                return null;
            }

            return owner_id;

        } catch (error) {
            console.error('Error getting owner ID:', error);
            return null;
        }
    };

    obj.clear_status_message = function (element) {

        if (!element) {
            return;
        }

        // Fade out effect
        element.style.transition = 'opacity 0.3s ease-out';
        element.style.opacity = '0';

        setTimeout(() => {
            element.textContent = '';
            element.style.opacity = '1';
        }, 300);

    }

    /**
     * Builds the item "Styles" preset chooser as radio rows with color swatches
     * (background + font colors), mirroring the exhibit Styles form. Appends one
     * row per preset key into the container, which already holds the static "None"
     * row. Idempotent — clears any previously-appended preset rows first.
     * @param {string} container_selector - e.g. '#item-style-options'
     * @param {string[]} sorted_keys - preset keys (e.g. ['item1','item2'])
     * @param {Object} style_map - key → { backgroundColor, color, ... }
     * @param {Object} labels - key → human label (e.g. 'Item Style 1')
     */
    obj.build_item_style_swatch_options = function (container_selector, sorted_keys, style_map, labels, group_name = 'styles') {

        const container = document.querySelector(container_selector);

        if (!container) {
            return;
        }

        container.querySelectorAll('.item-style-option[data-preset]').forEach(function (el) {
            el.remove();
        });

        (sorted_keys || []).forEach(function (key) {

            const style = (style_map && style_map[key]) || {};

            const row = document.createElement('label');
            row.className = 'item-style-option';
            row.setAttribute('data-preset', '1');
            row.setAttribute('for', 'item-style-' + key);

            const radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = group_name;
            radio.value = key;
            radio.id = 'item-style-' + key;

            const swatches = document.createElement('span');
            swatches.className = 'item-style-swatches';

            let swatchTypes = [
                ['backgroundColor', 'Background color'],
                ['color', 'Font color'],
            ];

            if (key.includes('accent')) {
                swatchTypes.push(['accentColor', 'Accent color']);
            }

            swatchTypes.forEach(function (pair) {
                const dot = document.createElement('span');
                dot.className = 'color-swatch';
                dot.title = pair[1];
                const value = style[pair[0]];
                if (value) {
                    dot.style.backgroundColor = value;
                    dot.style.backgroundImage = 'none';
                }
                swatches.appendChild(dot);
            });

            const name = document.createElement('span');
            name.className = 'item-style-name';
            name.textContent = (labels && labels[key]) || key;

            row.appendChild(radio);
            row.appendChild(swatches);
            row.appendChild(name);
            container.appendChild(row);
        });
    };

    function set_item_style_options_hidden(container_selector, card_selector, hidden) {

        const container = document.querySelector(container_selector);

        if (container && container.parentElement) {
            container.parentElement.hidden = hidden;
        }

        const card = card_selector ? document.querySelector(card_selector) : null;

        if (card) {
            card.hidden = hidden;
        }
    }

    obj.hide_item_style_options = function (container_selector, card_selector = null) {
        obj.build_item_style_swatch_options(container_selector, []);
        set_item_style_options_hidden(container_selector, card_selector, true);
    };

    obj.show_item_style_options = function (container_selector, card_selector = null) {
        set_item_style_options_hidden(container_selector, card_selector, false);
    };

    /**
     * Checks the item-style radio matching the saved value. Empty/unknown
     * values (legacy records saved before presets were required) leave the
     * group with nothing checked; there is no "None" option. Replaces the old
     * <select>.value assignment.
     * @param {string|null} value - saved style key (e.g. 'item1') or null
     */
    obj.check_item_style_option = function (value, group_name = 'styles') {

        const radios = document.getElementsByName(group_name);

        if (!radios || !radios.length) {
            return;
        }

        const target = value || '';
        let checked = false;

        for (let i = 0; i < radios.length; i++) {
            radios[i].checked = false;
        }

        if (target) {
            for (let i = 0; i < radios.length; i++) {
                if (radios[i].value === target) {
                    radios[i].checked = true;
                    checked = true;
                    break;
                }
            }
        }

        // A programmatic check fires no change event; mirror the preset here.
        obj.apply_item_style_theme();
    };

    /*
     * Preset mirroring state, set by bind_item_style_theme: the exhibit's
     * item presets, the exhibit "template" preset underneath them, and the
     * editors that show the preset. Null until a form binds it, in which
     * case apply_item_style_theme is a no-op and editors keep the rte.css
     * defaults.
     */
    let item_style_theme = null;

    /**
     * Resolves the checked item style preset over the template preset —
     * the same layering the public site renders (Exhibit.svelte resolves
     * the item's preset key; Item.svelte applies it on the item wrapper,
     * which sits inside the template element carrying the template preset).
     * A preset property that is empty falls through to the template's. The
     * background is not part of it — the editor stays white (rteModule).
     * @returns {Object|null} { fontFamily, fontSize, color },
     *   or null when nothing is bound or no preset is checked (→ defaults)
     */
    function resolve_item_style_theme() {

        if (item_style_theme === null) {
            return null;
        }

        const checked = document.querySelector('input[name="styles"]:checked');

        if (checked === null) {
            return null;
        }

        const preset = (item_style_theme.style_map && item_style_theme.style_map[checked.value]) || {};
        const base = item_style_theme.base || {};
        const theme = {};

        ['fontFamily', 'fontSize', 'color'].forEach(function (property) {
            const value = preset[property];
            theme[property] = (value !== undefined && value !== null && String(value).trim() !== '')
                ? value
                : (base[property] || '');
        });

        return theme;
    }

    /**
     * Applies the checked preset to the bound editors (rteModule.set_theme).
     * Called on every change of the preset radios and after
     * check_item_style_option re-checks a saved preset.
     */
    obj.apply_item_style_theme = function () {

        if (item_style_theme === null || typeof rteModule === 'undefined') {
            return;
        }

        const theme = resolve_item_style_theme();

        item_style_theme.editor_ids.forEach(function (id) {
            rteModule.set_theme(id, theme);
        });
    };

    /**
     * Mirrors the item style preset chooser on the given editors: applies the
     * currently checked preset now and again whenever the choice changes.
     * Call once, after build_item_style_swatch_options.
     * @param {Object} style_map - preset key → { backgroundColor, color, fontFamily, fontSize }
     * @param {Object|null} base - the exhibit "template" preset, or null
     * @param {string[]} editor_ids - rte container ids whose content the
     *   preset styles on the public site (item text, grid/timeline text)
     */
    obj.bind_item_style_theme = function (style_map, base, editor_ids) {

        const container = document.querySelector('#item-style-options');

        /*
         * The theme follows the preset chooser. Details pages run the same
         * common form init (and so fetch the presets) but render no chooser
         * and a disabled editor — without this guard the template preset
         * would land on the read-only box.
         */
        if (container === null) {
            item_style_theme = null;
            return;
        }

        item_style_theme = {
            style_map: style_map || {},
            base: base || null,
            editor_ids: Array.isArray(editor_ids) ? editor_ids : [],
        };

        if (container.dataset.themeBound !== '1') {
            container.dataset.themeBound = '1';
            container.addEventListener('change', function (event) {
                if (event.target && event.target.name === 'styles') {
                    obj.apply_item_style_theme();
                }
            });
        }

        obj.apply_item_style_theme();
    };

    /*
     * "Embed item" governs "Pop-up Window Description". Embedded items never
     * open the pop-up viewer, so the description is not in use while the box
     * is checked. It is DISABLED, not hidden, and never cleared: the public
     * search results and the search index still read it, and staff should see
     * that their text survives the toggle. The state is carried by
     * rteModule.set_enabled (contenteditable, aria-disabled, hidden toolbar),
     * the note under the label, and a polite live region — the muted styling
     * is a consequence, not the signal.
     */
    const EMBED_NOTE_TEXT = 'Not used while Embed item is checked.';
    const EMBED_NOTE_TEXT_DETAILS = 'Not used: this item is embedded, so it does not open the pop-up viewer. The saved text is kept.';
    const EMBED_STATUS_ON = 'Pop-up Window Description is not used while Embed item is checked. The saved text is kept.';
    const EMBED_STATUS_OFF = 'Pop-up Window Description is available again.';

    /* one polite live region per page, created on first use */
    function embed_status_region() {

        let region = document.getElementById('embed-item-status');

        if (region === null) {
            region = document.createElement('div');
            region.id = 'embed-item-status';
            region.className = 'sr-only';
            region.setAttribute('aria-live', 'polite');
            document.body.appendChild(region);
        }

        return region;
    }

    /*
     * The note sits under the field's label: before the toolbar when Quill
     * has mounted, otherwise directly before the container (a toolbar that
     * mounts later is inserted between the two, which is the same order).
     */
    function ensure_embed_note(container, text) {

        const note_id = container.id + '-embed-note';
        let note = document.getElementById(note_id);

        if (note === null) {
            note = document.createElement('small');
            note.id = note_id;
            note.className = 'form-text text-muted rte-embed-note';
            note.hidden = true;

            const previous = container.previousElementSibling;
            const anchor = (previous !== null && previous.classList.contains('ql-toolbar')) ? previous : container;
            container.parentNode.insertBefore(note, anchor);
        }

        /* same hint furniture as the Wrap Text / Embed item hints beside it:
           the icon is decorative, so aria-describedby reads the text only */
        note.textContent = '';
        const icon = document.createElement('i');
        icon.className = 'fa fa-exclamation-circle';
        icon.setAttribute('aria-hidden', 'true');
        note.appendChild(icon);
        note.appendChild(document.createTextNode(' ' + text));

        return note;
    }

    function set_described_by(element, id, on) {

        const tokens = (element.getAttribute('aria-describedby') || '')
            .split(/\s+/)
            .filter(function (token) { return token.length > 0 && token !== id; });

        if (on) {
            tokens.push(id);
        }

        if (tokens.length > 0) {
            element.setAttribute('aria-describedby', tokens.join(' '));
        } else {
            element.removeAttribute('aria-describedby');
        }
    }

    /**
     * Wires the Embed item checkbox to the Pop-up Window Description editor
     * on the add/edit media forms: moves the checkbox (its whole form-group)
     * above the description row so the cause reads before the effect, points
     * aria-controls at the row, and disables the editor — with the in-place
     * note and a live announcement — while the box is checked. Applies the
     * current state immediately; the edit forms set the checkbox from the
     * record and dispatch 'change', which is handled without an announcement.
     * @param {string} checkbox_id - default 'embed-item'
     * @param {string} editor_id - default 'item-description-input'
     * @returns {boolean} false when either element is missing
     */
    obj.bind_embed_description = function (checkbox_id, editor_id) {

        const checkbox = document.getElementById(checkbox_id || 'embed-item');
        const container = document.getElementById(editor_id || 'item-description-input');

        if (checkbox === null || container === null || typeof rteModule === 'undefined') {
            return false;
        }

        const row = container.closest('#is-media-only-description') || container;
        const group = document.getElementById('embed-item-group') || checkbox.closest('.form-group');

        if (group !== null && row.parentNode !== null && group !== row) {
            row.parentNode.insertBefore(group, row);
        }

        checkbox.setAttribute('aria-controls', row.id || container.id);

        /* mounts the editor if init_all has not run yet, so the toolbar exists before the note is placed */
        rteModule.set_enabled(container.id, !checkbox.checked);

        const note = ensure_embed_note(container, EMBED_NOTE_TEXT);

        const sync = function (event) {

            const embedded = checkbox.checked;

            rteModule.set_enabled(container.id, !embedded);
            note.hidden = !embedded;

            const editor = container.querySelector('.ql-editor');

            if (editor !== null) {
                set_described_by(editor, note.id, embedded);
            }

            /* a synthetic change (edit form restoring the record) is not news */
            if (event && event.isTrusted === true) {
                embed_status_region().textContent = embedded ? EMBED_STATUS_ON : EMBED_STATUS_OFF;
            }
        };

        if (checkbox.dataset.embedBound !== '1') {
            checkbox.dataset.embedBound = '1';
            checkbox.addEventListener('change', sync);
        }

        sync(null);

        return true;
    };

    /**
     * Details-page counterpart: the description is a static box there, so
     * only the explanation is needed.
     * @param {string} editor_id - the .rte-readonly / disabled editor id
     * @param {boolean} embedded - record.is_embedded === 1
     */
    obj.mark_embedded_description = function (editor_id, embedded) {

        const container = document.getElementById(editor_id || 'item-description-input');

        if (container === null) {
            return false;
        }

        const note = ensure_embed_note(container, EMBED_NOTE_TEXT_DETAILS);
        note.hidden = embedded !== true;

        return true;
    };

    /**
     * Removes editing-only field hints from the current page: "(Optional)" label
     * markers. Used on read-only details pages — the shared data-card partials
     * still render these affordances for the add/edit forms, where they belong.
     */
    obj.remove_field_hints = function () {
        try {
            // "(Optional)" markers, rendered as <small><em>(Optional)</em></small>.
            document.querySelectorAll('small').forEach(function (small) {
                if (small.textContent.trim() === '(Optional)') {
                    small.remove();
                }
            });
        } catch (error) {
            console.error('Error in remove_field_hints:', error.message);
        }
    };

    /**
     * Shows or hides the "deleted media" warning that sits under a media
     * name display (views/partials/media-name-display.ejs). A media object
     * carries is_deleted only when it came from an item record's media
     * library join; picker selections never do, so picking new media clears it.
     * @param {string} input_id - The partial's input_id (e.g. 'item-media-name-display')
     * @param {Object|null} media - Media object, or null to hide
     */
    obj.toggle_media_deleted_warning = function (input_id, media) {
        const warning_el = document.getElementById(`${input_id}-deleted`);
        if (!warning_el) return;

        const is_deleted = Boolean(media) && (media.is_deleted === 1 || media.is_deleted === true || media.is_deleted === '1');
        warning_el.style.display = is_deleted ? '' : 'none';
    };

    obj.init = function () {
        // On read-only details pages, strip the "(Optional)" markers and "Preview
        // Field" links the shared data-card partials carry for the add/edit forms.
        // Gated by URL so add/edit forms are untouched.
        if (window.location.pathname.indexOf('details') === -1) {
            return;
        }

        const clean_and_watch = function () {
            obj.remove_field_hints();
            // Some item form modules relabel fields *asynchronously* — their init
            // awaits an auth check, then sets innerHTML (e.g. the grid module re-adds
            // "Exhibit Text (Optional)") — which lands after this first pass. Watch for
            // any such additions and strip them too, so details pages stay clean
            // regardless of timing. Only genuine node additions trigger a re-scan, so
            // our own removals never loop.
            try {
                const observer = new MutationObserver(function (mutations) {
                    const has_additions = mutations.some(function (m) {
                        return m.addedNodes.length > 0;
                    });
                    if (has_additions) {
                        obj.remove_field_hints();
                    }
                });
                observer.observe(document.body, { childList: true, subtree: true });
            } catch (error) {
                console.error('Error wiring field-hint observer:', error.message);
            }
        };

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', clean_and_watch);
        } else {
            clean_and_watch();
        }
    };

    let unsaved_changes_baseline = null;

    function read_page_fields() {

        const outside_modals = element => element.closest('.modal') === null;

        const fields = Array.from(document.querySelectorAll('input, select, textarea'))
            .filter(outside_modals)
            .map(field => field.type === 'checkbox' || field.type === 'radio' ? field.checked : field.value);

        const editors = typeof rteModule === 'undefined' ? [] : Array.from(document.querySelectorAll('[data-rte]'))
            .filter(outside_modals)
            .map(editor => rteModule.get_html(editor.id));

        return JSON.stringify([fields, editors]);
    }

    function take_unsaved_changes_baseline(event) {
        if (unsaved_changes_baseline === null && event.isTrusted === true) {
            unsaved_changes_baseline = read_page_fields();
        }
    }

    document.addEventListener('pointerdown', take_unsaved_changes_baseline, true);
    document.addEventListener('keydown', take_unsaved_changes_baseline, true);
    document.addEventListener('beforeinput', take_unsaved_changes_baseline, true);

    obj.has_unsaved_changes = function () {
        return unsaved_changes_baseline !== null && read_page_fields() !== unsaved_changes_baseline;
    };

    obj.mark_form_saved = function () {
        unsaved_changes_baseline = read_page_fields();
    };

    return obj;

}());

helperModule.init();
