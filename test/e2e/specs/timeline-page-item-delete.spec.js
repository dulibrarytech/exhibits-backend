'use strict';

const { test, expect } = require('@playwright/test');
const { seedAuth } = require('../fixtures/auth');
const {
    stubDashboardDeps,
    stubTimelineRecordApi,
    stubTimelineItemsApi,
    stubTimelineItemRecordApi,
    exhibitFixture,
    timelineRecordFixture,
    timelineItemRecordFixture,
} = require('../fixtures/api-stubs');

const APP_PATH = process.env.APP_PATH || '/exhibits-dashboard';
const EXHIBIT_UUID = '550e8400-e29b-41d4-a716-446655440000';
const TIMELINE_UUID = '770e8400-e29b-41d4-a716-446655440100';
const TIMELINE_PAGE_URL = `${APP_PATH}/items/timeline/items?exhibit_id=${EXHIBIT_UUID}&timeline_id=${TIMELINE_UUID}`;
const ITEM_IDS = [
    '880e8400-e29b-41d4-a716-446655440201',
    '880e8400-e29b-41d4-a716-446655440202',
    '880e8400-e29b-41d4-a716-446655440203',
];

const delete_modal = (page) => page.locator('#timeline-item-delete-modal');
const delete_message = (page) => page.locator('#timeline-item-delete-message');
const row_menu = (page, item_id) => page.locator(`[id="${item_id}-item-actions"] .item-actions-toggle`);

function timeline_items() {
    return ITEM_IDS.map((uuid, index) => timelineItemRecordFixture({
        uuid, title: `Event ${index + 1}`, date: `19${51 + index}-01-01`,
        is_member_of_exhibit: EXHIBIT_UUID, is_member_of_timeline: TIMELINE_UUID,
    }));
}

async function open_timeline_page(page, item_api = {}) {
    const items = timeline_items();

    await seedAuth(page);
    await stubDashboardDeps(page, {
        exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID, title: 'Timeline host exhibit' }) },
    });
    await stubTimelineRecordApi(page, {
        exhibitId: EXHIBIT_UUID,
        record: timelineRecordFixture({ uuid: TIMELINE_UUID }),
    });
    await stubTimelineItemsApi(page, { exhibitId: EXHIBIT_UUID, timelineId: TIMELINE_UUID, items });

    const state = await stubTimelineItemRecordApi(page, { exhibitId: EXHIBIT_UUID, timelineId: TIMELINE_UUID, ...item_api });

    await page.goto(TIMELINE_PAGE_URL);
    await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(items.length);

    return { state, items };
}

async function choose_delete(page, item_id) {
    await row_menu(page, item_id).click();
    await page.locator(`[id="${item_id}-item-actions"] [data-action="delete-item"]`).click();
    await expect(delete_modal(page)).toBeVisible();
}

