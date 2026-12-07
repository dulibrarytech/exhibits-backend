// @vitest-environment jsdom

'use strict';

const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const MODULE_PATH = resolve(__dirname, '../../public/app/utils/http.module.js');

describe('httpModule.request', () => {

    let send;

    beforeAll(() => {
        globalThis.axios = (config) => send(config);

        const src = readFileSync(MODULE_PATH, 'utf8');
        (0, eval)(src.replace(/^const\s+httpModule\s*=/m, 'globalThis.httpModule ='));
    });

    beforeEach(() => {
        send = vi.fn(async () => ({ status: 201, data: { data: 'item-1' } }));
        globalThis.authModule = {
            get_user_token: () => 'secret-token',
            session_expired: vi.fn(),
        };
    });

    it('sends the token in a header, with the data and a 30-second limit', async () => {
        const response = await httpModule.request('PUT', '/exhibits-dashboard/api/v1/exhibits/e/items/i', { title: 'T' });

        expect(response.status).toBe(201);

        const config = send.mock.calls[0][0];

        expect(config).toMatchObject({
            method: 'PUT',
            url: '/exhibits-dashboard/api/v1/exhibits/e/items/i',
            data: { title: 'T' },
            timeout: 30000,
        });
        expect(config.headers).toEqual({ 'Content-Type': 'application/json', 'x-access-token': 'secret-token' });
        expect(config.url).not.toContain('secret-token');
    });

    it('hands back every status from 200 to 599 for the caller to read', async () => {
        await httpModule.request('GET', '/x');

        const { validateStatus } = send.mock.calls[0][0];

        [200, 201, 204, 400, 403, 404, 409, 422, 500, 599].forEach((status) => {
            expect(validateStatus(status), `status ${status}`).toBe(true);
        });
        expect(validateStatus(199)).toBe(false);
        expect(validateStatus(600)).toBe(false);
    });

    it('reads the token each time it sends', async () => {
        await httpModule.request('GET', '/x');
        globalThis.authModule.get_user_token = () => 'newer-token';
        await httpModule.request('GET', '/x');

        expect(send.mock.calls[1][0].headers['x-access-token']).toBe('newer-token');
    });

    it('still ends the session on a 401', async () => {
        send = vi.fn(async () => ({ status: 401 }));

        await httpModule.request('GET', '/x');

        expect(globalThis.authModule.session_expired).toHaveBeenCalledTimes(1);
    });
});
