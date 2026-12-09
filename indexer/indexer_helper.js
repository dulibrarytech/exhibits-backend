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

'use strict';

const {Client} = require('@elastic/elasticsearch');
const ES_CONFIG = require('../config/elasticsearch_config')();
const WEBSERVICES_CONFIG = require('../config/webservices_config')();
const APP_CONFIG = require('../config/app_config')();
const LOGGER = require('../libs/log4');

// IIIF base URL used to construct manifest/image URLs at index time.
// Resolved once per indexer run so a host change is a single env var flip + reindex.
const IIIF_INDEX_BASE = `${APP_CONFIG.api_url || ''}${APP_CONFIG.app_path || ''}/iiif`;

// ─── Shared Elasticsearch client ────────────────────────────────────────────
// Construction is deferred via Proxy so modules that transitively require this
// file can load in environments where elasticsearch_host is not configured
// (e.g., test runs). The real Client is instantiated on first property access,
// and surfaces a clear error only if ES is used without configuration.

let _es_client = null;
const CLIENT = new Proxy({}, {
    get(_, prop) {
        if (_es_client === null) {
            if (!ES_CONFIG.elasticsearch_host) {
                throw new Error('Elasticsearch client unavailable: elasticsearch_host is not configured');
            }
            _es_client = new Client({ node: ES_CONFIG.elasticsearch_host });
        }
        return _es_client[prop];
    }
});

// ─── Constants ──────────────────────────────────────────────────────────────

const CONSTANTS = {
    STATUS_CODES: {
        OK: 200,
        CREATED: 201,
        NO_CONTENT: 204,
        NOT_FOUND: 404
    },
    BATCH_SIZE: 10,
    INDEX_TYPES: {
        PUBLISH: 'publish',
        PREVIEW: 'preview'
    }
};

const VALID_RECORD_TYPES = ['exhibit', 'collection', 'object', 'item'];

// ─── Validation helpers ─────────────────────────────────────────────────────

/**
 * Validates UUID format
 * @param {string} uuid - UUID to validate
 * @returns {boolean}
 */
const is_valid_uuid = (uuid) => {
    if (!uuid || typeof uuid !== 'string') {
        return false;
    }
    // Format check only. The previous `|| uuid.length > 0` made this a no-op — any
    // non-empty string passed. Every caller validates a genuine record/exhibit UUID
    // (never a user id). Strict RFC shape (version 1-5, variant 8-b), consistent with
    // Base_tasks and the media-library validators.
    const uuid_regex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    return uuid_regex.test(uuid);
};

/**
 * Validates record type against allowed list
 * @param {string} type - Record type to validate
 * @returns {boolean}
 */
const is_valid_record_type = (type) => {
    return type && typeof type === 'string' && VALID_RECORD_TYPES.includes(type.toLowerCase());
};

// ─── Response helpers ───────────────────────────────────────────────────────

/**
 * Builds standardized response object
 * @param {number} status - HTTP status code
 * @param {string} message - Response message
 * @param {*} data - Optional response data
 * @returns {Object}
 */
const build_response = (status, message, data = null) => {
    const response = {status, message};
    if (data !== null) {
        response.data = data;
    }
    return response;
};

// ─── Data transform helpers ─────────────────────────────────────────────────

/**
 * Processes pipe-delimited subjects string into array
 * @param {string|null} subjects - Pipe-delimited subjects string
 * @returns {Array|null} Array of subjects or null
 */
const process_subjects = (subjects) => {
    if (subjects && typeof subjects === 'string' && subjects.length > 0) {
        return subjects.split('|').filter(s => s.trim().length > 0);
    }
    return null;
};

/**
 * Builds IIIF URLs for a media record by UUID using the indexer-time base.
 * Replaces the prior approach of parsing a stored manifest blob; URLs now live
 * only in the search index and are reproducible by reindexing.
 * @param {string|null} media_uuid - Media library record UUID
 * @returns {Object|null} URLs or null
 */
const build_iiif_urls = (media_uuid) => {

    if (!media_uuid) {
        return null;
    }

    return {
        manifest_url: `${IIIF_INDEX_BASE}/${media_uuid}/manifest`,
        image_url: `${IIIF_INDEX_BASE}/${media_uuid}/full/max/0/default.jpg`,
        service_url: `${IIIF_INDEX_BASE}/${media_uuid}`,
        thumbnail_url: `${IIIF_INDEX_BASE}/${media_uuid}/full/!400,400/0/default.jpg`
    };
};

/**
 * Builds Kaltura streaming data from media library fields
 * @param {string|null} entry_id - Kaltura entry ID
 * @param {string|null} thumbnail_url - Kaltura thumbnail URL
 * @returns {Object|null} Kaltura data or null
 */
const resolve_kaltura = (entry_id, thumbnail_url) => {

    if (!entry_id) {
        return null;
    }

    return {
        kaltura_id: entry_id,
        kaltura_stream_url: entry_id,
        kaltura_thumbnail: thumbnail_url || null
    };
};

