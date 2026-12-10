import { expect, test } from 'playwright/test';

test('首次登录前不请求受保护的用户偏好', async ({ page }) => {
  const preferencesRequests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/preferences') {
      preferencesRequests.push(new URL(page.url()).pathname);
    }
  });

  await page.goto('/login');
  await page.getByLabel('用户名').fill('admin');
  await page.getByLabel('密码').fill('changeme');

  const preferencesResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/preferences' && response.ok(),
  );
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page).toHaveURL('/');
  await preferencesResponse;

  expect(preferencesRequests).not.toContain('/login');
  await expect(page).toHaveURL('/');
});
