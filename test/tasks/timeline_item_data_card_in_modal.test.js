'use strict';

const path = require('path');
const ejs = require('ejs');

const PARTIAL = path.resolve(__dirname, '..', '..', 'views', 'timeline-items', 'partials', 'item-vertical-timeline-item-data-card.ejs');

const render = (data) => ejs.renderFile(PARTIAL, data);
const count = (html, pattern) => (html.match(pattern) || []).length;

test('the timeline item data card leaves out the created line only in the pop-up', async () => {
    expect(await render({})).toContain('id="created"');
    expect(await render({ is_details: true })).toContain('id="created"');
    expect(await render({ in_modal: true })).not.toContain('id="created"');
});

test('the pop-up copy of the card keeps its fields and closes every div it opens', async () => {
    const html = await render({ in_modal: true });

    ['item-title-input', 'item-date-input', 'item-text-input', 'item-description-input'].forEach((id) => {
        expect(html).toContain(`id="${id}"`);
    });
    expect(count(html, /<div[\s>]/g)).toBe(count(html, /<\/div>/g));
});
