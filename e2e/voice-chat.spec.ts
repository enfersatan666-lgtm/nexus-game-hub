import { test, expect } from './fixtures/mockBackend';

// Real WebRTC cannot run against the mock backend: these tests never join a call.
test.describe('voice channel text chat', () => {
  test('hover reveals "Open text chat"; clicking it shows the chat with the Join banner and does not join', async ({ page, backend }) => {
    await backend.openApp();
    const row = page.locator('aside').getByRole('button', { name: /General Voice/ });
    const actions = page.getByTestId('voice-row-actions-General Voice');
    await expect(actions).toHaveCSS('opacity', '0');

    await row.hover();
    await expect(actions).toHaveCSS('opacity', '1');
    await actions.getByRole('button', { name: 'Open text chat' }).click();

    const banner = page.getByTestId('voice-banner');
    await expect(banner).toContainText('Voice channel — 0 in call');
    await expect(banner.getByRole('button', { name: 'Join voice' })).toBeEnabled(); // waits for permissions
    await expect(page.getByRole('log')).toHaveAttribute('aria-label', 'Messages in General Voice');
    await expect(page.getByRole('heading', { name: 'Text chat for General Voice' })).toBeVisible();
    await expect(page.getByPlaceholder('Message General Voice')).toBeVisible();

    // not connected: no call panel, no "Voice connected" sidebar banner, no Call/Chat toggle
    await expect(page.getByText('Voice connected')).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Call or chat view' })).toHaveCount(0);
    await expect(banner.getByText('You are in this call')).toHaveCount(0);
  });

  test('the voice channel header uses the speaker icon instead of #', async ({ page, backend }) => {
    await backend.openApp();
    await page.locator('aside').getByRole('button', { name: /General Voice/ }).hover();
    await page.getByTestId('voice-row-actions-General Voice').getByRole('button', { name: 'Open text chat' }).click();

    const header = page.locator('header').first();
    await expect(header.getByRole('heading', { name: 'General Voice' })).toBeVisible();
    await expect(header.locator('svg.lucide-volume2')).toHaveCount(1);
    await expect(header.locator('svg.lucide-hash')).toHaveCount(0);

    // a text channel keeps the hash
    await backend.channelLink('general').click();
    await expect(page.locator('header').first().locator('svg.lucide-hash')).toHaveCount(1);
    await expect(page.getByTestId('voice-banner')).toHaveCount(0);
  });

  test('keyboard focus on the voice row reveals both labelled buttons', async ({ page, backend }) => {
    await backend.openApp();
    const row = page.locator('aside').getByRole('button', { name: /General Voice/ });
    const actions = page.getByTestId('voice-row-actions-General Voice');
    await expect(row).toBeEnabled(); // permissions resolved (a disabled row cannot take focus)
    await expect(actions).toHaveCSS('opacity', '0');

    await row.focus();
    await expect(actions).toHaveCSS('opacity', '1');
    await expect(actions.getByRole('button', { name: 'Join voice' })).toBeVisible();

    await page.keyboard.press('Tab');
    await expect(actions.getByRole('button', { name: 'Open text chat' })).toBeFocused();
    await expect(actions).toHaveCSS('opacity', '1');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('voice-banner')).toBeVisible();
  });
});
