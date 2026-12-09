'use strict';

const { test, expect } = require('@playwright/test');
const { seedAuth } = require('../fixtures/auth');
const {
    stubDashboardDeps,
    stubExhibitsApi,
    stubGridRecordApi,
    stubGridItemsApi,
    stubGridItemRecordApi,
    stubTimelineRecordApi,
    stubTimelineItemsApi,
    stubTimelineItemRecordApi,
    stubMediaLibraryListApi,
    exhibitFixture,
    gridRecordFixture,
    gridItemFixture,
    gridItemRecordFixture,
    timelineRecordFixture,
    timelineItemRecordFixture,
    mediaRecordFixture,
} = require('../fixtures/api-stubs');

const APP_PATH = process.env.APP_PATH || '/exhibits-dashboard';
const EXHIBIT_UUID = '550e8400-e29b-41d4-a716-446655440000';
const GRID_UUID = '770e8400-e29b-41d4-a716-446655440100';
const GRID_PATH = `${APP_PATH}/items/grid/items`;
const GRID_PAGE_URL = `${GRID_PATH}?exhibit_id=${EXHIBIT_UUID}&grid_id=${GRID_UUID}`;
const MEMBERSHIP = { is_member_of_exhibit: EXHIBIT_UUID, is_member_of_grid: GRID_UUID };
const PLAIN_TEXT = 'Your session has expired. Sign in again to continue.';
const UNSAVED_TEXT = 'Your session has expired, so your changes were not saved.';
const HINT_TEXT = 'Copy any text you want to keep, then sign in again.';
const FRESH_TOKEN = 'fresh-token-after-reauth-1234567890';

const item_id = (index) => `880e8400-e29b-41d4-a716-4466554402${String(index + 1).padStart(2, '0')}`;
const ITEM = item_id(0);

const banner = (page) => page.locator('#main > .session-notice');
const popup_notice = (page) => page.locator('#grid-item-modal .modal-body > .session-notice');
const row = (page, id) => page.locator(`tr[id^="${id}_griditem_"]`);
const row_menu = (page, id) => page.locator(`[id="${id}-item-actions"] .item-actions-toggle`);
const row_action = (page, id, action) => page.locator(`[id="${id}-item-actions"] [data-action="${action}"]`);
const pathname = (page) => new URL(page.url()).pathname;

