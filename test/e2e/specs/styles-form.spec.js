'use strict';

const { test, expect } = require('@playwright/test');
const { seedAuth } = require('../fixtures/auth');
const {
    stubDashboardDeps,
    exhibitFixture,
} = require('../fixtures/api-stubs');

const APP_PATH = process.env.APP_PATH || '/exhibits-dashboard';
const EXHIBIT_UUID = '550e8400-e29b-41d4-a716-446655440000';

/*
 * Fills every empty style field inside the exhibit-styles partial so
 * exhibitsStylesModule.validate_required() passes: selects get their
 * first non-empty option, everything else gets a type-appropriate value.
 */
async function fill_required_style_fields(page) {
    await page.evaluate(() => {
        const sections = ['introduction', 'navigation', 'heading1', 'subheading1', 'accent1', 'item1'];
        const suffixes = [
            '-background-color', '-font-color', '-accent-color', '-font-size',
            '-font', '-margins', '-text-align',
        ];
        for (const section of sections) {
            for (const suffix of suffixes) {
                const el = document.getElementById(section + suffix);
                if (!el || el.value.trim() !== '') continue;
                if (el.tagName === 'SELECT') {
                    const option = Array.from(el.options).find((o) => o.value.trim() !== '');
                    if (option) el.value = option.value;
                } else if (suffix.includes('color')) {
                    el.value = '#336699';
                } else if (suffix === '-font-size') {
                    el.value = '16';
                } else {
                    el.value = 'test-value';
                }
            }
        }
    });
}

