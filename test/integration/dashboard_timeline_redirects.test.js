'use strict';

process.env.APP_PATH = process.env.APP_PATH || '/exhibits-dashboard';

jest.mock('../../libs/tokens', () => ({
    verify_page: (req, res, next) => next(),
    clear_auth_cookie: () => {}
}));

const express = require('express');
const request = require('supertest');
const CONTROLLER = require('../../dashboard/controller');
const ROUTES = require('../../dashboard/routes');
const CONFIG = require('../../config/app_config')();

const APP_PATH = CONFIG.app_path;
const TIMELINE_PAGE = `${APP_PATH}/items/timeline/items`;

const OLD_ITEM_ADDRESSES = [
    '/items/vertical-timeline/item/media',
    '/items/vertical-timeline/item/media/edit',
    '/items/vertical-timeline/item/media/details',
    '/items/vertical-timeline/item/text',
    '/items/vertical-timeline/item/text/edit',
    '/items/vertical-timeline/item/text/details',
    '/items/timeline/item/delete'
];

function page_app() {
    const app = express();
    app.get('/old-timeline-address', CONTROLLER.redirect_to_timeline_page);
    app.get('/old-timeline-item-address', CONTROLLER.redirect_item_to_timeline_page);
    return app;
}

function dashboard_app() {
    const app = express();
    ROUTES(app);
    return app;
}

describe('old timeline edit and details addresses', () => {

    test('redirect to the Timeline page, passing the timeline id on as timeline_id', async () => {
        const response = await request(page_app()).get('/old-timeline-address?exhibit_id=exhibit-1&item_id=timeline-1');

        expect(response.status).toBe(302);
        expect(response.headers.location).toBe(`${TIMELINE_PAGE}?exhibit_id=exhibit-1&timeline_id=timeline-1`);
    });

    test('encode the values they pass on', async () => {
        const response = await request(page_app())
            .get('/old-timeline-address?exhibit_id=exhibit-1&item_id=' + encodeURIComponent('timeline 1&status=403'));

        expect(response.status).toBe(302);
        expect(response.headers.location).toBe(`${TIMELINE_PAGE}?exhibit_id=exhibit-1&timeline_id=timeline+1%26status%3D403`);
    });

    test('leave out a value that is missing or given more than once', async () => {
        const response = await request(page_app()).get('/old-timeline-address?item_id=timeline-1&item_id=timeline-2');

        const target = new URL(response.headers.location, 'http://localhost');

        expect(response.status).toBe(302);
        expect(target.pathname).toBe(TIMELINE_PAGE);
        expect(target.searchParams.has('timeline_id')).toBe(false);
    });
});

describe('old timeline item and delete addresses', () => {

    test('redirect to the Timeline page with the exhibit and timeline, and drop the item', async () => {
        const response = await request(page_app())
            .get('/old-timeline-item-address?exhibit_id=exhibit-1&timeline_id=timeline-1&item_id=item-1&status=403');

        expect(response.status).toBe(302);
        expect(response.headers.location).toBe(`${TIMELINE_PAGE}?exhibit_id=exhibit-1&timeline_id=timeline-1`);
    });

    test('encode the values they pass on', async () => {
        const response = await request(page_app())
            .get('/old-timeline-item-address?exhibit_id=exhibit-1&timeline_id=' + encodeURIComponent('timeline 1&item_id=x'));

        expect(response.status).toBe(302);
        expect(response.headers.location).toBe(`${TIMELINE_PAGE}?exhibit_id=exhibit-1&timeline_id=timeline+1%26item_id%3Dx`);
    });

    test('never take the item id for the timeline id', async () => {
        const response = await request(page_app())
            .get('/old-timeline-item-address?exhibit_id=exhibit-1&timeline_id=timeline-1&timeline_id=timeline-2&item_id=item-1');

        const target = new URL(response.headers.location, 'http://localhost');

        expect(response.status).toBe(302);
        expect(target.pathname).toBe(TIMELINE_PAGE);
        expect(target.searchParams.get('exhibit_id')).toBe('exhibit-1');
        expect(target.searchParams.has('timeline_id')).toBe(false);
    });

    test.each(OLD_ITEM_ADDRESSES)('%s sends staff to the Timeline page', async (address) => {
        const response = await request(dashboard_app())
            .get(`${APP_PATH}${address}?exhibit_id=exhibit-1&timeline_id=timeline-1&item_id=item-1`);

        expect(response.status).toBe(302);
        expect(response.headers.location).toBe(`${TIMELINE_PAGE}?exhibit_id=exhibit-1&timeline_id=timeline-1`);
    });

    test.each([
        ['/items/vertical-timeline/edit'],
        ['/items/vertical-timeline/details']
    ])('%s sends staff to the Timeline page', async (address) => {
        const response = await request(dashboard_app())
            .get(`${APP_PATH}${address}?exhibit_id=exhibit-1&item_id=timeline-1`);

        expect(response.status).toBe(302);
        expect(response.headers.location).toBe(`${TIMELINE_PAGE}?exhibit_id=exhibit-1&timeline_id=timeline-1`);
    });
});
