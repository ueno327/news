# 多角新聞

高校の探究活動（ASEP）向けの静的サイトです。  
テーマは「おすすめのアルゴリズムで偏った情報だけを見てしまう状態を壊す」こと。  
いろんなジャンルのニュースを、新聞の一面のようなレイアウトで混ぜて見せます。

- 公開先想定: **GitHub Pages**（サーバー不要の静的サイト）
- 技術: **HTML / CSS / JavaScript** のみ（フレームワークなし）
- お金がかかる API・AI 要約 API は使いません
- 記事本文は掲載せず、見出し・短い説明・出典・元記事リンクのみ扱います

---

## フォルダ構成と役割

```text
.
├── index.html              # 一面（トップページ）
├── article.html            # 記事詳細（?id=...）
├── genres.html             # ジャンル一覧
├── genre.html              # ジャンル別ページ（?id=...）
├── about.html              # このサイトについて
├── css/
│   └── style.css           # 見た目（色・余白・フォントは先頭の変数から調整）
├── js/
│   ├── utils.js            # 共通処理（JSON読込・日付・関連記事など）
│   ├── front.js            # 一面の描画
│   ├── article.js          # 記事詳細の描画
│   ├── genres.js           # ジャンル一覧
│   ├── genre.js            # ジャンル別ページ
│   └── about.js            # about ページ
├── data/
│   ├── meta.json           # サイト名・号数・更新日時など
│   ├── genres.json         # ジャンル定義と「まずはここから」文章
│   ├── feeds.json          # RSS候補一覧（confirmed / unconfirmed）
│   └── articles.json       # 表示用の記事データ（Actions が更新）
├── scripts/
│   └── fetch-rss.mjs       # RSS取得スクリプト（ローカルでも実行可）
└── .github/workflows/
    └── update-news.yml     # 毎日朝6時ごろ（JST）にRSS取得
```

見た目を変えたいときは、まず `css/style.css` の `:root` 変数を触ると安全です。  
ページの骨組みは各 HTML、動きは `js/` に分けてあります。

---

## ローカルで確認する

リポジトリのルートで、静的サーバーを起動します（`file://` だと JSON が読めないことがあります）。

```bash
# 例: Python
python3 -m http.server 8765

# 例: Node（npx）
npx --yes serve -l 8765
```

ブラウザで `http://127.0.0.1:8765` を開いてください。

最初は `data/articles.json` のダミー記事で一面と記事ページの見た目を確認できます。

---

## GitHub Pages で公開する手順

1. GitHub にこのリポジトリを作成・プッシュする
2. リポジトリの **Settings → Pages**
3. **Build and deployment → Source** を **Deploy from a branch** にする
4. Branch を `main`（または公開したいブランチ）、フォルダを `/ (root)` にする
5. 保存後、数分で `https://<ユーザー名>.github.io/<リポジトリ名>/` で公開される

カスタムドメインは不要ならそのままで大丈夫です。

---

## GitHub Actions（RSS自動更新）の設定手順

ワークフローファイルは最初から入っています。

- ファイル: `.github/workflows/update-news.yml`
- スケジュール: 毎日 `21:00 UTC`（日本時間の朝6時ごろ）
- 手動実行: Actions タブ → **Update news from RSS** → **Run workflow**

### 必要なこと

1. リポジトリにプッシュされていること
2. Actions が有効であること（Settings → Actions → General）
3. デフォルトブランチへの書き込みができること（`contents: write` をワークフローで指定済み）

### ローカルでRSS取得を試す

```bash
node scripts/fetch-rss.mjs
```

成功すると `data/articles.json` と `data/meta.json` が更新されます。  
**1つのフィードが失敗しても、他のフィードとサイト全体は壊れない**ようになっています。

### 古い記事

`data/meta.json` の `retentionDays`（初期値 7）より古い実記事は削除されます。  
ジャンル穴埋め用のダミー記事（`demo: true`）は、実データが十分に揃うまで残します。

---

## RSSフィードの方針

候補はすべて `data/feeds.json` にまとめています。

| status | 意味 |
| --- | --- |
| `confirmed` | 見出し・リンク掲載の利用を想定して有効化してよいもの |
| `unconfirmed` | 規約未確認。`enabled: false` のまま一覧に残す |

- **朝日新聞のRSSは転載禁止のため使いません**
- 利用するのは `enabled: true` かつ `status: "confirmed"` かつ URL があるものだけ
- 全文転載はせず、RSSに含まれる短い説明までに留める

ジャンルに対応する確認済みフィードがまだない場合は、ダミー記事や後日のフィード追加で埋めます（地元・滋賀／守山など）。

---

## 画面の説明（短い使い方）

1. **一面**: 新聞の一面のように記事枠が並ぶ。ジャンルが偏らないよう毎日混ぜて表示
2. **記事詳細**: 見出し・ジャンル・出典・日付・短い説明・「元の記事を読む」
3. **関連記事**: 同じジャンルや見出しキーワードが近いものを 3〜5 本。別ジャンルも 1 本混ぜる
4. **ジャンルページ**: 先頭に「まずはここから」基礎知識。Wikipedia引用時は CC BY-SA 出典を表示

---

## 今後の相談ポイント（フレームワークなど）

いまは HTML / CSS / JS だけで動きます。  
ビルドやテンプレートが必要になったら、そのときに相談してから追加してください。