/**
 * Merges media-library-bound subject fields into a structured object
 * @param {Object} record - Record with media_topics_subjects, media_genre_form_subjects, media_places_subjects
 * @returns {Object} Structured subjects object with topics, genre_form, places arrays
 */
const merge_media_subjects = (record) => {
    return {
        topics: process_subjects(record.media_topics_subjects),
        genre_form: process_subjects(record.media_genre_form_subjects),
        places: process_subjects(record.media_places_subjects)
    };
};

/**
 * Builds IIIF URLs for a repository-imported media asset using the external
 * repo endpoints: REPO_IIIF_ENDPOINT for the presentation manifest and
 * REPO_IIIF_IMAGE_ENDPOINT (Cantaloupe) for image/service/thumbnail URLs.
 * @param {string|null} repo_uuid - Repository object UUID
 * @returns {Object|null} URLs or null
 */
const build_repo_iiif_urls = (repo_uuid) => {

    if (!repo_uuid) {
        return null;
    }

    const manifest_endpoint = WEBSERVICES_CONFIG.repo_iiif_endpoint;
    const image_endpoint = WEBSERVICES_CONFIG.repo_iiif_image_endpoint;

    if (!manifest_endpoint) {
        LOGGER.module().error('ERROR: [/indexer/indexer_helper (build_repo_iiif_urls)] REPO_IIIF_ENDPOINT is not configured');
        return null;
    }

    if (!image_endpoint) {
        LOGGER.module().error('ERROR: [/indexer/indexer_helper (build_repo_iiif_urls)] REPO_IIIF_IMAGE_ENDPOINT is not configured');
    }

    return {
        manifest_url: `${manifest_endpoint}${repo_uuid}`,
        image_url: image_endpoint ? `${image_endpoint}${repo_uuid}/full/max/0/default.jpg` : null,
        service_url: image_endpoint ? `${image_endpoint}${repo_uuid}` : null,
        thumbnail_url: image_endpoint ? `${image_endpoint}${repo_uuid}/full/!400,400/0/default.jpg` : null
    };
};

/**
 * Resolves the repository UUID for an item's primary media when that media is a
 * repository import. The media library join is the source of truth
 * (ingest_method = 'repository' + repo_uuid); the legacy is_repo_item flag with
 * the repo UUID stored directly in `media` covers v1-migrated rows that have no
 * media library record. The stored is_repo_item column is NOT authoritative —
 * the v2 dashboard never sets it.
 * @param {Object} record - Item record with media library join fields
 * @returns {string|null} Repository UUID or null
 */
const resolve_repo_media_uuid = (record) => {

    if (record.media_ingest_method === 'repository' && record.media_repo_uuid) {
        return record.media_repo_uuid;
    }

    if (record.is_repo_item === 1 && !record.media_lib_uuid && record.media) {
        return record.media;
    }

    return null;
};

/**
 * Resolves the Kaltura entry id for an item's primary media. Mirrors
 * resolve_repo_media_uuid: the media library join is the source of truth
 * (ingest_method = 'kaltura' + kaltura_entry_id), with a fallback for
 * v1-migrated rows that have no media library record and stored the entry id
 * directly in `media`. The stored is_kaltura_item column is NOT authoritative —
 * the v2 dashboard never sets it.
 * @param {Object} record - Item record with media library join fields
 * @returns {string|null} Kaltura entry id or null
 */
const resolve_kaltura_entry_id = (record) => {

    if (record.kaltura_entry_id) {
        return record.kaltura_entry_id;
    }

    if (record.is_kaltura_item === 1 && !record.media_lib_uuid && record.media) {
        return record.media;
    }

    return null;
};

/**
 * Resolves the repository UUID for an item's thumbnail media when that media is
 * a repository import. The item/grid/timeline queries alias these fields
 * inconsistently, so both variants are read.
 * @param {Object} record - Item record with thumbnail library join fields
 * @returns {string|null} Repository UUID or null
 */
const resolve_repo_thumbnail_uuid = (record) => {

    const ingest_method = record.thumbnail_ingest_method || record.thumb_ingest_method;

    if (ingest_method === 'repository') {
        return record.thumbnail_media_repo_uuid || record.thumbnail_repo_uuid || null;
    }

    return null;
};

/**
 * Normalizes empty strings and undefined values to null throughout a record.
 * Recurses into nested plain objects but preserves arrays and Date instances as-is.
 * (Child records in arrays are expected to be normalized independently by their own constructors.)
 * @param {Object} obj - Record object to normalize
 * @returns {Object} Normalized record with empty strings/undefined converted to null
 */
const normalize_empty_to_null = (obj) => {

    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        return obj;
    }

    const result = {};

    for (const [key, value] of Object.entries(obj)) {
        if (value === '' || value === undefined) {
            result[key] = null;
        } else if (value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
            result[key] = normalize_empty_to_null(value);
        } else {
            result[key] = value;
        }
    }

    return result;
};

