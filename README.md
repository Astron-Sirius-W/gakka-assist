

https://github.com/user-attachments/assets/8748c0ac-b0a5-424e-b3f0-400ed0d769f0



# 汎用学科運営支援システム

学科の時間割、担当配分、研究室、会議を管理する日本語のオフラインデスクトップアプリです。

# ダウンロード
## win:
### [win ポータブル版](https://github.com/Astron-Sirius-W/gakka-assist/releases/download/v0.4.2/gakka-assist-0.4.2-win-x64.zip)

### [win インストール版](https://github.com/Astron-Sirius-W/gakka-assist/releases/download/v0.4.2/gakka-assist-0.4.2-win-x64.exe)

## mac

### [mac am64](https://github.com/Astron-Sirius-W/gakka-assist/releases/download/v0.4.2/gakka-assist-0.4.2-mac-arm64.dmg)

### [mac Intel](https://github.com/Astron-Sirius-W/gakka-assist/releases/download/v0.4.2/gakka-assist-0.4.2-mac-x64.dmg)

## 操作方法

### [操作マニュアル](https://github.com/Astron-Sirius-W/gakka-assist/releases/download/v0.4.2/operation-manual-ja.pdf)

### [操作演習用データ](https://github.com/Astron-Sirius-W/gakka-assist/releases/download/v0.4.2/operation-manual-data.zip)

## 最初の操作

1. 起動すると正式年度の時間割編集画面が開きます。「年度引き継ぎ・設定」から架空データ入りサンプルや空白のテスト用ワークスペースを作成できます。
2. 「読込・バックアップ」から教員・科目・学生の標準 Excel テンプレートを保存し、記入したファイルを取り込めます。「取込内容を確認」で対象年度と内容を確認してから確定します。
3. 「条件・マスタ」で出講条件や教室設備を設定します。「時間割編集」の自動配置・修復から、未配置科目の一括配置、教室のみの再配分、組み直し、局部修復を選び、プレビューを確認して適用します。
4. 「名簿・出欠表」で研究室連携または授業・行事用の独立名簿を選びます。Excel から学籍番号・氏名などを貼り付けるか、`students.xlsx` を読み込めます。写真フォルダを指定すると、ファイル名の学籍番号や氏名で照合します。一致しない写真は名簿から指定できます。
5. 端末移行時は SQLite バックアップと、別途保存されている写真・研究ファイルを移します。バックアップ復元後、必要に応じて各フォルダを指定し直してください。

「条件・マスタ」の「時間帯集中ルール」では、学期、学年、コマ数、科目区分で対象を指定できます。必須ルールが複数該当する科目は、配置したすべてのコマが各ルールの時間帯に収まる必要があります。

配布版に同梱の [操作マニュアル](docs/操作マニュアル.pdf) は、アプリの「年度引き継ぎ・設定」からも開けます。

### 旧版からの移行

旧版の「読込・バックアップ」で SQLite バックアップを保存し、汎用版の同じ画面で「バックアップから復元」を選びます。

## ビルドと検証

Node.js 24 と npm を使用します。開発環境での依存関係の取得にはネットワークが必要です。アプリ本体はローカルのファイルと Electron IPC で動作し、起動時にサーバーを立てません。

    npm ci
    npm test
    npm run build
    npm run verify:desktop

`GAKKA_QA_OUTPUT` に出力先を設定してデスクトップ検証を実行すると、架空データの画面と帳票サンプルを書き出せます。

図解マニュアルの再生成には、演習用テンプレート・担当教員表・写真のフォルダを `GAKKA_MANUAL_SOURCE` に指定します。`GAKKA_MANUAL_OUTPUT` に画面・帳票・SQLite の作業先、`GAKKA_MANUAL_ASSETS` に添付用の写真・研究ファイルの保存先を設定してください。ビルド後に `npx --no-install electron . --manual-demo`、次に `npx --no-install electron . --manual-pdf` を実行します。演習データは別の一時領域で作成します。

`npm run package:win` は Windows x64 の NSIS セットアップ EXE と ZIP を生成します。macOS で `npm run package:mac -- --arm64` または `npm run package:mac -- --x64` を実行すると、対応する DMG を生成します。macOS の初回起動は [インストールガイド](docs/Install-macOS.html)を参照してください。

リリースタグを付けると GitHub Actions が Windows x64、Apple シリコン、Intel Mac をそれぞれ構築し、パッケージ版の検証後に GitHub Release へ添付します。

electron-builder 26 系では、macOS の補助アプリ名に合わせて CFBundleName を NFD 正規化しています。Finder の表示名は製品名を使用します。DMG では背景に単色を使い、環境によって作成に失敗する背景画像エイリアスを避けています。

test/fixtures/photos には、学生写真の照合と印刷の検証に使う架空の画像だけを収録しています。

## ライセンス

本ソフトウェアは、PolyForm Noncommercial License 1.0.0 に基づき公開されています。

- 個人・教育機関・非営利団体等による無償利用が可能です。
- 非商用目的での改変・再配布が可能です。
- 再配布時には、著作権表示およびライセンス情報を保持してください。
- 許諾範囲外の商用利用・販売には、著作権者からの別途許諾が必要です。
- 本ソフトウェアは現状有姿（AS IS）で提供され、動作保証および継続的なサポートを約束するものではありません。

Copyright © 2026 Aster-Sirius

## メンテナンス・サポートについて

本ソフトウェアは個人の有志活動として無償公開しています。

ライセンスの範囲内で、自由に改変・再配布していただけます。

継続的な開発、機能追加、不具合修正、個別サポートを保証するものではありません。

詳細は LICENSE ファイルをご確認ください。

連絡 : https://x.com/Astron_Sirius_W


### キャラクターイラスト・素材について

本プロジェクトのデモ資料および操作マニュアルの一部には、ZipZipPipe 氏によるキャラクターデザイン・イラストを使用しています。

- **原作者：** ZipZipPipe
- **ライセンス：** [Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International（CC BY-NC-SA 4.0）](https://creativecommons.org/licenses/by-nc-sa/4.0/)
- **使用箇所：** デモ資料・操作マニュアル・制作クレジット等

キャラクター素材の著作権は、それぞれの権利者に帰属します。

当該素材およびその二次創作・改変物には CC BY-NC-SA 4.0 が適用され、本ソフトウェア本体のライセンスとは区別されます。

素材の改変・再配布を行う場合は、原作者のクレジットを保持し、非営利および継承の条件を遵守してください。

素敵なキャラクターデザインを公開してくださった ZipZipPipe 氏に、心より感謝申し上げます。



