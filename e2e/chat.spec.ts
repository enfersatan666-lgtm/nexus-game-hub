import { test, expect } from './fixtures/mockBackend';

test.describe('chat', () => {
  test('switching channels 12 times keeps ONE message list and no duplicate-key warning', async ({ page, backend, consoleErrors }) => {
    await backend.openApp();
    const log = page.getByRole('log');
    await expect(log).toHaveCount(1);

    for (let i = 0; i < 6; i++) {
      await backend.channelLink('general').click();
      await backend.channelLink('announcements').click();
    }
    await expect(page.getByRole('log')).toHaveCount(1);
    await expect(page.getByRole('log')).toHaveAttribute('aria-label', 'Messages in #announcements');

    // React only logs key warnings in development builds; in this production build the duplicated list itself
    // (role=log count above) is what exposes the bug. The check below guards dev-mode runs of the suite.
    const keyWarnings = consoleErrors.filter(e => /same key|unique "key"|Encountered two children/i.test(e));
    expect(keyWarnings).toEqual([]);
    expect(consoleErrors.filter(e => e.startsWith('pageerror'))).toEqual([]);
  });

  test('groups same-author messages sent within 5 minutes', async ({ page, backend }) => {
    await backend.openApp();
    await expect(page.locator('#message-m4')).toBeVisible();
    // m1 opens a group, m2 (1 min later) continues it, m3 (10 min later) starts a new one, m4 is another author.
    await expect(page.locator('#message-m1')).toHaveAttribute('data-grouped', 'false');
    await expect(page.locator('#message-m2')).toHaveAttribute('data-grouped', 'true');
    await expect(page.locator('#message-m3')).toHaveAttribute('data-grouped', 'false');
    await expect(page.locator('#message-m4')).toHaveAttribute('data-grouped', 'false');
  });

  test('Ctrl+K opens and closes the search dialog', async ({ page, backend }) => {
    await backend.openApp();
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Find a channel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('a failing messages request shows a friendly error and Retry recovers', async ({ page, backend }) => {
    backend.failMessages = true;
    await backend.openApp();
    const panel = page.getByTestId('retry-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('We could not load the messages');
    await expect(page.locator('#message-m1')).toHaveCount(0);

    backend.failMessages = false;
    await panel.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByTestId('retry-panel')).toHaveCount(0);
    await expect(page.locator('#message-m1')).toBeVisible();
  });
});

test.describe('type to focus', () => {
  test('typing right after clicking a channel writes into the composer; a search field keeps its own keys', async ({ page, backend }) => {
    await backend.openApp();
    await backend.channelLink('announcements').click();
    await page.keyboard.type('hello');
    await expect(page.locator('textarea').first()).toHaveValue('hello');

    await page.locator('textarea').first().fill('');
    await page.getByPlaceholder('Search channels').first().click();
    await page.keyboard.type('zz');
    await expect(page.locator('textarea').first()).toHaveValue('');
  });
});
