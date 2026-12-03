'use strict';

const { test, expect } = require('@playwright/test');
const {
    APP_PATH,
    role_headers,
    apiCreateExhibit,
    apiCreateTimeline,
    apiCreateTimelineItem,
    apiDeleteExhibit,
    apiSuppressExhibit,
    apiGet
} = require('./fixtures/live-api');

const API = `${APP_PATH}/api/v1`;

test.describe('Published timeline edits (live)', () => {

    let exhibit_uuid = null;
    let timeline_uuid = null;
    let other_timeline_uuid = null;
    let item_uuid = null;
    let stamp = null;

    const headers = () => role_headers('administrator');

    const indexed_timeline = async (request, uuid = timeline_uuid) => {
        const res = await request.get(`/api/v1/indexer/${uuid}`, { headers: headers() });

        if (res.status() !== 200) {
            return null;
        }

        return (await res.json())?.source ?? null;
    };

    const indexed_item = async (request, uuid) => {
        const items = (await indexed_timeline(request))?.items ?? [];

        return items.find((item) => item.uuid === uuid) ?? null;
    };

    const saved_item = async (request, uuid) => JSON.parse(
        (await apiGet(request, `/exhibits/${exhibit_uuid}/timelines/${timeline_uuid}/items/${uuid}`)).body
    ).data;

    const put = (request, path, data) => request.put(
        `${API}/exhibits/${exhibit_uuid}/timelines/${timeline_uuid}${path}`,
        { headers: headers(), data }
    );

    test.beforeEach(async ({ request }) => {
        stamp = `${Date.now()}-${test.info().workerIndex}`;
        exhibit_uuid = await apiCreateExhibit(request, `pw2-timeline-republish-${stamp}`);
        other_timeline_uuid = await apiCreateTimeline(request, exhibit_uuid, `<p>timeline-other-${stamp}</p>`);
        timeline_uuid = await apiCreateTimeline(request, exhibit_uuid, `<p>timeline-original-${stamp}</p>`);
        await apiCreateTimelineItem(
            request, exhibit_uuid, other_timeline_uuid, `other-item-${stamp}`, `<p>other-item-original-${stamp}</p>`
        );
        item_uuid = await apiCreateTimelineItem(
            request, exhibit_uuid, timeline_uuid, `item-${stamp}`, `<p>item-original-${stamp}</p>`
        );

        const published = await request.post(`${API}/exhibits/${exhibit_uuid}/publish`, { headers: headers() });
        expect(published.status()).toBe(200);
        await expect.poll(async () => (await indexed_timeline(request))?.items?.length ?? 0, { timeout: 15_000 }).toBe(1);
        await expect.poll(
            async () => (await indexed_timeline(request, other_timeline_uuid))?.items?.length ?? 0,
            { timeout: 15_000 }
        ).toBe(1);
    });

    test.afterEach(async ({ request }) => {
        await apiSuppressExhibit(request, exhibit_uuid);
        await apiDeleteExhibit(request, exhibit_uuid);
        exhibit_uuid = null;
    });

    test('saved settings and item edits reach the search index of that timeline only', async ({ request }) => {
        const other_as_published = await indexed_timeline(request, other_timeline_uuid);

        await test.step('settings', async () => {
            const as_published = await indexed_timeline(request);

            const res = await put(request, '', {
                text: `<p>timeline-changed-${stamp}</p>`,
                styles: {}
            });

            expect(res.status()).toBe(201);
            await expect.poll(async () => (await indexed_timeline(request))?.text ?? '', { timeout: 15_000 })
                .toContain(`timeline-changed-${stamp}`);
            expect((await indexed_timeline(request)).items).toEqual(as_published.items);
            expect(await indexed_timeline(request, other_timeline_uuid)).toEqual(other_as_published);
        });

        await test.step('items', async () => {
            const late_item_uuid = await apiCreateTimelineItem(
                request, exhibit_uuid, timeline_uuid, `late-${stamp}`, `<p>late-original-${stamp}</p>`
            );

            const late = await put(request, `/items/${late_item_uuid}`, {
                text: `<p>late-changed-${stamp}</p>`,
                styles: {},
                is_published: 'true'
            });
            const edited = await put(request, `/items/${item_uuid}`, {
                text: `<p>item-changed-${stamp}</p>`,
                styles: {},
                is_published: 'true'
            });

            expect(late.status()).toBe(201);
            expect(edited.status()).toBe(201);
            await expect.poll(async () => JSON.stringify(await indexed_item(request, item_uuid)), { timeout: 15_000 })
                .toContain(`item-changed-${stamp}`);
            expect((await saved_item(request, item_uuid)).is_published).toBe(1);
            expect((await saved_item(request, late_item_uuid)).is_published).toBe(0);
            expect(await indexed_item(request, late_item_uuid)).toBeNull();
            expect((await indexed_timeline(request)).text).toContain(`timeline-changed-${stamp}`);
            expect(await indexed_timeline(request, other_timeline_uuid)).toEqual(other_as_published);
        });
    });
});
