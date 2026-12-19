'use strict';

const { test, expect } = require('@playwright/test');
const { seedAuth } = require('../fixtures/auth');
const {
    stubHeadingPageDeps,
    stubHeadingRecordsApi,
    stubDashboardDeps,
    stubStandardItemApi,
    stubGridItemRecordApi,
    stubMediaApi,
    exhibitFixture,
    headingFixture,
    standardItemRecordFixture,
} = require('../fixtures/api-stubs');

const APP_PATH = process.env.APP_PATH || '/exhibits-dashboard';
const EXHIBIT_UUID = '550e8400-e29b-41d4-a716-446655440000';
const HEADING_UUID = '660e8400-e29b-41d4-a716-446655440099';
const ITEM_UUID = '880e8400-e29b-41d4-a716-446655440300';
const GRID_UUID = '770e8400-e29b-41d4-a716-446655440100';

const ITEM_LIST = new RegExp(`/items\\?exhibit_id=${EXHIBIT_UUID}$`);
const GRID_ITEM_LIST = new RegExp(`/items/grid/items\\?exhibit_id=${EXHIBIT_UUID}&grid_id=${GRID_UUID}$`);
const ITEM_LIST_PROMPT = 'Discard unsaved changes and return to the exhibit item list?';
const GRID_ITEM_LIST_PROMPT = 'Discard unsaved changes and return to the exhibit grid item list?';

function record_prompts(page, answer) {
    const prompts = [];
    page.on('dialog', async (dialog) => {
        prompts.push(dialog.message());
        if (answer === 'yes') {
            await dialog.accept();
        } else {
            await dialog.dismiss();
        }
    });
    return prompts;
}

async function open_heading_edit_page(page) {
    await stubHeadingPageDeps(page, {
        exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
    });
    const record = headingFixture({ uuid: HEADING_UUID, text: 'Original heading', type: 'heading' });
    const state = await stubHeadingRecordsApi(page, { exhibitId: EXHIBIT_UUID, record });
    await page.route(`**${APP_PATH}/api/v1/exhibits/${EXHIBIT_UUID}/headings/${HEADING_UUID}**`, (route) => {
        if (route.request().method() === 'PUT') {
            Object.assign(record, { text: route.request().postDataJSON().text });
        }
        return route.fallback();
    });

    await page.goto(`${APP_PATH}/items/heading/edit?exhibit_id=${EXHIBIT_UUID}&item_id=${HEADING_UUID}`);
    await expect(page.locator('#item-heading-text-input')).toHaveValue('Original heading');

    return state;
}

