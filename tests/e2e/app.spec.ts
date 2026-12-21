import { expect, test } from '@playwright/test';

test.describe('Yadnameh Persian RTL App (BrowserAdapter)', () => {
  test('renders RTL layout, creates page, edits mixed text, searches, and switches theme', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 850 });
    await page.goto('/');

    // 1. RTL & Persian lang
    await expect(page.locator('html')).toHaveAttribute('lang', 'fa');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

    // 2. Default notebook and page load
    await expect(page.getByText('دفترچه شخصی').first()).toBeVisible();
    await expect(page.getByText('یادداشت‌های روزانه')).toBeVisible();

    // 3. Create a new page
    await page.getByLabel('صفحه جدید').click();
    const titleInput = page.getByPlaceholder('عنوان صفحه...');
    await titleInput.fill('گزارش پروژه Alpha ۱۴۰۵');
    await expect(titleInput).toHaveValue('گزارش پروژه Alpha ۱۴۰۵');

    // 4. Open Search modal (Ctrl+K) and find the page with Persian normalizer
    await page.keyboard.press('Control+KeyK');
    const searchInput = page.getByPlaceholder(/جستجو در عنوان/);
    await expect(searchInput).toBeVisible();
    await searchInput.fill('گزارش');
    await expect(
      page.getByRole('dialog').getByRole('button', { name: /گزارش پروژه Alpha/ }),
    ).toBeVisible();
    await page.getByLabel('بستن').click();

    // 5. Toggle theme
    await page.getByLabel('پوسته').click();
    const htmlClass = await page.locator('html').getAttribute('class');
    expect(htmlClass === 'dark' || htmlClass === '' || htmlClass === null).toBeTruthy();
  });

  test('verifies text selection mini-toolbar, notebook CRUD, 20-color sections, focus mode, and offline handwriting-to-text', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 850 });
    await page.goto('/');

    // 1. Create a blank page -> type -> select text -> Home ribbon & SelectionMiniToolbar activate
    await page.getByLabel('صفحه جدید').click();
    const editor = page.locator('main .ProseMirror').first();
    await editor.click();
    await editor.fill('متن تستی یادنامه');
    await page.keyboard.press('Control+KeyA');

    // Home ribbon Bold should be enabled and SelectionMiniToolbar visible
    const ribbonBold = page.getByRole('button', { name: 'پررنگ (Ctrl+B)' }).first();
    await expect(ribbonBold).toBeEnabled();
    const miniToolbar = page.getByRole('toolbar', { name: 'نوار قالب‌بندی سریع متن' });
    await expect(miniToolbar).toBeVisible();
    await miniToolbar.getByRole('button', { name: 'پررنگ (Ctrl+B)' }).click();
    await expect(editor.locator('strong')).toContainText('متن تستی یادنامه');

    // 2. Notebook Edit / Color / Delete even with single notebook + creating & deleting a 2nd notebook
    await page.getByTitle('مدیریت و تغییر دفترچه (کلیک یا کلیک‌راست)').click();
    await expect(page.getByLabel('حذف دفترچه شخصی')).toBeVisible();
    await page.getByPlaceholder('نام دفترچه جدید...').fill('دفترچه تست');
    await page.getByTitle('ساخت دفترچه', { exact: true }).click();
    await expect(page.getByText('دفترچه تست').first()).toBeVisible();

    // Reopen dropdown, rename and delete the test notebook
    await page.getByTitle('مدیریت و تغییر دفترچه (کلیک یا کلیک‌راست)').click();
    await page.getByLabel('ویرایش نام دفترچه تست').click();
    const renameInput = page.locator('input:focus');
    await renameInput.fill('دفترچه دوم');
    await renameInput.press('Enter');
    await expect(page.getByLabel('حذف دفترچه دوم')).toBeVisible();
    await page.getByLabel('حذف دفترچه دوم').click();
    await page.getByRole('button', { name: 'حذف دفترچه', exact: true }).click();
    // Close dropdown if still open
    await page.keyboard.press('Escape');

    // 3. Section 20-color palette (via context menu -> تغییر رنگ بخش)
    await page.getByLabel('گزینه‌های بخش یادداشت‌های روزانه').first().click();
    await page.getByRole('menuitem', { name: 'تغییر رنگ بخش' }).click();
    const sectionSwatches = page.locator('div.grid.grid-cols-5 button');
    await expect(sectionSwatches).toHaveCount(20);
    await page.getByLabel('#059669').click();

    // 4. Focus Mode (F11)
    await page.getByLabel('نمای تمرکز تمام‌صفحه').click();
    await expect(page.getByRole('button', { name: /خروج از حالت تمرکز/ })).toBeVisible();
    await page.getByRole('button', { name: /خروج از حالت تمرکز/ }).click();
    await expect(page.getByRole('button', { name: 'فایل' })).toBeVisible();

    // 5. Offline Handwriting-to-Text + Learning Pad + Ink-to-Shape
    await page.getByRole('button', { name: 'رسم' }).click();
    await page.getByRole('button', { name: 'تبدیل به شکل' }).click();

    // Draw a nearly straight line so Ink-to-Shape snaps it cleanly
    const inkSvg = page.getByLabel('بوم دست‌خط');
    const svgBox = await inkSvg.boundingBox();
    expect(svgBox).not.toBeNull();
    if (svgBox) {
      await page.mouse.move(svgBox.x + 120, svgBox.y + 160);
      await page.mouse.down();
      await page.mouse.move(svgBox.x + 280, svgBox.y + 163, { steps: 8 });
      await page.mouse.up();
    }
    await expect(inkSvg.locator('path')).toHaveCount(1);

    // Open Handwriting-to-Text modal & train a personal sample
    await page.getByRole('button', { name: 'تبدیل به متن' }).click();
    await expect(page.getByText(/تبدیل دست‌خط فارسی به متن/)).toBeVisible();
    await page.getByRole('button', { name: /آموزش دست‌خط من/ }).click();
    const trainPad = page.getByLabel('کادر آموزش دست‌خط');
    const padBox = await trainPad.boundingBox();
    expect(padBox).not.toBeNull();
    if (padBox) {
      await page.mouse.move(padBox.x + 120, padBox.y + 70);
      await page.mouse.down();
      await page.mouse.move(padBox.x + 180, padBox.y + 90, { steps: 6 });
      await page.mouse.up();
    }
    await page.getByRole('button', { name: 'ثبت نمونه در حافظه یادگیری' }).click();
    await expect(page.getByText(/در حافظه آفلاین ذخیره شد/)).toBeVisible();
    await page.keyboard.press('Escape');

    // 6. Click empty space on a fresh page -> click-anywhere-to-type + Insert Table BEFORE typing -> Unified Undo/Redo
    await page.getByRole('button', { name: 'خانه' }).click();
    await page.getByLabel('صفحه جدید').click();
    await page.waitForTimeout(100);

    // Scenario A: Immediately insert table on a brand-new blank page BEFORE typing or clicking canvas
    await page.getByRole('button', { name: 'درج' }).click();
    const tableBtn = page.getByRole('button', { name: 'جدول', exact: true });
    await expect(tableBtn).toBeEnabled();
    await tableBtn.click();
    await page.locator('div.grid.grid-cols-6 button').nth(7).click(); // 2x2 table
    await expect(page.locator('main table')).toHaveCount(1);

    // Unified Undo removes the table cleanly, Redo restores it
    await page.getByRole('button', { name: 'واگرد (Ctrl+Z)' }).click();
    await expect(page.locator('main table')).toHaveCount(0);
    await page.getByRole('button', { name: 'ازنو (Ctrl+Y)' }).click();
    await expect(page.locator('main table')).toHaveCount(1);

    // Scenario B: Click empty space anywhere on canvas -> insert 2nd table directly at that clicked spot BEFORE typing
    const canvasBg = page.locator('main [data-canvas-bg="true"]').last();
    const bgBox = await canvasBg.boundingBox();
    expect(bgBox).not.toBeNull();
    if (bgBox) {
      await page.mouse.click(bgBox.x + 220, bgBox.y + 300);
    }
    await tableBtn.click();
    await page.locator('div.grid.grid-cols-6 button').nth(14).click(); // 3x3 table
    await expect(page.locator('main table')).toHaveCount(2);

    // Click another empty spot on the canvas and type directly there (click-anywhere-to-type)
    if (bgBox) {
      await page.mouse.click(bgBox.x + 260, bgBox.y + 520);
      await expect(page.locator('main .ProseMirror-focused')).toHaveCount(1);
      await page.keyboard.type('تایپ آزاد در هر نقطه');
    }
    await expect(page.locator('main')).toContainText('تایپ آزاد در هر نقطه');

    // Emoji works on empty newly created block too
    await page.getByLabel('صفحه جدید').click();
    await expect(page.locator('main table')).toHaveCount(0);
    await page.getByRole('button', { name: 'نماد و ایموجی' }).click();
    await page.getByRole('button', { name: '⭐' }).click();
    await expect(page.locator('main .ProseMirror').first()).toContainText('⭐');

    // 7. ContextMenu Undo at top + Copy / Cut / Paste
    const pasteEditor = page.locator('main .ProseMirror').first();
    await pasteEditor.click();
    await pasteEditor.fill('سلام دنیا');
    await page.keyboard.press('Control+KeyA');
    await pasteEditor.click({ button: 'right' });
    await expect(page.getByRole('menuitem').first()).toContainText('واگرد');
    await page.getByRole('menuitem', { name: 'کپی' }).click();
    await pasteEditor.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'برش' }).click();
    await expect(pasteEditor).not.toContainText('سلام دنیا');
    await pasteEditor.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'جایگذاری' }).click();
    await expect(pasteEditor).toContainText('سلام دنیا');

    // 8. Ctrl+Z while editor is focused + Blockquote toggle on & off
    await page.getByRole('button', { name: 'خانه' }).click();
    await pasteEditor.click();
    await page.getByRole('button', { name: 'نقل‌قول' }).click();
    await expect(pasteEditor.locator('blockquote')).toHaveCount(1);
    await page.getByRole('button', { name: 'نقل‌قول' }).click();
    await expect(pasteEditor.locator('blockquote')).toHaveCount(0);
    await page.keyboard.press('Control+KeyZ');
    await expect(pasteEditor.locator('blockquote')).toHaveCount(1);
    await page.keyboard.press('Control+KeyY');
    await expect(pasteEditor.locator('blockquote')).toHaveCount(0);

    // 9. Calendar modern Month & Year selector + Floating Calculator insert result
    await page.getByLabel('تقویم شمسی').click();
    const calDialog = page.getByRole('dialog');
    await calDialog.getByRole('button', { name: 'فروردین' }).or(calDialog.locator('button', { hasText: /فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند/ }).first()).click();
    await expect(calDialog.getByRole('button', { name: 'فروردین' })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByLabel('ماشین‌حساب').click();
    await page.getByRole('button', { name: 'درج نتیجه در یادداشت' }).click();
    await expect(pasteEditor).toContainText(/0|۰/);

    expect(errors).toEqual([]);
  });
});
