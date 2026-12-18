'use strict';

/**
 * LIVE timelines + timeline items CRUD — parents arranged via the real API,
 * workflows driven through the real UI, persistence verified via the API.
 */

const { test, expect } = require('@playwright/test');
const { loginAs } = require('./fixtures/live-auth');
const {
    APP_PATH,
    apiCreateExhibit,
    apiCreateTimeline,
    apiCreateTimelineItem,
    apiDeleteExhibit,
    apiGet
} = require('./fixtures/live-api');

test.describe('Timelines and timeline items CRUD (live)', () => {

    let exhibit_uuid = null;

    test.beforeEach(async ({ context, page, request }) => {
        await loginAs(context, page, 'administrator');
        exhibit_uuid = await apiCreateExhibit(
            request,
            `pw2-timelines-host-${Date.now()}-${test.info().workerIndex}`
        );
    });

    test.afterEach(async ({ request }) => {
        await apiDeleteExhibit(request, exhibit_uuid);
        exhibit_uuid = null;
    });

    test('creates a timeline through the timeline form', async ({ page, request }) => {

        const marker = `pw2-timeline-create-${Date.now()}-${test.info().workerIndex}`;

        await page.goto(`${APP_PATH}/items/vertical-timeline?exhibit_id=${exhibit_uuid}`);
        // The Save listener is attached only after the page's async init
        // resolves (permissions POST, then a synchronous attach before the
        // title fetch can land) — so a populated exhibit title proves the
        // click below will be heard. toBeEnabled is a weak gate: the button
        // is enabled in markup before the listener exists.
        await expect(page.locator('#exhibit-title')).not.toBeEmpty();

        await page.fill('#timeline-text-input .ql-editor', marker);
        // Internal name is required — the form blocks the save without it.
        await page.fill('#timeline-internal-name-input', `${marker}-internal`);
        await page.selectOption('#timeline-orientation', 'horizontal');
        await page.check('#item-style-item1');

        const create_response = page.waitForResponse((resp) => {
            const u = new URL(resp.url());
            return u.pathname === `${APP_PATH}/api/v1/exhibits/${exhibit_uuid}/timelines`
                && resp.request().method() === 'POST';
        });

        await page.click('#save-timeline-btn');

        const resp = await create_response;
        expect(resp.status()).toBe(201);
        const timeline_uuid = (await resp.json()).data;

        const check = await apiGet(request, `/exhibits/${exhibit_uuid}/timelines/${timeline_uuid}`);
        expect(check.status).toBe(200);
        const saved = JSON.parse(check.body).data;
        expect(saved.text).toContain(marker);
        expect(saved.internal_name).toBe(`${marker}-internal`);
        expect(saved.orientation).toBe('horizontal');
        expect(saved.styles).toBe('item1');
    });

    test('updates a timeline through the edit form', async ({ page, request }) => {

        const original = `pw2-timeline-edit-${Date.now()}-${test.info().workerIndex}`;
        const updated = `${original}-updated`;
        const timeline_uuid = await apiCreateTimeline(request, exhibit_uuid, original);

        await page.goto(
            `${APP_PATH}/items/vertical-timeline/edit?exhibit_id=${exhibit_uuid}&item_id=${timeline_uuid}`
        );

        const text_input = page.locator('#timeline-text-input .ql-editor');
        await expect(text_input).toHaveText(new RegExp(original), { timeout: 10_000 });
        await expect(page.locator('#timeline-orientation')).toHaveValue('vertical');

        await text_input.fill(updated);
        await page.selectOption('#timeline-orientation', 'horizontal');

        const put_response = page.waitForResponse((resp) => {
            const u = new URL(resp.url());
            return u.pathname === `${APP_PATH}/api/v1/exhibits/${exhibit_uuid}/timelines/${timeline_uuid}`
                && resp.request().method() === 'PUT';
        });

        await page.click('#save-timeline-btn');

        const resp = await put_response;
        expect([200, 201, 204]).toContain(resp.status());

        const check = await apiGet(request, `/exhibits/${exhibit_uuid}/timelines/${timeline_uuid}`);
        expect(check.status).toBe(200);
        expect(check.body).toContain(updated);
        expect(JSON.parse(check.body).data.orientation).toBe('horizontal');
    });

    test('deletes a timeline through the delete confirmation page', async ({ page, request }) => {

        const marker = `pw2-timeline-delete-${Date.now()}-${test.info().workerIndex}`;
        const timeline_uuid = await apiCreateTimeline(request, exhibit_uuid, marker);

        await page.goto(
            `${APP_PATH}/items/delete`
            + `?exhibit_id=${exhibit_uuid}&item_id=${timeline_uuid}&type=timeline`
        );
        // The Delete listener is attached only after the view's async init
        // resolves; show_form() reveals the card strictly after the attach,
        // so a visible card proves the click below will be heard.
        await expect(page.locator('#delete-card')).toBeVisible();

        const delete_response = page.waitForResponse((resp) => {
            const u = new URL(resp.url());
            return u.pathname === `${APP_PATH}/api/v1/exhibits/${exhibit_uuid}/items/${timeline_uuid}`
                && resp.request().method() === 'DELETE';
        });

        await page.click('#delete-item-btn');

        const resp = await delete_response;
        expect([200, 204]).toContain(resp.status());

        const check = await apiGet(request, `/exhibits/${exhibit_uuid}/timelines/${timeline_uuid}`);
        expect(check.body).not.toContain(marker);
    });

    test('creates a timeline item in the pop-up on the Timeline page', async ({ page, request }) => {

        const marker = `pw2-tlitem-create-${Date.now()}-${test.info().workerIndex}`;
        const timeline_uuid = await apiCreateTimeline(request, exhibit_uuid, 'host timeline');

        await page.goto(
            `${APP_PATH}/items/timeline/items?exhibit_id=${exhibit_uuid}&timeline_id=${timeline_uuid}`
        );
        await expect(page.locator('#timeline-text-input .ql-editor'))
            .toHaveText(/host timeline/, { timeout: 10_000 });

        await page.click('#add-timeline-item-btn');
        await expect(page.locator('#timeline-item-modal')).toBeVisible();
        await page.click('#timeline-item-tab-text');
        await page.fill('#item-title-input .ql-editor', marker);
        await page.fill('#item-date-input', '2026-04-15');
        await page.fill('#item-text-input .ql-editor', `${marker}-text`);

        const create_response = page.waitForResponse((resp) => {
            const u = new URL(resp.url());
            return u.pathname === `${APP_PATH}/api/v1/exhibits/${exhibit_uuid}/timelines/${timeline_uuid}/items`
                && resp.request().method() === 'POST';
        });

        await page.click('#timeline-item-save-btn');

        const resp = await create_response;
        expect(resp.status()).toBe(201);
        const item_uuid = (await resp.json()).data;

        await expect(page.locator('#timeline-item-modal')).toBeHidden();
        await expect(page.locator(`tr[id^="${item_uuid}_timelineitem_"]`)).toBeVisible();
        await expect(page.locator('#timeline-items-message .alert-success')).toContainText('Timeline item added');

        const check = await apiGet(
            request,
            `/exhibits/${exhibit_uuid}/timelines/${timeline_uuid}/items/${item_uuid}`
        );
        expect(check.status).toBe(200);
        expect(check.body).toContain(marker);
    });

    test('updates a timeline item in the pop-up and releases it', async ({ page, request }) => {

        const original = `pw2-tlitem-edit-${Date.now()}-${test.info().workerIndex}`;
        const updated = `${original}-updated`;
        const timeline_uuid = await apiCreateTimeline(request, exhibit_uuid, 'host timeline');
        const item_uuid = await apiCreateTimelineItem(
            request, exhibit_uuid, timeline_uuid, original, `${original}-text`
        );
        const item_path = `/exhibits/${exhibit_uuid}/timelines/${timeline_uuid}/items/${item_uuid}`;

        await page.goto(
            `${APP_PATH}/items/timeline/items?exhibit_id=${exhibit_uuid}&timeline_id=${timeline_uuid}`
        );
        await expect(page.locator('#timeline-text-input .ql-editor'))
            .toHaveText(/host timeline/, { timeout: 10_000 });

        const row = page.locator(`tr[id^="${item_uuid}_timelineitem_"]`);
        await row.locator('.item-actions-toggle').click();
        await row.locator('[data-action="edit-item"]').click();

        const title_input = page.locator('#item-title-input .ql-editor');
        await expect(title_input).toHaveText(new RegExp(original), { timeout: 10_000 });
        expect(JSON.parse((await apiGet(request, item_path)).body).data.is_locked).toBe(1);

        await title_input.fill(updated);

        const put_response = page.waitForResponse((resp) => {
            const u = new URL(resp.url());
            return u.pathname === `${APP_PATH}/api/v1${item_path}`
                && resp.request().method() === 'PUT';
        });

        await page.click('#timeline-item-save-btn');

        const resp = await put_response;
        expect([200, 201, 204]).toContain(resp.status());

        await expect(page.locator('#timeline-item-modal')).toBeHidden();

        const check = await apiGet(request, item_path);
        expect(check.status).toBe(200);
        expect(check.body).toContain(updated);

        await expect.poll(async () => JSON.parse((await apiGet(request, item_path)).body).data.is_locked).toBe(0);
        await expect(page.locator('#timeline-items-message .alert-success')).toContainText('Timeline item saved');
        await expect(row.locator('.fa-lock')).toHaveCount(0);
    });

    test('opens a timeline item someone else has open read-only, and an administrator can unlock it', async ({ page, request }) => {

        const title = `pw2-tlitem-locked-${Date.now()}-${test.info().workerIndex}`;
        const timeline_uuid = await apiCreateTimeline(request, exhibit_uuid, 'host timeline');
        const item_uuid = await apiCreateTimelineItem(
            request, exhibit_uuid, timeline_uuid, title, `${title}-text`
        );
        const item_path = `/exhibits/${exhibit_uuid}/timelines/${timeline_uuid}/items/${item_uuid}`;
        const saved_item = async () => JSON.parse((await apiGet(request, item_path)).body).data;

        expect((await apiGet(request, `${item_path}?type=edit&uid=990001`)).status).toBe(200);

        await page.goto(
            `${APP_PATH}/items/timeline/items?exhibit_id=${exhibit_uuid}&timeline_id=${timeline_uuid}`
        );
        await expect(page.locator('#timeline-text-input .ql-editor'))
            .toHaveText(/host timeline/, { timeout: 10_000 });

        const row = page.locator(`tr[id^="${item_uuid}_timelineitem_"]`);
        await row.locator('.item-actions-toggle').click();
        await row.locator('[data-action="edit-item"]').click();

        await expect(page.locator('#timeline-item-modal'))
            .toContainText('This record is currently being worked on by another user.', { timeout: 10_000 });
        await expect(page.locator('#item-title-input .ql-editor')).toHaveText(new RegExp(title));
        await expect(page.locator('#timeline-item-save-btn')).toBeHidden();
        expect(String((await saved_item()).locked_by_user)).toBe('990001');

        await page.click('#timeline-item-unlock-btn');

        await expect(page.locator('#timeline-item-save-btn')).toBeVisible({ timeout: 10_000 });
        await expect.poll(async () => {
            const item = await saved_item();
            return item.is_locked === 1 && String(item.locked_by_user) !== '990001';
        }).toBe(true);

        await page.click('#timeline-item-cancel-btn');
        await expect(page.locator('#timeline-item-modal')).toBeHidden();
        await expect.poll(async () => (await saved_item()).is_locked).toBe(0);
    });

    test('deletes a timeline item after confirming in the pop-up', async ({ page, request }) => {

        const marker = `pw2-tlitem-delete-${Date.now()}-${test.info().workerIndex}`;
        const timeline_uuid = await apiCreateTimeline(request, exhibit_uuid, 'host timeline');
        await apiCreateTimelineItem(request, exhibit_uuid, timeline_uuid, 'keeper', 'keeper text');
        const item_uuid = await apiCreateTimelineItem(
            request, exhibit_uuid, timeline_uuid, marker, `${marker}-text`
        );

        await page.goto(
            `${APP_PATH}/items/timeline/items?exhibit_id=${exhibit_uuid}&timeline_id=${timeline_uuid}`
        );
        await expect(page.locator('#timeline-text-input .ql-editor'))
            .toHaveText(/host timeline/, { timeout: 10_000 });
        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(2);

        const row = page.locator(`tr[id^="${item_uuid}_timelineitem_"]`);
        await row.locator('.item-actions-toggle').click();
        await row.locator('[data-action="delete-item"]').click();
        await expect(page.locator('#timeline-item-delete-modal')).toBeVisible();

        const delete_response = page.waitForResponse((resp) => {
            const u = new URL(resp.url());
            return u.pathname === `${APP_PATH}/api/v1/exhibits/${exhibit_uuid}/timelines/${timeline_uuid}/items/${item_uuid}`
                && resp.request().method() === 'DELETE';
        });

        await page.click('#timeline-item-delete-confirm-btn');

        const resp = await delete_response;
        expect([200, 204]).toContain(resp.status());

        await expect(page.locator('#timeline-item-delete-modal')).toBeHidden();
        await expect(page.locator('table#timeline-items tbody tr')).toHaveCount(1);
        await expect(page.locator('#timeline-items-message .alert-success')).toContainText('Timeline item deleted');

        const check = await apiGet(
            request,
            `/exhibits/${exhibit_uuid}/timelines/${timeline_uuid}/items/${item_uuid}`
        );
        expect(check.body).not.toContain(marker);
    });
});
