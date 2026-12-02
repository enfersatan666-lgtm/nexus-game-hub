import { test, expect, USER_EMAIL } from './fixtures/mockBackend';

test.describe('user settings', () => {
  test('opens every tab, masks the email by default and Reveal shows it', async ({ page, backend }) => {
    await backend.openApp();
    await page.getByTitle('User settings').click();
    const dialog = page.getByRole('dialog', { name: 'User settings' });
    await expect(dialog).toBeVisible();

    for (const [label, panel] of [['Profile', 'profile'], ['Status', 'presence'], ['Notifications', 'notifications'], ['Account', 'account']]) {
      await dialog.getByRole('tab', { name: new RegExp(`^${label}`) }).click();
      await expect(dialog.locator(`#panel-${panel}`)).toBeVisible();
    }

    const email = dialog.locator('#us-email');
    await expect(email).toBeVisible();
    await expect(email).not.toHaveValue(USER_EMAIL);
    await expect(email).toHaveValue(/•/);

    await dialog.getByRole('button', { name: 'Reveal email' }).click();
    await expect(email).toHaveValue(USER_EMAIL);
    await dialog.getByRole('button', { name: 'Hide email' }).click();
    await expect(email).not.toHaveValue(USER_EMAIL);
  });

  test('"Reduce visual effects" adds nexus-lite on <html> and persists after reload', async ({ page, backend }) => {
    await backend.openApp();
    const html = page.locator('html');
    await expect(html).not.toHaveClass(/nexus-lite/);

    await page.getByTitle('User settings').click();
    const dialog = page.getByRole('dialog', { name: 'User settings' });
    await dialog.getByRole('tab', { name: /^Status/ }).click();
    const toggle = dialog.getByRole('switch', { name: 'Reduce visual effects' });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(html).toHaveClass(/nexus-lite/);

    await page.reload();
    await expect(backend.channelLink('announcements')).toBeVisible();
    await expect(html).toHaveClass(/nexus-lite/);

    // And back off
    await page.getByTitle('User settings').click();
    const dialog2 = page.getByRole('dialog', { name: 'User settings' });
    await dialog2.getByRole('tab', { name: /^Status/ }).click();
    await dialog2.getByRole('switch', { name: 'Reduce visual effects' }).click();
    await expect(html).not.toHaveClass(/nexus-lite/);
    await page.reload();
    await expect(html).not.toHaveClass(/nexus-lite/);
  });

  test('copy diagnostic report puts a scrubbed report on the clipboard', async ({ page, backend, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await backend.openApp();
    await page.getByTitle('User settings').click();
    const dialog = page.getByRole('dialog', { name: 'User settings' });
    await dialog.getByRole('tab', { name: /^Account/ }).click();
    await dialog.getByRole('button', { name: 'Copy diagnostic report' }).click();
    await expect(page.getByText('Copied — paste it into the chat')).toBeVisible();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toContain('Nexus diagnostic report');
    expect(text).toContain('Route: /channels');
    expect(text).not.toContain(USER_EMAIL);
  });
});

test.describe('privacy', () => {
  test('"Hide message content" is off by default, persists, and logging out purges unsent drafts', async ({ page, backend }) => {
    await backend.openApp();
    await page.getByTitle('User settings').click();
    const dialog = page.getByRole('dialog', { name: 'User settings' });
    await dialog.getByRole('tab', { name: /^Notifications/ }).click();

    const toggle = dialog.getByRole('switch', { name: 'Hide message content' });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(await page.evaluate(() => localStorage.getItem('nexus:notifications:hide-content'))).toBe('true');

    // A draft left in the outbox (plain text in localStorage) must not survive an explicit log out.
    await page.evaluate(() => localStorage.setItem('nexus:outbox:v1:u1', '[{"clientId":"c","channelId":"x","content":"private draft","createdAt":1}]'));
    await dialog.getByRole('tab', { name: /^Account/ }).click();
    await dialog.getByRole('button', { name: 'Log out' }).first().click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('nexus:outbox:v1:u1'))).toBeNull();
    // device preferences stay
    expect(await page.evaluate(() => localStorage.getItem('nexus:notifications:hide-content'))).toBe('true');
  });
});