/*
 * Media library join fields carried on item and exhibit records, keyed by the
 * prefix each role uses. When the joined media row is soft-deleted every field
 * derived from it is blanked so the record indexes exactly like one whose
 * media_uuid points nowhere: no media_iiif, no Kaltura/repo derivation, no
 * media name. The item's own columns (legacy `media`/`thumbnail` filenames,
 * media_uuid) are left untouched.
 */
const DELETED_MEDIA_ROLES = [
    {
        flag: 'media_is_deleted',
        fields: [
            'media_lib_uuid', 'media_name', 'media_ingest_method', 'media_repo_uuid',
            'kaltura_entry_id', 'media_kaltura_thumbnail_url', 'media_thumbnail_path',
            'media_alt_text', 'media_is_alt_text_decorative', 'ml_media_width',
            'ml_media_height', 'ml_media_type', 'ml_media_filename',
            'media_topics_subjects', 'media_genre_form_subjects', 'media_places_subjects'
        ]
    },
    {
        flag: 'thumbnail_media_is_deleted',
        fields: [
            'thumb_lib_uuid', 'thumbnail_media_name', 'thumbnail_ingest_method',
            'thumb_ingest_method', 'thumbnail_media_repo_uuid', 'thumbnail_repo_uuid',
            'thumbnail_media_kaltura_thumbnail_url', 'thumbnail_media_thumbnail_path'
        ]
    },
    {
        flag: 'hero_media_is_deleted',
        fields: [
            'hero_lib_uuid', 'hero_media_name', 'hero_ingest_method', 'hero_repo_uuid',
            'hero_kaltura_entry_id', 'hero_kaltura_thumbnail_url', 'hero_media_width',
            'hero_media_height', 'hero_thumbnail_path', 'hero_topics_subjects',
            'hero_genre_form_subjects', 'hero_places_subjects'
        ]
    },
    {
        flag: 'thumb_media_is_deleted',
        fields: [
            'thumb_lib_uuid', 'thumb_ingest_method', 'thumb_repo_uuid', 'thumb_thumbnail_path',
            'thumb_topics_subjects', 'thumb_genre_form_subjects', 'thumb_places_subjects'
        ]
    }
];

/**
 * Returns a copy of the record with every media-library-derived field blanked
 * for each role whose media row is soft-deleted. Records without the flags
 * (older callers, tests) pass through unchanged.
 * @param {Object} record - Item or exhibit record with media library join fields
 * @returns {Object} Record safe to build IIIF/Kaltura data from
 */
const strip_deleted_media = (record) => {

    const stripped = {...record};

    for (const role of DELETED_MEDIA_ROLES) {
        if (Number(stripped[role.flag]) !== 1) {
            continue;
        }
        for (const field of role.fields) {
            if (field in stripped) {
                stripped[field] = null;
            }
        }
    }

    return stripped;
};

/**
 * Logs one warning per deleted media binding found on a record, so a rebuild
 * leaves a trace of every item that will index without its media.
 * @param {Object} record - Item or exhibit record
 * @param {string} record_kind - 'item' | 'exhibit' (log wording only)
 * @returns {Array<string>} The deleted-media flags found (empty when none)
 */
const warn_deleted_media = (record, record_kind) => {

    const flagged = DELETED_MEDIA_ROLES
        .filter((role) => Number(record[role.flag]) === 1)
        .map((role) => role.flag);

    for (const flag of flagged) {
        LOGGER.module().warn(
            `WARNING: [/indexer/indexer_helper] ${record_kind} ${record.uuid} is bound to deleted media (${flag}); indexing it without that media`
        );
    }

    return flagged;
};

// ─── Index record constructors ──────────────────────────────────────────────

/**
 * Constructs exhibit index record
 * @param {Object} record - Exhibit record
 * @returns {Object} Formatted index record
 */
