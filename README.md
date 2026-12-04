# LobCorp 防具プレビュー

Lobotomy Corporation の防具MOD用テクスチャ（512×256 の PNG）が、ゲーム内でどう見えるかをブラウザで確認するツールです。

- 装備画面・職員ウィンドウでの見え方
- インゲームの待機・歩行アニメーションでの見え方
- テクスチャのどこが使われ、どこが見えないか

## 使い方

1. `index.html` をブラウザ（Chrome / Edge 推奨）で開きます。
2. 初回だけ、ゲームの `resources.assets` を選びます。
   Steam でゲームを右クリック →「管理」→「ローカルファイルを閲覧」で開くフォルダの `LobotomyCorp_Data` の中にあります。
3. 「テクスチャを開く」で自作の PNG を読み込みます。「開いて監視」を使うと、画像を上書き保存するたびに自動で表示が更新されます（Chrome / Edge のみ）。

2回目以降はゲームファイルを選ぶ必要はありません（読み込んだデータはブラウザ内に保存されます）。

## ゲームデータについて

このツールにはゲームの画像・アニメーションなどの素材は含まれていません。表示に必要な素材は、利用者が持っているゲームの `resources.assets` からブラウザの中で読み出します。ファイルはどこにも送信されません。

Steam 版の Lobotomy Corporation で動作を確認しています。

## 注意

非公式のファンツールです。Project Moon とは関係ありません。
Lobotomy Corporation に関する権利は Project Moon に帰属します。

## ライセンス表記

テクスチャ展開処理（BC7 / DXT5）は次のコードを移植しています。

- texture2ddecoder — MIT License, Copyright (c) 2020 K0lb3
- bimg — BSD 2-Clause License, Copyright 2011-2019 Branimir Karadzic
