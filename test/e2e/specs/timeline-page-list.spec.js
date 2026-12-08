'use strict';

const { test, expect } = require('@playwright/test');
const { seedAuth } = require('../fixtures/auth');
const {
    stubDashboardDeps,
    stubTimelineRecordApi,
    stubTimelineItemsApi,
    stubTimelineItemRecordApi,
    stubMediaLibraryListApi,
    exhibitFixture,
    timelineRecordFixture,
    timelineItemRecordFixture,
    mediaRecordFixture,
} = require('../fixtures/api-stubs');

const APP_PATH = process.env.APP_PATH || '/exhibits-dashboard';
const EXHIBIT_UUID = '550e8400-e29b-41d4-a716-446655440000';
const TIMELINE_UUID = '770e8400-e29b-41d4-a716-446655440100';
const TIMELINE_PAGE_URL = `${APP_PATH}/items/timeline/items?exhibit_id=${EXHIBIT_UUID}&timeline_id=${TIMELINE_UUID}`;
const MEMBERSHIP = { is_member_of_exhibit: EXHIBIT_UUID, is_member_of_timeline: TIMELINE_UUID };
const ITEM = '880e8400-e29b-41d4-a716-446655440201';
const PUBLISHED_ITEM = '880e8400-e29b-41d4-a716-446655440202';

const rows = (page) => page.locator('table#timeline-items tbody tr');
const row = (page, id) => page.locator(`tr[id^="${id}_timelineitem_"]`);
const list_message = (page) => page.locator('#timeline-items-message');

function event(uuid, title, date, overrides = {}) {
    return timelineItemRecordFixture({ uuid, title, date, item_type: 'text', ...MEMBERSHIP, ...overrides });
}

function two_items() {
    return [
        event(ITEM, 'Gold found', '1858-07-01'),
        event(PUBLISHED_ITEM, 'City founded', '1861-02-28', { is_published: 1 }),
    ];
}

async function open_timeline_page(page, { items = two_items(), record = {} } = {}) {
    await stubTimelineRecordApi(page, {
        exhibitId: EXHIBIT_UUID,
        record: timelineRecordFixture({ uuid: TIMELINE_UUID, ...record }),
    });
    await stubTimelineItemsApi(page, { exhibitId: EXHIBIT_UUID, timelineId: TIMELINE_UUID, items });
    await stubTimelineItemRecordApi(page, { exhibitId: EXHIBIT_UUID, timelineId: TIMELINE_UUID });

    await page.goto(TIMELINE_PAGE_URL);
    await expect(page.locator('#timeline-internal-name-input')).toHaveValue('Sample timeline internal name');

    return items;
}

async function count_list_loads(page) {
    const counter = { loads: 0 };
    await page.route(`**${APP_PATH}/api/v1/exhibits/${EXHIBIT_UUID}/timelines/${TIMELINE_UUID}/items`, (route) => {
        if (route.request().method() === 'GET') {
            counter.loads += 1;
        }
        return route.fallback();
    });
    return counter;
}

async function answer_status(page, action, status, body = {}) {
    const state = { calls: 0, last_url: null };
    await page.route(`**${APP_PATH}/api/v1/exhibits/${EXHIBIT_UUID}/timelines/${action}/${TIMELINE_UUID}/item/**`, (route) => {
        state.calls += 1;
        state.last_url = route.request().url();
        return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    });
    return state;
}