function jwt(claims) {
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}.signature`;
}

async function open_grid_page(page, { columns = 2, count = 3, published = [] } = {}) {
    await stubMediaLibraryListApi(page, { records: [mediaRecordFixture()] });
    await stubGridRecordApi(page, { exhibitId: EXHIBIT_UUID, record: gridRecordFixture({ uuid: GRID_UUID, columns }) });
    await stubGridItemsApi(page, {
        exhibitId: EXHIBIT_UUID,
        gridId: GRID_UUID,
        items: Array.from({ length: count }, (_, index) => gridItemFixture({
            uuid: item_id(index),
            order: index + 1,
            title: `Item ${index + 1}`,
            item_type: 'text',
            is_published: published.includes(index) ? 1 : 0,
            ...MEMBERSHIP,
        })),
    });
    await stubGridItemRecordApi(page, {
        exhibitId: EXHIBIT_UUID,
        gridId: GRID_UUID,
        records: {
            [ITEM]: gridItemRecordFixture({
                uuid: ITEM, title: 'Item 1', text: 'Saved body', is_locked: 1, locked_by_user: 1, ...MEMBERSHIP,
            }),
        },
    });
    await page.goto(GRID_PAGE_URL);
    await expect(page.locator('table#grid-items tbody tr')).toHaveCount(count);
    await expect(page.locator('#grid-internal-name-input')).toHaveValue('Sample grid internal name');
}

async function expire_session(page) {
    await page.route('**/*', (route) => {
        const type = route.request().resourceType();
        if (type === 'xhr' || type === 'fetch') {
            return route.fulfill({
                status: 401,
                contentType: 'application/json',
                body: JSON.stringify({ message: 'Unauthorized request' }),
            });
        }
        return route.fallback();
    });
}

async function fail_save_in_popup(page) {
    await open_grid_page(page);
    await row_menu(page, ITEM).click();
    await row_action(page, ITEM, 'edit-item').click();
    await expect(page.locator('#grid-item-modal')).toBeVisible();
    await page.fill('#item-text-input .ql-editor', 'Careful edits');
    await expire_session(page);
    await page.click('#grid-item-save-btn');
    await expect(popup_notice(page)).toContainText(UNSAVED_TEXT);
}

test.describe('Expired session on the grid page', () => {

    test.beforeEach(async ({ page }) => {
        await seedAuth(page);
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID, title: 'Grid host exhibit' }) },
        });
        await page.route(`**${APP_PATH}/auth/login`, (route) => route.fulfill({
            status: 200,
            contentType: 'text/html',
            body: '<!doctype html><title>Sign in</title><p>Sign-in page</p>',
        }));
    });

    test('Edit shows the sign-in notice instead of an error and does not open the pop-up', async ({ page }) => {
        await open_grid_page(page);
        await expire_session(page);

        await row_menu(page, ITEM).click();
        await row_action(page, ITEM, 'edit-item').click();

        await expect(banner(page)).toContainText(PLAIN_TEXT);
        await expect(banner(page).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', `${APP_PATH}/auth/login`);
        await expect(page.locator('#grid-items-message')).toBeEmpty();
        await expect(page.locator('#grid-item-modal')).toBeHidden();
    });

    test('the notice stays in view right under the page header while the page scrolls', async ({ page }) => {
        await open_grid_page(page);
        await expire_session(page);
        await page.click('#add-grid-item-btn');
        await expect(banner(page)).toBeVisible();

        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);

        const header_bottom = await page.evaluate(() => document.querySelector('nav.fixed-top').getBoundingClientRect().bottom);
        const box = await banner(page).boundingBox();

        expect(Math.abs(box.y - header_bottom)).toBeLessThanOrEqual(1);
    });

    test('Add grid item shows the notice, not a permission message', async ({ page }) => {
        await open_grid_page(page);
        await expire_session(page);

        await page.click('#add-grid-item-btn');

        await expect(banner(page)).toContainText(PLAIN_TEXT);
        await expect(page.locator('#grid-items-message')).toBeEmpty();
        await expect(page.locator('#grid-item-modal')).toBeHidden();
    });

    test('Sign in on the page notice remembers the page and goes to sign in without asking', async ({ page }) => {
        await open_grid_page(page);
        await expire_session(page);
        await page.click('#add-grid-item-btn');

        const dialogs = [];
        page.on('dialog', (dialog) => {
            dialogs.push(dialog.message());
            dialog.dismiss();
        });

        await banner(page).getByRole('link', { name: 'Sign in' }).click();

        await expect(page).toHaveTitle('Sign in');
        expect(pathname(page)).toBe(`${APP_PATH}/auth/login`);
        expect(dialogs).toEqual([]);
        expect(await page.evaluate(() => window.sessionStorage.getItem('exhibits_return_to'))).toBe(GRID_PAGE_URL);
    });

    test('a list reload no longer sends the person to the sign-in page', async ({ page }) => {
        await open_grid_page(page, { columns: 2, count: 2 });
        await expire_session(page);

        await row_menu(page, ITEM).click();
        await row_action(page, ITEM, 'delete-item').click();

        await expect(banner(page)).toContainText(PLAIN_TEXT);
        await page.waitForTimeout(4500);

        expect(pathname(page)).toBe(GRID_PATH);
        await expect(page.locator('#message')).toBeEmpty();
        await expect(page.locator('#grid-items-message')).toBeEmpty();
    });

    test('a failed Save in the pop-up keeps the work and says it was not saved', async ({ page }) => {
        await fail_save_in_popup(page);

        await expect(popup_notice(page)).toContainText(HINT_TEXT);
        await expect(page.locator('#grid-item-modal')).toBeVisible();
        await expect(page.locator('#item-text-input .ql-editor')).toHaveText('Careful edits');
        await expect(page.locator('#grid-item-modal-message')).toBeEmpty();
        await expect(page.getByText('Unauthorized request')).toHaveCount(0);
    });

    test('Sign in in the pop-up asks before leaving unsaved changes', async ({ page }) => {
        await fail_save_in_popup(page);

        const dialogs = [];
        page.once('dialog', (dialog) => {
            dialogs.push(dialog.message());
            dialog.dismiss();
        });

        await popup_notice(page).getByRole('link', { name: 'Sign in' }).click();

        expect(dialogs).toEqual(['Leave without saving your changes?']);
        expect(pathname(page)).toBe(GRID_PATH);
        await expect(page.locator('#grid-item-modal')).toBeVisible();
        expect(await page.evaluate(() => window.sessionStorage.getItem('exhibits_return_to'))).toBeNull();

        page.once('dialog', (dialog) => dialog.accept());
        await popup_notice(page).getByRole('link', { name: 'Sign in' }).click();

        await expect(page).toHaveTitle('Sign in');
        expect(await page.evaluate(() => window.sessionStorage.getItem('exhibits_return_to'))).toBe(GRID_PAGE_URL);
    });

    test('closing the pop-up after a failed Save leaves the notice on the page', async ({ page }) => {
        await fail_save_in_popup(page);

        page.once('dialog', (dialog) => dialog.accept());
        await page.click('#grid-item-cancel-btn');

        await expect(page.locator('#grid-item-modal')).toBeHidden();
        await expect(banner(page)).toBeVisible();
        await expect(banner(page)).toContainText(PLAIN_TEXT);
    });

    test('Save on the Grid Data card shows the notice, not the server text', async ({ page }) => {
        await open_grid_page(page);
        await expire_session(page);

        await page.fill('#grid-internal-name-input', 'Renamed grid');
        await page.click('#save-item-btn');

        await expect(banner(page)).toContainText(PLAIN_TEXT);
        await expect(page.locator('#message')).toBeEmpty();
        await expect(page.getByText('Unauthorized request')).toHaveCount(0);
    });

    test('Publish shows the notice', async ({ page }) => {
        await open_grid_page(page);
        await expire_session(page);

        await row(page, ITEM).locator('.publish-item').click();

        await expect(banner(page)).toContainText(PLAIN_TEXT);
        await expect(page.locator('#grid-items-message')).toBeEmpty();
    });

    test('Delete shows the notice inside its pop-up', async ({ page }) => {
        await open_grid_page(page, { columns: 2, count: 3 });
        await row_menu(page, ITEM).click();
        await row_action(page, ITEM, 'delete-item').click();
        await expect(page.locator('#grid-item-delete-modal')).toBeVisible();
        await expire_session(page);

        await page.click('#grid-item-delete-confirm-btn');

        await expect(page.locator('#grid-item-delete-modal .modal-body > .session-notice')).toContainText(PLAIN_TEXT);
        await expect(page.locator('#grid-item-delete-message')).toBeEmpty();
    });

    test('the notice appears when the person comes back to a tab whose session has ended', async ({ page }) => {
        await page.addInitScript((token) => {
            window.sessionStorage.setItem('exhibits_token', JSON.stringify({ token: token, expires: 0 }));
        }, jwt({ exp: Math.floor(Date.now() / 1000) - 60 }));
        await open_grid_page(page);

        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

        await expect(banner(page)).toContainText(PLAIN_TEXT);
    });

    test('a session that is still good shows nothing when the person comes back', async ({ page }) => {
        await page.addInitScript((token) => {
            window.sessionStorage.setItem('exhibits_token', JSON.stringify({ token: token, expires: 0 }));
        }, jwt({ exp: Math.floor(Date.now() / 1000) + 3600 }));
        await open_grid_page(page);

        await page.evaluate(() => {
            document.dispatchEvent(new Event('visibilitychange'));
            window.dispatchEvent(new Event('focus'));
        });

        await page.waitForTimeout(300);
        await expect(banner(page)).toHaveCount(0);
    });

    test('Publish reports a failure it did not expect', async ({ page }) => {
        await open_grid_page(page);
        await page.route(`**/exhibits/${EXHIBIT_UUID}/publish/${GRID_UUID}/item/${ITEM}**`, (route) => route.fulfill({
            status: 500, contentType: 'application/json', body: '{}',
        }));

        await row(page, ITEM).locator('.publish-item').click();

        await expect(page.locator('#grid-items-message')).toContainText('Unable to publish the grid item. Please try again.');
        await expect(banner(page)).toHaveCount(0);
    });

    test('Unpublish reports a failure it did not expect', async ({ page }) => {
        await open_grid_page(page, { published: [0] });
        await page.route(`**/exhibits/${EXHIBIT_UUID}/suppress/${GRID_UUID}/item/${ITEM}**`, (route) => route.fulfill({
            status: 502, contentType: 'application/json', body: '{}',
        }));

        await row(page, ITEM).locator('.suppress-item').click();

        await expect(page.locator('#grid-items-message')).toContainText('Unable to unpublish the grid item. Please try again.');
    });
});

test.describe('Expired session on the timeline page', () => {

    const TIMELINE_UUID = '770e8400-e29b-41d4-a716-446655440300';
    const TIMELINE_MEMBERSHIP = { is_member_of_exhibit: EXHIBIT_UUID, is_member_of_timeline: TIMELINE_UUID };
    const timeline_row = (page, id) => page.locator(`tr[id^="${id}_timelineitem_"]`);
    const timeline_popup_notice = (page) => page.locator('#timeline-item-modal .modal-body > .session-notice');

    async function open_timeline_page(page) {
        await stubMediaLibraryListApi(page, { records: [mediaRecordFixture()] });
        await stubTimelineRecordApi(page, { exhibitId: EXHIBIT_UUID, record: timelineRecordFixture({ uuid: TIMELINE_UUID }) });
        await stubTimelineItemsApi(page, {
            exhibitId: EXHIBIT_UUID,
            timelineId: TIMELINE_UUID,
            items: [0, 1, 2].map((index) => timelineItemRecordFixture({
                uuid: item_id(index),
                title: `Event ${index + 1}`,
                date: `19${51 + index}-01-01`,
                ...TIMELINE_MEMBERSHIP,
            })),
        });
        await stubTimelineItemRecordApi(page, {
            exhibitId: EXHIBIT_UUID,
            timelineId: TIMELINE_UUID,
            records: {
                [ITEM]: timelineItemRecordFixture({
                    uuid: ITEM, title: 'Event 1', text: 'Saved body', date: '1951-01-01',
                    is_locked: 1, locked_by_user: 1, ...TIMELINE_MEMBERSHIP,
                }),
            },
        });
        await page.goto(`${APP_PATH}/items/timeline/items?exhibit_id=${EXHIBIT_UUID}&timeline_id=${TIMELINE_UUID}`);
        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(3);
        await expect(page.locator('#timeline-internal-name-input')).toHaveValue('Sample timeline internal name');
    }

    test.beforeEach(async ({ page }) => {
        await seedAuth(page);
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID, title: 'Timeline host exhibit' }) },
        });
    });

    test('Edit shows the sign-in notice instead of an error and does not open the pop-up', async ({ page }) => {
        await open_timeline_page(page);
        await expire_session(page);

        await row_menu(page, ITEM).click();
        await row_action(page, ITEM, 'edit-item').click();

        await expect(banner(page)).toContainText(PLAIN_TEXT);
        await expect(page.locator('#timeline-items-message')).toBeEmpty();
        await expect(page.locator('#timeline-item-modal')).toBeHidden();
    });

    test('Add timeline item shows the notice, not a permission message', async ({ page }) => {
        await open_timeline_page(page);
        await expire_session(page);

        await page.click('#add-timeline-item-btn');

        await expect(banner(page)).toContainText(PLAIN_TEXT);
        await expect(page.locator('#timeline-items-message')).toBeEmpty();
        await expect(page.locator('#timeline-item-modal')).toBeHidden();
    });

    test('a failed Save in the pop-up keeps the work and says it was not saved', async ({ page }) => {
        await open_timeline_page(page);
        await row_menu(page, ITEM).click();
        await row_action(page, ITEM, 'edit-item').click();
        await expect(page.locator('#timeline-item-modal')).toBeVisible();
        await page.fill('#item-text-input .ql-editor', 'Careful edits');
        await expire_session(page);

        await page.click('#timeline-item-save-btn');

        await expect(timeline_popup_notice(page)).toContainText(UNSAVED_TEXT);
        await expect(timeline_popup_notice(page)).toContainText(HINT_TEXT);
        await expect(page.locator('#timeline-item-modal')).toBeVisible();
        await expect(page.locator('#item-text-input .ql-editor')).toHaveText('Careful edits');
        await expect(page.locator('#timeline-item-modal-message')).toBeEmpty();
        await expect(page.getByText('Unauthorized request')).toHaveCount(0);
    });

    test('Save on the timeline card shows the notice, not the server text', async ({ page }) => {
        await open_timeline_page(page);
        await expire_session(page);

        await page.fill('#timeline-internal-name-input', 'Renamed timeline');
        await page.click('#save-timeline-btn');

        await expect(banner(page)).toContainText(PLAIN_TEXT);
        await expect(page.locator('#message')).toBeEmpty();
        await expect(page.getByText('Unauthorized request')).toHaveCount(0);
    });

    test('Publish shows the notice', async ({ page }) => {
        await open_timeline_page(page);
        await expire_session(page);

        await timeline_row(page, ITEM).locator('.publish-item').click();

        await expect(banner(page)).toContainText(PLAIN_TEXT);
        await expect(page.locator('#timeline-items-message')).toBeEmpty();
    });

    test('Delete shows the notice inside its pop-up', async ({ page }) => {
        await open_timeline_page(page);
        await row_menu(page, ITEM).click();
        await row_action(page, ITEM, 'delete-item').click();
        await expect(page.locator('#timeline-item-delete-modal')).toBeVisible();
        await expire_session(page);

        await page.click('#timeline-item-delete-confirm-btn');

        await expect(page.locator('#timeline-item-delete-modal .modal-body > .session-notice')).toContainText(PLAIN_TEXT);
        await expect(page.locator('#timeline-item-delete-message')).toBeEmpty();
    });
});

test.describe('Signing in again', () => {

    test.beforeEach(async ({ page }) => {
        await seedAuth(page);
        await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID, title: 'Grid host exhibit' }) },
        });
        await stubExhibitsApi(page, { records: [] });
        await page.route('**/api/v1/authenticate*', (route) => {
            if (route.request().method() !== 'GET') {
                return route.fallback();
            }
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ user_data: { id: '1', first_name: 'Play', last_name: 'Wright' } }),
            });
        });
    });

    test('returns the person to the page they were on', async ({ page }) => {
        await open_grid_page(page);
        await page.evaluate((saved) => window.sessionStorage.setItem('exhibits_return_to', saved), GRID_PAGE_URL);

        await page.goto(`${APP_PATH}/exhibits?t=${FRESH_TOKEN}&id=1`);

        await expect(page.locator('table#grid-items tbody tr')).toHaveCount(3);
        expect(pathname(page)).toBe(GRID_PATH);
        expect(page.url()).toContain(`?exhibit_id=${EXHIBIT_UUID}&grid_id=${GRID_UUID}`);
        expect(page.url()).not.toContain(FRESH_TOKEN);
        expect(await page.evaluate(() => window.sessionStorage.getItem('exhibits_return_to'))).toBeNull();
    });

    test('keeps the saved page and stays on the exhibits list when sign-in does not finish', async ({ page }) => {
        await page.goto(`${APP_PATH}/exhibits`);
        await expect(page.locator('#message')).toContainText(/no exhibits found/i);
        await page.evaluate((saved) => window.sessionStorage.setItem('exhibits_return_to', saved), GRID_PAGE_URL);
        await page.route('**/api/v1/authenticate*', (route) => route.fulfill({
            status: 500, contentType: 'application/json', body: '{}',
        }));

        await page.goto(`${APP_PATH}/exhibits?t=${FRESH_TOKEN}&id=1`);
        await page.waitForTimeout(1500);

        expect(pathname(page)).toBe(`${APP_PATH}/exhibits`);
        expect(await page.evaluate(() => window.sessionStorage.getItem('exhibits_return_to'))).toBe(GRID_PAGE_URL);
    });

    test('ignores a saved page on another site', async ({ page }) => {
        await page.goto(`${APP_PATH}/exhibits`);
        await expect(page.locator('#message')).toContainText(/no exhibits found/i);
        await page.evaluate(() => window.sessionStorage.setItem('exhibits_return_to', '//evil.example/exhibits-dashboard/exhibits'));

        await page.goto(`${APP_PATH}/exhibits?t=${FRESH_TOKEN}&id=1`);

        await expect(page.locator('#message')).toContainText(/no exhibits found/i);
        expect(pathname(page)).toBe(`${APP_PATH}/exhibits`);
        expect(await page.evaluate(() => window.sessionStorage.getItem('exhibits_return_to'))).toBeNull();
    });
});