const construct_exhibit_index_record = (record) => {

    if (!record) {
        throw new Error('Invalid record provided');
    }

    // Deleted hero/thumbnail media is indexed as absent (see strip_deleted_media)
    warn_deleted_media(record, 'exhibit');
    record = strip_deleted_media(record);

    // Build IIIF URLs from hero and thumbnail media library UUIDs; repository
    // imports resolve to the external repo IIIF endpoints instead
    const hero_repo_uuid = record.hero_ingest_method === 'repository' && record.hero_repo_uuid
        ? record.hero_repo_uuid
        : null;
    const thumb_repo_uuid = record.thumb_ingest_method === 'repository' && record.thumb_repo_uuid
        ? record.thumb_repo_uuid
        : null;
    const hero_iiif = hero_repo_uuid
        ? build_repo_iiif_urls(hero_repo_uuid)
        : build_iiif_urls(record.hero_lib_uuid);
    const thumb_iiif = thumb_repo_uuid
        ? build_repo_iiif_urls(thumb_repo_uuid)
        : build_iiif_urls(record.thumb_lib_uuid);
    const hero_kaltura = resolve_kaltura(record.hero_kaltura_entry_id, record.hero_kaltura_thumbnail_url);

    return normalize_empty_to_null({
        uuid: record.uuid,
        type: record.type,
        title: record.title,
        subtitle: record.subtitle,
        banner_template: record.banner_template,
        about_the_curators: record.about_the_curators,
        alert_text: record.alert_text,
        hero_image: record.hero_image,
        thumbnail_image: record.thumbnail,
        description: record.description,
        page_layout: record.page_layout,
        exhibit_template: record.exhibit_template,
        subjects: process_subjects(record.exhibit_subjects),
        styles: record.styles,
        order: record.order,
        is_student_curated: record.is_student_curated,
        is_published: record.is_published,
        is_featured: record.is_featured,
        is_preview: record.is_preview,
        created: record.created,
        // v2: resolved hero image IIIF/Kaltura
        media_iiif: hero_iiif ? {
            manifest_url: hero_iiif.manifest_url,
            image_url: hero_iiif.image_url,
            service_url: hero_iiif.service_url
        } : null,
        kaltura: hero_kaltura,
        // v2: resolved thumbnail IIIF
        thumbnail_iiif: thumb_iiif ? {
            manifest_url: thumb_iiif.manifest_url,
            thumbnail_url: thumb_iiif.thumbnail_url
        } : null,
        // v2: media-bound subjects from hero image
        media_subjects: {
            topics: process_subjects(record.hero_topics_subjects),
            genre_form: process_subjects(record.hero_genre_form_subjects),
            places: process_subjects(record.hero_places_subjects)
        },
        // v2: media dimensions
        media_width: record.hero_media_width || null,
        media_height: record.hero_media_height || null,
        // v2: hero image media library name
        media_name: record.hero_media_name || null
    });
};

/**
 * Constructs heading index record
 * @param {Object} record - Heading record
 * @returns {Object} Formatted index record
 */
const construct_heading_index_record = (record) => {

    if (!record) {
        throw new Error('Invalid record provided');
    }

    return normalize_empty_to_null({
        is_member_of_exhibit: record.is_member_of_exhibit,
        uuid: record.uuid,
        type: record.type,
        text: record.text,
        order: record.order,
        styles: record.styles,
        is_visible: record.is_visible,
        is_anchor: record.is_anchor,
        is_published: record.is_published,
        created: record.created,
        margins: record.margins,
        text_alignment: record.text_alignment
    });
};

/**
 * Constructs content block index record
 * @param {Object} record - Content block record
 * @returns {Object} Formatted index record
 */
const construct_content_block_index_record = (record) => {

    if (!record) {
        throw new Error('Invalid record provided');
    }

    return normalize_empty_to_null({
        is_member_of_exhibit: record.is_member_of_exhibit,
        uuid: record.uuid,
        type: record.type,
        text: record.text,
        order: record.order,
        styles: record.styles,
        is_visible: record.is_visible,
        is_anchor: record.is_anchor,
        is_published: record.is_published,
        created: record.created,
        title: record.title,
        url: record.url,
        content_type: record.content_type,
        attribution: record.attribution,
        transparent: record.transparent,
        size: record.size,
    });
};

/**
 * Constructs item index record (used for standard items, grid items, and timeline items)
 * @param {Object} record - Item record
 * @returns {Object} Formatted index record
 */
