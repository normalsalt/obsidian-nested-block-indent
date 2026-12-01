# Nested Block Indent（Obsidian プラグイン）

Live Preview で、箇条書きの中のコードブロックと引用を、親の項目と同じ階層に表示する。コードブロックの行は折り返さず、ブロックごとに横にスクロールする。
利用者向けの説明は @README.md を参照。

## コマンド

- コードを変えたら、次の順で確かめる。どこかで失敗したら、直してから先へ進む
  1. `npm run lint`
  2. `npm run build`（tsc の型チェックを含む）
  3. `obsidian dev:debug on`（`dev:console` はデバッガーを接続しないと使えない）
  4. `obsidian dev:errors clear` と `obsidian dev:console clear`
  5. `obsidian plugin:reload id=nested-block-indent`
  6. `obsidian dev:errors` と `obsidian dev:console level=error` で、エラーが出ていないか見る
- `npm run dev`（監視モード）は使わない。`main.js` は手順 2 の `npm run build` で作る（ソースマップは付かない）
- 表示は `test/fixture.md` で確かめる。保管庫直下に `nbi-fixture.md` としてコピーして開き、`obsidian dev:screenshot` と `obsidian dev:dom` / `obsidian eval` で見る。終わったらコピーは消す
- 操作しての動作確認（カーソル、選択、コピー、Outliner との併用）はユーザーが行うので、変更ごとに確認手順を短く示す
- 実行してよいコマンド、確認が必要なコマンド、禁止するコマンドは `.claude/settings.json` を参照
- そこにないコマンドを実行するときは、`.claude/settings.json` に追加するかどうかもユーザーに確認する

## 構成

- `src/main.ts`: プラグイン本体。エディター拡張を登録するだけ
- `src/scan.ts`: 文書の行から、装飾する行（コードブロック・引用・それ以外の箇条書きの行）と親の項目を見つける（Obsidian と CodeMirror に依存しない）
- `src/live-preview.ts`: CodeMirror 6 の ViewPlugin。親の項目の本文の開始位置を測り、`--nbi-indent` と行頭の空白を隠す装飾を付ける。`scan` の結果を `scanField`（StateField）で共有する
- `src/code-scroll.ts`: コードブロックの行ごとの横スクロールの箱（`.nbi-scroll`）を付け、同じブロックの箱の幅と位置を揃える
- `styles.css`: 装飾のクラスのスタイル
- `test/fixture.md`: 表示を確かめるためのノート（仕様の対象をすべて含める）
- `.github/workflows/`: daily-logging と同じ。`lint.yml` は push ごとに build と lint、`release.yml` はタグの push でリリースの下書きを作る

## 方針

- `minAppVersion` は 1.15.1（Live Preview の DOM とクラス名に依存するため、確かめた版にする）
- UI の文字列、README、コミットメッセージは英語
- コードのコメントは日本語
- 最小限にする。設定画面とコマンドは作らない
- Markdown の中身は書き換えない。装飾（`Decoration`）だけで表示を変える。文書の文字列を消す・足す変更（`dispatch` での挿入・削除）はしない。例外は、箇条書きの中のコードブロックと引用に複数行を貼り付けたとき（下の「貼り付けとコピー」）だけ
- Live Preview のときだけ装飾する（`editorLivePreviewField`）。閲覧モードとソースモードは変えない
- Obsidian の内部のクラス（`HyperMD-*` など）に頼るのは CSS のセレクターだけにし、対象の行の判定は文書の文字列から行う
- `isDesktopOnly` は daily-logging と同じく `false`
- 依存パッケージを追加・更新する前に相談する（`@codemirror/state` と `@codemirror/view` は `obsidian` の peerDependencies として入る。バンドルには含めない）

## 仕様

### 目的

Live Preview で、箇条書きの中のコードブロックと引用を、親の項目と同じ階層に表示する。すべてのコードブロック（箇条書きの外も含む）の行を折り返さず、閲覧モードと同じくブロックごとに横にスクロールする。閲覧モードとソースモードは変えない。Markdown ファイルの中身は、貼り付けた文字列に字下げ（引用は `> ` も）を足すほかは書き換えない。