test.describe('Timeline page — deleting a timeline item (timeline.page.module)', () => {

    test('asks first, then deletes and redraws the list', async ({ page }) => {
        const { state, items } = await open_timeline_page(page);

        await choose_delete(page, ITEM_IDS[0]);

        await expect(page.locator('#timeline-item-delete-name')).toHaveText('Event 1');
        await expect(delete_message(page)).toBeEmpty();
        expect(state.deleteCount).toBe(0);

        items.shift();
        await page.click('#timeline-item-delete-confirm-btn');

        await expect.poll(() => state.deleteCount).toBe(1);
        expect(state.lastDeletedId).toBe(ITEM_IDS[0]);
        expect(state.lastDeleteType).toBe('timeline_item');
        await expect(delete_modal(page)).toBeHidden();
        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(2);
        await expect(page.locator(`tr[id^="${ITEM_IDS[0]}_timelineitem_"]`)).toHaveCount(0);
        await expect(page.locator('#timeline-items-message .alert-success')).toContainText('Timeline item deleted');
        await expect(page.locator('#message')).toBeEmpty();
        expect(new URL(page.url()).pathname).toBe(`${APP_PATH}/items/timeline/items`);
    });

    test('moves focus to the main area after a delete, even when the list is slow to come back', async ({ page }) => {
        const { state, items } = await open_timeline_page(page);
        await page.route((url) => url.pathname.endsWith(`/timelines/${TIMELINE_UUID}/items`), async (route) => {
            if (route.request().method() === 'GET') {
                await new Promise((resolve) => setTimeout(resolve, 1500));
            }
            return route.fallback();
        });

        await choose_delete(page, ITEM_IDS[0]);
        items.shift();
        await page.click('#timeline-item-delete-confirm-btn');

        await expect(delete_modal(page)).toBeHidden();
        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(2);
        await expect(page.locator('#main')).toBeFocused();
        expect(state.deleteCount).toBe(1);
    });

    test('a slow delete does not close or change the pop-up opened for another item', async ({ page }) => {
        const { state, items } = await open_timeline_page(page);
        let release_delete = null;
        const delete_held = new Promise((resolve) => {
            release_delete = resolve;
        });
        await page.route((url) => url.pathname.includes(`/timelines/${TIMELINE_UUID}/items/`), async (route) => {
            if (route.request().method() === 'DELETE') {
                await delete_held;
            }
            return route.fallback();
        });

        await choose_delete(page, ITEM_IDS[0]);
        await page.click('#timeline-item-delete-confirm-btn');
        await page.click('#timeline-item-delete-cancel-btn');
        await expect(delete_modal(page)).toBeHidden();
        await page.evaluate(() => {
            window.delete_modal_shown = new Promise((resolve) => {
                $('#timeline-item-delete-modal').one('shown.bs.modal', () => resolve());
            });
        });
        await choose_delete(page, ITEM_IDS[2]);
        await page.evaluate(() => window.delete_modal_shown);

        items.shift();
        release_delete();

        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(2);
        await expect(page.locator('#timeline-items-message .alert-success')).toContainText('Timeline item deleted');
        await expect(delete_modal(page)).toHaveClass(/\bshow\b/);
        await expect(page.locator('#timeline-item-delete-name')).toHaveText('Event 3');
        await expect(delete_message(page)).toBeEmpty();
        expect(state.lastDeletedId).toBe(ITEM_IDS[0]);

        items.pop();
        await page.click('#timeline-item-delete-confirm-btn');

        await expect.poll(() => state.lastDeletedId).toBe(ITEM_IDS[2]);
        await expect(delete_modal(page)).toBeHidden();
        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(1);
        expect(state.deleteCount).toBe(2);
    });

    test('Cancel keeps the item and returns focus to its menu', async ({ page }) => {
        const { state } = await open_timeline_page(page);

        await choose_delete(page, ITEM_IDS[1]);
        await page.click('#timeline-item-delete-cancel-btn');

        await expect(delete_modal(page)).toBeHidden();
        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(3);
        await expect(row_menu(page, ITEM_IDS[1])).toBeFocused();
        expect(state.deleteCount).toBe(0);
    });

    test('clears an earlier refusal when the pop-up is opened again', async ({ page }) => {
        await open_timeline_page(page, { deleteStatus: 403, deleteBody: {} });

        await choose_delete(page, ITEM_IDS[0]);
        await page.click('#timeline-item-delete-confirm-btn');
        await expect(delete_message(page).locator('.alert-danger')).toBeVisible();
        await page.click('#timeline-item-delete-cancel-btn');
        await expect(delete_modal(page)).toBeHidden();

        await choose_delete(page, ITEM_IDS[2]);

        await expect(page.locator('#timeline-item-delete-name')).toHaveText('Event 3');
        await expect(delete_message(page)).toBeEmpty();
    });

    test('tells a user who may not delete', async ({ page }) => {
        await open_timeline_page(page, { deleteStatus: 403, deleteBody: {} });

        await choose_delete(page, ITEM_IDS[0]);
        await page.click('#timeline-item-delete-confirm-btn');

        await expect(delete_message(page).locator('.alert-danger')).toContainText(
            'You do not have permission to delete this item.'
        );
        await expect(delete_modal(page)).toBeVisible();
        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(3);
    });

    test('says so when the item is already gone', async ({ page }) => {
        await open_timeline_page(page, { deleteStatus: 404, deleteBody: {} });

        await choose_delete(page, ITEM_IDS[0]);
        await page.click('#timeline-item-delete-confirm-btn');

        await expect(delete_message(page).locator('.alert-danger')).toContainText('Timeline item not found.');
        await expect(delete_modal(page)).toBeVisible();
    });

    test('shows a refusal from the server inside the pop-up and keeps the item', async ({ page }) => {
        const { state } = await open_timeline_page(page, {
            deleteStatus: 500,
            deleteBody: { status: 500, message: 'Unable to delete timeline item record' },
        });

        await choose_delete(page, ITEM_IDS[0]);
        await page.click('#timeline-item-delete-confirm-btn');

        await expect(delete_message(page).locator('.alert-danger')).toContainText('Unable to delete timeline item record');
        await expect(delete_modal(page)).toBeVisible();
        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(3);
        expect(state.deleteCount).toBe(1);
    });

    test('shows a plain message when a failed delete carries none', async ({ page }) => {
        await open_timeline_page(page, { deleteStatus: 500, deleteBody: {} });

        await choose_delete(page, ITEM_IDS[0]);
        await page.click('#timeline-item-delete-confirm-btn');

        await expect(delete_message(page).locator('.alert-danger')).toContainText(
            'Unable to delete the timeline item. Please try again.'
        );
        await expect(delete_modal(page)).toBeVisible();
    });
});