const construct_item_index_record = (record) => {

    if (!record) {
        throw new Error('Invalid record provided');
    }

    // A soft-deleted media library row is refused by every public IIIF route,
    // so its URLs must not reach the index: the item is indexed as having no
    // media at all (see strip_deleted_media). The item itself stays indexed —
    // the publish gate is what keeps such items from going live.
    warn_deleted_media(record, 'item');
    record = strip_deleted_media(record);

    // Repository imports resolve to the external repo IIIF endpoints; all other
    // media resolves to this app's IIIF service via the media library UUID.
    const repo_media_uuid = resolve_repo_media_uuid(record);
    const repo_thumb_uuid = resolve_repo_thumbnail_uuid(record);
    const media_iiif = repo_media_uuid
        ? build_repo_iiif_urls(repo_media_uuid)
        : build_iiif_urls(record.media_lib_uuid);
    const thumb_iiif = repo_thumb_uuid
        ? build_repo_iiif_urls(repo_thumb_uuid)
        : build_iiif_urls(record.thumb_lib_uuid);
    const kaltura = resolve_kaltura(resolve_kaltura_entry_id(record), record.media_kaltura_thumbnail_url);

    const index_record = {
        uuid: record.uuid,
        is_member_of_exhibit: record.is_member_of_exhibit,
        // Grid/timeline item tables still carry `title` (only tbl_grids,
        // tbl_timelines and tbl_standard_items lost it in the titles-to-subheadings
        // migration). The frontend builds nav subheadings from item.title, so it
        // must ride into the index doc. Standard items have no title column → null.
        // Content blocks use title for the card content type's headings.
        title: record.title,
        caption: record.caption,
        item_type: record.item_type,
        text: record.text,
        url: record.url,
        attribution: record.attribution,
        size: record.size,
        content_type: record.content_type,
        transparent: record.transparent,
        wrap_text: record.wrap_text,
        description: record.description,
        type: record.type,
        layout: record.layout,
        media_padding: record.media_padding,
        pdf_open_to_page: record.pdf_open_to_page,
        styles: record.styles,
        order: record.order,
        is_published: record.is_published,
        is_embedded: record.is_embedded,
        // Derived: the stored columns are only reliable on v1-migrated rows, so
        // both flags are resolved from the same source as the data they describe
        is_repo_item: repo_media_uuid ? 1 : 0,
        is_kaltura_item: kaltura ? 1 : 0,
        created: record.created,
        margins: record.margins,
        text_alignment: record.text_alignment,
        media_item_width: record.media_width,
        // For repo items `media` carries the repository UUID: exhibits-api reads the
        // id out of this field (addRepositoryData) to fetch repository_data and to
        // build its own IIIF URLs, so `is_repo_item = 1` + `media` = repo UUID is a
        // contract. v1-migrated rows store it; the v2 dashboard does not, so it is
        // derived here from the same media library join as the flag. Non-repo items
        // keep the legacy media filename for backward compatibility.
        media: repo_media_uuid || record.media,
        // v2: resolved media IIIF URLs (repo endpoints for repository imports,
        // local IIIF service for everything else)
        media_iiif: media_iiif ? {
            manifest_url: media_iiif.manifest_url,
            image_url: media_iiif.image_url,
            service_url: media_iiif.service_url
        } : null,
        // v2: resolved thumbnail — prefer IIIF thumbnail URL, fall back to legacy
        thumbnail: thumb_iiif?.thumbnail_url || record.thumbnail,
        thumbnail_iiif: thumb_iiif ? {
            manifest_url: thumb_iiif.manifest_url,
            thumbnail_url: thumb_iiif.thumbnail_url
        } : null,
        // v2: Kaltura streaming data
        kaltura: kaltura,
        // v2: prefer media library alt_text over item-level
        alt_text: record.media_alt_text || record.alt_text,
        is_alt_text_decorative: record.media_is_alt_text_decorative ?? record.is_alt_text_decorative,
        // v2: media dimensions from library
        media_width: record.ml_media_width || null,
        media_height: record.ml_media_height || null,
        // v2: media library name
        media_name: record.media_name || null,
        // v2: item-level subjects + media-bound subjects
        subjects: process_subjects(record.item_subjects),
        media_subjects: merge_media_subjects(record),
        // Date — Elasticsearch date fields can't be empty strings
        date: record.date || null
    };

    return normalize_empty_to_null(index_record);
};

/**
 * Constructs grid index record
 * @param {Object} record - Grid record
 * @returns {Object} Formatted index record
 */
const construct_grid_index_record = (record) => {

    if (!record) {
        throw new Error('Invalid record provided');
    }

    return normalize_empty_to_null({
        is_member_of_exhibit: record.is_member_of_exhibit,
        uuid: record.uuid,
        type: record.type,
        columns: record.columns,
        text: record.text,
        styles: record.styles,
        subjects: process_subjects(record.item_subjects),
        order: record.order,
        is_published: record.is_published,
        created: record.created,
        margins: record.margins,
        text_alignment: record.text_alignment,
        items: record.items
    });
};

/**
 * Constructs timeline index record
 * @param {Object} record - Timeline record
 * @returns {Object} Formatted index record
 */
const construct_timeline_index_record = (record) => {

    if (!record) {
        throw new Error('Invalid record provided');
    }

    return normalize_empty_to_null({
        is_member_of_exhibit: record.is_member_of_exhibit,
        uuid: record.uuid,
        type: record.type,
        orientation: record.orientation,
        text: record.text,
        styles: record.styles,
        subjects: process_subjects(record.item_subjects),
        order: record.order,
        is_published: record.is_published,
        created: record.created,
        margins: record.margins,
        text_alignment: record.text_alignment,
        items: record.items
    });
};

// ─── Batch indexing ─────────────────────────────────────────────────────────

/**
 * Indexes records in batches with error handling
 * @param {Array} records - Array of records to index
 * @param {string} record_type - Type label for logging (e.g. 'Grid', 'Heading')
 * @param {Object} index_tasks - INDEXER_INDEX_TASKS instance
 * @returns {Promise<Object>} Result summary {success, failed, total}
 */
