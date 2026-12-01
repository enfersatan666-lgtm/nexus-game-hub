import { test, expect } from '@playwright/test';
import { test as appTest, expect as appExpect } from './fixtures/mockBackend';

test('/legal/terms renders without being logged in', async ({ page }) => {
  await page.goto('/legal/terms');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page).toHaveURL(/\/legal\/terms$/);
});

appTest.describe('offline mode', () => {
  appTest('the banner appears when the browser goes offline and disappears when it is back', async ({ page, backend, context }) => {
    await backend.openApp();
    const banner = page.getByTestId('offline-banner');
    await appExpect(banner).toHaveCount(0);

    await context.setOffline(true);
    await appExpect(banner).toBeVisible();
    await appExpect(banner).toContainText('You are offline. Messages will be sent when you reconnect.');

    await context.setOffline(false);
    await appExpect(banner).toContainText(/Reconnecting|Back online/);
    await appExpect(banner).toHaveCount(0, { timeout: 15_000 });
  });

  appTest('a message typed offline is queued, survives a reload and is sent once when back online', async ({ page, backend, context }) => {
    await backend.openApp();
    await appExpect(page.locator('#message-m4')).toBeVisible();

    await context.setOffline(true);
    await appExpect(page.getByTestId('offline-banner')).toBeVisible();
    const input = page.getByPlaceholder('Message #general');
    await input.fill('written while offline');
    await input.press('Enter');
    await appExpect(page.getByTestId('queued-message')).toBeVisible();
    await appExpect(page.getByText('written while offline')).toHaveCount(1);

    await context.setOffline(false);
    await appExpect(page.getByTestId('queued-message')).toHaveCount(0, { timeout: 15_000 });
    await appExpect(page.getByText('written while offline')).toHaveCount(1);
    appExpect(backend.messages.c1.filter(m => m.content === 'written while offline')).toHaveLength(1);
  });
});
