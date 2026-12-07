'use strict';

const path = require('path');
const ejs = require('ejs');

const PARTIAL = path.resolve(__dirname, '..', '..', 'views', 'timeline-items', 'partials', 'item-vertical-timeline-item-data-card.ejs');

const render = (data = {}) => ejs.renderFile(PARTIAL, data);
const count = (html, pattern) => (html.match(pattern) || []).length;

test('the timeline item data card leaves out the created line, which the pop-up header shows', async () => {
    expect(await render()).not.toContain('id="created"');
});

test('the card keeps its fields as editors and closes every div it opens', async () => {
    const html = await render();

    ['item-title-input', 'item-date-input', 'item-text-input', 'item-description-input'].forEach((id) => {
        expect(html).toContain(`id="${id}"`);
    });
    expect(html).not.toContain('rte-readonly');
    expect(count(html, /<div[\s>]/g)).toBe(count(html, /<\/div>/g));
});

test('Exhibit Text carries no Required badge, while Date keeps its own', async () => {
    const html = await render();

    expect(html.match(/<span id="item-text-input-label">([\s\S]*?)<\/span>/)[1]).toBe('Exhibit Text');
    expect(html).toMatch(/<label for="item-date-input"[^>]*>Date <span class="badge badge-required">Required<\/span>/);
});

test('the card no longer reads the old page switches', async () => {
    expect(await render({ is_details: true, in_modal: false })).toBe(await render());
});