### 対象

1. ノート行（Shift+Enter で書く行）に置いたフェンス付きコードブロック（```` ``` ```` と `~~~`）
2. 項目の行で始まるフェンス（例：`- ```txt`）
3. ノート行の引用（`> ...`）
4. 項目の行に直接書いた引用（`- > ...`）。折り返した行まで左の縦線を伸ばす
5. 箇条書きの外のコードブロックも、表示（上下の余白、背景、文字の開始位置）と横スクロールを箇条書きの中と揃える（引用の中のコードブロックは除く）。親の本文の位置を行の左端（0）とし、`Target` の `parent` は空にする。コピーボタンと貼り付けは Obsidian に任せる
6. 箇条書きは `-` `*` `+` `1.` `1)` とチェックボックス `- [ ]`。インデントはタブ・空白の両方。3階層以上にも対応する

### 表示の決め事

- コードブロックは、背景の左端を親の項目の本文の開始位置に揃える。コードの文字は、通常のコードブロックの余白の分だけ内側から始める（閲覧モードと同じ）
- 項目の行で始まるフェンス（`- ```txt`）は、記号をいつもの項目の位置に出し、背景は本文の開始位置から始める
- 引用は、左の縦線を親の項目の本文の開始位置に揃える
- 引用の `>` は、通常の引用と同じく、縦線の位置に置いたままにし、カーソルがその行にあるとき（エディターにフォーカスがあるときだけ）だけ薄い色（`--text-faint`）で見せる。それ以外は透明にする。カーソルの有無で本文の位置は変えない
- ノート行の引用のすぐ次の項目の行には、縦線を付けない。Obsidian が遅延継続として引用の続きにしても、縦線は `>` で始まる行で止める
- コードブロックと、続いた引用の行のかたまりの、上下に余白（`--nbi-gap`、既定 `--size-4-2`）を空ける。背景と引用の縦線は余白の内側に描き、親のインデントの縦線は余白にも描いてつなげる。`- > ...` は1行ずつ別のかたまりにする

### 横スクロール

- コードブロックの中身の行（フェンスの行を除く、空でない行）の、隠す行頭の空白の後ろから行末までを、横スクロールの箱（`.nbi-scroll`）にする。背景・縦線・行の左の余白は動かない
- 同じブロックの箱は、スクロールできる幅（いちばん長い行に合わせる）と位置を揃える。1つの箱がスクロールしたら、ほかの箱も同じ位置にする
- カーソルが箱の見えない位置に移ったら、ブロックをスクロールして見せる
- スクロールバーはブロックの最後の空でない行にだけ出す

### 貼り付けとコピー

- 箇条書きの中のコードブロックと引用に複数行を貼り付けたら、2行目以降の頭に字下げを足す。コードブロックはフェンスの行のインデント（`- ```js` なら記号の幅の分の空白）、引用は貼り付けた行の `>` までの字下げに `> ` を付けたもの（`- > ...` なら記号の幅の分の空白と `> `）。空の行は、コードブロックではそのまま、引用では `>` だけにする。2行目以降にすでに字下げが付いていれば、そのまま貼る
- 箇条書きの中のコードブロックのコピーボタンは、全部の行から字下げを除いてコピーする（閲覧モードと同じ）
- どちらも Obsidian がボタンや自分の貼り付けの処理でイベントを受けるので、エディターの要素で capture で先に受ける。対象でなければ Obsidian に任せる

### やらないこと

- テーマ、シンタックスハイライト、行番号、折りたたみ、設定画面
- コールアウト（`> [!note]`）
- 入れ子の引用（`> > ...`）。縦線は1本だけ扱う
- 親の本文より深いインデントの区別。フェンスや `>` が親の本文より深くインデントされていても、親の本文に揃える
- 引用の中のコードブロック

### 受け入れ条件