const batch_index_records = async (records, record_type, index_tasks) => {

    if (!Array.isArray(records) || records.length === 0) {
        return {success: 0, failed: 0, total: 0};
    }

    // Preferred path: one chunked ES bulk request per ~BULK_CHUNK_SIZE docs instead
    // of one round trip per doc. An exhibit reindex (~200 component docs) goes from
    // ~200 sequential index calls to a couple of bulk calls. Falls back to the
    // per-doc loop below if the tasks layer predates bulk (e.g. a test double).
    if (typeof index_tasks.bulk_index_records === 'function') {
        const bulk = await index_tasks.bulk_index_records(records);
        LOGGER.module().info(
            `INFO: [/indexer/indexer_helper (batch_index_records)] ${record_type} indexing complete (bulk). ` +
            `Success: ${bulk.success}, Failed: ${bulk.failed}, Total: ${bulk.total}`
        );
        return {success: bulk.success, failed: bulk.failed, total: bulk.total};
    }

    const results = {
        success: 0,
        failed: 0,
        total: records.length
    };

    for (let i = 0; i < records.length; i += CONSTANTS.BATCH_SIZE) {
        const batch = records.slice(i, i + CONSTANTS.BATCH_SIZE);

        const batch_promises = batch.map(async (record) => {
            try {
                const response = await index_tasks.index_record(record);

                if (response && typeof response === 'object' && response.success === true) {
                    results.success++;
                    LOGGER.module().info(
                        `INFO: [/indexer/indexer_helper (batch_index_records)] ${record_type} record ${record.uuid} indexed.`
                    );
                    return true;
                } else {
                    results.failed++;
                    LOGGER.module().error(
                        `ERROR: [/indexer/indexer_helper (batch_index_records)] Failed to index ${record_type} record ${record.uuid}`
                    );
                    return false;
                }
            } catch (error) {
                results.failed++;
                LOGGER.module().error(
                    `ERROR: [/indexer/indexer_helper (batch_index_records)] ${error.message}`,
                    {record_type, uuid: record.uuid, stack: error.stack}
                );
                return false;
            }
        });

        await Promise.allSettled(batch_promises);
    }

    LOGGER.module().info(
        `INFO: [/indexer/indexer_helper (batch_index_records)] ${record_type} indexing complete. ` +
        `Success: ${results.success}, Failed: ${results.failed}, Total: ${results.total}`
    );

    return results;
};

// ─── Unified container (grid/timeline) processing ───────────────────────────

/**
 * Processes container records (grid or timeline) with their child items.
 *
 * @param {Object} config
 * @param {Array}  config.records              - Parent container records
 * @param {string} config.type                 - Index type ('publish' | 'preview')
 * @param {Object} config.record_task          - Task instance (grid_record_task or timeline_record_task)
 * @param {string} config.get_items_method     - Method name to fetch child items (e.g. 'get_grid_item_records')
 * @param {string} config.set_publish_method   - Method name to set child publish flag (e.g. 'set_grid_item_to_publish')
 * @param {Function} config.construct_parent   - Constructor for parent index record
 * @param {string} config.label                - Label for logging (e.g. 'grid', 'timeline')
 * @returns {Promise<Array>} Array of formatted parent index records with nested items
 */
const process_container_records = async (config) => {

    const {
        records,
        type,
        record_task,
        get_items_method,
        set_publish_method,
        construct_parent,
        label
    } = config;

    if (!Array.isArray(records) || records.length === 0) {
        return [];
    }

    const processed = await Promise.all(
        records.map(async (parent_record) => {
            try {
                const items = await record_task[get_items_method](
                    parent_record.is_member_of_exhibit,
                    parent_record.uuid
                );

                const child_items = [];

                if (items && items.length > 0) {
                    const item_promises = items.map(async (item) => {
                        try {
                            if (type === CONSTANTS.INDEX_TYPES.PUBLISH) {
                                item.is_published = 1;
                                await record_task[set_publish_method](item.uuid);
                            }
                            return construct_item_index_record(item);
                        } catch (error) {
                            LOGGER.module().error(
                                `ERROR: [/indexer/indexer_helper (process_container_records)] ${error.message}`,
                                {[`${label}_uuid`]: parent_record.uuid, item_uuid: item.uuid, stack: error.stack}
                            );
                            return null;
                        }
                    });

                    const processed_items = await Promise.all(item_promises);
                    child_items.push(...processed_items.filter(item => item !== null));
                }

                parent_record.items = child_items;
                return construct_parent(parent_record);

            } catch (error) {
                LOGGER.module().error(
                    `ERROR: [/indexer/indexer_helper (process_container_records)] ${error.message}`,
                    {[`${label}_uuid`]: parent_record.uuid, stack: error.stack}
                );
                return null;
            }
        })
    );

    return processed.filter(record => record !== null);
};

/**
 * Indexes a child item within a container record (grid or timeline) that is already in the index.
 * Replaces the formerly duplicated index_grid_item_record / index_timeline_item_record.
 *
 * @param {Object} config
 * @param {string} config.parent_id        - Parent container UUID
 * @param {string} config.child_id         - Child item UUID
 * @param {Object} config.child_record     - Child item DB record
 * @param {string} config.label            - Label for logging (e.g. 'grid', 'timeline')
 * @param {Function} config.get_indexed_record - Bound reference to model.get_indexed_record
 * @param {Function} config.index_record       - Bound reference to model.index_record
 * @returns {Promise<boolean>} Success status
 */
