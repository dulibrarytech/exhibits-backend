'use strict';

const { test, expect } = require('@playwright/test');
const { seedAuth } = require('../fixtures/auth');
const {
    stubDashboardDeps,
    stubGridRecordApi,
    exhibitFixture,
} = require('../fixtures/api-stubs');

const APP_PATH = process.env.APP_PATH || '/exhibits-dashboard';
const EXHIBIT_UUID = '550e8400-e29b-41d4-a716-446655440000';

test.describe('Add grid form (items.add.grid.form.module)', () => {

    test.beforeEach(async ({ page }) => {
        await seedAuth(page);
        await stubDashboardDeps(page, {
            exhibit: {
                record: exhibitFixture({ uuid: EXHIBIT_UUID, title: 'Grid host exhibit' }),
            },
        });
    });

    test('renders the grid data card with required fields', async ({ page }) => {
        await stubGridRecordApi(page, { exhibitId: EXHIBIT_UUID });

        await page.goto(`${APP_PATH}/items/grid?exhibit_id=${EXHIBIT_UUID}`);

        await expect(page.locator('#grid-text-input')).toBeVisible();
        // Internal Name sits below Text: required, staff-facing only, with
        // its help text between the label and the input (Item Data card style).
        await expect(page.locator('#grid-internal-name-input')).toBeVisible();
        await expect(page.locator('#grid-internal-name-hint')).toContainText(
            /does not display on the exhibit; for internal use only/i
        );
        // The columns <select> offers 2/3/4 and defaults to 4, so a default
        // save click passes validation. The empty-selection state only
        // exists for legacy records on the edit form (see grid-edit.spec).
        await expect(page.locator('#grid-columns')).toHaveValue('4');
        await expect(page.locator('#grid-columns option')).toHaveText(['2', '3', '4']);
        await expect(page.locator('#grid-columns-hint')).toContainText(
            /select the number of columns/i
        );
        await expect(page.locator('#save-item-btn')).toBeEnabled();
        await expect(page.locator('#exhibit-title')).toContainText('Grid host exhibit');
    });

    test('POSTs serialized payload and redirects to edit on 201', async ({ page }) => {
        const state = await stubGridRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            newGridId: 'grid-uuid-new',
        });

        await page.goto(`${APP_PATH}/items/grid?exhibit_id=${EXHIBIT_UUID}`);
        await expect(page.locator('#save-item-btn')).toBeEnabled();

        await page.fill('#grid-text-input .ql-editor', 'My new grid');
        await page.fill('#grid-internal-name-input', 'Staff grid label');
        await page.check('#item-style-item1');

        const postPromise = page.waitForRequest((req) => {
            const u = new URL(req.url());
            return u.pathname === `${APP_PATH}/api/v1/exhibits/${EXHIBIT_UUID}/grids`
                && req.method() === 'POST';
        });

        await page.click('#save-item-btn');
        await postPromise;

        await expect.poll(() => state.lastCreatePayload).not.toBeNull();
        expect(state.lastCreatePayload.styles).toBe('item1');
        expect(state.lastCreatePayload.text).toBe('<p>My new grid</p>');
        expect(state.lastCreatePayload.internal_name).toBe('Staff grid label');
        // Common form serializes columns as a string per
        // get_common_grid_form_fields (the `.toString()` call there).
        expect(state.lastCreatePayload.columns).toBe('4');

        // Module redirects to /items/grid/edit?... after success. Use
        // 'commit' to avoid a CDN-stall flake on the destination page.
        await page.waitForURL(
            new RegExp(`${APP_PATH}/items/grid/items`),
            { waitUntil: 'commit' }
        );
        const url = new URL(page.url());
        expect(url.searchParams.get('exhibit_id')).toBe(EXHIBIT_UUID);
        expect(url.searchParams.get('grid_id')).toBe('grid-uuid-new');
    });

    test('blocks the save and shows an alert when internal name is empty', async ({ page }) => {
        const state = await stubGridRecordApi(page, { exhibitId: EXHIBIT_UUID });

        await page.goto(`${APP_PATH}/items/grid?exhibit_id=${EXHIBIT_UUID}`);
        await expect(page.locator('#save-item-btn')).toBeEnabled();

        // Internal Name is the only required field without a default —
        // saving the untouched form must fail on it.
        await page.click('#save-item-btn');

        await expect(page.locator('#message .alert-danger')).toContainText(
            /please enter an internal name/i
        );
        expect(state.createCount).toBe(0);
    });

    test('does not POST when item_id is already present (edit mode guard)', async ({ page }) => {
        const state = await stubGridRecordApi(page, { exhibitId: EXHIBIT_UUID });

        // item_id present → create_grid_record bails out without POSTing.
        await page.goto(`${APP_PATH}/items/grid?exhibit_id=${EXHIBIT_UUID}&item_id=existing-grid`);
        await expect(page.locator('#exhibit-title')).toContainText('Grid host exhibit');

        await page.fill('#grid-text-input .ql-editor', 'My new grid');
        await page.fill('#grid-internal-name-input', 'Staff grid label');
        await page.click('#save-item-btn');

        await expect(page.locator('#message .alert-warning')).toContainText('Already in edit mode.');
        expect(state.createCount).toBe(0);
    });
});
