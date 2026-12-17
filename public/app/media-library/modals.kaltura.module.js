/**
 * Copyright 2026 University of Denver
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

const kalturaModalsModule = (function() {

    'use strict';

    // Shared helpers
    const escape_html = helperMediaLibraryModule.escape_html;
    const decode_html_entities = helperMediaLibraryModule.decode_html_entities;
    const strip_html = helperMediaLibraryModule.strip_html;
    const get_app_path = helperMediaLibraryModule.get_app_path;
    const HTTP_STATUS = helperMediaLibraryModule.HTTP_STATUS;
    const get_item_type_icon = helperMediaLibraryModule.get_media_type_icon;
    const get_item_type_label = helperMediaLibraryModule.get_media_type_label;

    const APP_PATH = get_app_path();

    const EXHIBITS_ENDPOINTS = endpointsModule.get_media_library_endpoints();

    // Module state
    let kaltura_media_data = null;
    let on_complete_callback = null;

    let obj = {};

    // Kaltura player configuration (fetched from API and cached)
    let kaltura_player_config = null;

    /**
     * Fetch Kaltura player configuration from the API
     * Caches the result so subsequent calls return immediately
     * @returns {Promise<Object|null>} Config object with partner_id and uiconf_id, or null on failure
     */
    const fetch_kaltura_player_config = async () => {

        // Return cached config if already fetched
        if (kaltura_player_config) {
            return kaltura_player_config;
        }

        try {

            const token = authModule.get_user_token();

            if (!token || token === false) {
                console.error('Cannot fetch Kaltura config: no auth token');
                return null;
            }

            // Build endpoint URL
            let config_endpoint = '';

            if (EXHIBITS_ENDPOINTS?.kaltura_config?.get?.endpoint) {
                config_endpoint = EXHIBITS_ENDPOINTS.kaltura_config.get.endpoint;
            } else {
                // Fallback: construct URL directly
                config_endpoint = APP_PATH + '/api/v1/media/library/kaltura/config/player';
            }

            const response = await httpModule.req({
                method: 'GET',
                url: config_endpoint,
                headers: {
                    'Content-Type': 'application/json',
                    'x-access-token': token
                },
                timeout: 15000,
                validateStatus: (status) => status >= 200 && status < 600
            });

            if (response && response.status === HTTP_STATUS.OK && response.data?.success && response.data?.data) {
                kaltura_player_config = {
                    partner_id: response.data.data.partner_id || '',
                    uiconf_id: response.data.data.uiconf_id || ''
                };
                return kaltura_player_config;
            }

            console.error('Failed to fetch Kaltura player config:', response?.data?.message || 'Unknown error');
            return null;

        } catch (error) {
            console.error('Error fetching Kaltura player config:', error);
            return null;
        }
    };

    /**
     * Build the Kaltura iframe embed URL for a given entry ID
     * Uses the v2 (kWidget/Universal Studio) embed path
     * @param {string} entry_id - Kaltura entry ID
     * @param {Object} config - Player config with partner_id and uiconf_id
     * @returns {string|null} Embed URL or null if config is missing
     */
    const build_player_embed_url = (entry_id, config) => {

        const partner_id = config?.partner_id || '';
        const uiconf_id = config?.uiconf_id || '';

        if (!partner_id || !uiconf_id || !entry_id) {
            console.error('Missing Kaltura player config', { partner_id, uiconf_id, entry_id });
            return null;
        }

        const encoded_pid = encodeURIComponent(partner_id);
        const encoded_uiconf = encodeURIComponent(uiconf_id);
        const encoded_entry = encodeURIComponent(entry_id);

        return 'https://cdnapisec.kaltura.com/p/' + encoded_pid +
            '/sp/' + encoded_pid + '00' +
            '/embedIframeJs/uiconf_id/' + encoded_uiconf +
            '/partner_id/' + encoded_pid +
            '?iframeembed=true&entry_id=' + encoded_entry;
    };

    /**
     * Normalize Kaltura item type classifications to simple media categories.
     * Kaltura and Dublin Core descriptors (e.g. 'moving image', 'sound recording')
     * are mapped to their simple equivalents ('video', 'audio').
     * @param {string} raw_item_type - Raw Kaltura item type value
     * @returns {string} Normalized type: 'audio', 'video', or the original value lowercased
     */
    const normalize_kaltura_item_type = (raw_item_type) => {
        if (!raw_item_type || typeof raw_item_type !== 'string') return '';
        const type = raw_item_type.toLowerCase().trim();
        const mapping = {
            'moving image': 'video',
            'video': 'video',
            'sound recording': 'audio',
            'sound recording non musical': 'audio',
            'sound recording-nonmusical': 'audio',
            'sound recording nonmusical': 'audio',
            'audio': 'audio'
        };
        return mapping[type] || type;
    };

    /**
     * Derive media_type from a MIME type string.
     * MIME type is the sole source of truth for media_type classification.
     * @param {string} mime_type - MIME type (e.g. 'video/mp4', 'audio/mpeg', 'image/jpeg')
     * @returns {string} One of: 'image', 'pdf', 'audio', 'video', or 'unknown'
     */
    const derive_media_type_from_mime = (mime_type) => {
        if (!mime_type || typeof mime_type !== 'string') return 'unknown';
        const mt = mime_type.toLowerCase().trim();
        if (mt.startsWith('image/')) return 'image';
        if (mt === 'application/pdf') return 'pdf';
        if (mt.startsWith('audio/')) return 'audio';
        if (mt.startsWith('video/')) return 'video';
        return 'unknown';
    };

    /**
     * Derive mime type from Kaltura item type.
     * Accepts both normalized ('audio', 'video') and raw Kaltura descriptors
     * ('moving image', 'sound recording') by normalizing first.
     * @param {string} item_type - Kaltura item type (raw or normalized)
     * @returns {string} mime type string
     */
    const get_mime_type = (item_type) => {
        const normalized = normalize_kaltura_item_type(item_type);
        const mime_types = {
            'audio': 'audio/mpeg',
            'video': 'video/mp4'
        };
        return mime_types[normalized] || '';
    };

    /**
     * Build the Kaltura media form HTML
     * @param {Object} media_data - Kaltura media data from API
     * @returns {string} HTML string for the form
     */
    const build_kaltura_form_html = (media_data) => {

        if (!media_data) return '';

        const entry_id = escape_html(media_data.entry_id || '');
        const title = escape_html(strip_html(media_data.title || ''));
        const description = escape_html(strip_html(media_data.description || ''));
        const item_type = media_data.item_type || '';
        const normalized_type = normalize_kaltura_item_type(item_type);
        const derived_mime_type = get_mime_type(item_type);
        const derived_media_type = derive_media_type_from_mime(derived_mime_type);
        const type_icon = get_item_type_icon(normalized_type);
        const type_label = get_item_type_label(normalized_type);
        const thumbnail_url = media_data.thumbnail || '';
        const alt_text = media_data.alt_text || '';

        let html = '';

        // Card container
        html += '<div class="kaltura-form-card card mb-3" id="kaltura-form-card">';

        // Card header
        html += '<div class="card-header d-flex align-items-center" style="background-color: #f8f9fa; padding: 0.75rem 1rem;">';
        html += '<span class="kaltura-item-number badge" style="background-color: #0d6efd; color: #fff; font-size: 0.85rem; padding: 0.35em 0.65em; margin-right: 10px;">1</span>';
        html += '<span class="kaltura-form-title" style="font-weight: 600; font-size: 0.95rem; flex-grow: 1;">' + (title || 'Kaltura Media') + '</span>';
        html += '<span class="badge badge-secondary" style="font-weight: normal;"><i class="fa ' + type_icon + '" style="margin-right: 4px;" aria-hidden="true"></i>' + type_label + '</span>';
        html += '</div>';

        // Card body
        html += '<div class="card-body" style="padding: 1.25rem;">';

        // Preview and form layout
        html += '<div class="row">';

        // Preview column (col-md-3 to match repo modal)
        html += '<div class="col-md-3 mb-3 mb-md-0">';
        html += '<div class="item-preview-container text-center p-3 bg-light rounded">';
        html += '<div class="item-preview mb-2">';

        if (thumbnail_url) {
            html += '<img src="' + escape_html(thumbnail_url) + '" ' +
                'alt="Thumbnail for ' + title + '" ' +
                'style="max-width:100%;max-height:100%;object-fit:cover;" ' +
                'data-fallback="icon" ' +
                'data-fallback-icon="fa ' + escape_html(type_icon) + ' file-icon">';
        } else {
            html += '<i class="fa ' + type_icon + ' file-icon" aria-hidden="true"></i>';
        }

        html += '</div>'; // item-preview

        // Entry ID badge below thumbnail
        html += '<div class="item-meta small text-muted">';
        html += '<div class="text-truncate" title="ID: ' + entry_id + '">ID: ' + entry_id + '</div>';
        html += '</div>';

        html += '</div>'; // item-preview-container
        html += '</div>'; // col-md-3

        // Form fields column (col-md-9 to match repo modal)
        html += '<div class="col-md-9">';
        html += '<form class="kaltura-details-form" novalidate>';

        // Name field (required) - pre-populated from Kaltura title
        html += '<div class="row">';
        html += '<div class="col-6 mb-3">';
        html += '<label class="form-label">Name <span class="badge badge-required">Required</span></label>';
        html += '<input type="text" class="form-control kaltura-name" name="name" value="' + title + '" required>';
        html += '<div class="invalid-feedback">Name is required</div>';
        html += '</div>';

        let alt_text_html = '<div class="col-md-6 mb-3">' +
            '<label class="form-label" for="edit-file-alt-text">Alt Text <span class="badge badge-required">Required</span></label>' +
            '<input type="text" class="form-control" id="kaltura-alt-text" name="alt_text" value="' + escape_html(alt_text || '') + '" placeholder="Describe the item\'s preview image" required aria-required="true">' +
            '<div class="invalid-feedback">Please provide alt text for accessibility.</div>' +
            '<small class="form-text text-muted"><i class="fa fa-universal-access" style="margin-right: 8px;" aria-hidden="true"></i>Required for accessibility</small>' +
            '</div>';

        html += alt_text_html;
        html += '</div>';

        // Description field - pre-populated from Kaltura description; required
        // (matches the upload/repo/edit forms).
        html += '<div class="row">';
        html += '<div class="col-12 mb-3">';
        html += '<label class="form-label" for="kaltura-description-0-rte">Description <span class="badge badge-required">Required</span></label>';
        html += '<div class="rte-container rte-modal" id="kaltura-description-0-rte" data-rte="full" data-rte-sync="kaltura-description-0"></div>';
        html += '<textarea class="form-control kaltura-description" id="kaltura-description-0" name="description" hidden required aria-required="true">' + description + '</textarea>';
        html += '<div class="invalid-feedback">Please provide a description.</div>';
        html += '</div></div>';

        // Subjects and Item Type dropdowns (two-column layout via helper module)
        if (typeof repoSubjectsModule !== 'undefined' && typeof repoSubjectsModule.build_subjects_html === 'function') {
            html += repoSubjectsModule.build_subjects_html('kaltura', 0);
        } else {
            // Fallback: manual two-column layout if helper not available
            html += '<div class="row">';
            html += '<div class="col-md-6 mb-3">';
            html += '<label class="form-label">Topics</label>';
            html += '<select class="form-control" name="topics_subjects"><option value="">Select a topic...</option></select>';
            html += '</div>';
            html += '<div class="col-md-6 mb-3">';
            html += '<label class="form-label">Genre/Form <span class="badge badge-required">Required</span></label>';
            html += '<select class="form-control" name="genre_form_subjects"><option value="">Select genre/form...</option></select>';
            html += '</div></div>';
            html += '<div class="row">';
            html += '<div class="col-md-6 mb-3">';
            html += '<label class="form-label">Places</label>';
            html += '<select class="form-control" name="places_subjects"><option value="">Select a place...</option></select>';
            html += '</div>';
            html += '<div class="col-md-6 mb-3">';
            html += '<label class="form-label">Item Type <span class="badge badge-required">Required</span></label>';
            html += '<select class="form-control" name="item_type" required><option value="">Select item type...</option></select>';
            html += '</div></div>';
        }

        // Hidden fields for Kaltura data
        html += '<input type="hidden" class="kaltura-entry-id" name="entry_id" value="' + entry_id + '">';
        html += '<input type="hidden" class="kaltura-media-type" name="media_type" value="' + escape_html(derived_media_type) + '">';
        html += '<input type="hidden" class="kaltura-mime-type" name="mime_type" value="' + escape_html(derived_mime_type) + '">';
        html += '<input type="hidden" class="kaltura-thumbnail-url" name="kaltura_thumbnail_url" value="' + escape_html(thumbnail_url) + '">';
        html += '<input type="hidden" class="kaltura-media-width" name="media_width" value="' + escape_html(String(media_data.media_width || '')) + '">';
        html += '<input type="hidden" class="kaltura-media-height" name="media_height" value="' + escape_html(String(media_data.media_height || '')) + '">';
        html += '<input type="hidden" class="kaltura-ms-duration" name="ms_duration" value="' + escape_html(String(media_data.ms_duration || '')) + '">';

        // Save button row
        html += '<div class="row">';
        html += '<div class="col-12 text-end">';
        html += '<button type="button" class="btn btn-primary btn-save-kaltura-item">';
        html += '<i class="fa fa-save" style="margin-right: 6px;" aria-hidden="true"></i>Save';
        html += '</button>';
        html += '<button type="button" class="btn btn-outline-secondary btn-cancel-kaltura-item" style="margin-left: 6px;">';
        html += '<i class="fa fa-times" style="margin-right: 6px;" aria-hidden="true"></i>Cancel';
        html += '</button>';
        html += '</div></div>';

        html += '</form>';
        html += '</div>'; // col-md-9

        html += '</div>'; // row
        html += '</div>'; // card-body
        html += '</div>'; // card

        return html;
    };

    /**
     * Handle save for the Kaltura media item
     */
    const handle_kaltura_save = async () => {

        try {

            const card = document.getElementById('kaltura-form-card');
            if (!card) {
                console.error('Kaltura form card not found');
                return;
            }

            const form = card.querySelector('.kaltura-details-form');
            if (!form) {
                console.error('Kaltura form not found');
                return;
            }

            // Validate required fields
            form.classList.add('was-validated');

            // Validate required multi-select fields (Genre/Form, Item Type)
            let subjects_valid = true;

            if (typeof repoSubjectsModule !== 'undefined' && typeof repoSubjectsModule.validate_required_fields === 'function') {
                subjects_valid = repoSubjectsModule.validate_required_fields(card);
            }

            // if (!form.checkValidity() || !subjects_valid) {
            //     return;
            // }

            // Collect form data
            const name = form.querySelector('.kaltura-name')?.value?.trim() || '';
            const description = form.querySelector('.kaltura-description')?.value?.trim() || '';
            const entry_id = form.querySelector('.kaltura-entry-id')?.value || '';
            const mime_type = form.querySelector('.kaltura-mime-type')?.value || '';
            const thumbnail_url = form.querySelector('.kaltura-thumbnail-url')?.value || '';
            const media_width = form.querySelector('.kaltura-media-width')?.value || '';
            const media_height = form.querySelector('.kaltura-media-height')?.value || '';
            const ms_duration = form.querySelector('.kaltura-ms-duration')?.value || '';
            const alt_text = form.querySelector('#kaltura-alt-text')?.value || '';

            // Derive media_type from MIME type (sole source of truth)
            const media_type = derive_media_type_from_mime(mime_type);

            // Collect dropdown values
            const item_type_select = form.querySelector('select[name="item_type"]');
            const item_type = item_type_select?.value || '';

            // Collect subjects (multi-select widgets or standard selects)
            const topics_subjects = collect_field_value(form, 'topics_subjects');
            const genre_form_subjects = collect_field_value(form, 'genre_form_subjects');
            const places_subjects = collect_field_value(form, 'places_subjects');

            if (!name) {
                display_card_message(card, 'danger', 'Name is required');
                return;
            }

            // Validate authentication
            const token = authModule.get_user_token();
            if (!token || token === false) {
                display_card_message(card, 'danger', 'Session expired. Please log in again.');
                return;
            }

            // Validate endpoint
            if (!EXHIBITS_ENDPOINTS?.media_records?.post?.endpoint) {
                display_card_message(card, 'danger', 'Create endpoint not configured');
                return;
            }

            // Disable save button
            const save_btn = card.querySelector('.btn-save-kaltura-item');
            if (save_btn) {
                save_btn.disabled = true;
                save_btn.innerHTML = '<i class="fa fa-spinner fa-spin" style="margin-right: 6px;" aria-hidden="true"></i>Saving...';
            }

            // Build record data
            const record_data = {
                name: name,
                description: description,
                kaltura_entry_id: entry_id,
                media_type: media_type,
                mime_type: mime_type,
                item_type: item_type,
                kaltura_thumbnail_url: thumbnail_url,
                topics_subjects: topics_subjects,
                genre_form_subjects: genre_form_subjects,
                places_subjects: places_subjects,
                ingest_method: 'kaltura',
                media_width: media_width ? parseInt(media_width, 10) : null,
                media_height: media_height ? parseInt(media_height, 10) : null,
                media_duration: ms_duration ? (parseFloat(ms_duration) / 1000) : null,
                alt_text: alt_text,
            };

            // Make API request to create media record
            const response = await httpModule.req({
                method: 'POST',
                url: EXHIBITS_ENDPOINTS.media_records.post.endpoint,
                headers: {
                    'Content-Type': 'application/json',
                    'x-access-token': token
                },
                data: record_data,
                timeout: 30000,
                validateStatus: (status) => status >= 200 && status < 600
            });

            // Helper to reset the save button on error paths
            const reset_save_btn = () => {
                if (save_btn) {
                    save_btn.disabled = false;
                    save_btn.innerHTML = '<i class="fa fa-save" style="margin-right: 6px;" aria-hidden="true"></i>Save';
                }
            };

            // Handle undefined response (network/server error)
            if (!response) {
                display_card_message(card, 'danger', 'Unable to save Kaltura media record. Please check your connection and try again.');
                reset_save_btn();
                return;
            }

            // Handle 403 Forbidden
            if (response.status === HTTP_STATUS.FORBIDDEN) {
                display_card_message(card, 'danger', response.data?.message || 'You do not have permission to create media records.');
                reset_save_btn();
                return;
            }

            // Handle 400 Bad Request
            if (response.status === HTTP_STATUS.BAD_REQUEST) {
                display_card_message(card, 'danger', response.data?.message || 'Invalid media data. Please check the form and try again.');
                reset_save_btn();
                return;
            }

            if ((response.status === HTTP_STATUS.CREATED || response.status === HTTP_STATUS.OK) && response.data?.success) {

                // Mark card as saved
                const card_header = card.querySelector('.card-header');
                if (card_header) {
                    card_header.style.backgroundColor = '#d1e7dd';
                }

                const item_number = card.querySelector('.kaltura-item-number');
                if (item_number) {
                    item_number.style.backgroundColor = '#198754';
                }

                // Update save button to "Saved" state (matches repo modal)
                if (save_btn) {
                    save_btn.disabled = true;
                    save_btn.classList.remove('btn-primary');
                    save_btn.classList.add('btn-success');
                    save_btn.innerHTML = '<i class="fa fa-check" style="margin-right: 6px;" aria-hidden="true"></i>Saved';
                }

                // Disable all form fields
                const inputs = card.querySelectorAll('input, textarea, select');
                inputs.forEach(input => { input.disabled = true; });

                // Disable multi-select widgets
                const widgets = card.querySelectorAll('.ms-widget');
                widgets.forEach(w => w.classList.add('disabled'));

                // Update modal footer
                update_modal_status(true);

            } else {
                const error_message = response.data?.message || 'Failed to save Kaltura media record';
                display_card_message(card, 'danger', error_message);
                reset_save_btn();
            }

        } catch (error) {
            // Catch block is reserved for truly unexpected errors (runtime exceptions, not HTTP failures)
            console.error('Error saving Kaltura media record:', error);

            const card = document.getElementById('kaltura-form-card');
            if (card) {
                display_card_message(card, 'danger', 'An unexpected error occurred while saving the media record.');

                const save_btn = card.querySelector('.btn-save-kaltura-item');
                if (save_btn) {
                    save_btn.disabled = false;
                    save_btn.innerHTML = '<i class="fa fa-save" style="margin-right: 6px;" aria-hidden="true"></i>Save';
                }
            }
        }
    };

    /**
     * Collect field value from form (handles both multi-select widgets and standard selects)
     * @param {HTMLElement} form - Form element
     * @param {string} field_name - Field name
     * @returns {string} Field value (pipe-delimited for multi-select)
     */
    const collect_field_value = (form, field_name) => {
        // Check for multi-select widget hidden input first
        const widget = form.closest('.card')?.querySelector('.ms-widget[data-name="' + field_name + '"]');
        if (widget) {
            const hidden_input = widget.querySelector('input[type="hidden"]');
            if (hidden_input) {
                return hidden_input.value || '';
            }
        }

        // Fallback to standard select
        const select = form.querySelector('select[name="' + field_name + '"]');
        return select?.value || '';
    };

    /**
     * Display status message in card
     * @param {HTMLElement} card - The card element
     * @param {string} type - Message type ('success', 'danger', 'warning')
     * @param {string} message - Message text
     */
    const display_card_message = (card, type, message) => {
        let message_container = card.querySelector('.card-message');

        if (!message_container) {
            message_container = document.createElement('div');
            message_container.className = 'card-message mt-2';
            const card_body = card.querySelector('.card-body');
            if (card_body) {
                card_body.appendChild(message_container);
            }
        }

        const icon = type === 'success' ? 'fa-check' : type === 'danger' ? 'fa-exclamation-circle' : 'fa-exclamation-triangle';

        message_container.innerHTML = '<div class="alert alert-' + type + ' mb-0" role="alert">' +
            '<i class="fa ' + icon + '" style="margin-right: 6px;" aria-hidden="true"></i>' +
            escape_html(message) +
            '</div>';

        // Auto-hide success messages
        if (type === 'success') {
            setTimeout(() => {
                if (message_container) {
                    message_container.innerHTML = '';
                }
            }, 5000);
        }
    };

    /**
     * Update modal footer status
     * @param {boolean} saved - Whether the item was saved
     */
    const update_modal_status = (saved) => {
        const validation_message = document.getElementById('kaltura-modal-validation-message');
        const done_btn = document.getElementById('kaltura-media-done-btn');

        if (validation_message) {
            if (saved) {
                validation_message.innerHTML = '<i class="fa fa-check-circle text-success" style="margin-right: 6px;"></i>Item saved!';
            } else {
                validation_message.textContent = '0 of 1 items saved';
            }
        }

        if (done_btn) {
            done_btn.style.display = saved ? 'inline-block' : 'none';
        }
    };

    /**
     * Close the Kaltura modal
     */
    const close_kaltura_modal = () => {
        const modal_element = document.getElementById('kaltura-media-modal');
        if (!modal_element) return;

        helperMediaLibraryModule.hide_bootstrap_modal(modal_element);
    };

    /**
     * Default Genre/Form and Item Type assignments keyed by normalized media type.
     * Applied automatically when the user imports a Kaltura record, so curators
     * don't have to pick the obvious value for every audio/video item.
     */
    const KALTURA_DEFAULT_SUBJECTS = {
        video: { genre_form: 'Video Recordings', item_type: 'Moving Image' },
        audio: { genre_form: 'Sound Recordings', item_type: 'Sound Recording' }
    };

    /**
     * Pre-select default Genre/Form and Item Type values for the Kaltura form
     * based on media type. Sets `data-selected` on the underlying field elements
     * so the helper module honors them during dropdown population.
     *
     * Genre/Form may be emitted either as a pre-built `.ms-widget` (from
     * repoSubjectsModule.build_subjects_html) or as a native `<select>` that
     * the helper later upgrades. Item Type is always a native `<select>`.
     * Set data-selected on whichever is present.
     *
     * @param {HTMLElement} container - The forms container element
     * @param {string} media_type - Normalized media type ('audio' or 'video')
     */
    const apply_default_subjects_for_media_type = (container, media_type) => {

        const defaults = KALTURA_DEFAULT_SUBJECTS[media_type];
        if (!container || !defaults) return;

        const genre_widget = container.querySelector('.ms-widget[data-name="genre_form_subjects"]');
        if (genre_widget) {
            genre_widget.setAttribute('data-selected', defaults.genre_form);
        } else {
            const genre_select = container.querySelector('select[name="genre_form_subjects"]');
            if (genre_select) {
                genre_select.setAttribute('data-selected', defaults.genre_form);
            }
        }

        const item_type_select = container.querySelector('select[name="item_type"]');
        if (item_type_select) {
            item_type_select.setAttribute('data-selected', defaults.item_type);
        }
    };

    /**
     * Populate the Kaltura import modal with the form
     */
    const populate_kaltura_modal = () => {
        const forms_container = document.getElementById('kaltura-items-forms-container');

        if (!forms_container) {
            console.error('Kaltura modal forms container not found');
            return;
        }

        // Clear existing content
        forms_container.innerHTML = '';

        // Build the form HTML
        const form_html = build_kaltura_form_html(kaltura_media_data);
        forms_container.innerHTML = form_html;

        // Instantiate the description rich text editor (sync to hidden textarea)
        rteModule.init_all();

        // Wire CSP-safe <img> error handlers on the freshly injected
        // thumbnail markup. The thumbnail <img> carries data-fallback="icon"
        // + data-fallback-icon instead of an inline onerror handler.
        helperMediaLibraryModule.wire_image_fallbacks(forms_container);

        // CRITICAL: Call show_form() AFTER HTML is injected so the new .card elements exist in DOM
        if (typeof helperModule !== 'undefined' && typeof helperModule.show_form === 'function') {
            helperModule.show_form();
        }

        // Setup save handler
        const save_btn = document.querySelector('.btn-save-kaltura-item');
        if (save_btn) {
            save_btn.addEventListener('click', function() {
                handle_kaltura_save();
            });
        }

        // Setup cancel handler
        const cancel_btn = document.querySelector('.btn-cancel-kaltura-item');
        if (cancel_btn) {
            cancel_btn.addEventListener('click', function() {
                close_kaltura_modal();
            });
        }

        // Auto-select Genre/Form and Item Type defaults based on media type
        // (must run before populate_subjects_dropdowns so the helper picks up data-selected)
        const media_type_input = forms_container.querySelector('.kaltura-media-type');
        const media_type = media_type_input ? media_type_input.value : '';
        apply_default_subjects_for_media_type(forms_container, media_type);

        // Populate subject dropdowns via helper module
        if (typeof repoSubjectsModule !== 'undefined' && typeof repoSubjectsModule.populate_subjects_dropdowns === 'function') {
            repoSubjectsModule.populate_subjects_dropdowns(forms_container);
        }

        // Reset modal footer
        update_modal_status(false);
    };

    /**
     * Open the Kaltura media import modal
     * @param {Object} media_data - Kaltura media data from API
     * @param {Function} callback - Callback when modal is closed via Done button
     */
    obj.open_kaltura_media_modal = function(media_data, callback) {

        if (!media_data) {
            console.error('No media data provided for Kaltura modal');
            return;
        }

        const modal_element = document.getElementById('kaltura-media-modal');
        if (!modal_element) {
            console.error('Kaltura media modal not found');
            return;
        }

        // Store data and callback
        kaltura_media_data = media_data;
        on_complete_callback = callback || null;

        // Populate the modal with form
        populate_kaltura_modal();

        // Open modal
        helperMediaLibraryModule.show_bootstrap_modal(modal_element);

        console.debug('Kaltura media modal opened');
    };

    // ========================================
    // KALTURA PLAYER MODAL
    // ========================================

    // Stores the record currently displayed in the view modal (for Play button bridging)
    let current_view_record = null;

    /**
     * Open the Kaltura player modal to play audio/video
     * @param {Object} record - Media record object containing kaltura_entry_id, name, item_type/media_type
     */
    obj.open_kaltura_player_modal = async function(record) {

        if (!record) {
            console.error('No record provided for Kaltura player modal');
            return;
        }

        const entry_id = record.kaltura_entry_id || '';
        const name = decode_html_entities(record.name || 'Kaltura Media');
        // Normalize item_type/media_type to handle both legacy values
        // (e.g. 'moving image', 'sound recording') and MIME-derived values ('audio', 'video')
        const raw_type = record.item_type || record.media_type || '';
        const item_type = normalize_kaltura_item_type(raw_type);

        if (!entry_id) {
            console.error('No kaltura_entry_id found in record');
            return;
        }

        // Fetch player config from API (uses cache after first call)
        const config = await fetch_kaltura_player_config();

        if (!config) {
            console.error('Could not retrieve Kaltura player config from API.');
            return;
        }

        // Build embed URL
        const embed_url = build_player_embed_url(entry_id, config);

        if (!embed_url) {
            console.error('Could not build Kaltura player embed URL. Check Kaltura config API response.');
            return;
        }

        const modal_element = document.getElementById('kaltura-player-modal');

        if (!modal_element) {
            console.error('Kaltura player modal element not found');
            return;
        }

        // Stash the media-library uuid so the Edit button can read it back.
        if (record.uuid) {
            modal_element.dataset.uuid = record.uuid;
        } else {
            delete modal_element.dataset.uuid;
        }

        // Set modal content
        const iframe = document.getElementById('kaltura-player-iframe');
        const name_el = document.getElementById('kaltura-player-media-name');
        const entry_id_el = document.getElementById('kaltura-player-entry-id');
        const filename_row_el = document.getElementById('kaltura-player-filename-row');
        const filename_el = document.getElementById('kaltura-player-filename');
        const type_el = document.getElementById('kaltura-player-media-type');
        const date_created_row_el = document.getElementById('kaltura-player-date-created-row');
        const date_created_el = document.getElementById('kaltura-player-date-created');
        const added_by_row_el = document.getElementById('kaltura-player-added-by-row');
        const added_by_el = document.getElementById('kaltura-player-added-by');
        const updated_by_row_el = document.getElementById('kaltura-player-updated-by-row');
        const updated_by_el = document.getElementById('kaltura-player-updated-by');
        const exhibits_row_el = document.getElementById('kaltura-player-exhibits-row');
        const exhibits_el = document.getElementById('kaltura-player-exhibits');
        const header_text = document.getElementById('kaltura-player-header-text');
        const type_icon = document.getElementById('kaltura-player-type-icon');
        const responsive_container = document.getElementById('kaltura-player-responsive');
        const loading_el = document.getElementById('kaltura-player-loading');
        const error_el = document.getElementById('kaltura-player-error');

        // Populate info fields
        if (name_el) name_el.textContent = name;
        if (entry_id_el) entry_id_el.textContent = entry_id;

        // Filename: only show the row when a value exists (records imported before
        // the original_filename pipeline shipped won't have one).
        if (record.original_filename && filename_el && filename_row_el) {
            filename_el.textContent = String(record.original_filename).trim();
            filename_row_el.style.display = '';
        } else if (filename_row_el) {
            filename_row_el.style.display = 'none';
        }

        // Configure based on media type (audio vs video)
        const is_audio = item_type === 'audio';

        if (type_el) {
            type_el.textContent = is_audio ? 'Audio' : 'Video';
        }

        // Audit fields — only show rows when the record carries the values.
        // Mirrors the edit form's behavior (and the Updated By hide rules:
        // null / 'N/A' / 'migration_script' suppress the row).
        if (date_created_el && date_created_row_el) {
            const created_display = record.created_display || (record.created || '');
            if (created_display) {
                date_created_el.textContent = created_display;
                date_created_row_el.style.display = '';
            } else {
                date_created_row_el.style.display = 'none';
            }
        }

        if (added_by_el && added_by_row_el) {
            if (record.created_by) {
                added_by_el.textContent = record.created_by;
                added_by_row_el.style.display = '';
            } else {
                added_by_row_el.style.display = 'none';
            }
        }

        if (updated_by_el && updated_by_row_el) {
            const ub = (record.updated_by || '').toString().trim();
            const ubl = ub.toLowerCase();
            if (ub && ubl !== 'n/a' && ubl !== 'migration_script') {
                updated_by_el.textContent = ub;
                updated_by_row_el.style.display = '';
            } else {
                updated_by_row_el.style.display = 'none';
            }
        }

        // Exhibit associations (resolved to titles in handle_view_click) — stacked list
        // beneath the label; hide the row when the media isn't in any exhibit.
        if (exhibits_el && exhibits_row_el) {
            if (Array.isArray(record.exhibit_names) && record.exhibit_names.length > 0) {
                exhibits_el.innerHTML = record.exhibit_names
                    .map(n => '<div>' + escape_html(String(n)) + '</div>')
                    .join('');
                exhibits_row_el.style.display = '';
            } else {
                exhibits_el.innerHTML = '';
                exhibits_row_el.style.display = 'none';
            }
        }

        if (header_text) {
            header_text.textContent = name;
        }

        if (type_icon) {
            type_icon.className = is_audio
                ? 'fa fa-music'
                : 'fa fa-play-circle';
            type_icon.style.marginRight = '8px';
        }

        // Toggle audio/video mode classes and aspect ratio
        if (is_audio) {
            modal_element.classList.add('kaltura-audio-mode');
            if (responsive_container) {
                responsive_container.classList.remove('embed-responsive-16by9');
                responsive_container.classList.add('embed-responsive-audio');
            }
        } else {
            modal_element.classList.remove('kaltura-audio-mode');
            if (responsive_container) {
                responsive_container.classList.remove('embed-responsive-audio');
                responsive_container.classList.add('embed-responsive-16by9');
            }
        }

        // Show loading, hide error
        if (loading_el) loading_el.style.display = 'block';
        if (error_el) {
            error_el.style.display = 'none';
            error_el.innerHTML = '';
        }

        // Set iframe src to load the player
        if (iframe) {
            iframe.src = '';
            iframe.title = 'Kaltura media player - ' + escape_html(name);

            // Listen for iframe load to hide loading indicator
            iframe.onload = function() {
                if (loading_el) loading_el.style.display = 'none';
            };

            iframe.onerror = function() {
                if (loading_el) loading_el.style.display = 'none';
                if (error_el) {
                    error_el.style.display = 'block';
                    error_el.innerHTML = '<div class="alert alert-danger mb-0" role="alert">' +
                        '<i class="fa fa-exclamation-circle" style="margin-right: 8px;" aria-hidden="true"></i>' +
                        'Unable to load the media player. Please try again.' +
                        '</div>';
                }
            };

            // Set src after attaching handlers
            iframe.src = embed_url;
        }

        // Open modal (dismissible)
        helperMediaLibraryModule.show_bootstrap_modal(modal_element, { backdrop: true, keyboard: true });

        console.debug('Kaltura player modal opened for entry:', entry_id);
    };

    /**
     * Close the Kaltura player modal and stop playback
     */
    obj.close_kaltura_player_modal = function() {

        const modal_element = document.getElementById('kaltura-player-modal');
        if (!modal_element) return;

        // CRITICAL: Clear iframe src to stop playback immediately
        const iframe = document.getElementById('kaltura-player-iframe');
        if (iframe) {
            iframe.src = '';
            iframe.onload = null;
            iframe.onerror = null;
        }

        // Hide loading/error
        const loading_el = document.getElementById('kaltura-player-loading');
        const error_el = document.getElementById('kaltura-player-error');
        if (loading_el) loading_el.style.display = 'none';
        if (error_el) {
            error_el.style.display = 'none';
            error_el.innerHTML = '';
        }

        // Reset mode classes
        modal_element.classList.remove('kaltura-audio-mode');

        // Reset aspect ratio container
        const responsive_container = document.getElementById('kaltura-player-responsive');
        if (responsive_container) {
            responsive_container.classList.remove('embed-responsive-audio');
            responsive_container.classList.add('embed-responsive-16by9');
        }

        // Close modal
        helperMediaLibraryModule.hide_bootstrap_modal(modal_element);
    };

    // ========================================
    // KALTURA IMPORT MODAL
    // ========================================

    /**
     * Close the Kaltura import modal (public method)
     */
    obj.close_kaltura_media_modal = function() {
        close_kaltura_modal();
        kaltura_media_data = null;
        on_complete_callback = null;
    };

    /**
     * Initialize modal event listeners
     */
    const init_modal_events = () => {

        // ========================================
        // Import modal events
        // ========================================

        // Done button
        const done_btn = document.getElementById('kaltura-media-done-btn');
        if (done_btn) {
            done_btn.addEventListener('click', function() {
                const callback = on_complete_callback;
                close_kaltura_modal();
                kaltura_media_data = null;
                on_complete_callback = null;

                if (typeof callback === 'function') {
                    callback(true);
                }
            });
        }

        // ========================================
        // Player modal events
        // ========================================

        // Close button (X) in header
        const player_close_btn = document.getElementById('kaltura-player-close-btn');
        if (player_close_btn) {
            player_close_btn.addEventListener('click', function() {
                obj.close_kaltura_player_modal();
            });
        }

        // Cancel/Close button in footer
        const player_cancel_btn = document.getElementById('kaltura-player-cancel-btn');
        if (player_cancel_btn) {
            player_cancel_btn.addEventListener('click', function() {
                obj.close_kaltura_player_modal();
            });
        }

        // Edit button in footer: closes the player and opens the edit form for
        // the current record. The uuid is stashed on the modal element's dataset
        // by the opener so this single init-time binding works across opens.
        const player_edit_btn = document.getElementById('kaltura-player-edit-btn');
        if (player_edit_btn) {
            player_edit_btn.addEventListener('click', function() {
                const modal_el = document.getElementById('kaltura-player-modal');
                const uuid = modal_el && modal_el.dataset ? modal_el.dataset.uuid : '';
                obj.close_kaltura_player_modal();
                if (uuid && typeof mediaEditModalModule !== 'undefined' && typeof mediaEditModalModule.open_edit_media_modal === 'function') {
                    setTimeout(() => { mediaEditModalModule.open_edit_media_modal(uuid); }, 200);
                }
            });
        }

        // Handle modal hidden event to ensure playback stops
        // (covers Escape key, backdrop click, and programmatic close)
        const player_modal = document.getElementById('kaltura-player-modal');
        if (player_modal) {

            // Bootstrap 4 jQuery event
            if (typeof $ !== 'undefined' && typeof $.fn.modal !== 'undefined') {
                $(player_modal).on('hidden.bs.modal', function() {
                    const iframe = document.getElementById('kaltura-player-iframe');
                    if (iframe && iframe.src) {
                        iframe.src = '';
                    }
                });
            }

            // Bootstrap 5 native event
            player_modal.addEventListener('hidden.bs.modal', function() {
                const iframe = document.getElementById('kaltura-player-iframe');
                if (iframe && iframe.src) {
                    iframe.src = '';
                }
            });
        }

        // ========================================
        // View modal Play button → opens player modal
        // ========================================

        const view_play_btn = document.getElementById('view-kaltura-media-play-btn');
        if (view_play_btn) {
            view_play_btn.addEventListener('click', function() {

                if (!current_view_record || !current_view_record.kaltura_entry_id) {
                    console.warn('No Kaltura record available for playback');
                    return;
                }

                // Close the view modal first
                const view_modal_el = document.getElementById('view-kaltura-media-modal');

                if (typeof bootstrap !== 'undefined' && bootstrap.Modal &&
                    typeof bootstrap.Modal.getInstance === 'function') {
                    const view_modal = bootstrap.Modal.getInstance(view_modal_el);
                    if (view_modal) view_modal.hide();
                } else if (typeof $ !== 'undefined' && typeof $.fn.modal !== 'undefined') {
                    $(view_modal_el).modal('hide');
                }

                // Open player modal after a brief delay for view modal to close
                setTimeout(async () => {
                    await obj.open_kaltura_player_modal(current_view_record);
                }, 200);
            });
        }

        // View modal close/cancel — reset the stored record
        const view_close_btn = document.getElementById('view-kaltura-media-close-btn');
        if (view_close_btn) {
            view_close_btn.addEventListener('click', function() {
                current_view_record = null;

                const play_btn = document.getElementById('view-kaltura-media-play-btn');
                if (play_btn) play_btn.style.display = 'none';
            });
        }

        const view_cancel_btn = document.getElementById('view-kaltura-media-cancel-btn');
        if (view_cancel_btn) {
            view_cancel_btn.addEventListener('click', function() {
                current_view_record = null;

                const play_btn = document.getElementById('view-kaltura-media-play-btn');
                if (play_btn) play_btn.style.display = 'none';
            });
        }
    };

    /**
     * Initialize the Kaltura modals module
     */
    obj.init = function() {
        init_modal_events();
        console.debug('Kaltura modals module initialized');
        return true;
    };

    return obj;

}());