const index_container_child_record = async (config) => {

    const {
        parent_id,
        child_id,
        child_record,
        label,
        get_indexed_record,
        index_record
    } = config;

    try {
        if (!is_valid_uuid(parent_id) || !is_valid_uuid(child_id)) {
            LOGGER.module().error(`ERROR: [/indexer/indexer_helper (index_container_child_record)] Invalid UUID provided (${label})`);
            return false;
        }

        if (!child_record || typeof child_record !== 'object') {
            LOGGER.module().error(`ERROR: [/indexer/indexer_helper (index_container_child_record)] Invalid ${label} item record`);
            return false;
        }

        const child_index_record = construct_item_index_record(child_record);
        const indexed_record = await get_indexed_record(parent_id);

        if (!indexed_record.data || !indexed_record.data.source) {
            LOGGER.module().error(
                `ERROR: [/indexer/indexer_helper (index_container_child_record)] ${label} ${parent_id} not found in index`
            );
            return false;
        }

        // Replace-by-id (idempotent upsert): drop any existing copy of this child
        // before appending the fresh one, so re-indexing the same child never
        // duplicates it in the parent doc's items[]. Previously this appended
        // unconditionally and relied on a preceding suppress/delete to avoid dups;
        // making it idempotent lets a republish-after-edit re-index in place
        // (no suppress, no public blackout) while a brand-new child still appends.
        const items = (indexed_record.data.source.items || []).filter((existing) => {
            return existing.uuid !== child_id;
        });
        child_index_record.is_published = 1;

        const updated_items = [...items, child_index_record].sort((a, b) => {
            return (a.order || 0) - (b.order || 0);
        });

        indexed_record.data.source.items = updated_items;

        const is_indexed = await index_record(indexed_record.data.source);

        if (is_indexed === true) {
            LOGGER.module().info(
                `INFO: [/indexer/indexer_helper (index_container_child_record)] ${label} item ${child_id} indexed in ${label} ${parent_id}.`
            );
            return true;
        }

        return false;

    } catch (error) {
        LOGGER.module().error(`ERROR: [/indexer/indexer_helper (index_container_child_record)] ${error.message}`, {
            parent_id,
            child_id,
            label,
            stack: error.stack
        });
        return false;
    }
};

/**
 * Fetches, constructs, and indexes a single standalone record (item or heading).
 * Replaces the formerly duplicated index_item_record / index_heading_record.
 *
 * @param {Object} config
 * @param {string} config.exhibit_id        - Exhibit UUID
 * @param {string} config.record_id         - Record UUID
 * @param {Object} config.record_task       - Task instance (item_record_task or heading_record_task)
 * @param {string} config.get_record_method - Method name to fetch the record (e.g. 'get_item_record')
 * @param {Function} config.construct_fn    - Constructor function for the index record
 * @param {Object} config.index_tasks       - INDEXER_INDEX_TASKS instance
 * @param {string} config.label             - Label for logging (e.g. 'Item', 'Heading')
 * @returns {Promise<boolean>} Success status
 */
const index_standalone_record = async (config) => {

    const {
        exhibit_id,
        record_id,
        record_task,
        get_record_method,
        construct_fn,
        index_tasks,
        label
    } = config;

    try {
        if (!is_valid_uuid(exhibit_id) || !is_valid_uuid(record_id)) {
            LOGGER.module().error(`ERROR: [/indexer/indexer_helper (index_standalone_record)] Invalid UUID provided (${label})`);
            return false;
        }

        const record = await record_task[get_record_method](exhibit_id, record_id);

        if (!record) {
            LOGGER.module().error(
                `ERROR: [/indexer/indexer_helper (index_standalone_record)] ${label} record not found: ${record_id}`
            );
            return false;
        }

        const index_record = construct_fn(record);
        const response = await index_tasks.index_record(index_record);

        if (response.success === true) {
            LOGGER.module().info(
                `INFO: [/indexer/indexer_helper (index_standalone_record)] ${label} record ${index_record.uuid} indexed.`
            );
            return true;
        }

        LOGGER.module().error(
            `ERROR: [/indexer/indexer_helper (index_standalone_record)] Unable to index ${label} record ${index_record.uuid}.`
        );
        return false;

    } catch (error) {
        LOGGER.module().error(`ERROR: [/indexer/indexer_helper (index_standalone_record)] ${error.message}`, {
            exhibit_id,
            record_id,
            label,
            stack: error.stack
        });
        return false;
    }
};

/**
 * Fetches container records, processes them with child items, and batch-indexes.
 * Replaces the formerly duplicated index_grid_record / index_timeline_record.
 *
 * @param {Object} config
 * @param {string} config.exhibit_id           - Exhibit UUID
 * @param {string|null} config.container_id    - Optional specific container UUID
 * @param {Object} config.record_task          - Task instance
 * @param {string} config.get_records_method   - Method name to fetch container records
 * @param {string} config.get_items_method     - Method name to fetch child items
 * @param {string} config.set_publish_method   - Method name to set child publish flag
 * @param {Function} config.construct_parent   - Constructor for parent index record
 * @param {Object} config.index_tasks          - INDEXER_INDEX_TASKS instance
 * @param {string} config.label                - Label for logging (e.g. 'Grid', 'Timeline')
 * @returns {Promise<boolean>} Success status
 */
