// @vitest-environment jsdom

'use strict';

const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const MODULE_PATH = resolve(__dirname, '../../public/app/utils/lock.module.js');
const GRID_TEMPLATE = '/exhibits-dashboard/api/v1/exhibits/:exhibit_id/grids/:grid_id/items/:item_id/unlock';
const TIMELINE_TEMPLATE = '/exhibits-dashboard/api/v1/exhibits/:exhibit_id/timelines/:timeline_id/items/:item_id/unlock';
const TIMELINE_URL = '/exhibits-dashboard/api/v1/exhibits/exhibit-1/timelines/timeline-1/items/item-1/unlock';
const TIMELINE_IDS = { exhibit_id: 'exhibit-1', timeline_id: 'timeline-1', item_id: 'item-1' };
const GRID_IDS = { exhibit_id: 'exhibit-1', grid_id: 'grid-1', item_id: 'item-1' };

describe('lockModule.release_item', () => {

    beforeAll(() => {
        const src = readFileSync(MODULE_PATH, 'utf8');
        (0, eval)(src.replace(/^const\s+lockModule\s*=/m, 'globalThis.lockModule ='));
    });

    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {});

        globalThis.endpointsModule = {
            get_exhibits_endpoints: () => ({
                exhibits: {
                    grid_item_unlock_record: { post: { endpoint: GRID_TEMPLATE } },
                    timeline_item_unlock_record: { post: { endpoint: TIMELINE_TEMPLATE } },
                },
            }),
        };
        globalThis.authModule = {
            get_user_profile_data: () => ({ uid: '7' }),
            get_user_token: () => 'secret-token',
        };
        globalThis.httpModule = { req: vi.fn(async () => ({ status: 200 })) };
        globalThis.fetch = vi.fn(async () => ({ ok: true }));
    });

    it('asks the server to release a timeline item at the timeline address', async () => {
        expect(await lockModule.release_item('timeline', TIMELINE_IDS)).toBe(true);

        const request = globalThis.httpModule.req.mock.calls[0][0];

        expect(request.method).toBe('POST');
        expect(request.url).toBe(`${TIMELINE_URL}?uid=7`);
        expect(request.headers['x-access-token']).toBe('secret-token');
    });

    it('adds force, and keeps the token out of the address on a request that outlives the page', async () => {
        await lockModule.release_item('timeline', TIMELINE_IDS, { force: true });
        await lockModule.release_item('timeline', TIMELINE_IDS, { keepalive: true });

        expect(globalThis.httpModule.req.mock.calls[0][0].url).toBe(`${TIMELINE_URL}?uid=7&force=true`);
        expect(globalThis.fetch).toHaveBeenCalledWith(`${TIMELINE_URL}?uid=7`, {
            method: 'POST',
            headers: { 'x-access-token': 'secret-token' },
            keepalive: true,
        });
    });

    it('needs the timeline id for a timeline item', async () => {
        expect(await lockModule.release_item('timeline', GRID_IDS)).toBe(false);
        expect(globalThis.httpModule.req).not.toHaveBeenCalled();
    });

    it('sends nothing for a container it does not know', async () => {
        expect(await lockModule.release_item('heading', { ...GRID_IDS, heading_id: 'heading-1' })).toBe(false);
        expect(await lockModule.release_item(undefined, GRID_IDS, { keepalive: true })).toBe(false);

        expect(globalThis.httpModule.req).not.toHaveBeenCalled();
        expect(globalThis.fetch).not.toHaveBeenCalled();
    });

    it('releases a grid item the same way under either name', async () => {
        await lockModule.release_item('grid', GRID_IDS, { force: true });
        await lockModule.release_grid_item(GRID_IDS, { force: true });

        const [by_container, by_old_name] = globalThis.httpModule.req.mock.calls.map((call) => call[0]);

        expect(by_container.url).toBe('/exhibits-dashboard/api/v1/exhibits/exhibit-1/grids/grid-1/items/item-1/unlock?uid=7&force=true');
        expect(by_old_name.url).toBe(by_container.url);
        expect(by_old_name.headers).toEqual(by_container.headers);
    });

    it('names the container when the request fails', async () => {
        globalThis.httpModule.req = vi.fn(async () => {
            throw new Error('offline');
        });

        expect(await lockModule.release_item('timeline', TIMELINE_IDS)).toBe(false);
        expect(console.error).toHaveBeenCalledWith('Error releasing timeline item:', 'offline');
    });
});
