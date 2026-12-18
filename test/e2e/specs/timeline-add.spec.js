'use strict';

const { test, expect } = require('@playwright/test');
const { seedAuth } = require('../fixtures/auth');
const {
    stubDashboardDeps,
    stubTimelineRecordApi,
    exhibitFixture,
} = require('../fixtures/api-stubs');

const APP_PATH = process.env.APP_PATH || '/exhibits-dashboard';
const EXHIBIT_UUID = '550e8400-e29b-41d4-a716-446655440000';

test.describe('Add timeline form (items.add.vertical.timeline.form.module)', () => {

    test.beforeEach(async ({ page }) => {
        await seedAuth(page);
        await stubDashboardDeps(page, {
            exhibit: {
                record: exhibitFixture({ uuid: EXHIBIT_UUID, title: 'Timeline host exhibit' }),
            },
        });
    });

    test('renders the timeline data card and save button', async ({ page }) => {
        await stubTimelineRecordApi(page, { exhibitId: EXHIBIT_UUID });

        await page.goto(`${APP_PATH}/items/vertical-timeline?exhibit_id=${EXHIBIT_UUID}`);

        await expect(page.locator('#timeline-text-input')).toBeVisible();
        // Internal Name sits below Text: required, staff-facing only, with
        // its help text between the label and the input (Item Data card style).
        await expect(page.locator('#timeline-internal-name-input')).toBeVisible();
        await expect(page.locator('#timeline-internal-name-hint')).toContainText(
            /does not display on the exhibit; for internal use only/i
        );
        // Save button is #save-timeline-btn here, not #save-item-btn.
        await expect(page.locator('#save-timeline-btn')).toBeEnabled();
        await expect(page.locator('#exhibit-title')).toContainText('Timeline host exhibit');
    });

    test('offers Vertical and Horizontal, starts on Vertical and shows the hint above the dropdown', async ({ page }) => {
        await stubTimelineRecordApi(page, { exhibitId: EXHIBIT_UUID });

        await page.goto(`${APP_PATH}/items/vertical-timeline?exhibit_id=${EXHIBIT_UUID}`);

        const orientation = page.locator('#timeline-orientation');
        const hint = page.locator('#timeline-orientation-hint');

        await expect(page.locator('label[for="timeline-orientation"]')).toHaveText('Orientation');
        await expect(orientation.locator('option')).toHaveText(['Vertical', 'Horizontal']);
        await expect(orientation).toHaveValue('vertical');
        await expect(orientation).toBeEnabled();
        await expect(hint).toHaveText('Select how the timeline displays on the exhibit.');
        await expect(orientation).toHaveAttribute('aria-describedby', 'timeline-orientation-hint');

        const select_box = await orientation.boundingBox();
        const hint_box = await hint.boundingBox();
        expect(hint_box.y + hint_box.height).toBeLessThanOrEqual(select_box.y);
    });

    test('places Orientation beside Internal Name', async ({ page }) => {
        await stubTimelineRecordApi(page, { exhibitId: EXHIBIT_UUID });

        await page.goto(`${APP_PATH}/items/vertical-timeline?exhibit_id=${EXHIBIT_UUID}`);
        await expect(page.locator('#timeline-orientation')).toBeVisible();

        const internal_name_box = await page.locator('#timeline-internal-name-input').boundingBox();
        const select_box = await page.locator('#timeline-orientation').boundingBox();

        expect(select_box.x).toBeGreaterThanOrEqual(internal_name_box.x + internal_name_box.width);
        expect(select_box.y).toBeLessThan(internal_name_box.y + internal_name_box.height);
        expect(select_box.y + select_box.height).toBeGreaterThan(internal_name_box.y);
    });

    test('names the page and the save card Timeline', async ({ page }) => {
        await stubTimelineRecordApi(page, { exhibitId: EXHIBIT_UUID });

        await page.goto(`${APP_PATH}/items/vertical-timeline?exhibit_id=${EXHIBIT_UUID}`);

        await expect(page.locator('h1')).toHaveText('Timeline host exhibit - Timeline');
        await expect(page.locator('#item-submit-card .card-footer')).toHaveText('Timeline');
    });

    test('POSTs and redirects to edit on 201', async ({ page }) => {
        const state = await stubTimelineRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            newTimelineId: 'timeline-uuid-new',
        });

        await page.goto(`${APP_PATH}/items/vertical-timeline?exhibit_id=${EXHIBIT_UUID}`);
        await expect(page.locator('#save-timeline-btn')).toBeEnabled();

        await page.fill('#timeline-text-input .ql-editor', 'My new timeline');
        await page.fill('#timeline-internal-name-input', 'Staff timeline label');
        await page.selectOption('#timeline-orientation', 'horizontal');
        await page.check('#item-style-item1');

        const postPromise = page.waitForRequest((req) => {
            const u = new URL(req.url());
            return u.pathname === `${APP_PATH}/api/v1/exhibits/${EXHIBIT_UUID}/timelines`
                && req.method() === 'POST';
        });

        await page.click('#save-timeline-btn');
        await postPromise;

        await expect.poll(() => state.lastCreatePayload).not.toBeNull();
        expect(state.lastCreatePayload.text).toBe('<p>My new timeline</p>');
        expect(state.lastCreatePayload.internal_name).toBe('Staff timeline label');
        expect(state.lastCreatePayload.orientation).toBe('horizontal');
        expect(state.lastCreatePayload.styles).toBe('item1');

        // Module redirects to /items/vertical-timeline/edit?... after
        // success. Use 'commit' to avoid CDN-stall flake on destination.
        await page.waitForURL(
            new RegExp(`${APP_PATH}/items/timeline/items`),
            { waitUntil: 'commit' }
        );
        const url = new URL(page.url());
        expect(url.searchParams.get('exhibit_id')).toBe(EXHIBIT_UUID);
        expect(url.searchParams.get('timeline_id')).toBe('timeline-uuid-new');
    });

    test('blocks the save and shows an alert when internal name is empty', async ({ page }) => {
        const state = await stubTimelineRecordApi(page, { exhibitId: EXHIBIT_UUID });

        await page.goto(`${APP_PATH}/items/vertical-timeline?exhibit_id=${EXHIBIT_UUID}`);
        await expect(page.locator('#save-timeline-btn')).toBeEnabled();

        // Internal Name is the only required field without a default —
        // saving the untouched form must fail on it.
        await page.click('#save-timeline-btn');

        await expect(page.locator('#message .alert-danger')).toContainText(
            /please enter an internal name/i
        );
        expect(state.createCount).toBe(0);
    });

    test('does not POST when item_id is already present (edit mode guard)', async ({ page }) => {
        const state = await stubTimelineRecordApi(page, { exhibitId: EXHIBIT_UUID });

        await page.goto(
            `${APP_PATH}/items/vertical-timeline?exhibit_id=${EXHIBIT_UUID}&item_id=existing-timeline`
        );
        await expect(page.locator('#exhibit-title')).toContainText('Timeline host exhibit');

        await page.fill('#timeline-text-input .ql-editor', 'My new timeline');
        await page.fill('#timeline-internal-name-input', 'Staff timeline label');
        await page.click('#save-timeline-btn');

        await expect(page.locator('#message .alert-warning')).toContainText('Already in edit mode.');
        expect(state.createCount).toBe(0);
    });
});
