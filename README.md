# Harmony Practice (MVP)

合奏練習向けのPWAスターターです。React + TypeScript + Vite + Web Audio APIで構成しています。

## 実装済み
- ブラウザ内での簡易シンセ音源（サイン波）
- 25鍵のバーチャル鍵盤
- 平均律
- 5-limit比を使った簡易純正律（主音指定）
- A4基準ピッチ 430.0～450.3 Hz
- ±12半音の移調
- 音量調整
- 32～280 BPMのメトロノーム
- 2～12拍子の拍カウント
- クロマチック・チューナー（マイク入力、自己相関による単音周波数推定、セント表示）
- うなり／ビート可視化（2つの正弦波を生成し、周波数差と音量変化を表示）
- PWAマニフェストとService Workerによる基本オフライン対応

## 開発環境
- Node.js 20以上推奨
- npm

## ローカル起動
```bash
npm install
npm run dev
```
表示されたURLをPCで開きます。同一LANのiPhone/iPadから試す場合、開発用HTTP接続ではマイク等の一部APIに制約があります。音声再生はまずPCで確認してください。PWAやマイク機能の実機確認はHTTPS環境で行ってください。

## ビルド
```bash
npm run build
npm run preview
```
生成物は `dist/` です。

## 公開先ごとの設定

このリポジトリは **Cloudflare Pages と GitHub Pages の両方**に対応します。同じソースを使いますが、Viteの公開パス（base）が異なるため、ビルド設定を分けています。

### Cloudflare Pages（独自ドメイン・ルート公開）

1. GitHubに `harmony-director-web` リポジトリを作成します。
2. このフォルダー内のファイル一式を、リポジトリの **ルート直下** に配置して `main` ブランチへ push します。
3. Cloudflare Dashboard → **Workers & Pages** → **Create application** → **Pages** → **Connect to Git** を開きます。
4. GitHubアカウントを接続し、`harmony-director-web` リポジトリを選択します。
5. 次のビルド設定を指定します。

   | 項目 | 設定値 |
   |---|---|
   | Production branch | `main` |
   | Framework preset | `Vite`（なければ None） |
   | Build command | `npm run build` |
   | Build output directory | `dist` |
   | Root directory | `/` |
   | Environment variable | `NODE_VERSION` = `22` |

6. **Save and Deploy** を実行します。以後、`main` への push ごとに自動デプロイされます。
7. 発行された `*.pages.dev` URLを開いて動作を確認します。

Cloudflare Pagesではルート公開を使うため `GITHUB_PAGES` は設定しません。

### GitHub Pages

1. GitHubに **`harmony-director-web`** という名前のリポジトリを作成します。
2. このフォルダー内のファイル一式を、リポジトリの **ルート直下** に配置して `main` ブランチへ push します。
3. GitHubリポジトリの **Settings → Pages → Build and deployment → Source** を `GitHub Actions` にします。
4. `main` へ push すると `.github/workflows/deploy.yml` がビルド・公開します。Actionsタブで実行結果を確認します。
5. 公開URLは `https://<GitHubユーザー名>.github.io/harmony-director-web/` です。

GitHub Pages用の `base` は `vite.config.ts` が `GITHUB_PAGES=true` のとき `/harmony-director-web/` に切り替えます。リポジトリ名を変更した場合は、このパスも変更してください。

### ローカルで公開前に確認

```bash
npm install
npm run build
npm run preview
```

GitHub Pages向けのパスをPowerShellで確認する場合：

```powershell
$env:GITHUB_PAGES = "true"
npm run build
Remove-Item Env:GITHUB_PAGES
```

## 重要な仕様上の注意
- チューナーは自己相関ベースの簡易単音検出です。複数音・雑音・強い倍音では誤検出する場合があります。
- マイク利用にはHTTPSとユーザーの許可が必要です。localhost以外のHTTPでは通常利用できません。
- このプロジェクトはヤマハHD-300の公式アプリではなく、独立した練習支援アプリの試作です。
- 「純正律・簡易」は一般的な5-limit音程比のデモ実装で、HD-300の調性別音程テーブルとの互換性を保証しません。
- 現在の音色はサイン波です。楽器音色、チューナー、録音、和音判定、Sound Back、HD-300との連携は未実装です。うなり表示はアプリ内で生成した2つの正弦波に対する理論値・模式表示であり、マイク入力のうなり解析ではありません。
- iOS Safari/PWAでは画面ロック中やバックグラウンドでの音声動作に制約があるため、実機検証が必要です。
- 初回の音声再生にはユーザー操作が必要です。
- Google Fontsはオンライン時に読み込みます。完全オフライン時は端末標準フォントにフォールバックします。

## 次の実装候補
1. 調性別の純正律テーブルと音程差（セント）表示
2. 和音検出とマイク入力からのビート／うなり解析
4. 楽器音色・複数波形・エンベロープ
5. テンポ／拍子プリセット、リズムパターン
6. iPad/iPhoneでの実機操作性とオフライン検証