- 背景・左の縦線・文字の開始位置が、親の項目の本文と揃う
- 改行した直後の空の行で、行頭の空白が見えない
- カーソル移動・選択・コピーした文字列が元の Markdown と一致する（コピーボタンを除く）
- コードの中の字下げは、普通の空白の幅で表示する
- Outliner プラグインと同時に使って、Tab や項目の移動が壊れない

## 調べて分かった Live Preview の DOM（Obsidian 1.15.1）

- 項目の行は `.HyperMD-list-line.HyperMD-list-line-N`。インラインの `text-indent: -Xpx; padding-inline-start: Xpx` で本文の開始位置を決めている（X は記号の幅で変わる。`-` は 64px、`1.` とチェックボックスは 66px など）
- ノート行は `HyperMD-list-line-nobullet` が付き、項目の行と同じやり方でぶら下げインデントになる
- 箇条書きの中のコードブロックの行は `HyperMD-codeblock` と `HyperMD-list-line-nobullet` が付くが、インラインの `padding` は付かない。行頭の空白は `.cm-indent` / `.cm-indent-spacing` のままコードの中に表示され、背景は行の左端から始まる
- `- ```js` の行は `HyperMD-codeblock-begin` と `HyperMD-list-line-N` の両方が付き、行頭に記号が出る
- `- > ...` は引用として解析されない（`HyperMD-quote` が付かず、`>` がそのまま出る）。判定は自前で行う必要がある。親の本文より深くインデントしたノート行の `> ...`（チェックボックスの下など）も、引用として解析されないことがある
- 通常の引用では、`>` と続く空白は、カーソルがない行でも透明（`.cm-transparent`）で幅を占め、カーソルを置くと `.cm-formatting-quote`（`--text-faint`）の色で見える。本文の位置は変わらない
- ノート行の引用の `>` と続く空白は、Obsidian が別々の要素（`.cm-indent-spacing` など）にする。2文字にまたがる装飾は要素ごとに分かれるので、幅を付けるなら1文字ずつ装飾する
- Obsidian はネイティブのカーソル（`caret-color`）を使い、CodeMirror のカーソルの層は空のまま。カーソルと変換中の文字が `overflow: hidden` の要素の中に入ると隠れる（`> ` まで打った行末など）。`Decoration.replace` で文字を隠すと、その直後のカーソルは文字の外に置かれ、文字ではなく行の高さになる。幅をなくす空白は、等幅の文字にして `margin-inline-start: -1ch` で重ねる（`line-height: 0` で行の高さを変えない）
- ノート行の `> ...` は `HyperMD-quote HyperMD-quote-lazy` になる。縦線は行の左端に出て、親の項目と揃わない
- ノート行の引用のすぐ次の項目の行（`- コードブロック` など）やフェンスの行（```` ```txt ```` や `- ```txt`）にも、遅延継続（lazy continuation）として `HyperMD-quote HyperMD-quote-lazy` が付き、縦線が伸びてしまう（表示の決め事で止める）。`- > ...` だけの1行は引用として解析されないので、次の行には付かない
- 本文の開始位置は、項目の行のインラインの `padding-inline-start` をそのまま使う。ただし Obsidian はこの padding を行の中身から測るので、`- > ...` の行（`>` の幅まで含む）と、本文がまだない項目の行（記号の右の余白を含まない）では本文の開始位置と合わない。これらの行と、padding のない行（`- ```js`）は、行の要素の左端から本文の座標を測る。カーソルを置くと出る ``` の前には余白を空けているので、記号の側（`coordsAtPos(pos, -1)`）で測る。記号の要素（`.cm-formatting-list`）には右の余白（`margin-inline-end`、`-` で 4.8px）があり、Obsidian の padding はこれを含むので、測った値に足す。記号の種類（`\t- ` など）ごとに覚え、画面の外の親にも使う
- Tab（Outliner の `indent-list` など）で項目を移すと、Obsidian は項目の行の padding を、途中の値（71px など）を経てから正しい値（100px など）に直す。行の高さは変わらず `geometryChanged` にならないので、測った値が変わったら落ち着くまで測り直す（カーソル移動でも測る）。Outliner のコマンドは `app.commands.executeCommandById('obsidian-outliner:indent-list')` で試せる
- CodeMirror の測定は `requestAnimationFrame` で動くので、Obsidian のウィンドウが隠れている（`document.visibilityState` が `hidden`）と走らず、装飾が付かない。CLI で確かめるときはウィンドウを表示しておく
- インデントの縦線は `.cm-indent::before`（`.cm-indent` の左端 + `margin-inline-start: var(--indentation-guide-editing-indent)` + 幅 1px の右の枠線）。この余白は `.85em` で文字の大きさに比例するので、文字の小さいコードの行ではずれる
- 行頭の空白を隠すと縦線も消える。そこで、親の項目の行で縦線が描かれている位置を px で測り、空白を隠した行、コードブロックの行（空の行には Obsidian の縦線がない）、`- ```js` の行の行頭にウィジェット（`.nbi-guide`）を置いて、Obsidian と同じく枠線で描く。`- ```js` の行の Obsidian の縦線は消す
- Obsidian は、カーソルの行（`selection.main.from`）から決めた範囲の行で、1本の縦線を `.cm-active-indent`（`--indentation-guide-color-active`）で明るく描く（フォーカスがなくても描く）。決め方は、カーソルの行の字下げ（項目の行でなければ、字下げが合えばそれを含む項目の行までさかのぼる）を取り、次の行から、その字下げにタブか空白4つが続く行（項目の行の直後は記号の幅の空白が続く行も）までを範囲にし、その字下げの文字数の位置から始まる縦線を明るくする。縦線の段は、タブ1つか空白4つ（`>` は飛ばす）。自前で描く縦線も `activeIndent` / `indentStarts`（`src/scan.ts`）で同じものを明るくする。そうしないと、同じ縦線が行によって明るさが変わり、一部だけ太く見える
- 縦線をグラデーションの背景で描くと、端数の位置（14.6px など）で薄い色がにじんで見えなくなる。枠線なら Obsidian と同じくくっきり出る
- 箇条書きの中のコードの行にも、Obsidian が箇条書きの行に付ける上下の余白（`--list-spacing`、ノート行は下だけ）が付き、1行ごとに約 1px 高くなる。コードの行ではなくして、箇条書きの外と行の高さを揃える
- `- ```js` の行は行全体がコードの文字（`--code-size`）になり、記号までの幅が普通の項目より狭くなる。そのため、カーソルを置いて出る ``` が背景の左にはみ出す。行の文字は普通の項目と同じにし、記号の後ろ（`.nbi-fence-text`）だけをコードの文字にして、`--size-4-4` 内側から始める。行の高さ（`line-height`）は普通の項目の 24px のままだとほかのフェンスの行より高くなるので、コードの行と同じ（`--line-height-normal` × `--code-size`）にする。カーソルを置いて ``` が出ると、大きさの違う `.nbi-fence-text` がベースラインで揃えられて行が 1.5px 高くなるので、`vertical-align: top` にする
- 言語名とコピーボタン（`.code-block-flair`）は、行の上端から `top: 6px`、右から 6px で、高さ 26〜29px（`padding: 4px 8px`、アイコン 16px）。フェンスの行（21px）より高く、コードの1行目にかかる。小さく（`padding: 1px 2px`、`line-height: 14px`、アイコン `--icon-xs` で高さ 16px）して、背景の上端と右端から 5px ずつ離して置く（見える文字とアイコンまでは約 7px。下端がフェンスの行の下端に収まる。Obsidian の右の 6px + 8px のままだと、上との差が目立つ）
- カーソルを置いたときに書式の記号が出るのは、エディターにフォーカスがあるときだけ。CLI で確かめるときは `window.focus()` で Obsidian の窓を前に出す（`document.hasFocus()` で確かめる）。OS のフォーカスがターミナルにあって取れないときは、`obsidian dev:cdp method=Emulation.setFocusEmulationEnabled params='{"enabled":true}'` でフォーカスを模擬し、終わったら `false` に戻す
- 閉じるフェンスの行は、Obsidian が行の中身全体をウィジェットに置き換える。隠す範囲を置き換えるウィジェットは出ないので、縦線は行頭の位置（`side: -1`）に置く
- 折りたたみの印（`.cm-fold-indicator .collapse-indicator`）は、通常は文字との間に `padding-inline-end: 5px` を空ける。箇条書きの行（`HyperMD-list-line`）では記号の横に出すためにこの余白を変え、箇条書きの中のコードの行にもこのクラスが付くので、印が文字に接する。コードの行では 5px に戻す
- 箇条書きの中のコードの行では、親の分より深い行頭の空白も `.cm-indent`（`min-width: var(--list-indent)` と縦線）になり、空白2つが広く見える。コードの行では普通の空白に戻す
- コピーボタン（`.code-block-flair`）は、ボタン自体の `click` で、フェンスの間の文字列をそのまま `navigator.clipboard.writeText` する
- 普通の装飾の mark は、優先度（`Prec.highest` でも `Prec.lowest` でも）にかかわらず、構文の要素（`.cm-hmd-codeblock` など）の内側に入り、トークンごとに分かれる。行の中で1つの要素にするには `EditorView.outerDecorations` で付ける
- 横スクロールの箱は `inline-block` で `width: 100%`。スクロールできる幅を箱の `padding-inline-end` で足すと、padding が幅を超えた分だけ箱が広がるので、`::after` の空の要素の幅で足す。行の文字の幅は `Range` の矩形で測る（`::after` を含まない）
- 箱を作り直すと `scrollLeft` は 0 になり、scroll イベントは出ない。測定の write で覚えた位置を戻す。自分で設定した位置（幅が足りずに切り詰められた値を含む）の scroll イベントは、ブロックの位置にしない
- CodeMirror の scrollIntoView は `.cm-scroller` から上しか動かさないので、箱の中のカーソルは自分で追う
- macOS のスクロールバーはオーバーレイで、スクロールしたときだけ出て、行の高さを変えない
- 貼り付けは、クリップボードに HTML があると Obsidian が自分で処理し、CodeMirror の `clipboardInputFilter` を通らない。`view.dom` の `paste` を capture で受ける

