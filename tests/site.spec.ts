import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const pages = ['/', '/work/', '/work/shellbench/', '/work/shellform/', '/work/shelllab/', '/work/stress-line-ribs/', '/work/seismic-shell-floors/', '/work/diaphragm-rom/', '/work/canopy-carbon/', '/work/chassis-plate/', '/research/', '/publications/', '/about/', '/education/', '/cv/', '/contact/'];

for (const path of pages) {
  test(`${path} has no WCAG A/AA violations`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.goto(path);
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { if (d instanceof HTMLDetailsElement) d.open = true; }));
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });
}

// Do not store a private name, phone number, grade, or a hash or encoding of one in this file.
// This repository is public. A short value can be recovered from either.
const PRIVATE_TEXT = [/\bGPA\b/i, /weighted average/i, /\+\d[\d\s().-]{6,}\d/, /\b\d{10,}\b/];

test('no visible draft markers or private details', async ({ page }) => {
  test.setTimeout(90_000);
  for (const path of pages) {
    await page.goto(path);
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { if (d instanceof HTMLDetailsElement) d.open = true; }));
    const text = await page.locator('body').innerText();
    expect(text, path).not.toMatch(/\bTODO\b|\bDRAFT\b|lorem ipsum/);
    for (const pattern of PRIVATE_TEXT) expect(text, path).not.toMatch(pattern);
  }
});

test('mobile menu opens and closes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/');
  const btn = page.locator('.menu-toggle');
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await btn.click();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#site-drawer nav a')).toHaveCount(5);
  await page.keyboard.press('Escape');
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
});

test('homepage stays inside the viewport beside the sidebar', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [1040, 1100, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, String(width)).toBeLessThanOrEqual(1);
    const tops = await page.locator('.hero .cta a').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    expect(new Set(tops).size, String(width)).toBe(1);
  }
});

test('tablet hero actions and email stay intact', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sizes = [[834, 1194], [1024, 768], [1180, 820], [1366, 1024]] as const;
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${width}x${height}`).toBeLessThanOrEqual(1);
    const ctaBottom = await page.locator('.hero .cta').evaluate((el) => el.getBoundingClientRect().bottom);
    expect(ctaBottom, `${width}x${height}`).toBeLessThanOrEqual(height);
    const emailHeight = await page.locator('.about-links a[href^="mailto:"]').evaluate((el) => el.getBoundingClientRect().height);
    expect(emailHeight, `${width}x${height}`).toBeLessThan(52);
  }
});

test('selected work reads in number order without a hole', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sizes = [[1440, 1000, 2], [1100, 900, 2], [390, 800, 1]] as const;
  for (const [width, height, columns] of sizes) {
    await page.setViewportSize({ width, height });
    await page.goto('/#work');
    const cards = await page.locator('#work .studio-card').evaluateAll((els) =>
      els.map((el) => {
        const card = el.getBoundingClientRect();
        const body = el.querySelector('.studio-body')?.getBoundingClientRect();
        return {
          n: el.querySelector('.n')?.textContent ?? '',
          left: Math.round(card.left),
          empty: body ? Math.round(card.bottom - body.bottom) : 999,
        };
      }),
    );
    expect(cards.map((card) => card.n), String(width)).toEqual(['001', '002', '003', '004']);
    expect(new Set(cards.map((card) => card.left)).size, String(width)).toBe(columns);
    for (const card of cards) expect(card.empty, String(width)).toBeLessThan(24);
  }
});

test('hero shell is drawn', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const canvas = page.locator('canvas.mesh');
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(500);
  const painted = await canvas.evaluate((el) => {
    const c = el as HTMLCanvasElement;
    const ctx = c.getContext('2d');
    if (!ctx || c.width < 2) return false;
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    for (let i = 3; i < data.length; i += 32) if (data[i] > 8) return true;
    return false;
  });
  expect(painted).toBe(true);
});

test('method filter is shareable through the URL', async ({ page }) => {
  await page.goto('/work/?method=form-finding');
  await expect(page.locator('[data-method="form-finding"]')).toHaveAttribute('aria-current', 'true');
  const visible = page.locator('.index-row:visible');
  expect(await visible.count()).toBeGreaterThan(0);
  expect(await visible.count()).toBeLessThan(6);
});

test('email is revealed by script', async ({ page }) => {
  await page.goto('/contact/');
  await expect(page.locator('.contact-list a[href^="mailto:"]')).toHaveCount(1);
});

test('copy BibTeX button finds its entry', async ({ page }) => {
  await page.goto('/publications/');
  const ids = await page.locator('[data-copy]').evaluateAll((els) => els.map((e) => e.getAttribute('data-copy')));
  for (const id of ids) expect(await page.locator(`#${id}`).count()).toBe(1);
});

test('the site stays dark with no theme switch', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(page.locator('[data-theme-toggle]')).toHaveCount(0);
  const scheme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
  expect(scheme).toContain('dark');
  const bg = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  expect(bg).toBe('rgb(10, 18, 28)');
});

test('back-to-top control appears after scrolling and returns to the top', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/cv/');
  const btn = page.locator('[data-to-top]');
  await expect(btn).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(btn).toBeVisible();
  await btn.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(5);
});

test('a verification record stays closed until it is opened', async ({ page }) => {
  await page.goto('/');
  const spec = page.locator('details.spec').first();
  await expect(spec).not.toHaveAttribute('open', '');
  await expect(spec.locator('p')).toBeHidden();
  await spec.locator('summary').click();
  await expect(spec).toHaveAttribute('open', '');
  await expect(spec.locator('p')).toBeVisible();
});

test('3D view loads only on request', async ({ page }) => {
  await page.goto('/work/shellform/');
  const host = page.locator('[data-viewer]').first();
  await expect(host.locator('canvas')).toHaveCount(0);
  await host.locator('[data-load]').click();
  await expect(host).toHaveAttribute('data-ready', 'true', { timeout: 20000 });
  await expect(host.locator('[data-reset]')).toBeFocused();
});
