import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { chromium, devices } from 'playwright';

/**
 * ito Web 画面の E2E テスト（Linux / Chromium）。
 *
 * 実サーバー（hata + PostgreSQL + weaver + ito Web ビルド）に対して、
 * 1. PC（Chrome デスクトップ 1280x800）
 * 2. スマホ（Android Chrome / Pixel 7 相当 412x915・タッチ有効）
 * の両環境で主要ユーザーフローを検証する。
 */
const WEB_URL = process.env.E2E_WEB_URL ?? 'http://ito-web:8081';
const API_URL = process.env.E2E_API_URL ?? 'http://hata:3000';

// 最小の有効な 1x1 PNG（ImageMagick で確実にデコードできる実バイナリ）
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const OWNER_EMAIL = 'e2e-owner@example.invalid';
const OWNER_PASSWORD = 'e2e-password-1234';
const OWNER_NAME = 'テスト管理者';

let browser;
let sampleImagePath;

before(async () => {
  sampleImagePath = join(tmpdir(), 'tsumugi-e2e-sample.png');
  await writeFile(sampleImagePath, Buffer.from(SAMPLE_PNG_BASE64, 'base64'));
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
});

async function waitForServerReady() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const response = await fetch(`${API_URL}/ready`);
      if (response.ok) return;
    } catch {
      // 起動待ち
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('hata /ready did not become 200 in time');
}

async function loginAsOwner(page) {
  await page.goto(WEB_URL, { waitUntil: 'networkidle' });
  await page.getByPlaceholder('メールアドレス').fill(OWNER_EMAIL);
  await page.getByPlaceholder('パスワード（8文字以上）').fill(OWNER_PASSWORD);
  await page.getByRole('button', { name: 'ログイン' }).click();
  await page.getByText('家族の思い出を、ひとつに。').waitFor({ timeout: 15_000 });
}