## Git

- 変更はできるだけ細かい単位でコミットする。1コミットで1つの目的にする
- コミットする前に `git diff` を見せて、ユーザーの確認を取る
- リポジトリは `normalsalt/obsidian-nested-block-indent`（daily-logging と同じく `obsidian-` を付ける）
- push とリリースは、ユーザーが頼んだときだけ行う。リリースの手順:
  1. 未コミットの変更がなく、`master` にいることを確かめる
  2. 前のタグからのコミットを示し、バージョン（patch / minor / major）を決める（ユーザーが指定していればそれ）
  3. `npm version <patch|minor|major>`（package.json、package-lock.json、manifest.json、versions.json を更新し、コミットとタグを作る）
  4. `git push` と `git push origin <version>`
  5. `gh run list --workflow=release.yml --limit 1` で実行を見つけ、`gh run watch <id>` で終わるまで待つ
  6. `gh release view <version>` で、下書きに `main.js`、`manifest.json`、`styles.css` があるか確かめる。欠けていたら公開せず、ユーザーに知らせる
  7. `gh release edit <version> --draft=false` で公開する
- 最初のリリース（0.1.0）だけは、manifest.json がすでに 0.1.0 なので `npm version` を使わない。タグはユーザーが `git tag 0.1.0` で付けて push する（`git tag` は `.claude/settings.json` で禁止している）。その後は手順 5 から行う
- タグには `v` を付けない（`.npmrc` に `tag-version-prefix=""` を設定済み）。`release.yml` はリリースを下書きで作るので、公開するには `gh release edit <version> --draft=false` が必要