const index_container_records = async (config) => {

    const {
        exhibit_id,
        container_id,
        record_task,
        get_records_method,
        get_items_method,
        set_publish_method,
        construct_parent,
        index_tasks,
        label
    } = config;

    try {
        if (!is_valid_uuid(exhibit_id)) {
            LOGGER.module().error(`ERROR: [/indexer/indexer_helper (index_container_records)] Invalid exhibit UUID provided (${label})`);
            return false;
        }

        const exhibit_records = await record_task[get_records_method](exhibit_id);
        const records = container_id
            ? (exhibit_records || []).filter((record) => record.uuid === container_id)
            : exhibit_records;

        if (container_id && records.length === 0) {
            LOGGER.module().error(
                `ERROR: [/indexer/indexer_helper (index_container_records)] ${label} ${container_id} not found`
            );
            return false;
        }

        if (!records || records.length === 0) {
            LOGGER.module().info(`INFO: [/indexer/indexer_helper (index_container_records)] No ${label} records found`);
            return true;
        }

        const index_records = await process_container_records({
            records,
            type: CONSTANTS.INDEX_TYPES.PUBLISH,
            record_task,
            get_items_method,
            set_publish_method,
            construct_parent,
            label: label.toLowerCase()
        });

        const results = await batch_index_records(index_records, label, index_tasks);

        return results.failed === 0;

    } catch (error) {
        LOGGER.module().error(`ERROR: [/indexer/indexer_helper (index_container_records)] ${error.message}`, {
            exhibit_id,
            container_id,
            label,
            stack: error.stack
        });
        return false;
    }
};

const apply_stored_order = (indexed_items, stored_items) => {

    const stored_order = new Map((stored_items || []).map((item) => [item.uuid, item.order]));

    return indexed_items
        .map((item) => {
            return stored_order.has(item.uuid) ? {...item, order: stored_order.get(item.uuid)} : item;
        })
        .sort((a, b) => (a.order || 0) - (b.order || 0));
};

const reindex_container_parent_record = async (config) => {

    const {
        exhibit_id,
        parent_id,
        record_task,
        get_record_method,
        get_items_method,
        construct_parent,
        label,
        get_indexed_record,
        index_record
    } = config;

    try {
        if (!is_valid_uuid(exhibit_id) || !is_valid_uuid(parent_id)) {
            LOGGER.module().error(`ERROR: [/indexer/indexer_helper (reindex_container_parent_record)] Invalid UUID provided (${label})`);
            return false;
        }

        const parent_record = await record_task[get_record_method](exhibit_id, parent_id);

        if (!parent_record || parent_record.uuid !== parent_id) {
            LOGGER.module().error(
                `ERROR: [/indexer/indexer_helper (reindex_container_parent_record)] ${label} ${parent_id} not found`
            );
            return false;
        }

        if (Number(parent_record.is_published) !== 1) {
            LOGGER.module().info(
                `INFO: [/indexer/indexer_helper (reindex_container_parent_record)] ${label} ${parent_id} is not published; index left as it is.`
            );
            return true;
        }

        const indexed_record = await get_indexed_record(parent_id);

        if (!indexed_record.data || !indexed_record.data.source) {
            LOGGER.module().error(
                `ERROR: [/indexer/indexer_helper (reindex_container_parent_record)] ${label} ${parent_id} not found in index`
            );
            return false;
        }

        const indexed_items = indexed_record.data.source.items || [];
        const items = get_items_method
            ? apply_stored_order(indexed_items, await record_task[get_items_method](exhibit_id, parent_id))
            : indexed_items;

        const parent_index_record = construct_parent({
            ...parent_record,
            items
        });

        const is_indexed = await index_record(parent_index_record);

        if (is_indexed === true) {
            LOGGER.module().info(
                `INFO: [/indexer/indexer_helper (reindex_container_parent_record)] ${label} ${parent_id} re-indexed with its indexed items.`
            );
            return true;
        }

        return false;

    } catch (error) {
        LOGGER.module().error(`ERROR: [/indexer/indexer_helper (reindex_container_parent_record)] ${error.message}`, {
            exhibit_id,
            parent_id,
            label,
            stack: error.stack
        });
        return false;
    }
};

module.exports = {
    strip_deleted_media,
    warn_deleted_media,
    CLIENT,
    CONSTANTS,
    is_valid_uuid,
    is_valid_record_type,
    build_response,
    process_subjects,
    build_iiif_urls,
    build_repo_iiif_urls,
    resolve_repo_media_uuid,
    resolve_repo_thumbnail_uuid,
    resolve_kaltura,
    resolve_kaltura_entry_id,
    merge_media_subjects,
    normalize_empty_to_null,
    construct_exhibit_index_record,
    construct_heading_index_record,
    construct_content_block_index_record,
    construct_item_index_record,
    construct_grid_index_record,
    construct_timeline_index_record,
    batch_index_records,
    process_container_records,
    index_container_child_record,
    reindex_container_parent_record,
    index_standalone_record,
    index_container_records
};
