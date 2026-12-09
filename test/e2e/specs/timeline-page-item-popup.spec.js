'use strict';

const { test, expect } = require('@playwright/test');
const { seedAuth } = require('../fixtures/auth');
const {
    stubDashboardDeps,
    stubAuthPermissionsApi,
    stubUserRoleApi,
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
const TEXT_ITEM = '880e8400-e29b-41d4-a716-446655440201';
const MEDIA_ITEM = '880e8400-e29b-41d4-a716-446655440202';
const NEW_ITEM = '990e8400-e29b-41d4-a716-446655440300';
const TIMELINE_PAGE_URL = `${APP_PATH}/items/timeline/items?exhibit_id=${EXHIBIT_UUID}&timeline_id=${TIMELINE_UUID}`;
const MEMBERSHIP = { is_member_of_exhibit: EXHIBIT_UUID, is_member_of_timeline: TIMELINE_UUID };

const modal = (page) => page.locator('#timeline-item-modal');
const modal_message = (page) => page.locator('#timeline-item-modal-message');
const list_message = (page) => page.locator('#timeline-items-message');
const row_menu = (page, item_id) => page.locator(`[id="${item_id}-item-actions"] .item-actions-toggle`);
const row_action = (page, item_id, action) => page.locator(`[id="${item_id}-item-actions"] [data-action="${action}"]`);

function listed_items() {
    return [
        timelineItemRecordFixture({ uuid: TEXT_ITEM, title: 'A text event', date: '1950-07-04', item_type: 'text', ...MEMBERSHIP }),
        timelineItemRecordFixture({
            uuid: MEDIA_ITEM, title: 'A media event', date: '1875-03-02', item_type: 'image', mime_type: 'image/jpeg',
            media_uuid: 'media-uuid-1', is_published: 1, ...MEMBERSHIP,
        }),
    ];
}

function item_records(overrides = {}) {
    return {
        [TEXT_ITEM]: timelineItemRecordFixture({
            uuid: TEXT_ITEM, title: 'A text event', text: 'Saved body', date: '1950-07-04',
            is_locked: 1, locked_by_user: 1, ...MEMBERSHIP, ...(overrides[TEXT_ITEM] || {}),
        }),
        [MEDIA_ITEM]: timelineItemRecordFixture({
            uuid: MEDIA_ITEM, title: 'A media event', text: 'Media body', date: '1875-03-02',
            item_type: 'image', mime_type: 'image/jpeg', media_uuid: 'media-uuid-1', caption: 'A caption',
            is_published: 1, ...MEMBERSHIP, ...(overrides[MEDIA_ITEM] || {}),
        }),
    };
}

async function open_timeline_page(page, opts = {}) {
    const items = opts.items ?? listed_items();

    await stubTimelineRecordApi(page, {
        exhibitId: EXHIBIT_UUID,
        record: timelineRecordFixture({ uuid: TIMELINE_UUID }),
    });
    await stubTimelineItemsApi(page, { exhibitId: EXHIBIT_UUID, timelineId: TIMELINE_UUID, items });

    const state = await stubTimelineItemRecordApi(page, {
        exhibitId: EXHIBIT_UUID,
        timelineId: TIMELINE_UUID,
        records: item_records(opts.records),
        newItemId: NEW_ITEM,
        ...(opts.item_api || {}),
    });

    await page.goto(TIMELINE_PAGE_URL);
    await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(items.length);
    await expect(page.locator('#timeline-internal-name-input')).toHaveValue('Sample timeline internal name');

    return { state, items };
}

async function open_row_action(page, item_id, action) {
    await row_menu(page, item_id).click();
    await row_action(page, item_id, action).click();
    await expect(modal(page)).toBeVisible();
}

async function add_text_event(page, items, { title = 'Moon landing', date = '1969-07-20', text = 'Apollo 11' } = {}) {
    await page.click('#add-timeline-item-btn');
    await page.click('#timeline-item-tab-text');
    await page.fill('#item-title-input .ql-editor', title);
    await page.fill('#item-date-input', date);
    if (text !== null) {
        await page.fill('#item-text-input .ql-editor', text);
    }
    items.push(timelineItemRecordFixture({ uuid: NEW_ITEM, title, date, item_type: 'text', ...MEMBERSHIP }));
    await page.click('#timeline-item-save-btn');
}

test.describe('Timeline page — item pop-up (item.modal.module)', () => {

    test.beforeEach(async ({ page }) => {
        await seedAuth(page);
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID, title: 'Timeline host exhibit' }) },
        });
        await stubMediaLibraryListApi(page, { records: [mediaRecordFixture()] });
    });

    test.describe('adding', () => {

        test('opens empty on the Media tab, with Media and Text the only kinds', async ({ page }) => {
            await open_timeline_page(page);

            await page.click('#add-timeline-item-btn');

            await expect(modal(page)).toBeVisible();
            await expect(page.locator('#timeline-item-modal-label')).toHaveText('Add timeline item');
            await expect(page.locator('#timeline-item-tab-media')).toHaveAttribute('aria-selected', 'true');
            await expect(page.locator('#timeline-item-tabs [role="tab"]')).toHaveText(['Media', 'Text']);
            await expect(page.locator('#item-media-card')).toBeVisible();
            await expect(page.locator('#item-date-input')).toHaveValue('');
            await expect(page.locator('#item-title-input .ql-editor')).toHaveText('');
            await expect(page.locator('#item-text-input-label')).toHaveText('Exhibit Text');
            await expect(page.locator('#timeline-item-save-btn')).toBeVisible();
            await expect(page.locator('#timeline-item-edit-btn')).toBeHidden();
            await expect(page.locator('#timeline-item-modal-meta')).toBeEmpty();
        });

        test('the Text tab shows the text fields only', async ({ page }) => {
            await open_timeline_page(page);
            await page.click('#add-timeline-item-btn');

            await page.click('#timeline-item-tab-text');

            await expect(page.locator('#item-text-input')).toBeVisible();
            await expect(page.locator('#item-date-input')).toBeVisible();
            await expect(page.locator('#item-media-card')).toBeHidden();
            await expect(page.locator('#is-media-only-description')).toBeHidden();
            await expect(page.locator('#embed-item-group')).toBeHidden();
            await expect(page.locator('#item-text-input-label .badge-required')).toHaveCount(0);
        });

        test('switches tabs at once, with no fade', async ({ page }) => {
            await open_timeline_page(page);
            await page.click('#add-timeline-item-btn');
            await expect(modal(page)).toBeVisible();

            const switches = await page.evaluate(() => ['text', 'media', 'text'].map(kind => {
                document.querySelector(`#timeline-item-tab-${kind}`).click();
                const pane = document.querySelector(`#timeline-item-pane-${kind}`);
                return {
                    kind,
                    active: pane.classList.contains('active'),
                    opacity: getComputedStyle(pane).opacity,
                    shown: Array.from(document.querySelectorAll('#timeline-item-tab-content > .tab-pane'))
                        .filter(other => getComputedStyle(other).display !== 'none')
                        .map(other => other.id),
                    has_form: pane.querySelector('#timeline-item-form') !== null,
                };
            }));

            expect(switches).toEqual(['text', 'media', 'text'].map(kind => ({
                kind,
                active: true,
                opacity: '1',
                shown: [`timeline-item-pane-${kind}`],
                has_form: true,
            })));
        });

        test('saves a text item, closes, and redraws the list', async ({ page }) => {
            const { state, items } = await open_timeline_page(page);

            await add_text_event(page, items);

            await expect.poll(() => state.createCount).toBe(1);
            expect(state.lastCreatePayload).toMatchObject({
                item_type: 'text',
                mime_type: 'text/plain',
                date: '1969-07-20',
                is_embedded: 0,
            });
            expect(state.lastCreatePayload.title).toContain('Moon landing');
            expect(state.lastCreatePayload.text).toContain('Apollo 11');
            expect(state.lastCreatePayload).not.toHaveProperty('is_published');
            expect(state.lastCreatePayload).not.toHaveProperty('media_uuid');

            await expect(modal(page)).toBeHidden();
            await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(3);
            await expect(page.locator(`tr[id^="${NEW_ITEM}_timelineitem_"]`)).toContainText('Moon landing');
            await expect(list_message(page).locator('.alert-success')).toContainText('Timeline item added');
            await expect(row_menu(page, NEW_ITEM)).toBeFocused();
            await expect(page.locator('#message')).toBeEmpty();
            expect(new URL(page.url()).pathname).toBe(`${APP_PATH}/items/timeline/items`);
        });

        test('saves a text item without Exhibit Text', async ({ page }) => {
            const { state, items } = await open_timeline_page(page);

            await add_text_event(page, items, { title: 'Title only', date: '1901-01-01', text: null });

            await expect.poll(() => state.createCount).toBe(1);
            expect(state.lastCreatePayload.text).toBe('');
            await expect(modal(page)).toBeHidden();
            await expect(list_message(page).locator('.alert-success')).toContainText('Timeline item added');
        });

        test('picks media in the media library pop-up and saves a media item', async ({ page }) => {
            const { state } = await open_timeline_page(page);

            await page.click('#add-timeline-item-btn');
            await page.click('#pick-item-media-btn');

            await expect(page.locator('#media-picker-modal')).toBeVisible();
            await page.locator('#media-picker-modal .media-card').first().click();
            await page.click('#media-picker-confirm-btn');

            await expect(page.locator('#media-picker-modal')).toBeHidden();
            await expect(modal(page)).toBeVisible();
            await expect(page.locator('#item-media-uuid')).toHaveValue('media-uuid-1');
            await expect(page.locator('#pick-item-media-btn')).toBeFocused();

            await page.fill('#item-date-input', '1906-04-18');
            await page.fill('#item-caption-input', 'A caption');
            await page.click('#timeline-item-save-btn');

            await expect.poll(() => state.createCount).toBe(1);
            expect(state.lastCreatePayload).toMatchObject({
                media_uuid: 'media-uuid-1',
                item_type: 'image',
                mime_type: 'image/jpeg',
                date: '1906-04-18',
                caption: 'A caption',
            });
            await expect(modal(page)).toBeHidden();
        });

        test('keeps the pop-up open and names a missing date', async ({ page }) => {
            const { state } = await open_timeline_page(page);

            await page.click('#add-timeline-item-btn');
            await page.click('#timeline-item-tab-text');
            await page.fill('#item-text-input .ql-editor', 'No date yet');
            await page.click('#timeline-item-save-btn');

            await expect(modal_message(page).locator('.alert-danger')).toContainText('Please enter a timeline date');
            await expect(page.locator('#item-date-input')).toHaveAttribute('aria-invalid', 'true');
            await expect(modal(page)).toBeVisible();
            await expect(page.locator('#message')).toBeEmpty();
            expect(state.createCount).toBe(0);
        });

        test('keeps the pop-up open and names missing media on the Media tab', async ({ page }) => {
            const { state } = await open_timeline_page(page);

            await page.click('#add-timeline-item-btn');
            await page.fill('#item-date-input', '1906-04-18');
            await page.click('#timeline-item-save-btn');

            await expect(modal_message(page).locator('.alert-danger')).toContainText('Please select a media item');
            await expect(modal(page)).toBeVisible();
            expect(state.createCount).toBe(0);
        });

        test('shows a refusal from the server inside the pop-up', async ({ page }) => {
            const { state, items } = await open_timeline_page(page, {
                item_api: { createStatus: 400, createBody: { status: 400, message: 'The timeline item could not be saved' } },
            });

            await add_text_event(page, items);

            await expect(modal_message(page).locator('.alert-danger')).toContainText('The timeline item could not be saved');
            await expect(modal(page)).toBeVisible();
            expect(state.createCount).toBe(1);
            await expect(page.locator('#timeline-item-save-btn')).toBeEnabled();
        });

        test('gives a message above the list and no pop-up to a user who may not add items', async ({ page }) => {
            await open_timeline_page(page);
            await stubAuthPermissionsApi(page, { status: 403 });

            await page.click('#add-timeline-item-btn');

            await expect(list_message(page).locator('.alert-danger')).toContainText('You do not have permission to add item.');
            await expect(page.locator('#message')).toBeEmpty();
            await expect(modal(page)).toBeHidden();
        });
    });

    test.describe('editing', () => {

        test('opens the item filled in, with the other kind unavailable', async ({ page }) => {
            const { state } = await open_timeline_page(page);

            await open_row_action(page, TEXT_ITEM, 'edit-item');

            expect(state.getTypes).toEqual(['edit']);
            await expect(page.locator('#timeline-item-modal-label')).toHaveText('Edit timeline item');
            await expect(page.locator('#item-title-input .ql-editor')).toHaveText('A text event');
            await expect(page.locator('#item-date-input')).toHaveValue('1950-07-04');
            await expect(page.locator('#item-text-input .ql-editor')).toHaveText('Saved body');
            await expect(page.locator('#timeline-item-tab-text')).toHaveAttribute('aria-selected', 'true');
            await expect(page.locator('#timeline-item-tab-media')).toBeDisabled();
            await expect(page.locator('#timeline-item-tab-media')).toBeHidden();
            await expect(page.locator('#timeline-item-modal-meta')).toContainText('Created by tester');
            await expect(page.locator('#item-media-card')).toBeHidden();
            await expect(page.locator('#timeline-item-save-btn')).toBeVisible();
        });

        test('saves the change, releases the item and redraws the list', async ({ page }) => {
            const { state, items } = await open_timeline_page(page);

            await open_row_action(page, TEXT_ITEM, 'edit-item');
            await page.fill('#item-date-input', '1951-07-04');
            await page.fill('#item-text-input .ql-editor', 'Changed body');

            items[0].title = 'A changed text event';
            await page.click('#timeline-item-save-btn');

            await expect.poll(() => state.updateCount).toBe(1);
            expect(state.lastUpdatePayload).toMatchObject({ item_type: 'text', date: '1951-07-04' });
            expect(state.lastUpdatePayload.text).toContain('Changed body');

            await expect(modal(page)).toBeHidden();
            await expect.poll(() => state.unlockCount).toBe(1);
            expect(state.lastUnlockUrl).toContain(`/timelines/${TIMELINE_UUID}/items/${TEXT_ITEM}/unlock`);
            expect(state.lastUnlockUrl).not.toContain('t=');
            await expect(page.locator(`tr[id^="${TEXT_ITEM}_timelineitem_"]`)).toContainText('A changed text event');
            await expect(list_message(page).locator('.alert-success')).toContainText('Timeline item saved');
            await expect(row_menu(page, TEXT_ITEM)).toBeFocused();
        });

        test('releases the item when the pop-up is cancelled', async ({ page }) => {
            const { state } = await open_timeline_page(page);

            await open_row_action(page, TEXT_ITEM, 'edit-item');
            await page.click('#timeline-item-cancel-btn');

            await expect(modal(page)).toBeHidden();
            await expect.poll(() => state.unlockCount).toBe(1);
            expect(state.updateCount).toBe(0);
        });

        test('opens an item someone else is working on read-only with a notice', async ({ page }) => {
            const { state } = await open_timeline_page(page, {
                records: { [TEXT_ITEM]: { is_locked: 1, locked_by_user: 99 } },
            });

            await open_row_action(page, TEXT_ITEM, 'edit-item');

            await expect(modal_message(page)).toContainText('This record is currently being worked on by another user.');
            await expect(page.locator('#item-text-input .ql-editor')).toHaveAttribute('contenteditable', 'false');
            await expect(page.locator('#item-date-input')).toBeDisabled();
            await expect(page.locator('#timeline-item-save-btn')).toBeHidden();
            await expect(page.locator('#timeline-item-unlock-btn')).toBeHidden();

            await page.click('#timeline-item-cancel-btn');
            await expect(modal(page)).toBeHidden();
            expect(state.unlockCount).toBe(0);
        });

        test('lets an administrator unlock an item someone else is working on', async ({ page }) => {
            await stubUserRoleApi(page, { role: 'Administrator' });
            const { state } = await open_timeline_page(page, {
                records: { [TEXT_ITEM]: { is_locked: 1, locked_by_user: 99 } },
            });

            await open_row_action(page, TEXT_ITEM, 'edit-item');
            await expect(page.locator('#timeline-item-unlock-btn')).toBeVisible();

            await page.click('#timeline-item-unlock-btn');

            await expect.poll(() => state.unlockCount).toBe(1);
            expect(state.lastUnlockUrl).toContain('force=true');
            await expect.poll(() => state.getTypes).toEqual(['edit', 'edit']);
        });

        test('shows the item read-only with a message to a user who may not edit', async ({ page }) => {
            const { state } = await open_timeline_page(page);
            await stubAuthPermissionsApi(page, { status: 403 });

            await open_row_action(page, TEXT_ITEM, 'edit-item');

            expect(state.getTypes).toEqual(['details']);
            await expect(modal_message(page).locator('.alert-danger')).toContainText('You do not have permission to edit this record.');
            await expect(page.locator('#item-text-input .ql-editor')).toHaveAttribute('contenteditable', 'false');
            await expect(page.locator('#timeline-item-save-btn')).toBeHidden();
            await expect(page.locator('#timeline-item-edit-btn')).toBeHidden();
        });

        test('says so above the list when the item cannot be loaded', async ({ page }) => {
            await open_timeline_page(page);
            await page.route(
                `**${APP_PATH}/api/v1/exhibits/${EXHIBIT_UUID}/timelines/${TIMELINE_UUID}/items/${TEXT_ITEM}**`,
                (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
            );

            await row_menu(page, TEXT_ITEM).click();
            await row_action(page, TEXT_ITEM, 'edit-item').click();

            await expect(list_message(page).locator('.alert-danger')).toContainText('Unable to load the timeline item. Please try again.');
            await expect(modal(page)).toBeHidden();
        });

        test('starts empty when Add is opened after an edit', async ({ page }) => {
            await open_timeline_page(page);

            await open_row_action(page, TEXT_ITEM, 'edit-item');
            await page.click('#timeline-item-cancel-btn');
            await expect(modal(page)).toBeHidden();

            await page.click('#add-timeline-item-btn');
            await expect(modal(page)).toBeVisible();
            await expect(page.locator('#timeline-item-modal-label')).toHaveText('Add timeline item');
            await expect(page.locator('#timeline-item-tab-media')).toBeEnabled();
            await expect(page.locator('#timeline-item-tab-media')).toBeVisible();
            await expect(page.locator('#timeline-item-modal-meta')).toBeEmpty();
            await expect(page.locator('#item-date-input')).toHaveValue('');

            await page.click('#timeline-item-tab-text');
            await expect(page.locator('#item-text-input .ql-editor')).toHaveText('');
            await expect(page.locator('#item-title-input .ql-editor')).toHaveText('');
        });
    });

    test.describe('details', () => {

        test('opens a published media item read-only with Edit and the public warning', async ({ page }) => {
            const { state } = await open_timeline_page(page);

            await open_row_action(page, MEDIA_ITEM, 'details-item');

            expect(state.getTypes).toEqual(['details']);
            await expect(page.locator('#timeline-item-modal-label')).toHaveText('Timeline item details');
            await expect(page.locator('#timeline-item-tab-media')).toHaveAttribute('aria-selected', 'true');
            await expect(page.locator('#item-media-card')).toBeVisible();
            await expect(page.locator('#item-media-uuid')).toHaveValue('media-uuid-1');
            await expect(page.locator('#item-date-input')).toHaveValue('1875-03-02');
            await expect(page.locator('#item-date-input')).toBeDisabled();
            await expect(page.locator('#item-caption-input')).toHaveValue('A caption');
            await expect(page.locator('#timeline-item-edit-btn')).toBeVisible();
            await expect(page.locator('#timeline-item-save-btn')).toBeHidden();
            await expect(page.locator('#timeline-item-cancel-btn')).toContainText('Cancel');
            await expect(page.locator('#timeline-item-modal-published-note')).toBeVisible();
            await expect(page.locator('#timeline-item-modal-published-note')).toContainText(
                'Changes made to published exhibit timeline items are immediately visible to the public'
            );
        });

        test('Edit switches the pop-up to editing and saves the change', async ({ page }) => {
            const { state } = await open_timeline_page(page);

            await open_row_action(page, MEDIA_ITEM, 'details-item');
            await page.click('#timeline-item-edit-btn');

            await expect(page.locator('#timeline-item-save-btn')).toBeVisible();
            expect(state.getTypes).toEqual(['details', 'edit']);
            await expect(page.locator('#timeline-item-modal-label')).toHaveText('Edit timeline item');
            await expect(page.locator('#item-date-input')).toBeEnabled();
            await expect(page.locator('#timeline-item-modal-published-note')).toBeVisible();

            await page.fill('#item-caption-input', 'A new caption');
            await page.click('#timeline-item-save-btn');

            await expect.poll(() => state.updateCount).toBe(1);
            expect(state.lastUpdatePayload).toMatchObject({
                media_uuid: 'media-uuid-1',
                caption: 'A new caption',
                date: '1875-03-02',
            });
            await expect(modal(page)).toBeHidden();
            await expect(list_message(page).locator('.alert-success')).toContainText('Timeline item saved');
        });

        test('opens from the item title as well', async ({ page }) => {
            const { state } = await open_timeline_page(page);

            await page.locator(`tr[id^="${TEXT_ITEM}_timelineitem_"] .item-title-link`).click();

            await expect(modal(page)).toBeVisible();
            expect(state.getTypes).toEqual(['details']);
            await expect(page.locator('#timeline-item-modal-label')).toHaveText('Timeline item details');
            await expect(page.locator('#timeline-item-modal-published-note')).toBeHidden();
        });
    });

    test.describe('closing', () => {

        test('closes at once when nothing was entered and returns focus to the button', async ({ page }) => {
            await open_timeline_page(page);

            let dialogs = 0;
            page.on('dialog', async (dialog) => {
                dialogs += 1;
                await dialog.accept();
            });

            await page.click('#add-timeline-item-btn');
            await page.click('#timeline-item-tab-text');
            await page.click('#timeline-item-cancel-btn');

            await expect(modal(page)).toBeHidden();
            await expect(page.locator('#add-timeline-item-btn')).toBeFocused();
            expect(dialogs).toBe(0);
        });

        test('asks before discarding what was typed and stays open when refused', async ({ page }) => {
            await open_timeline_page(page);

            const answers = [false, true];
            const messages = [];
            page.on('dialog', async (dialog) => {
                messages.push(dialog.message());
                if (answers.shift() === true) {
                    await dialog.accept();
                } else {
                    await dialog.dismiss();
                }
            });

            await page.click('#add-timeline-item-btn');
            await page.click('#timeline-item-tab-text');
            await page.fill('#item-date-input', '1969-07-20');

            await page.click('#timeline-item-modal-close-btn');
            await expect.poll(() => messages.length).toBe(1);
            expect(messages[0]).toBe('Discard the changes to this timeline item?');
            await expect(modal(page)).toBeVisible();
            await expect(page.locator('#item-date-input')).toHaveValue('1969-07-20');

            await page.click('#timeline-item-cancel-btn');
            await expect(modal(page)).toBeHidden();
            expect(messages.length).toBe(2);
        });

        test('returns focus to the row menu after an edit is cancelled', async ({ page }) => {
            await open_timeline_page(page);

            await open_row_action(page, TEXT_ITEM, 'edit-item');
            await page.click('#timeline-item-cancel-btn');

            await expect(modal(page)).toBeHidden();
            await expect(row_menu(page, TEXT_ITEM)).toBeFocused();
        });
    });
});
