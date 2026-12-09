'use strict';

const { test, expect } = require('@playwright/test');
const { seedAuth } = require('../fixtures/auth');
const {
    stubDashboardDeps,
    stubTimelineRecordApi,
    stubTimelineItemsApi,
    stubAuthPermissionsApi,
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

test.describe('Timeline page — published timeline (timeline.page.module)', () => {

    test.beforeEach(async ({ page }) => {
        await seedAuth(page);
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID, title: 'Timeline host exhibit' }) },
        });
        await stubTimelineItemsApi(page, { exhibitId: EXHIBIT_UUID, timelineId: TIMELINE_UUID, items: timeline_items(3) });
    });

    test('shows a published timeline read-only with Edit and the public warning', async ({ page }) => {
        await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: timelineRecordFixture({
                uuid: TIMELINE_UUID,
                text: 'Read-only timeline',
                is_published: 1,
                created_by: 'tester',
                created: '2026-04-01T00:00:00Z',
            }),
        });

        await page.goto(TIMELINE_PAGE_URL);

        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveText('Read-only timeline');
        await expect(page.locator('#timeline-internal-name-input')).toHaveValue('Sample timeline internal name');

        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveAttribute('contenteditable', 'false');
        await expect(page.locator('#timeline-internal-name-input')).toBeDisabled();
        await expect(page.locator('#timeline-orientation')).toBeDisabled();
        await expect(page.locator('#margins')).toBeDisabled();
        await expect(page.locator('#text-align')).toBeDisabled();

        await expect(page.locator('#timeline-internal-name-hint')).toContainText(
            /does not display on the exhibit; for internal use only/i
        );

        await expect(page.locator('#edit-timeline-btn')).toBeVisible();
        await expect(page.locator('#save-timeline-btn')).toBeHidden();
        await expect(page.locator('#timeline-published-note')).toBeVisible();
        await expect(page.locator('#timeline-published-note')).toContainText(
            'Changes made to published exhibit timelines are immediately visible to the public'
        );
        await expect(page.locator('#created')).toContainText(/Created by tester/);
        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(3);
    });

    test('leaves an unpublished timeline editable with Save and no warning', async ({ page }) => {
        await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: timelineRecordFixture({ uuid: TIMELINE_UUID, text: 'Draft timeline' }),
        });

        await page.goto(TIMELINE_PAGE_URL);

        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveText('Draft timeline');
        await expect(page.locator('#timeline-internal-name-input')).toBeEnabled();
        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveAttribute('contenteditable', 'true');
        await expect(page.locator('#save-timeline-btn')).toBeVisible();
        await expect(page.locator('#edit-timeline-btn')).toBeHidden();
        await expect(page.locator('#timeline-published-note')).toBeHidden();
        await expect(page.locator('#timeline-no-permission-note')).toBeHidden();
    });

    test('Edit opens the form in place and keeps the warning', async ({ page }) => {
        const state = await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: timelineRecordFixture({ uuid: TIMELINE_UUID, text: 'Published timeline', is_published: 1 }),
        });

        await page.goto(TIMELINE_PAGE_URL);
        await expect(page.locator('#timeline-internal-name-input')).toBeDisabled();

        await page.click('#edit-timeline-btn');

        await expect(page.locator('#timeline-internal-name-input')).toBeEnabled();
        await expect(page.locator('#timeline-internal-name-input')).toBeFocused();
        await expect(page.locator('#timeline-orientation')).toBeEnabled();
        await expect(page.locator('#margins')).toBeEnabled();
        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveAttribute('contenteditable', 'true');
        await expect(page.locator('#save-timeline-btn')).toBeVisible();
        await expect(page.locator('#edit-timeline-btn')).toBeHidden();
        await expect(page.locator('#timeline-published-note')).toBeVisible();
        expect(new URL(page.url()).pathname).toBe(`${APP_PATH}/items/timeline/items`);

        await page.fill('#timeline-internal-name-input', 'Renamed published timeline');
        await page.click('#save-timeline-btn');

        await expect.poll(() => state.updateCount).toBe(1);
        expect(state.lastUpdatePayload.internal_name).toBe('Renamed published timeline');
        await expect(page.locator('#message .alert-success')).toContainText('Timeline record updated');
        await expect(page.locator('#timeline-internal-name-input')).toBeDisabled();
        await expect(page.locator('#edit-timeline-btn')).toBeVisible();
    });

    test('shows a published timeline read-only, without Edit, to a user who may not edit it', async ({ page }) => {
        await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: timelineRecordFixture({ uuid: TIMELINE_UUID, text: 'Not mine', is_published: 1 }),
        });
        await stubAuthPermissionsApi(page, { status: 403 });

        await page.goto(TIMELINE_PAGE_URL);

        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveText('Not mine');
        await expect(page.locator('#timeline-no-permission-note')).toBeVisible();
        await expect(page.locator('#timeline-no-permission-note')).toContainText(
            'You do not have permission to update this timeline.'
        );
        await expect(page.locator('#timeline-internal-name-input')).toBeDisabled();
        await expect(page.locator('#edit-timeline-btn')).toBeHidden();
        await expect(page.locator('#save-timeline-btn')).toBeHidden();
        await expect(page.locator('#timeline-published-note')).toBeHidden();
    });

    test('shows an unpublished timeline read-only, with the reason, to a user who may not edit it', async ({ page }) => {
        await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: timelineRecordFixture({ uuid: TIMELINE_UUID, text: 'Not mine either' }),
        });
        await stubAuthPermissionsApi(page, { status: 403 });

        await page.goto(TIMELINE_PAGE_URL);

        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveText('Not mine either');
        await expect(page.locator('#timeline-no-permission-note')).toBeVisible();
        await expect(page.locator('#timeline-no-permission-note')).toContainText(
            'You do not have permission to update this timeline.'
        );
        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveAttribute('contenteditable', 'false');
        await expect(page.locator('#timeline-internal-name-input')).toBeDisabled();
        await expect(page.locator('#margins')).toBeDisabled();
        await expect(page.locator('#save-timeline-btn')).toBeHidden();
        await expect(page.locator('#edit-timeline-btn')).toBeHidden();
        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(3);
    });

    test('opens from the old timeline details address, with an empty name for a timeline that predates it', async ({ page }) => {
        await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: timelineRecordFixture({ uuid: TIMELINE_UUID, text: 'Old address timeline', internal_name: null, is_published: 1 }),
        });

        await page.goto(`${APP_PATH}/items/vertical-timeline/details?exhibit_id=${EXHIBIT_UUID}&item_id=${TIMELINE_UUID}`);

        await expect(page.locator('#timeline-text-input .ql-editor')).toHaveText('Old address timeline');
        await expect(page.locator('#timeline-internal-name-input')).toHaveValue('');

        const url = new URL(page.url());
        expect(url.pathname).toBe(`${APP_PATH}/items/timeline/items`);
        expect(url.searchParams.get('exhibit_id')).toBe(EXHIBIT_UUID);
        expect(url.searchParams.get('timeline_id')).toBe(TIMELINE_UUID);
    });
});