test.describe('Timeline page — item list (items.timeline.module)', () => {

    test.beforeEach(async ({ page }) => {
        await seedAuth(page);
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID, title: 'Timeline host exhibit' }) },
        });
        await stubMediaLibraryListApi(page, { records: [mediaRecordFixture()] });
    });

    test.describe('page', () => {

        test('has no links to the old item pages in the side menu', async ({ page }) => {
            await open_timeline_page(page);

            await expect(page.locator('#main-menu')).not.toContainText('Add Media Timeline Item');
            await expect(page.locator('#main-menu')).not.toContainText('Add Text Timeline Item');
            await expect(page.locator('#main-menu a[href*="/items/vertical-timeline/item/"]')).toHaveCount(0);
            await expect(page.locator('#back-to-items')).toHaveAttribute('title', 'Back to Exhibit Items');
            await expect(page.locator('#preview-link a')).toHaveCount(1);
        });

        test('puts the timeline form above the item list, with the styles beside the text on a wide screen', async ({ page }) => {
            await page.setViewportSize({ width: 1366, height: 900 });
            await open_timeline_page(page);

            const form = await page.locator('#timeline-data-card').boundingBox();
            const list = await page.locator('#item-card').boundingBox();
            const text = await page.locator('#timeline-text-input').boundingBox();
            const styles = await page.locator('#item-styles-card').boundingBox();

            expect(list.y).toBeGreaterThanOrEqual(form.y + form.height);
            expect(styles.x).toBeGreaterThan(text.x + text.width);
            await expect(page.locator('#timeline-data-card #item-styles-card')).toBeVisible();
            await expect(page.locator('#timeline-data-card #save-timeline-btn')).toBeVisible();
            await expect(page.locator('#item-card .card-title')).toHaveText('Timeline Items');
        });

        test('uses every element id once, with the pop-ups in place', async ({ page }) => {
            await open_timeline_page(page);

            const repeated = await page.evaluate(() => {
                const seen = new Map();
                document.querySelectorAll('[id]').forEach((element) => {
                    seen.set(element.id, (seen.get(element.id) || 0) + 1);
                });
                return [...seen.entries()].filter(([, count]) => count > 1).map(([id]) => id);
            });

            expect(repeated).toEqual([]);
            await expect(page.locator('#timeline-item-modal')).toHaveCount(1);
            await expect(page.locator('#timeline-item-delete-modal')).toHaveCount(1);
            await expect(page.locator('#media-picker-modal')).toHaveCount(1);
        });

        test('puts the Add timeline item button to the right of the search box, next in tab order', async ({ page }) => {
            await open_timeline_page(page);

            const button = page.locator('#add-timeline-item-btn');
            await expect(button).toBeVisible();
            await expect(button).toHaveText(/Add timeline item/);

            const search = await page.locator('.dt-search input').boundingBox();
            const placed = await button.boundingBox();
            expect(placed.x).toBeGreaterThan(search.x + search.width);
            expect(Math.abs((placed.y + placed.height / 2) - (search.y + search.height / 2))).toBeLessThanOrEqual(2);

            await page.focus('.dt-search input');
            await page.keyboard.press('Tab');
            await expect(button).toBeFocused();
        });
    });

    test.describe('a list that cannot load', () => {

        test('shows an error instead of hanging, and still loads the timeline form', async ({ page }) => {
            await page.route(new RegExp(`${APP_PATH}/api/v1/exhibits/${EXHIBIT_UUID}(?:\\?.*)?$`), (route) => (
                route.request().method() === 'GET'
                    ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: null }) })
                    : route.fallback()
            ));

            await open_timeline_page(page);

            await expect(page.locator('#message .alert-danger')).toContainText('Unable to retrieve timeline items');
            await expect(page.locator('#message')).not.toContainText('Loading timeline items');
        });
    });

    test.describe('order', () => {

        test('lists items by date, with undated items where the public site puts them', async ({ page }) => {
            await open_timeline_page(page, {
                items: [
                    event('e-1990', 'Ninety', '1990-05-01'),
                    event('e-undated-a', 'Undated A', null),
                    event('e-1875', 'Seventy-five', '1875-03-02'),
                    event('e-2999', 'Far future', '2999-01-01'),
                    event('e-undated-b', 'Undated B', ''),
                    event('e-1950', 'Fifty', '1950-07-04'),
                ],
            });

            await expect(rows(page).locator('.item-title')).toHaveText([
                'Seventy-five', 'Fifty', 'Ninety', 'Undated A', 'Undated B', 'Far future',
            ]);
            await expect(page.locator('table#timeline-items thead th')).toHaveText(['Timeline Item', 'Status', 'Actions']);
        });

        test('finds items by their date in the search box', async ({ page }) => {
            await open_timeline_page(page);

            await page.fill('.dt-search input', '1861');

            await expect(rows(page)).toHaveCount(1);
            await expect(row(page, PUBLISHED_ITEM)).toContainText('City founded');
        });
    });

    test.describe('an empty timeline', () => {

        test('keeps the list, the heading and the Add button, and says there are no items', async ({ page }) => {
            await open_timeline_page(page, { items: [] });

            await expect(page.locator('#item-card')).toBeVisible();
            await expect(page.locator('h1')).toHaveText('Timeline host exhibit - Vertical Timeline');
            await expect(page.locator('table#timeline-items tbody')).toContainText('No timeline items found');
            await expect(page.locator('#add-timeline-item-btn')).toBeVisible();
            await expect(page.locator('#message')).toBeEmpty();
            await expect(page.locator('#timeline-internal-name-input')).toBeEnabled();
        });
    });

    test.describe('publishing', () => {

        test('redraws the list after a publish, with no message', async ({ page }) => {
            const items = await open_timeline_page(page);
            const counter = await count_list_loads(page);
            const call = await answer_status(page, 'publish', 200, { message: 'timeline item published.' });

            items[0].is_published = 1;
            await row(page, ITEM).locator('.publish-item').click();

            await expect(row(page, ITEM).locator('.suppress-item')).toContainText('Published');
            expect(call.calls).toBe(1);
            expect(call.last_url).toContain(`/item/${ITEM}?type=timeline_item`);
            expect(counter.loads).toBe(1);
            await expect(page.locator(`[id="${ITEM}-item-actions"] [data-action="details-item"]`)).toHaveCount(1);
            await expect(row(page, ITEM).locator('[data-action="edit-item"]')).toHaveCount(0);
            await expect(row(page, ITEM).locator('[data-action="delete-item"]')).toHaveCount(0);
            await expect(list_message(page)).toBeEmpty();
        });

        test('keeps the search text and the sort after a publish', async ({ page }) => {
            const items = await open_timeline_page(page, {
                items: [
                    event(ITEM, 'Gold found', '1858-07-01'),
                    event(PUBLISHED_ITEM, 'City founded', '1861-02-28', { is_published: 1 }),
                    event('e-1870', 'Railroad arrives', '1870-06-22'),
                ],
            });
            await answer_status(page, 'publish', 200, {});

            await page.fill('.dt-search input', 'found');
            await page.locator('table#timeline-items thead th', { hasText: 'Timeline Item' }).click();
            await expect(rows(page).locator('.item-title')).toHaveText(['City founded', 'Gold found']);

            items[0].is_published = 1;
            await row(page, ITEM).locator('.publish-item').click();

            await expect(row(page, ITEM).locator('.suppress-item')).toContainText('Published');
            await expect(page.locator('.dt-search input')).toHaveValue('found');
            await expect(rows(page).locator('.item-title')).toHaveText(['City founded', 'Gold found']);
        });

        test('shows why a publish was refused, and keeps the message', async ({ page }) => {
            await open_timeline_page(page);
            await answer_status(page, 'publish', 422, { message: 'Unable to publish item. Timeline must be published first' });

            await row(page, ITEM).locator('.publish-item').click();

            await expect(list_message(page).locator('.alert-warning')).toContainText('Unable to publish item. Timeline must be published first');
            await page.waitForTimeout(5500);
            await expect(list_message(page).locator('.alert-warning')).toBeVisible();
            await expect(row(page, ITEM).locator('.publish-item')).toContainText('Unpublished');
            await expect(page.locator('#message')).toBeEmpty();
        });

        test('says so above the list when the user may not publish', async ({ page }) => {
            await open_timeline_page(page);
            await answer_status(page, 'publish', 403, {});

            await row(page, ITEM).locator('.publish-item').click();

            await expect(list_message(page).locator('.alert-danger')).toContainText('You do not have permission to publish this record.');
            await expect(list_message(page)).toBeEmpty({ timeout: 7000 });
        });

        test('says so when a publish fails without a reason', async ({ page }) => {
            await open_timeline_page(page);
            await answer_status(page, 'publish', 500, {});

            await row(page, ITEM).locator('.publish-item').click();

            await expect(list_message(page).locator('.alert-danger')).toContainText('Unable to publish the timeline item. Please try again.');
        });
    });

    test.describe('unpublishing', () => {

        test('redraws the list after an unpublish', async ({ page }) => {
            const items = await open_timeline_page(page);
            const call = await answer_status(page, 'suppress', 200, { message: 'Item timeline suppressed.' });

            items[1].is_published = 0;
            await row(page, PUBLISHED_ITEM).locator('.suppress-item').click();

            await expect(row(page, PUBLISHED_ITEM).locator('.publish-item')).toContainText('Unpublished');
            expect(call.calls).toBe(1);
            await expect(row(page, PUBLISHED_ITEM).locator('[data-action="edit-item"]')).toHaveCount(1);
            await expect(row(page, PUBLISHED_ITEM).locator('[data-action="delete-item"]')).toHaveCount(1);
            await expect(list_message(page)).toBeEmpty();
        });

        test('shows why an unpublish was refused', async ({ page }) => {
            await open_timeline_page(page);
            await answer_status(page, 'suppress', 422, { message: 'Unable to suppress timeline item' });

            await row(page, PUBLISHED_ITEM).locator('.suppress-item').click();

            await expect(list_message(page).locator('.alert-warning')).toContainText('Unable to suppress timeline item');
            await expect(row(page, PUBLISHED_ITEM).locator('.suppress-item')).toContainText('Published');
        });

        test('says so above the list when the user may not unpublish', async ({ page }) => {
            await open_timeline_page(page);
            await answer_status(page, 'suppress', 403, {});

            await row(page, PUBLISHED_ITEM).locator('.suppress-item').click();

            await expect(list_message(page).locator('.alert-danger')).toContainText('You do not have permission to unpublish this record.');
        });

        test('says so when an unpublish fails without a reason', async ({ page }) => {
            await open_timeline_page(page);
            await answer_status(page, 'suppress', 500, {});

            await row(page, PUBLISHED_ITEM).locator('.suppress-item').click();

            await expect(list_message(page).locator('.alert-danger')).toContainText('Unable to unpublish the timeline item. Please try again.');
        });
    });
});
