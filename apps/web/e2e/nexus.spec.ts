import { expect, test } from '@playwright/test';

test.describe('NEXUS End-to-End Platform Journeys', () => {
  const uniqueSuffix = Date.now().toString().slice(-6);
  const clerkId = `e2e_owner_${uniqueSuffix}`;
  const email = `owner_${uniqueSuffix}@nexus.test`;
  const orgSlug = `e2e-org-${uniqueSuffix}`;

  test('full journey: sign-in -> onboarding -> project & tasks -> command center -> clarify -> approve -> execute -> verify -> audit & reports', async ({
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

    // 5. Create Two Tasks on /app/tasks (triggers ambiguity on generic "Assign the task to Alice")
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

    await page.locator('#nexus-command-input').fill('Generate a report of all projects and their status.');
    await page.getByRole('button', { name: 'Interpret & Plan' }).click();
    await expect(page.getByText('report.generate')).toBeVisible();
    await page.getByRole('button', { name: 'Execute Workflow' }).click();
    await expect(page.getByText('VERIFIED')).toBeVisible();

    // 7. Command Center: Ambiguous Command -> Clarification -> Approval -> Execution -> Verification
    await page.locator('#nexus-command-input').fill('Assign the task to Alice');
    await page.getByRole('button', { name: 'Interpret & Plan' }).click();
    await expect(page.getByText(/Clarification Required/i)).toBeVisible();

    await page.getByRole('button', { name: /Migrate Auth Tokens/i }).click();
    await page.getByRole('button', { name: 'Confirm Selection & Re-Plan' }).click();

    await expect(page.getByText('Approval Required Before Execution')).toBeVisible();
    await page.getByRole('button', { name: 'Approve' }).click();
    await page.getByRole('button', { name: 'Execute Workflow' }).click();
    await expect(page.getByText('Confirmed task')).toBeVisible();

    // 8. Verify Dashboard, Approvals, Executions, Reports, Audit Logs, Team, Settings, Notifications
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

    expect(pageErrors).toEqual([]);
  });
});
