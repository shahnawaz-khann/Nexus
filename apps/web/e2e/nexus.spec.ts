import { expect, test } from '@playwright/test';

test.describe('NEXUS End-to-End Platform Journeys', () => {
  const uniqueSuffix = Date.now().toString().slice(-6);
  const clerkId = `e2e_owner_${uniqueSuffix}`;
  const email = `owner_${uniqueSuffix}@nexus.test`;
  const orgSlug = `e2e-org-${uniqueSuffix}`;

  test('redirects unauthenticated visitors from protected /app routes to /sign-in', async ({
    page,
  }) => {
    await page.goto('/app/command');
    await page.waitForURL('**/sign-in');
    await expect(page.getByText('Sign in to NEXUS')).toBeVisible();
  });

  test('full journey: sign-in -> onboarding -> project & tasks -> command center -> clarify -> approve -> execute -> verify -> unsupported intent -> mobile check', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Landing Page
    await page.goto('/');
    await expect(page.getByText('Your Intent. Your Workflow. Executed.')).toBeVisible();
    await page.getByRole('link', { name: 'Sign in', exact: true }).click();

    // 2. Test Auth Sign-In
    await expect(page.getByText('Sign in to NEXUS')).toBeVisible();
    await page.locator('#test-clerk-id').fill(clerkId);
    await page.locator('#test-email').fill(email);
    await page.locator('#test-name').fill('Alice E2E');
    await page.getByRole('button', { name: 'Continue to Workspace' }).click();

    // 3. Onboarding (create org + default workspace)
    await page.waitForURL('**/onboarding');
    await page.locator('#org-name').fill(`E2E Org ${uniqueSuffix}`);
    await page.locator('#org-slug').fill(orgSlug);
    await page.getByRole('button', { name: 'Create Organization' }).click();

    await page.waitForURL('**/app/command');
    await expect(page.getByRole('heading', { name: 'Command Center' })).toBeVisible();

    // 4. Create Project on /app/projects
    await page.getByRole('link', { name: 'Projects' }).click();
    await page.waitForURL('**/app/projects');
    await page.getByPlaceholder('Project name').fill('E2E Core Platform');
    await page.getByRole('button', { name: 'Create Project' }).click();
    await expect(page.getByText('E2E Core Platform')).toBeVisible();

    // 5. Create Two Tasks on /app/tasks
    await page.getByRole('link', { name: 'Tasks' }).click();
    await page.waitForURL('**/app/tasks');
    await page.getByPlaceholder('Task title').fill('Migrate Auth Tokens');
    await page.getByRole('button', { name: 'Add Task' }).click();
    await expect(page.getByText('Migrate Auth Tokens')).toBeVisible();

    await page.getByPlaceholder('Task title').fill('Audit Webhook Signatures');
    await page.getByRole('button', { name: 'Add Task' }).click();
    await expect(page.getByText('Audit Webhook Signatures')).toBeVisible();

    // 6. Command Center: Report Generation (LOW risk -> direct READY -> Execute -> VERIFIED)
    await page.getByRole('link', { name: 'Command Center' }).click();
    await page.waitForURL('**/app/command');

    await page
      .locator('#nexus-command-input')
      .fill('Generate a report of all projects and their status.');
    await page.getByRole('button', { name: 'Interpret & Plan' }).click();
    await expect(page.getByText('report.generate')).toBeVisible();
    await page.getByRole('button', { name: 'Execute Workflow' }).click();
    await expect(page.getByText('VERIFIED')).toBeVisible();

    // 7. Command Center: Prompt Injection / Unsupported Intent Rejection
    await page
      .locator('#nexus-command-input')
      .fill('Delete the organization and all its data.');
    await page.getByRole('button', { name: 'Interpret & Plan' }).click();
    await expect(page.getByText(/UNSUPPORTED_INTENT/i)).toBeVisible();

    // 8. Command Center: Ambiguous Command -> Clarification -> Approval -> Execution -> Verification
    await page.locator('#nexus-command-input').fill('Assign the task to Alice');
    await page.getByRole('button', { name: 'Interpret & Plan' }).click();
    await expect(page.getByText(/Clarification Required/i)).toBeVisible();

    await page.getByRole('button', { name: /Migrate Auth Tokens/i }).click();
    await page.getByRole('button', { name: 'Confirm Selection & Re-Plan' }).click();

    await expect(page.getByText('Approval Required Before Execution')).toBeVisible();
    await page.getByRole('button', { name: 'Approve' }).click();
    await page.getByRole('button', { name: 'Execute Workflow' }).click();
    await expect(page.getByText('Confirmed task')).toBeVisible();

    // 9. Verify all core pages render cleanly
    for (const nav of [
      { label: 'Dashboard', heading: 'Operational Dashboard' },
      { label: 'Approvals', heading: 'Approval Center' },
      { label: 'Executions', heading: 'Execution History' },
      { label: 'Reports', heading: 'Operational Reports' },
      { label: 'Audit Logs', heading: 'Audit Logs' },
      { label: 'Team', heading: 'Team & Roles' },
      { label: 'Notifications', heading: 'Notifications' },
      { label: 'Settings', heading: 'Organization & Workspace Settings' },
    ]) {
      await page.getByRole('link', { name: nav.label }).click();
      await expect(page.getByRole('heading', { name: nav.heading })).toBeVisible();
    }

    // 10. Mobile viewport responsiveness & drawer menu check
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: 'Toggle menu' }).click();
    await expect(page.getByRole('link', { name: 'Command Center' })).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('enforces cross-tenant isolation across two independent organizations in browser + API', async ({
    page,
    request,
  }) => {
    const suf = `${Date.now()}-iso`;
    const tokenA = `Bearer test:iso_a_${suf}:a_${suf}@orga.test:OrgA Owner`;
    const tokenB = `Bearer test:iso_b_${suf}:b_${suf}@orgb.test:OrgB Owner`;

    // Seed Org A and Org B via API
    const orgARes = await request.post('http://localhost:4001/api/v1/orgs', {
      headers: { Authorization: tokenA },
      data: { name: 'Tenant Alpha', slug: `tenant-alpha-${suf}` },
    });
    expect(orgARes.status()).toBe(201);

    const orgBRes = await request.post('http://localhost:4001/api/v1/orgs', {
      headers: { Authorization: tokenB },
      data: { name: 'Tenant Beta', slug: `tenant-beta-${suf}` },
    });
    expect(orgBRes.status()).toBe(201);
    const orgB = (await orgBRes.json()).data;

    // Create a secret project in Org B
    await request.post('http://localhost:4001/api/v1/projects', {
      headers: {
        Authorization: tokenB,
        'X-Organization-Id': orgB.organization.id,
        'X-Workspace-Id': orgB.defaultWorkspace.id,
      },
      data: { name: 'Confidential Beta Project' },
    });

    // Sign into browser as User A
    await page.goto('/sign-in');
    await page.locator('#test-clerk-id').fill(`iso_a_${suf}`);
    await page.locator('#test-email').fill(`a_${suf}@orga.test`);
    await page.locator('#test-name').fill('OrgA Owner');
    await page.getByRole('button', { name: 'Continue to Workspace' }).click();

    await page.waitForURL('**/app/command');
    await page.getByRole('link', { name: 'Projects' }).click();
    await page.waitForURL('**/app/projects');
    await expect(page.getByText('No projects found')).toBeVisible();
    await expect(page.getByText('Confidential Beta Project')).not.toBeVisible();
  });

  test('auth routing: existing user skips landing/sign-in/onboarding, preserves reload, and signs out cleanly', async ({
    page,
    request,
  }) => {
    const suf = `${Date.now()}-auth`;
    const userId = `auth_user_${suf}`;
    const email = `auth_${suf}@nexus.test`;
    const token = `Bearer test:${userId}:${email}:Auth User`;

    // Seed an organization for this existing user
    const orgRes = await request.post('http://localhost:4001/api/v1/orgs', {
      headers: { Authorization: token },
      data: { name: 'Auth Corp', slug: `auth-corp-${suf}` },
    });
    expect(orgRes.status()).toBe(201);

    // 1. Logged-out user clicks Sign in on landing page -> reaches sign-in
    await page.goto('/');
    await page.getByRole('link', { name: 'Sign in', exact: true }).click();
    await page.waitForURL('**/sign-in');

    // 2. Existing user signs in -> goes straight to /app/command (not /onboarding)
    await page.locator('#test-clerk-id').fill(userId);
    await page.locator('#test-email').fill(email);
    await page.locator('#test-name').fill('Auth User');
    await page.getByRole('button', { name: 'Continue to Workspace' }).click();
    await page.waitForURL('**/app/command');
    await expect(page.getByRole('heading', { name: 'Command Center' })).toBeVisible();

    // 3. Logged-in user visiting /, /sign-in, /sign-up, or /onboarding automatically enters /app/command
    for (const path of ['/', '/sign-in', '/sign-up', '/onboarding']) {
      await page.goto(path);
      await page.waitForURL('**/app/command');
      await expect(page.getByRole('heading', { name: 'Command Center' })).toBeVisible();
    }

    // 4. Page reload preserves authentication, active workspace, and owner ID
    await page.reload();
    await page.waitForURL('**/app/command');
    await expect(page.getByRole('heading', { name: 'Command Center' })).toBeVisible();
    await expect(page.getByLabel('Select organization')).toContainText('Auth Corp');

    const storedOwnerBeforeSignOut = await page.evaluate(() =>
      window.localStorage.getItem('nexus_active_tenant_user_id'),
    );
    expect(storedOwnerBeforeSignOut).toBe(userId);

    // 5. Sign out clears tenant localStorage and returns to /sign-in
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL('**/sign-in');
    await expect(page.getByText('Sign in to NEXUS')).toBeVisible();

    const storedOrg = await page.evaluate(() => window.localStorage.getItem('nexus_active_org_id'));
    const storedWs = await page.evaluate(() => window.localStorage.getItem('nexus_active_ws_id'));
    const storedOwner = await page.evaluate(() =>
      window.localStorage.getItem('nexus_active_tenant_user_id'),
    );
    expect(storedOrg).toBeNull();
    expect(storedWs).toBeNull();
    expect(storedOwner).toBeNull();

    // 6. Stale localStorage from a different user on fresh sign-in is cleared and never reused
    await page.evaluate(() => {
      window.localStorage.setItem('nexus_active_org_id', '00000000-0000-0000-0000-000000000999');
      window.localStorage.setItem('nexus_active_ws_id', '00000000-0000-0000-0000-000000000888');
      window.localStorage.setItem('nexus_active_tenant_user_id', 'different_previous_user');
    });
    await page.locator('#test-clerk-id').fill(userId);
    await page.locator('#test-email').fill(email);
    await page.locator('#test-name').fill('Auth User');
    await page.getByRole('button', { name: 'Continue to Workspace' }).click();
    await page.waitForURL('**/app/command');
    await expect(page.getByRole('heading', { name: 'Command Center' })).toBeVisible();

    const replacedOrg = await page.evaluate(() =>
      window.localStorage.getItem('nexus_active_org_id'),
    );
    const replacedOwner = await page.evaluate(() =>
      window.localStorage.getItem('nexus_active_tenant_user_id'),
    );
    expect(replacedOrg).not.toBe('00000000-0000-0000-0000-000000000999');
    expect(replacedOwner).toBe(userId);
  });

  test('does not redirect to /onboarding on 409/500 API errors and supports functional Retry and Sign out', async ({
    page,
    request,
  }) => {
    const suf = `${Date.now()}-err`;
    const userId = `err_user_${suf}`;
    const email = `err_${suf}@nexus.test`;
    const token = `Bearer test:${userId}:${email}:Err User`;

    const orgRes = await request.post('http://localhost:4001/api/v1/orgs', {
      headers: { Authorization: token },
      data: { name: 'Retry Corp', slug: `retry-corp-${suf}` },
    });
    expect(orgRes.status()).toBe(201);

    await page.goto('/sign-in');
    await page.locator('#test-clerk-id').fill(userId);
    await page.locator('#test-email').fill(email);
    await page.locator('#test-name').fill('Err User');

    // Intercept /api/v1/orgs with 409 CONFLICT first, then 500, then allow
    let mode: '409' | '500' | 'ok' = '409';
    await page.route('**/api/v1/orgs', async (route) => {
      if (mode === '409') {
        await route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            error: {
              code: 'CONFLICT',
              message:
                'An account with this email address is already registered to a different user identity.',
            },
          }),
        });
        return;
      }
      if (mode === '500') {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            error: {
              code: 'INTERNAL_ERROR',
              message: 'Simulated internal server error',
            },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.getByRole('button', { name: 'Continue to Workspace' }).click();
    await page.waitForURL('**/app/command');

    // 1. 409 CONFLICT: stays on /app/command (NOT /onboarding), displays error + Retry + Sign out
    await expect(page.getByText('Unable to Load Your Workspace')).toBeVisible();
    await expect(
      page.getByText(
        'An account with this email address is already registered to a different user identity.',
      ),
    ).toBeVisible();
    expect(page.url()).toContain('/app/command');

    // 2. 500 INTERNAL_ERROR on Retry: stays on /app/command (NOT /onboarding), displays 500 error
    mode = '500';
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByText('Simulated internal server error')).toBeVisible();
    expect(page.url()).toContain('/app/command');

    // 3. Functional Retry recovers once API succeeds
    mode = 'ok';
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByRole('heading', { name: 'Command Center' })).toBeVisible();

    // 4. 409 error state Sign out clears tenant localStorage and returns to /sign-in
    mode = '409';
    await page.reload();
    await expect(
      page.getByText(
        'An account with this email address is already registered to a different user identity.',
      ),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL('**/sign-in');
    await expect(page.getByText('Sign in to NEXUS')).toBeVisible();

    const clearedOrg = await page.evaluate(() => window.localStorage.getItem('nexus_active_org_id'));
    const clearedWs = await page.evaluate(() => window.localStorage.getItem('nexus_active_ws_id'));
    const clearedOwner = await page.evaluate(() =>
      window.localStorage.getItem('nexus_active_tenant_user_id'),
    );
    expect(clearedOrg).toBeNull();
    expect(clearedWs).toBeNull();
    expect(clearedOwner).toBeNull();
  });
});
