# 公開手順（GitHub Pages / Cloudflare Pages）

## 先に行うこと
- GitHubで `harmony-director-web` リポジトリを作成
- ZIPを展開し、`harmony-v020` フォルダーの**中身**をリポジトリ直下へ配置
- GitHubへ `main` ブランチとして push

## Cloudflare Pages
- Workers & Pages → Create application → Pages → Connect to Git
- リポジトリ: `harmony-director-web`
- Production branch: `main`
- Framework preset: Vite（なければ None）
- Build command: `npm run build`
- Build output directory: `dist`
- Root directory: `/`
- Environment variable: `NODE_VERSION` = `22`
- `GITHUB_PAGES` は設定しない
- Save and Deploy

## GitHub Pages
- GitHubリポジトリ Settings → Pages → Source: `GitHub Actions`
- `main` へ pushし、Actionsタブで `Build and deploy to GitHub Pages` の成功を確認
- URL: `https://<GitHubユーザー名>.github.io/harmony-director-web/`

## Windows PowerShellからpushする例
プロジェクトフォルダーで実行：

```powershell
git init
git add .
git commit -m "Initial Harmony Practice deployment"
git branch -M main
git remote add origin https://github.com/<GitHubユーザー名>/harmony-director-web.git
git push -u origin main
```

既にGitリポジトリがある場合は `git init` と `git remote add` は不要です。

## ローカルビルド確認

```powershell
npm install
npm run build
npm run preview
```

## 公開後の確認
1. PCで公開URLを開き、各タブを操作
2. iPhone/iPadのSafariで同じURLを開き、音声再生を許可
3. チューナーはHTTPSでマイク許可を与えて確認
4. Safariの共有メニューから「ホーム画面に追加」
5. 一度読み込んだ後、オフラインでもアプリ画面が開くか確認

## 注意
- ZIP内の `harmony-v020` フォルダーそのものではなく、**その中身**をGitHubリポジトリ直下に置きます。
- GitHub Pagesのリポジトリ名は `harmony-director-web` 固定です。別名なら `vite.config.ts` の `base` を変更してください。
- Cloudflare Pagesはルート公開の `/` を使うため `GITHUB_PAGES` を設定しません。
- マイク入力はHTTPSとユーザー許可が必要です。画面ロック中の音声継続は保証されません。
