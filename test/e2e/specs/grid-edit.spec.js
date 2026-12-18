'use strict';

const { test, expect } = require('@playwright/test');
const { seedAuth } = require('../fixtures/auth');
const {
    stubDashboardDeps,
    stubGridRecordApi,
    stubGridItemsApi,
    exhibitFixture,
    gridRecordFixture,
    gridItemFixture,
} = require('../fixtures/api-stubs');

const APP_PATH = process.env.APP_PATH || '/exhibits-dashboard';
const EXHIBIT_UUID = '550e8400-e29b-41d4-a716-446655440000';
const GRID_UUID = '770e8400-e29b-41d4-a716-446655440100';
const GRID_PAGE_URL = `${APP_PATH}/items/grid/items?exhibit_id=${EXHIBIT_UUID}&grid_id=${GRID_UUID}`;

function grid_items(count) {
    const items = [];
    for (let i = 1; i <= count; i++) {
        items.push(gridItemFixture({
            uuid: `g${i}`, order: i, title: `Item ${i}`,
            is_member_of_exhibit: EXHIBIT_UUID, is_member_of_grid: GRID_UUID,
        }));
    }
    return items;
}

test.describe('Grid page — grid form (grid.page.module)', () => {

    let listed_items;

    test.beforeEach(async ({ page }) => {
        await seedAuth(page);
        listed_items = grid_items(4);
        await stubGridItemsApi(page, { exhibitId: EXHIBIT_UUID, gridId: GRID_UUID, items: listed_items });
    });

    test('populates form fields from the fetched record', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        await stubGridRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: gridRecordFixture({
                uuid: GRID_UUID,
                text: 'Existing grid text',
                columns: 3,
                created_by: 'tester',
                created: '2026-04-01T00:00:00Z',
            }),
        });

        await page.goto(GRID_PAGE_URL);

        await expect(page.locator('#grid-text-input .ql-editor')).toHaveText('Existing grid text');
        await expect(page.locator('#grid-internal-name-input')).toHaveValue('Sample grid internal name');
        await expect(page.locator('#grid-columns')).toHaveValue('3');
        await expect(page.locator('#created')).toContainText(/Created by tester/);
    });

    test('legacy grids without internal_name must supply one before saving', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        const state = await stubGridRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: gridRecordFixture({
                uuid: GRID_UUID,
                internal_name: null,
                columns: 3,
            }),
        });

        await page.goto(GRID_PAGE_URL);

        // Pre-internal_name rows populate the field empty; the required
        // validation blocks the save until a value is entered.
        await expect(page.locator('#grid-internal-name-input')).toHaveValue('');

        await page.click('#save-item-btn');
        await expect(page.locator('#message .alert-danger')).toContainText(
            /please enter an internal name/i
        );
        expect(state.updateCount).toBe(0);
    });

    test('forces re-selection when the saved columns value predates the dropdown', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        const state = await stubGridRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: gridRecordFixture({
                uuid: GRID_UUID,
                text: 'Legacy grid',
                columns: 6,
            }),
        });

        await page.goto(GRID_PAGE_URL);
        await expect(page.locator('#grid-text-input .ql-editor')).toHaveText('Legacy grid');

        // 6 isn't offered by the dropdown — a disabled placeholder is
        // inserted and selected (it can't be re-picked once a real value is
        // chosen) and the hint explains why a new value must be chosen.
        await expect(page.locator('#grid-columns')).toHaveValue('');
        await expect(page.locator('#grid-columns option[value=""]')).toBeDisabled();
        await expect(page.locator('#grid-columns-hint')).toContainText(
            /saved with 6 columns/i
        );

        // Saving without picking a value is blocked by the required-field
        // validation — the legacy value can't be silently resubmitted.
        await page.click('#save-item-btn');
        await expect(page.locator('#message .alert-danger')).toContainText(
            /please select the number of columns/i
        );
        expect(state.updateCount).toBe(0);
    });

    test('PUTs updated payload and shows success alert on 201', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        const state = await stubGridRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: gridRecordFixture({
                uuid: GRID_UUID,
                text: 'Original',
                columns: 3,
            }),
        });

        await page.goto(GRID_PAGE_URL);
        await expect(page.locator('#grid-text-input .ql-editor')).toHaveText('Original');

        await page.fill('#grid-text-input .ql-editor', 'Edited grid');
        await page.fill('#grid-internal-name-input', 'Renamed staff label');
        await page.selectOption('#grid-columns', '2');

        const putPromise = page.waitForRequest((req) =>
            req.url().includes(`/api/v1/exhibits/${EXHIBIT_UUID}/grids/${GRID_UUID}`)
            && req.method() === 'PUT'
        );

        await page.click('#save-item-btn');
        await putPromise;

        await expect.poll(() => state.lastUpdatePayload).not.toBeNull();
        expect(state.lastUpdatePayload.text).toBe('<p>Edited grid</p>');
        expect(state.lastUpdatePayload.internal_name).toBe('Renamed staff label');
        expect(state.lastUpdatePayload.columns).toBe('2');

        // update_grid_record refreshes the form in place (no reload),
        // setting the success alert and auto-dismissing it after 3s.
        await expect(page.locator('#message .alert-success')).toBeVisible();
    });

    test('shows the server message when the save is refused with 422', async ({ page }) => {
        const refusal = 'Grids cannot have less items than there are columns. '
            + 'Reduce the amount of columns or add more items before saving.';

        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        const state = await stubGridRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: gridRecordFixture({
                uuid: GRID_UUID,
                text: 'Two column grid',
                columns: 2,
            }),
            updateStatus: 422,
            updateBody: { status: 422, message: refusal },
        });

        await page.goto(GRID_PAGE_URL);
        await expect(page.locator('#grid-text-input .ql-editor')).toHaveText('Two column grid');

        await page.selectOption('#grid-columns', '4');
        await page.click('#save-item-btn');

        await expect(page.locator('#message .alert-danger')).toContainText(refusal);
        await expect(page.locator('#grid-columns')).toHaveAttribute('aria-invalid', 'true');
        await expect(page.locator('#message .alert-success')).toHaveCount(0);
        await expect(page.locator('#message')).not.toContainText('Updating grid record');
        expect(state.updateCount).toBe(1);
    });

    test('shows a fallback message when a failed save carries no message', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        await stubGridRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: gridRecordFixture({
                uuid: GRID_UUID,
                text: 'Any grid',
                columns: 3,
            }),
            updateStatus: 500,
            updateBody: {},
        });

        await page.goto(GRID_PAGE_URL);
        await expect(page.locator('#grid-text-input .ql-editor')).toHaveText('Any grid');

        await page.click('#save-item-btn');

        await expect(page.locator('#message .alert-danger')).toContainText(
            'Unable to update grid record. Please try again.'
        );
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
        await stubGridRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: gridRecordFixture({
                uuid: GRID_UUID,
                styles: 'item2',
            }),
        });

        await page.goto(GRID_PAGE_URL);

        // The styles card is hidden until at least one preset is found; the saved
        // preset's radio is then checked in the swatch chooser that replaced the
        // old <select> (see helperModule.build_item_style_swatch_options).
        await expect(page.locator('#item-styles-card')).toBeVisible();
        await expect(page.locator('#item-style-item2')).toBeChecked();
    });

    test('keeps the form locked, style buttons included, until the grid has loaded', async ({ page }) => {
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
        await stubGridRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: gridRecordFixture({ uuid: GRID_UUID, text: 'Loaded grid', styles: 'item2', columns: 3 }),
        });

        let release_record;
        const record_held = new Promise((resolve) => {
            release_record = resolve;
        });
        await page.route(`**${APP_PATH}/api/v1/exhibits/${EXHIBIT_UUID}/grids/${GRID_UUID}`, async (route) => {
            if (route.request().method() === 'GET') {
                await record_held;
            }
            return route.fallback();
        });

        await page.goto(GRID_PAGE_URL);
        await expect(page.locator('#item-style-item1')).toBeAttached();

        await expect(page.locator('#item-style-item1')).toBeDisabled();
        await expect(page.locator('#item-style-item2')).toBeDisabled();
        await expect(page.locator('#grid-internal-name-input')).toBeDisabled();
        await expect(page.locator('#grid-columns')).toBeDisabled();
        await expect(page.locator('#grid-text-input .ql-editor')).toHaveAttribute('contenteditable', 'false');
        await expect(page.locator('#save-item-btn')).toBeHidden();

        release_record();

        await expect(page.locator('#grid-text-input .ql-editor')).toHaveText('Loaded grid');
        await expect(page.locator('#item-style-item2')).toBeChecked();
        await expect(page.locator('#item-style-item1')).toBeEnabled();
        await expect(page.locator('#grid-columns')).toHaveValue('3');
        await expect(page.locator('#grid-columns')).toBeEnabled();
        await expect(page.locator('#grid-text-input .ql-editor')).toHaveAttribute('contenteditable', 'true');
        await expect(page.locator('#save-item-btn')).toBeVisible();
        await expect(page.locator('table#grid-items tbody tr')).toHaveCount(4);
    });

    test('lets columns be lowered on a grid that is short of items', async ({ page }) => {
        listed_items.splice(1);

        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        const state = await stubGridRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: gridRecordFixture({ uuid: GRID_UUID, text: 'Short grid', columns: 4 }),
        });

        await page.goto(GRID_PAGE_URL);
        await expect(page.locator('#grid-text-input .ql-editor')).toHaveText('Short grid');
        await expect(page.locator('table#grid-items tbody tr')).toHaveCount(1);

        await page.selectOption('#grid-columns', '3');
        await page.click('#save-item-btn');

        await expect.poll(() => state.updateCount).toBe(1);
        expect(state.lastUpdatePayload.columns).toBe('3');
        await expect(page.locator('#message .alert-success')).toBeVisible();
    });

    test('opens from the old grid edit address', async ({ page }) => {
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        await stubGridRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: gridRecordFixture({ uuid: GRID_UUID, text: 'Old address grid', columns: 3 }),
        });

        await page.goto(`${APP_PATH}/items/grid/edit?exhibit_id=${EXHIBIT_UUID}&item_id=${GRID_UUID}`);

        await expect(page.locator('#grid-text-input .ql-editor')).toHaveText('Old address grid');

        const url = new URL(page.url());
        expect(url.pathname).toBe(`${APP_PATH}/items/grid/items`);
        expect(url.searchParams.get('exhibit_id')).toBe(EXHIBIT_UUID);
        expect(url.searchParams.get('grid_id')).toBe(GRID_UUID);
        await expect(page.locator('table#grid-items tbody tr')).toHaveCount(4);
    });

    test.describe.skip('Cancel', () => {

        const PRESETS = {
            exhibit: {
                item1: { color: '#222', fontSize: '16px' },
                item2: { color: '#444', fontSize: '14px' },
            },
        };

        async function open_form(page, overrides = {}) {
            await stubDashboardDeps(page, {
                exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID, styles: PRESETS }) },
            });
            const state = await stubGridRecordApi(page, {
                exhibitId: EXHIBIT_UUID,
                record: gridRecordFixture({ uuid: GRID_UUID, text: 'Saved grid text', columns: 3, styles: 'item1', ...overrides }),
            });
            await page.goto(GRID_PAGE_URL);
            await expect(page.locator('#grid-internal-name-input')).toHaveValue('Sample grid internal name');
            if (!('styles' in overrides)) {
                await expect(page.locator('#item-style-item1')).toBeChecked();
            }
            return state;
        }

        test('sits right after Save and looks like the other Cancel buttons', async ({ page }) => {
            await open_form(page);

            const cancel = page.locator('#save-item-btn + #cancel-grid-btn');

            await expect(cancel).toBeVisible();
            await expect(cancel).toHaveClass('btn btn-outline-secondary mr-2');
            await expect(cancel).toHaveText('Cancel');
            await expect(cancel.locator('i.fa.fa-times')).toHaveCount(1);
        });

        test('puts back the saved values and clears the messages of a failed Save', async ({ page }) => {
            const state = await open_form(page);

            await page.fill('#grid-text-input .ql-editor', 'Changed text');
            await page.fill('#grid-internal-name-input', '');
            await page.selectOption('#grid-columns', '4');
            await page.check('#item-style-item2');
            await page.selectOption('#margins', 'large');
            await page.selectOption('#text-align', 'center');
            await page.click('#save-item-btn');
            await expect(page.locator('#grid-internal-name-input-error')).toBeVisible();
            await expect(page.locator('#message .alert-danger')).toBeVisible();

            page.once('dialog', (dialog) => dialog.accept());
            await page.click('#cancel-grid-btn');

            await expect(page.locator('#grid-internal-name-input')).toHaveValue('Sample grid internal name');
            await expect(page.locator('#grid-text-input .ql-editor')).toHaveText('Saved grid text');
            await expect(page.locator('#grid-columns')).toHaveValue('3');
            await expect(page.locator('#item-style-item1')).toBeChecked();
            await expect(page.locator('#margins')).toHaveValue('medium');
            await expect(page.locator('#text-align')).toHaveValue('left');
            await expect(page.locator('#grid-internal-name-input-error')).toHaveCount(0);
            await expect(page.locator('#grid-internal-name-input')).not.toHaveAttribute('aria-invalid', 'true');
            await expect(page.locator('#message .alert-danger')).toHaveCount(0);
            await expect(page.locator('#message .alert-success')).toContainText('Changes discarded');
            expect(state.updateCount).toBe(0);
            expect(new URL(page.url()).pathname).toBe(`${APP_PATH}/items/grid/items`);
        });

        test('puts back no preset on a grid saved without a preset', async ({ page }) => {
            await open_form(page, { styles: '{}', margins: 'large' });
            await expect(page.locator('#margins')).toHaveValue('large');
            await expect(page.locator('#item-style-options input')).toHaveCount(2);
            await expect(page.locator('#item-style-options input:checked')).toHaveCount(0);
            await page.check('#item-style-item2');

            page.once('dialog', (dialog) => dialog.accept());
            await page.click('#cancel-grid-btn');

            await expect(page.locator('#message .alert-success')).toContainText('Changes discarded');
            await expect(page.locator('#item-style-options input:checked')).toHaveCount(0);
        });

        test('asks before discarding and keeps the changes when the answer is no', async ({ page }) => {
            await open_form(page);
            await page.fill('#grid-internal-name-input', 'Changed name');

            const dialogs = [];
            page.once('dialog', (dialog) => {
                dialogs.push(dialog.message());
                dialog.dismiss();
            });
            await page.click('#cancel-grid-btn');
            await page.waitForLoadState('networkidle');

            expect(dialogs).toEqual(['Discard the changes to this grid?']);
            await expect(page.locator('#grid-internal-name-input')).toHaveValue('Changed name');
            await expect(page.locator('#message')).toBeEmpty();
        });

        test('clears the message of a failed Save without asking when nothing has changed', async ({ page }) => {
            await open_form(page);
            await page.route(`**/api/v1/exhibits/${EXHIBIT_UUID}/grids/${GRID_UUID}`, (route) => (
                route.request().method() === 'PUT'
                    ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
                    : route.fallback()
            ));
            await page.click('#save-item-btn');
            await expect(page.locator('#message .alert-danger')).toBeVisible();

            const dialogs = [];
            page.on('dialog', (dialog) => {
                dialogs.push(dialog.message());
                dialog.dismiss();
            });
            await page.click('#cancel-grid-btn');
            await page.waitForLoadState('networkidle');

            expect(dialogs).toEqual([]);
            expect(await page.locator('#message').textContent()).toBe('');
        });

        test('does nothing while a save is still on its way', async ({ page }) => {
            const state = await open_form(page);
            await page.route(`**/api/v1/exhibits/${EXHIBIT_UUID}/grids/${GRID_UUID}`, async (route) => {
                if (route.request().method() === 'PUT') {
                    await new Promise((resolve) => setTimeout(resolve, 1000));
                }
                return route.fallback();
            });
            await page.fill('#grid-internal-name-input', 'Renamed grid');

            const dialogs = [];
            page.on('dialog', (dialog) => {
                dialogs.push(dialog.message());
                dialog.dismiss();
            });
            await page.click('#save-item-btn');
            await page.click('#cancel-grid-btn');

            await expect(page.locator('#message .alert-success')).toContainText('Grid record updated');
            expect(dialogs).toEqual([]);
            expect(state.updateCount).toBe(1);
        });

        test('returns a published grid to read-only with focus on Edit', async ({ page }) => {
            await open_form(page, { is_published: 1 });
            await expect(page.locator('#cancel-grid-btn')).toBeHidden();

            await page.click('#edit-grid-btn');
            await expect(page.locator('#cancel-grid-btn')).toBeVisible();
            await page.fill('#grid-internal-name-input', 'Changed name');

            page.once('dialog', (dialog) => dialog.accept());
            await page.click('#cancel-grid-btn');

            await expect(page.locator('#grid-internal-name-input')).toBeDisabled();
            await expect(page.locator('#grid-internal-name-input')).toHaveValue('Sample grid internal name');
            await expect(page.locator('#edit-grid-btn')).toBeVisible();
            await expect(page.locator('#edit-grid-btn')).toBeFocused();
            await expect(page.locator('#cancel-grid-btn')).toBeHidden();
            await expect(page.locator('#save-item-btn')).toBeHidden();
        });
    });
});