test.describe('Exhibit styles form page (exhibits.styles.form.module.js)', () => {
    let recordState;

    test.beforeEach(async ({ page }) => {
        await seedAuth(page);
        recordState = await stubDashboardDeps(page, {
            exhibit: { record: exhibitFixture({ uuid: EXHIBIT_UUID, title: 'Styled exhibit' }) },
        });
    });

    test('renders the styles form with Save and Cancel wired', async ({ page }) => {
        await page.goto(`${APP_PATH}/styles?exhibit_id=${EXHIBIT_UUID}`);

        await expect(page.locator('#exhibit-submit-card')).toBeVisible();
        await expect(page.locator('#save-exhibit-btn')).toBeEnabled();
        await expect(page.locator('#cancel-exhibit-btn')).toBeEnabled();
        await expect(page.locator('#exhibit-title')).toContainText('Styled exhibit');
    });

    test('Save blocks with a required-fields warning when style fields are empty', async ({ page }) => {
        await page.goto(`${APP_PATH}/styles?exhibit_id=${EXHIBIT_UUID}`);
        await expect(page.locator('#exhibit-submit-card')).toBeVisible();

        await page.click('#save-exhibit-btn');

        await expect(page.locator('#message'))
            .toContainText('Please complete all required style fields');
        expect(recordState.updateCount).toBe(0);
    });

    test('Save PUTs the styles payload once required fields are filled', async ({ page }) => {
        await page.goto(`${APP_PATH}/styles?exhibit_id=${EXHIBIT_UUID}`);
        await expect(page.locator('#exhibit-submit-card')).toBeVisible();

        await fill_required_style_fields(page);
        await page.click('#save-exhibit-btn');

        await expect(page.locator('#message'))
            .toContainText('Exhibit styles updated successfully');
        expect(recordState.updateCount).toBe(1);
        expect(recordState.lastUpdatePayload).toHaveProperty('styles');
        expect(recordState.lastUpdatePayload.styles).not.toBeNull();
    });

    async function load_saved_styles(page, navigation) {
        recordState = await stubDashboardDeps(page, {
            exhibit: {
                record: exhibitFixture({
                    uuid: EXHIBIT_UUID,
                    title: 'Styled exhibit',
                    styles: {
                        exhibit: {
                            introduction: { backgroundColor: '#ffffff', color: '#000000', fontSize: '20px', fontFamily: 'Arial' },
                            navigation,
                            heading1: { backgroundColor: '#ffffff', color: '#000000', fontSize: '47px', fontFamily: 'Arial' },
                            subheading1: { backgroundColor: '#ffffff', color: '#000000', fontSize: '28px', fontFamily: 'Arial' },
                            accent1: { backgroundColor: '#ffffff', accentColor: '#cc0000', color: '#000000' },
                            item1: { backgroundColor: '#ffffff', color: '#000000', fontSize: '18px', fontFamily: 'Arial' },
                            item2: { backgroundColor: '#eeeeee', color: '#111111', fontSize: '24px', fontFamily: 'Arial' },
                        },
                    },
                }),
            },
        });
    }

    async function saved_styles_payload() {
        const saved = recordState.lastUpdatePayload.styles;
        return typeof saved === 'string' ? JSON.parse(saved) : saved;
    }

    test('keeps saved font sizes that fall outside the dropdown range', async ({ page }) => {
        await load_saved_styles(page, { backgroundColor: '#ffffff', color: '#000000' });

        await page.goto(`${APP_PATH}/styles?exhibit_id=${EXHIBIT_UUID}`);
        await expect(page.locator('#exhibit-submit-card')).toBeVisible();

        await expect(page.locator('#heading1-font-size')).toHaveValue('47');
        await expect(page.locator('#item2-font-size')).toHaveValue('24');
        await expect(page.locator('#introduction-font-size')).toHaveValue('20');

        await page.click('#save-exhibit-btn');

        await expect(page.locator('#message'))
            .toContainText('Exhibit styles updated successfully');
        expect(recordState.updateCount).toBe(1);

        const styles = await saved_styles_payload();

        expect(styles.exhibit.heading1.fontSize).toBe('47px');
        expect(styles.exhibit.item2.fontSize).toBe('24px');
        expect(styles.exhibit.introduction.fontSize).toBe('20px');
    });

    test('saves optional presets nobody filled in as blank, so they are not offered as style choices', async ({ page }) => {
        await load_saved_styles(page, { backgroundColor: '#ffffff', color: '#000000' });

        await page.goto(`${APP_PATH}/styles?exhibit_id=${EXHIBIT_UUID}`);
        await expect(page.locator('#exhibit-submit-card')).toBeVisible();
        await expect(page.locator('#heading2-font-size')).toHaveValue('36');
        await expect(page.locator('#item3-font')).toHaveValue('Neue Haas Unica W1G');

        await page.click('#save-exhibit-btn');

        await expect(page.locator('#message'))
            .toContainText('Exhibit styles updated successfully');

        const styles = await saved_styles_payload();

        for (const key of ['heading2', 'heading3', 'subheading2', 'subheading3', 'item3', 'item4', 'accent2', 'accent3', 'accent4']) {
            expect(Object.values(styles.exhibit[key]).every(value => value === ''), key).toBe(true);
        }

        expect(styles.exhibit.item2).toMatchObject({
            backgroundColor: '#eeeeee',
            color: '#111111',
            fontSize: '24px',
            fontFamily: 'Arial',
        });
        expect(styles.exhibit.heading1.fontSize).toBe('47px');
    });

    test('keeps the saved navigation font, which the form has no field for', async ({ page }) => {
        await load_saved_styles(page, { backgroundColor: '#222222', color: '#dddddd', fontFamily: 'Georgia', fontSize: '16px' });

        await page.goto(`${APP_PATH}/styles?exhibit_id=${EXHIBIT_UUID}`);
        await expect(page.locator('#exhibit-submit-card')).toBeVisible();
        await expect(page.locator('#navigation-background-color')).toHaveValue('#222222');
        await expect(page.locator('#navigation-font')).toHaveCount(0);
        await expect(page.locator('#navigation-font-size')).toHaveCount(0);

        await page.click('#save-exhibit-btn');

        await expect(page.locator('#message'))
            .toContainText('Exhibit styles updated successfully');
        expect(recordState.updateCount).toBe(1);

        const styles = await saved_styles_payload();

        expect(styles.exhibit.navigation).toMatchObject({
            backgroundColor: '#222222',
            color: '#dddddd',
            fontFamily: 'Georgia',
            fontSize: '16px',
        });
    });

    test('Cancel navigates to the exhibit details page', async ({ page }) => {
        await page.goto(`${APP_PATH}/styles?exhibit_id=${EXHIBIT_UUID}`);
        await expect(page.locator('#exhibit-submit-card')).toBeVisible();

        await page.click('#cancel-exhibit-btn');

        await page.waitForURL(
            new RegExp(`${APP_PATH}/exhibits/exhibit/details\\?exhibit_id=${EXHIBIT_UUID}`),
            { waitUntil: 'commit' }
        );
    });
});
