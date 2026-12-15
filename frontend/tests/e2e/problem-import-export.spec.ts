import { expect, test } from '@playwright/test';

const apiBase = process.env.API_BASE_URL ?? 'http://127.0.0.1:8000/api/v1';
const learnBase = process.env.LEARN_BASE_URL ?? 'http://127.0.0.1:3000';
const studioBase = process.env.STUDIO_BASE_URL ?? 'http://127.0.0.1:3001';

test('author can bulk import mixed-type JSON drafts via summary table and View modal without exposing them publicly', async ({
  page,
  request,
}) => {
  const tplResp = await request.get(`${apiBase}/author/problems/import-template`);
  expect(tplResp.ok()).toBeTruthy();
  const template = (await tplResp.json()) as {
    schema_version: string;
    problems: Array<Record<string, unknown>>;
  };

  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const validQuiz = { ...template.problems[0], slug: `e2e-import-quiz-${suffix}` };
  const validCode = { ...template.problems[4], slug: `e2e-import-code-${suffix}` };
  const brokenItem = {
    ...template.problems[2],
    slug: `e2e-import-broken-${suffix}`,
    scoring: {
      ...(template.problems[2]?.scoring as Record<string, unknown>),
      components: [{ method: 'EXACT_MATCH', weight: '0.5', configuration: null }],
    },
  };

  const uploadBundle = {
    schema_version: '1.0',
    problems: [validQuiz, validCode, brokenItem],
  };

  await page.goto(`${studioBase}/author/problems`);
  await page.getByRole('button', { name: /Create problem/ }).click();
  await page.getByRole('menuitem', { name: 'Import from JSON' }).click();
  const importDialog = page.getByRole('dialog', { name: 'Import problems from JSON' });
  await expect(importDialog).toBeVisible();

  await importDialog.getByLabel('Choose JSON file').setInputFiles({
    name: `mixed-batch-${suffix}.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(uploadBundle), 'utf-8'),
  });

  await expect(importDialog.getByRole('button', { name: 'Import 2 drafts' })).toBeVisible();

  // Error item checkbox is disabled and column 3 displays the error summary
  const rows = importDialog.getByRole('row');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(3).getByRole('checkbox')).toBeDisabled();
  await expect(rows.nth(3)).toContainText('Error (1)');

  // View modal works on valid row as well as error row
  await rows.nth(1).getByRole('button', { name: /View problem 1/ }).click();
  const validDetailDialog = page.getByRole('dialog', { name: /Template: Single-Choice Confusion Matrix/ });
  await expect(validDetailDialog).toBeVisible();
  await validDetailDialog.getByRole('button', { name: 'Close problem details' }).click();

  await rows.nth(3).getByRole('button', { name: /View problem 3/ }).click();
  const errorDetailDialog = page.getByRole('dialog', { name: /Template: Numeric Precision Calculation/ });
  await expect(errorDetailDialog).toContainText('scoring component weights must total exactly 1.0');
  await page.keyboard.press('Escape');

  // Commit the 2 valid drafts
  await importDialog.getByRole('button', { name: 'Import 2 drafts' }).click();
  await expect(importDialog.getByText('Imported 2 drafts successfully.')).toBeVisible();
  await importDialog.getByRole('button', { name: 'Done' }).click();

  // Verify they appear in Studio list
  await expect(page.getByText(`e2e-import-quiz-${suffix}`)).toBeVisible();
  await expect(page.getByText(`e2e-import-code-${suffix}`)).toBeVisible();

  // Verify strict public isolation
  const publicResp = await request.get(`${apiBase}/problems?q=${encodeURIComponent(suffix)}`);
  expect(publicResp.ok()).toBeTruthy();
  const publicBody = (await publicResp.json()) as { total: number };
  expect(publicBody.total).toBe(0);

  await page.goto(`${learnBase}/problems?q=${encodeURIComponent(suffix)}`);
  await expect(page.getByText(`e2e-import-quiz-${suffix}`)).toHaveCount(0);
});
