'use strict';

const { test, expect } = require('@playwright/test');
const { seedAuth } = require('../fixtures/auth');
const {
    stubDashboardDeps,
    stubTimelineRecordApi,
    stubTimelineItemsApi,
    exhibitFixture,
    timelineRecordFixture,
    timelineItemRecordFixture,
} = require('../fixtures/api-stubs');

const APP_PATH = process.env.APP_PATH || '/exhibits-dashboard';
const EXHIBIT_UUID = '550e8400-e29b-41d4-a716-446655440000';
const TIMELINE_UUID = '770e8400-e29b-41d4-a716-446655440100';
const TIMELINE_PAGE_URL = `${APP_PATH}/items/timeline/items?exhibit_id=${EXHIBIT_UUID}&timeline_id=${TIMELINE_UUID}`;

function timeline_items(count) {
    const items = [];
    for (let i = 1; i <= count; i++) {
        items.push(timelineItemRecordFixture({
            uuid: `t${i}`, title: `Event ${i}`, date: `19${50 + i}-01-01`,
            is_member_of_exhibit: EXHIBIT_UUID, is_member_of_timeline: TIMELINE_UUID,
        }));
    }
    return items;
}

test.describe('Timeline page — timeline form (timeline.page.module)', () => {

    test.beforeEach(async ({ page }) => {
        await seedAuth(page);
        await stubTimelineItemsApi(page, { exhibitId: EXHIBIT_UUID, timelineId: TIMELINE_UUID, items: timeline_items(3) });
    });

    test('populates form fields from the fetched record', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID, title: 'Timeline host exhibit' }) },
        });
        await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: timelineRecordFixture({
                uuid: TIMELINE_UUID,
                title: 'Existing title (not displayed)',
                text: 'Existing timeline text',
                orientation: 'horizontal',
                margins: 'large',
                text_alignment: 'center',
                created_by: 'tester',
                created: '2026-04-01T00:00:00Z',
            }),
        });

        await page.goto(TIMELINE_PAGE_URL);

        await expect(page.locator('h1')).toHaveText('Timeline host exhibit - Timeline');
        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveText('Existing timeline text');
        await expect(page.locator('#timeline-internal-name-input')).toHaveValue('Sample timeline internal name');
        await expect(page.locator('#timeline-orientation')).toHaveValue('horizontal');
        await expect(page.locator('#margins')).toHaveValue('large');
        await expect(page.locator('#text-align')).toHaveValue('center');
        await expect(page.locator('#created')).toContainText(/Created by tester/);
        await expect(page.locator('#save-timeline-btn')).toBeVisible();
        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(3);
    });

    test('places Orientation beside Internal Name', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: timelineRecordFixture({ uuid: TIMELINE_UUID }),
        });

        await page.goto(TIMELINE_PAGE_URL);
        await expect(page.locator('#timeline-internal-name-input')).toHaveValue('Sample timeline internal name');
        await expect(page.locator('#timeline-orientation')).toBeVisible();

        const internal_name_box = await page.locator('#timeline-internal-name-input').boundingBox();
        const select_box = await page.locator('#timeline-orientation').boundingBox();

        expect(select_box.x).toBeGreaterThanOrEqual(internal_name_box.x + internal_name_box.width);
        expect(select_box.y).toBeLessThan(internal_name_box.y + internal_name_box.height);
        expect(select_box.y + select_box.height).toBeGreaterThan(internal_name_box.y);
    });

    test('legacy timelines without internal_name must supply one before saving', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        const state = await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: timelineRecordFixture({ uuid: TIMELINE_UUID, internal_name: null }),
        });

        await page.goto(TIMELINE_PAGE_URL);
        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(3);
        await expect(page.locator('#timeline-internal-name-input')).toHaveValue('');

        await page.click('#save-timeline-btn');

        await expect(page.locator('#message .alert-danger')).toContainText(/please enter an internal name/i);
        await expect(page.locator('#timeline-internal-name-input')).toHaveAttribute('aria-invalid', 'true');
        expect(state.updateCount).toBe(0);
    });

    test('PUTs the updated payload and shows success', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        const state = await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: timelineRecordFixture({ uuid: TIMELINE_UUID, text: 'Original timeline text' }),
        });

        await page.goto(TIMELINE_PAGE_URL);
        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveText('Original timeline text');
        await expect(page.locator('#timeline-orientation')).toHaveValue('vertical');

        await page.fill('#timeline-text-input .ql-editor', 'Edited timeline text');
        await page.fill('#timeline-internal-name-input', 'Renamed staff label');
        await page.selectOption('#timeline-orientation', 'horizontal');
        await page.selectOption('#margins', 'small');
        await page.selectOption('#text-align', 'right');
        await page.click('#save-timeline-btn');

        await expect.poll(() => state.updateCount).toBe(1);
        expect(state.lastUpdatePayload).toMatchObject({
            text: '<p>Edited timeline text</p>',
            internal_name: 'Renamed staff label',
            orientation: 'horizontal',
            margins: 'small',
            text_alignment: 'right',
        });
        await expect(page.locator('#message .alert-success')).toContainText('Timeline record updated');
        await expect(page.locator('#message .alert-success')).toHaveCount(0, { timeout: 6000 });
        expect(new URL(page.url()).pathname).toBe(`${APP_PATH}/items/timeline/items`);
    });

    test('says so when the user may not update the timeline', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: timelineRecordFixture({ uuid: TIMELINE_UUID, text: 'Any timeline' }),
            updateStatus: 403,
        });

        await page.goto(TIMELINE_PAGE_URL);
        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveText('Any timeline');

        await page.click('#save-timeline-btn');

        await expect(page.locator('#message .alert-danger')).toContainText('You do not have permission to update this timeline.');
    });

    test('shows the server message when the save is refused', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: timelineRecordFixture({ uuid: TIMELINE_UUID, text: 'Any timeline' }),
        });
        await page.route(`**${APP_PATH}/api/v1/exhibits/${EXHIBIT_UUID}/timelines/${TIMELINE_UUID}`, (route) => {
            if (route.request().method() !== 'PUT') {
                return route.fallback();
            }
            return route.fulfill({
                status: 400,
                contentType: 'application/json',
                body: JSON.stringify({ message: 'The timeline could not be saved as entered' }),
            });
        });

        await page.goto(TIMELINE_PAGE_URL);
        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveText('Any timeline');

        await page.click('#save-timeline-btn');

        await expect(page.locator('#message .alert-danger')).toContainText('The timeline could not be saved as entered');
        await expect(page.locator('#message .alert-success')).toHaveCount(0);
    });

    test('shows a fallback message when a failed save carries no message', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: timelineRecordFixture({ uuid: TIMELINE_UUID, text: 'Any timeline' }),
            updateStatus: 500,
        });

        await page.goto(TIMELINE_PAGE_URL);
        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveText('Any timeline');

        await page.click('#save-timeline-btn');

        await expect(page.locator('#message .alert-danger')).toContainText('Unable to update timeline record. Please try again.');
    });

    test('applies a saved style preset to the styles chooser', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: {
                record: exhibitFixture({
                    uuid: EXHIBIT_UUID,
                    styles: {
                        exhibit: {
                            item1: { color: '#222', fontSize: '16px' },
                            item2: { color: '#444', fontSize: '14px' },
                        },
                    },
                }),
            },
        });
        const state = await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: timelineRecordFixture({ uuid: TIMELINE_UUID, styles: 'item2' }),
        });

        await page.goto(TIMELINE_PAGE_URL);

        await expect(page.locator('#item-styles-card')).toBeVisible();
        await expect(page.locator('#item-style-item2')).toBeChecked();

        await page.locator('label.item-style-option', { has: page.locator('#item-style-item1') }).click();
        await expect(page.locator('#item-style-item1')).toBeChecked();
        await page.click('#save-timeline-btn');

        await expect.poll(() => state.updateCount).toBe(1);
        expect(state.lastUpdatePayload.styles).toBe('item1');
    });

    test('says so when the timeline cannot be loaded', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        await page.route(`**${APP_PATH}/api/v1/exhibits/${EXHIBIT_UUID}/timelines/${TIMELINE_UUID}`, (route) => {
            if (route.request().method() !== 'GET') {
                return route.fallback();
            }
            return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
        });

        await page.goto(TIMELINE_PAGE_URL);

        await expect(page.locator('#message .alert-danger')).toContainText('Unable to load the timeline. Please try again.');
        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(3);
        await expect(page.locator('#timeline-internal-name-input')).toBeDisabled();
        await expect(page.locator('#save-timeline-btn')).toBeHidden();
    });

    test('keeps the form locked, style buttons included, until the timeline has loaded', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: {
                record: exhibitFixture({
                    uuid: EXHIBIT_UUID,
                    styles: {
                        exhibit: {
                            item1: { color: '#222', fontSize: '16px' },
                            item2: { color: '#444', fontSize: '14px' },
                        },
                    },
                }),
            },
        });
        await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: timelineRecordFixture({ uuid: TIMELINE_UUID, text: 'Loaded timeline', styles: 'item2' }),
        });

        let release_record;
        const record_held = new Promise((resolve) => {
            release_record = resolve;
        });
        await page.route(`**${APP_PATH}/api/v1/exhibits/${EXHIBIT_UUID}/timelines/${TIMELINE_UUID}`, async (route) => {
            if (route.request().method() === 'GET') {
                await record_held;
            }
            return route.fallback();
        });

        await page.goto(TIMELINE_PAGE_URL);
        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(3);
        await expect(page.locator('#item-style-item1')).toBeAttached();

        await expect(page.locator('#item-style-item1')).toBeDisabled();
        await expect(page.locator('#item-style-item2')).toBeDisabled();
        await expect(page.locator('#timeline-internal-name-input')).toBeDisabled();
        await expect(page.locator('#margins')).toBeDisabled();
        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveAttribute('contenteditable', 'false');
        await expect(page.locator('#save-timeline-btn')).toBeHidden();

        release_record();

        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveText('Loaded timeline');
        await expect(page.locator('#item-style-item2')).toBeChecked();
        await expect(page.locator('#item-style-item1')).toBeEnabled();
        await expect(page.locator('#timeline-internal-name-input')).toBeEnabled();
        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveAttribute('contenteditable', 'true');
        await expect(page.locator('#save-timeline-btn')).toBeVisible();
    });

    test('opens from the old timeline edit address', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: timelineRecordFixture({ uuid: TIMELINE_UUID, text: 'Old address timeline' }),
        });

        await page.goto(`${APP_PATH}/items/vertical-timeline/edit?exhibit_id=${EXHIBIT_UUID}&item_id=${TIMELINE_UUID}`);

        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveText('Old address timeline');

        const url = new URL(page.url());
        expect(url.pathname).toBe(`${APP_PATH}/items/timeline/items`);
        expect(url.searchParams.get('exhibit_id')).toBe(EXHIBIT_UUID);
        expect(url.searchParams.get('timeline_id')).toBe(TIMELINE_UUID);
        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(3);
    });
});
