#!/usr/bin/env node

'use strict';

process.env.LOG_LEVEL = 'error';

require('dotenv').config({ quiet: true });

const DB = require('../config/db_config')();
const TABLES = require('../config/db_tables_config')().exhibits;
const EXHIBIT_GRID_RECORD_TASKS = require('../exhibits/tasks/exhibit_grid_record_tasks');
const EXHIBIT_TIMELINE_RECORD_TASKS = require('../exhibits/tasks/exhibit_timeline_record_tasks');
const ES_CONFIG = require('../config/elasticsearch_config')();
const { CLIENT, construct_item_index_record } = require('../indexer/indexer_helper');

const MEDIA_FIELDS = ['media_iiif', 'thumbnail_iiif', 'media_name', 'alt_text'];

const CONTAINERS = [
    {
        label: 'grid',
        table: TABLES.grid_records,
        task: new EXHIBIT_GRID_RECORD_TASKS(DB, TABLES),
        get_items: 'get_grid_item_records'
    },
    {
        label: 'timeline',
        table: TABLES.timeline_records,
        task: new EXHIBIT_TIMELINE_RECORD_TASKS(DB, TABLES),
        get_items: 'get_timeline_item_records'
    }
];

const is_empty = (value) => value === null || value === undefined || value === '';

const strip_html = (value) => String(value || '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const get_published_containers = (container) => DB(`${container.table} as c`)
    .join(`${TABLES.exhibit_records} as e`, 'e.uuid', 'c.is_member_of_exhibit')
    .select('c.uuid', 'c.is_member_of_exhibit', 'e.title as exhibit_title')
    .where({
        'c.is_deleted': 0,
        'c.is_published': 1,
        'e.is_deleted': 0,
        'e.is_published': 1
    });

const get_indexed_items = async (uuid) => {

    const response = await CLIENT.get({ index: ES_CONFIG.elasticsearch_index, id: uuid }, { ignore: [404] });

    return response.found === true ? (response._source.items || []) : null;
};

const find_gaps = (items, indexed_items) => {

    const entries = new Map(indexed_items.map((entry) => [entry.uuid, entry]));
    const gaps = [];

    for (const item of items) {
        const entry = entries.get(item.uuid);

        if (Number(item.is_published) !== 1 || !entry) {
            continue;
        }

        const expected = construct_item_index_record({ ...item });
        const missing = MEDIA_FIELDS.filter((field) => !is_empty(expected[field]) && is_empty(entry[field]));

        if (missing.length > 0) {
            gaps.push({ item, missing });
        }
    }

    return gaps;
};

(async () => {

    const by_exhibit = new Map();
    const not_indexed = [];
    let item_total = 0;

    for (const container of CONTAINERS) {
        const records = await get_published_containers(container);

        for (const record of records) {
            const indexed_items = await get_indexed_items(record.uuid);

            if (indexed_items === null) {
                not_indexed.push(`${container.label} ${record.uuid}`);
                continue;
            }

            const items = await container.task[container.get_items](record.is_member_of_exhibit, record.uuid);
            const gaps = find_gaps(items || [], indexed_items);

            if (gaps.length === 0) {
                continue;
            }

            if (!by_exhibit.has(record.is_member_of_exhibit)) {
                by_exhibit.set(record.is_member_of_exhibit, { title: record.exhibit_title, lines: [] });
            }

            for (const gap of gaps) {
                item_total += 1;
                by_exhibit.get(record.is_member_of_exhibit).lines.push(
                    `    ${container.label} ${record.uuid}  item ${gap.item.uuid}  "${strip_html(gap.item.title).slice(0, 40)}"  missing: ${gap.missing.join(', ')}`
                );
            }
        }
    }

    if (item_total === 0) {
        console.log('No published grid or timeline item is missing media details in the search index.');
    } else {
        console.log(`${item_total} published item(s) in ${by_exhibit.size} exhibit(s) are missing media details in the search index.\n`);

        for (const [exhibit_uuid, exhibit] of by_exhibit) {
            console.log(`  ${strip_html(exhibit.title).slice(0, 60)}`);
            console.log(`  exhibit ${exhibit_uuid}`);
            exhibit.lines.forEach((line) => console.log(line));
            console.log('');
        }
    }

    if (not_indexed.length > 0) {
        console.log(`${not_indexed.length} published container(s) were not found in the search index and were not checked:`);
        not_indexed.forEach((line) => console.log(`    ${line}`));
    }

    await DB.destroy();
    await CLIENT.close();
})().catch(async (error) => {
    console.error('FAILED:', error.message);
    await DB.destroy();
    await CLIENT.close();
    process.exit(1);
});