describe('ito 画面 E2E テスト（PC Chrome + スマホ Android Chrome）', () => {
  it('PC Chrome: 初回新規登録 → 招待発行 → 家族一覧表示 → 写真アップロード・プレビュー → ログアウトが一貫動作する', async () => {
    await waitForServerReady();

    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();

    try {
      await page.goto(WEB_URL, { waitUntil: 'networkidle' });
      await page.getByText('家族だけの思い出アルバム').waitFor({ timeout: 15_000 });

      // 1. 新規登録（最初のユーザーなので管理者 owner になる）
      await page.getByRole('tab', { name: '新規登録' }).click();
      await page.getByPlaceholder('表示名').fill(OWNER_NAME);
      await page.getByPlaceholder('メールアドレス').fill(OWNER_EMAIL);
      await page.getByPlaceholder('パスワード（8文字以上）').fill(OWNER_PASSWORD);
      await page.getByRole('button', { name: '家族をはじめる' }).click();
      await page.getByText('家族の思い出を、ひとつに。').waitFor({ timeout: 15_000 });

      // 2. 管理者向け：招待コード発行とパネル閉じる
      await page.getByRole('button', { name: '招待' }).click();
      await page.getByText('家族への招待コード').waitFor({ timeout: 10_000 });
      await page.getByRole('button', { name: '閉じる' }).click();
      assert.equal(await page.getByText('家族への招待コード').count(), 0);

      // 3. 管理者向け：家族メンバー一覧表示と編集モーダル確認
      await page.getByRole('button', { name: '家族' }).click();
      await page.getByText('家族メンバー（1人）').waitFor({ timeout: 10_000 });
      await page.getByRole('button', { name: '変更' }).click();
      await page.getByText(`${OWNER_NAME}の設定`).waitFor({ timeout: 5_000 });
      await page.getByRole('button', { name: 'キャンセル' }).click();
      await page.getByRole('button', { name: '家族' }).click();

      // 4. 写真アップロード → weaver 変換完了（ready）→ プレビュー開閉
      const [fileChooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.getByRole('button', { name: '追加' }).click(),
      ]);
      await fileChooser.setFiles(sampleImagePath);

      const card = page.getByRole('button', { name: `${OWNER_NAME}の写真を開く` }).first();
      await card.waitFor({ timeout: 20_000 });
      // ポーリングで「閲覧用ファイルを準備中」が消える（ready になる）まで待機
      await page.getByText('閲覧用ファイルを準備中').waitFor({ state: 'hidden', timeout: 30_000 });

      await card.click();
      await page.getByRole('button', { name: 'プレビューを閉じる' }).waitFor({ timeout: 10_000 });
      await page.getByRole('button', { name: 'プレビューを閉じる' }).click();

      // 5. ログアウトして認証画面へ戻る
      await page.getByRole('button', { name: '退出' }).click();
      await page.getByText('家族だけの思い出アルバム').waitFor({ timeout: 10_000 });
    } finally {
      await context.close();
    }
  });

  it('スマホ Android Chrome (Pixel 7): ログイン → 選択全解除で丸が消える → 左端 × 解除 → 赤い削除ボタンで削除できる', async () => {
    const context = await browser.newContext({
      ...devices['Pixel 7'],
    });
    const page = await context.newPage();

    try {
      await loginAsOwner(page);

      // 1. モバイル幅で横スクロール溢れが起きていないこと
      const hasHorizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      assert.equal(hasHorizontalOverflow, false, 'スマホ画面で横スクロールが発生しないこと');

      // 2. 選択ボタンからチェックを付け、手動でチェックを外したら選択モード（丸）が自動で消えること
      await page.getByRole('button', { name: '選択' }).click();
      const checkbox = page.getByRole('checkbox').first();
      await checkbox.waitFor({ timeout: 10_000 });
      await checkbox.click();

      await page.getByText('1件を選択中').waitFor({ timeout: 5_000 });
      // チェックを外して 0 件にする → 下部バーも丸（checkbox）も自動で消える
      await checkbox.click();
      await page.getByText('1件を選択中').waitFor({ state: 'hidden', timeout: 5_000 });
      await page.getByRole('checkbox').first().waitFor({ state: 'hidden', timeout: 5_000 });
      assert.equal(await page.getByRole('checkbox').count(), 0);

      // 3. 再度選択し、左端の ×（選択を解除）ボタンで解除できること
      await page.getByRole('button', { name: '選択' }).click();
      await page.getByRole('checkbox').first().click();

      const closeButton = page.getByRole('button', { name: '選択を解除' });
      const downloadButton = page.getByRole('button', { name: /ダウンロード/ });
      const deleteButton = page.getByRole('button', { name: '選択した項目を削除' });

      await closeButton.waitFor({ timeout: 5_000 });
      const closeBox = await closeButton.boundingBox();
      const downloadBox = await downloadButton.boundingBox();
      const deleteBox = await deleteButton.boundingBox();
      assert.ok(closeBox && downloadBox && deleteBox);
      assert.ok(closeBox.x < downloadBox.x, '× ボタンがダウンロードより左にあること');
      assert.ok(downloadBox.x < deleteBox.x, '削除ボタンがダウンロードより右にあること');

      await closeButton.click();
      await page.getByRole('checkbox').first().waitFor({ state: 'hidden', timeout: 5_000 });
      assert.equal(await page.getByRole('checkbox').count(), 0);

      // 4. 途中で止まったアップロード（uploading 状態）を API で作り、通常写真とまとめて赤い削除ボタンで削除できること
      const loginRes = await fetch(`${API_URL}/v1/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: OWNER_EMAIL, password: OWNER_PASSWORD }),
      });
      const { accessToken } = await loginRes.json();
      await fetch(`${API_URL}/v1/uploads`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          fileName: 'stuck-upload.jpg',
          contentType: 'image/jpeg',
          byteSize: 1234,
        }),
      });

      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '選択' }).click();
      const checkboxes = page.getByRole('checkbox');
      assert.equal(await checkboxes.count(), 2);

      await checkboxes.nth(0).click();
      await checkboxes.nth(1).click();
      await page.getByText('2件を選択中').waitFor({ timeout: 5_000 });

      page.once('dialog', async (dialog) => {
        assert.match(dialog.message(), /2件を削除しますか/);
        await dialog.accept();
      });
      await page.getByRole('button', { name: '選択した項目を削除' }).click();

      // すべて削除されて空状態メッセージに戻る
      await page.getByText('まだ思い出がありません').waitFor({ timeout: 15_000 });
    } finally {
      await context.close();
    }
  });
});