test.describe('Cancel button unsaved-changes prompt', () => {

    test.beforeEach(async ({ page }) => {
        await seedAuth(page);
    });

    test('edit page: Cancel goes back without asking when nothing was changed', async ({ page }) => {
        const prompts = record_prompts(page, 'no');
        await open_heading_edit_page(page);

        await page.click('#item-heading-text-input');
        await page.click('#cancel-exhibit-btn');

        await page.waitForURL(ITEM_LIST, { waitUntil: 'commit' });
        expect(prompts).toEqual([]);
    });

    test('edit page: Cancel asks after a typed change, and stays when staff say no', async ({ page }) => {
        const prompts = record_prompts(page, 'no');
        await open_heading_edit_page(page);

        await page.fill('#item-heading-text-input', 'Changed heading');
        await page.click('#cancel-exhibit-btn');

        await expect.poll(() => prompts).toEqual([ITEM_LIST_PROMPT]);
        await expect(page).toHaveURL(/\/items\/heading\/edit\?/);
        await expect(page.locator('#item-heading-text-input')).toHaveValue('Changed heading');
    });

    test('edit page: Cancel goes back when staff agree to discard the change', async ({ page }) => {
        const prompts = record_prompts(page, 'yes');
        await open_heading_edit_page(page);

        await page.fill('#item-heading-text-input', 'Changed heading');
        await page.click('#cancel-exhibit-btn');

        await page.waitForURL(ITEM_LIST, { waitUntil: 'commit' });
        expect(prompts).toEqual([ITEM_LIST_PROMPT]);
    });

    test('edit page: Cancel goes back without asking once the change is saved', async ({ page }) => {
        const prompts = record_prompts(page, 'no');
        const state = await open_heading_edit_page(page);

        await page.fill('#item-heading-text-input', 'Changed heading');
        await page.click('#save-heading-btn');
        await expect.poll(() => state.lastUpdatePayload).not.toBeNull();
        await expect(page.locator('#message .alert-success')).toBeVisible();
        await expect(page.locator('#item-heading-text-input')).toHaveValue('Changed heading');

        await page.click('#cancel-exhibit-btn');

        await page.waitForURL(ITEM_LIST, { waitUntil: 'commit' });
        expect(prompts).toEqual([]);
    });

    test('add page: Cancel goes back without asking when nothing was filled in', async ({ page }) => {
        const prompts = record_prompts(page, 'no');
        await stubHeadingPageDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        await stubHeadingRecordsApi(page, { exhibitId: EXHIBIT_UUID });

        await page.goto(`${APP_PATH}/items/heading?exhibit_id=${EXHIBIT_UUID}`);
        await expect(page.locator('#item-heading-type-input')).toBeVisible();

        await page.click('#cancel-exhibit-btn');

        await page.waitForURL(ITEM_LIST, { waitUntil: 'commit' });
        expect(prompts).toEqual([]);
    });

    test('add page: picking from a dropdown counts as a change', async ({ page }) => {
        const prompts = record_prompts(page, 'no');
        await stubHeadingPageDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        await stubHeadingRecordsApi(page, { exhibitId: EXHIBIT_UUID });

        await page.goto(`${APP_PATH}/items/heading?exhibit_id=${EXHIBIT_UUID}`);
        await page.click('#item-heading-type-input');
        await page.selectOption('#item-heading-type-input', 'subheading');
        await page.keyboard.press('Escape');
        await expect(page.locator('#item-heading-type-input')).toHaveValue('subheading');

        await page.click('#cancel-exhibit-btn');

        await expect.poll(() => prompts).toEqual([ITEM_LIST_PROMPT]);
        await expect(page).toHaveURL(/\/items\/heading\?/);
    });

    test('text editor: Cancel asks after the text is changed', async ({ page }) => {
        const prompts = record_prompts(page, 'no');
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
        });
        await stubStandardItemApi(page, {
            exhibitId: EXHIBIT_UUID,
            record: standardItemRecordFixture({ uuid: ITEM_UUID, text: 'Original' }),
        });

        await page.goto(`${APP_PATH}/items/standard/text/edit?exhibit_id=${EXHIBIT_UUID}&item_id=${ITEM_UUID}`);
        await expect(page.locator('#item-text-input .ql-editor')).toHaveText('Original');

        await page.click('#item-text-input .ql-editor');
        await page.keyboard.press('End');
        await page.keyboard.type(' text');
        await expect(page.locator('#item-text-input .ql-editor')).toHaveText('Original text');

        await page.click('#cancel-exhibit-btn');

        await expect.poll(() => prompts).toEqual([ITEM_LIST_PROMPT]);
    });

    test.describe('media picker', () => {

        test.beforeEach(async ({ page }) => {
            await stubDashboardDeps(page, {
                exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID }) },
            });
            await stubMediaApi(page, {
                items: [
                    {
                        uuid: 'media-uuid-1',
                        name: 'photo.jpg',
                        original_filename: 'photo.jpg',
                        media_type: 'image',
                        mime_type: 'image/jpeg',
                    },
                ],
            });
            await stubGridItemRecordApi(page, { exhibitId: EXHIBIT_UUID, gridId: GRID_UUID });

            await page.goto(`${APP_PATH}/items/grid/item/media?exhibit_id=${EXHIBIT_UUID}&grid_id=${GRID_UUID}`);
            await page.click('#pick-item-media-btn');
            await expect(page.locator('#media-picker-modal .media-card').first()).toBeVisible();
        });

        test('opening and closing the picker without a pick is not a change', async ({ page }) => {
            const prompts = record_prompts(page, 'no');

            await page.fill('#media-picker-modal input[type="search"], #media-picker-modal input[type="text"]', 'photo');
            await page.click('#media-picker-modal [data-dismiss="modal"].btn-secondary');
            await expect(page.locator('#media-picker-modal')).toBeHidden();

            await page.click('#cancel-exhibit-btn');

            await page.waitForURL(GRID_ITEM_LIST, { waitUntil: 'commit' });
            expect(prompts).toEqual([]);
        });

        test('picking media counts as a change', async ({ page }) => {
            const prompts = record_prompts(page, 'no');

            await page.locator('#media-picker-modal .media-card').first().click();
            await page.click('#media-picker-confirm-btn');
            await expect(page.locator('#item-media-uuid')).toHaveValue('media-uuid-1');

            await page.click('#cancel-exhibit-btn');

            await expect.poll(() => prompts).toEqual([GRID_ITEM_LIST_PROMPT]);
        });
    });
});
