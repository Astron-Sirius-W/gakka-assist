import { BrowserWindow } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import ExcelJS from 'exceljs'
import { APP_NAME } from '../shared/branding'

type Figure = [screen: string, caption: string]
type Step = [title: string, detail: string]
type Page = { section: string; title: string; intro: string; steps: Step[]; figures?: Figure[]; tip?: string; table?: string[][]; detail?: 'timeline' }

const pages: Page[] = [
  {
    section: '準備とデータ', title: 'インストールとオフライン運用',
    intro: '管理対象は年度ごとに端末の SQLite に保存されます。Excel・PDF の出力先や研究資料の保管先は任意のローカルフォルダです。',
    steps: [
      ['Windows で開く', 'x64 の EXE でインストールするか、ZIP をすべて展開してからアプリを起動します。ZIP の中から直接起動せず、展開したフォルダを使います。'],
      ['macOS で開く', '「この Mac について」のチップ欄が Apple M 系なら arm64、プロセッサ欄が Intel なら x64 の DMG を選びます。DMG を開き、アプリを「アプリケーション」へコピーします。初回起動の手順は同梱の Install-macOS.html を参照してください。'],
      ['保存場所を確認する', '作業データは workbench.sqlite に保存されます。通常、Windows では %APPDATA%、macOS では ~/Library/Application Support のアプリ用フォルダ配下です。写真や研究ファイルの本体は登録した元のフォルダにあります。'],
    ],
    figures: [['transfer', '「読込・バックアップ」で標準テンプレート、年度データの保存・復元に進みます。']],
  },
  {
    section: '準備とデータ', title: '演習を始める二つの入口',
    intro: '完成済みの演習データを開くか、空白の正式年度から登録を再現します。',
    steps: [
      ['完成例を開く', '「読込・バックアップ」→「バックアップから復元」で「2026年度_AIコース演習.sqlite」を選びます。テスト用端末で、年度セレクターに 2026年度が表示されることを確認します。'],
      ['空白から再現する', '年度セレクターか「年度引き継ぎ・設定」で「空白の正式年度を新規作成」を選びます。西暦4桁を指定すると、標準の時限だけを持つ年度が開きます。既存年度と同じ番号では作成できません。'],
      ['年度と学期を区別する', '年度選択の右にある「前期」「後期」は、同じ年度内の表示の切り替えです。科目を「通年」で登録すると、前期・後期の両方に配置対象として現れます。'],
    ],
    figures: [['year', '空白の正式年度を作成する画面。演習と本番で異なる年度を使えます。']],
    tip: '復元すると現在の全年度が置き換わります。手元の運用データがある場合は、先に別名でバックアップを保存してください。',
  },
  {
    section: '準備とデータ', title: '標準 Excel から教員と科目を読む',
    intro: '「読込・バックアップ」の「標準テンプレートを保存」から作業用の原本を用意できます。演習では提供された teachers.xlsx と courses.xlsx を使います。',
    steps: [
      ['教員を先に登録する', 'ファイルの種類を「教員テンプレート」に切り替え、「ファイルを選択して確認」で teachers.xlsx を開きます。プレビューの12名と取込先の年度を確認します。'],
      ['科目とクラスを登録する', '「科目テンプレート」で courses.xlsx を選択します。32科目とクラス数を確認し、「この年度に取り込む」で確定します。A,B のようなクラス指定は、コマ配分表で個別に扱います。'],
      ['入力シートとガイドを使い分ける', '入力するのは最初のシートです。2枚目の「記入ガイド」には列ごとの許容値と例があります。見出しと列順を保持します。学生は目的の名簿を開き、「名簿・出欠表」から取り込めます。'],
    ],
    figures: [['import-teachers', '教員ファイルの取込プレビュー。'], ['import-courses', '科目、学期、区分、クラス数を確認。']],
  },
  {
    section: '条件を作る', title: '教員の出講条件を入力する',
    intro: '「条件・マスタ」→「教員・勤務条件」で教員を選び、学期・曜日・時限の可否を指定します。',
    steps: [
      ['時間枠の意味を確認する', '出講不可と委員会は授業を置けない条件です。希望空き枠は警告として表示され、他の条件と合わせて判断できます。設定する学期を上部で先に選びます。'],
      ['最大時限と拘束時間を設定する', '例では T006 の最大時限を4限としています。曜日別の上書きが必要なときは個別指定します。「7.5H制限」は年度で設定した1日の時間上限を対象教員に適用します。'],
      ['名前と担当コマを区別する', '教員コードは識別用、規定コマは配分確認用です。配分を変更するときは「コマ配分表」で担当記号を更新します。'],
    ],
    figures: [['teachers', '出講条件のグリッドと、曜日別の最大時限。']],
  },
  {
    section: '条件を作る', title: '科目、クラス、必修の関係を決める',
    intro: '科目には学年・学期・必要コマ数を設定します。同じ科目に複数クラスがあるときは、それぞれに担当、同時開講、表裏ペアを設定できます。',
    steps: [
      ['同学年の必修を保護する', '「ローカル探索基礎演習 I」は1年必修で2コマです。Aを月曜1・2限に固定すると、同じ1年の別科目は選択科目でもその時間に重ねられません。'],
      ['例外を明示する', '同じ科目のクラス分け、同一の同時開講グループ、表裏ペアは学年の重複判定の例外です。教員や教室を同時に二重使用できるようになるわけではありません。'],
      ['自動配置の優先順位を整える', '学年が設定された必修、特に連続2コマが先に置かれます。「配置ステップ」で基礎演習や応用演習の確認順を整理できます。'],
    ],
    figures: [['courses', '科目一覧。「科目・クラスを編集」から学年、必修、連続コマを見直します。']],
  },
  {
    section: '条件を作る', title: '教室と設備を登録する',
    intro: '演習では7室を追加し、PC、Wi-Fi、遮光などを登録しました。部屋を選ぶ前に必要教室数と設備優先順位を確認します。',
    steps: [
      ['教室番号は重複させない', 'AI-401 をモデル実習室、AI-405 を映像・GPU 実習室として登録します。教室番号、階、定員、設備の情報は現場の運用に合わせて記入します。'],
      ['複数教室の優先順位を決める', '科目編集で必要教室数と希望教室を設定します。ローカル探索基礎演習 I は2室必要です。隣接は同等候補の優先材料で、離れた教室の組み合わせも候補になります。'],
      ['手で見直す', '時間割の授業をダブルクリックすると、今の曜日・時限で「教室を解除」「この科目の教室を自動選択」が使えます。保存前に教室数と警告を確認します。'],
    ],
    figures: [['rooms', '設備付きの教室カード。'], ['placement', '授業の配置編集と教室の割当。']],
  },
  {
    section: '条件を作る', title: '時間帯集中ルールを重ねる',
    intro: '学期、対象学年、コマ数、科目区分で適用先を絞り、午前、午後、時限指定のいずれかを選びます。',
    steps: [
      ['2年の午前・午後を分ける', '2年の1コマは午前を「希望」、2年の連続2コマは午後を「必須」にします。午前は1・2限、午後は3限以降の授業枠です。'],
      ['必須と希望を使い分ける', '「必須」は範囲外の配置をエラーとし、「希望」は優先される候補と警告を示します。制約がきつい場合は対象学期・学年・区分を確認します。'],
      ['一時的な見直しに切り替える', '適用状況を比較するときはルールを無効にできます。「全学年」「すべて」の設定は広く適用されます。'],
    ],
    figures: [['bands', '2年の連続コマに別々の時間帯ルールを適用する例。']],
  },
  {
    section: '担当と時間割', title: 'コマ配分表で担当をそろえる',
    intro: 'コマ配分表は教員を縦、科目・クラスを横に表示します。提供された「科目 × 担当教員」表に沿って役割を入力します。',
    steps: [
      ['セルで担当記号を切り替える', '空欄 → ●（シラバス執筆）→ ◎（主任）→ ○（担当）→ 空欄の順です。例では基礎演習 I（A）の担当を T002 と T001 に設定しています。'],
      ['上端と左端の固定欄を活用する', '下端の横スクロールバーで科目を移動しても、科目見出しと教員名・規定コマを確認できます。科目区分のタブで絞り込み、年度内の前期と後期を比較できます。'],
      ['担当定数の差異を確認する', '演習では担当対応表を優先し、CUDA囲い込み実習を2名担当のクラスとして設定しました。「定数」の差異は担当人数の目安です。配置結果は別途「配置チェック」で確認します。'],
    ],
    figures: [['matrix', '科目ごとの担当記号、担当定数、教員ごとの規定コマ。']],
  },
  {
    section: '担当と時間割', title: '自動配置を目的で選ぶ',
    intro: '「時間割編集」右上の「自動配置・修復」から、保持したい作業範囲を選びます。',
    steps: [
      ['未配置科目を一括自動配置', '既存の曜日・時限を残したまま、未配置クラスの枠と教室を探します。既存教室も整理する場合のみ、割当のリセットを選びます。'],
      ['教室のみ一括自動割当・再配分', '曜日・時限を保持して、未固定の教室を再選定します。部屋不足や設備の警告が残る場合は、必要室数と利用できる教室の登録を照合します。'],
      ['時間割をゼロから組み直す', '確認画面を経て、固定していない授業を組み直す案を作ります。'],
      ['エラー・選択科目の局部修復', 'エラーまたは授業を選択し、最大3科目までの変更で修正案を探します。既存の時間割を小さく調整したいときに使います。'],
    ],
    figures: [['modes', '4つのモードと「プレビュー実行」。']],
  },
  {
    section: '担当と時間割', title: '固定、プレビュー、適用',
    intro: '先に固定した基礎演習を維持し、残りの配置案を確認します。プレビューを開いた段階では保存されません。',
    steps: [
      ['動かしたくない授業を固定する', '授業をダブルクリックして「配置を固定する」にチェックし、保存します。演習では基礎演習 I（A）の月曜1・2限を固定しました。'],
      ['一括処理の結果を確認する', '左の未配置コマ、中央の時間割、右のエラー・警告と変更件数を順に見ます。配置できない科目は理由が表示されます。'],
      ['保存を確定する', '問題がなければ「この案を適用」。比較だけ行う場合は「終了」で閉じます。適用後に「元に戻す」で直前の操作を戻せます。'],
    ],
    figures: [['preview', '基礎演習の固定位置と、追加配置された授業のプレビュー。']],
  },
  {
    section: '担当と時間割', title: '案を比較してから時間割を確定',
    intro: '「案を比較」で、教員確認前と修正後の時間割を保存しておくと、差分を見ながら作業できます。',
    steps: [
      ['スナップショットに名前を付ける', '「出講条件確認・基礎演習固定」と「前期・後期の検収用配置」を保存しました。確認する相手や用途が分かる名前にします。'],
      ['既存の案を確認する', '案名を選ぶと、保存時点との差分を見られます。元に戻す場合は、対象案と年度を確かめてから確認ダイアログを進めます。'],
      ['学期の出力を使う', '教員別の確認票や時間割の出力ボタンでチェック用ファイルを出します。正式提出は「年間大学提出出力」に進みます。'],
    ],
    figures: [['snapshots', '保存した案を比較する画面。'], ['timetable', '確定後の時間割編集。']],
  },
  {
    section: '名簿と研究室', title: '独立名簿と研究室連携名簿',
    intro: '用途に応じて「名簿・出欠表」の右上で対象を選びます。演習には全学年の交流会用名簿と、3・4年生だけの研究室名簿があります。',
    steps: [
      ['授業・行事用の独立名簿', '「名簿を追加」で「AI 成果交流会・全学年」を作り、students.xlsx の14名を登録します。この操作で研究室の学生は追加されません。'],
      ['研究室の現役学生と同期する', '「研究室連携（自動同期）」から対象の研究室を選びます。名簿の編集内容は、同じ研究室の個別指導や研究ファイルの画面にも反映されます。'],
      ['様式を切り替える', '単発・特別行事用は参加確認票、通期15回用は出席簿です。プレビューの人数、ページ、写真を確認し、A4 PDF または写真付き Excel を保存します。'],
    ],
    figures: [['roster', '全学年の独立名簿。'], ['linked-roster', '3・4年の研究室名簿に切り替えた例。']],
  },
  {
    section: '名簿と研究室', title: 'students.xlsx を名簿に直接読む',
    intro: 'ファイル取込では最初のシートの標準見出しを読み、確定前に学籍番号単位で登録済み・重複・入力エラーを表示します。',
    steps: [
      ['対象名簿を選んでファイルを開く', '「Excel ファイルから読込（students.xlsx）」を押し、保存したファイルを指定します。ダイアログ上部の名前と「独立名簿／研究室連携」の区分を確認します。'],
      ['重複行を確認して確定する', '取り込み対象の人数を見て実行します。既存の学籍番号を再入力しても既存行は上書きされません。演習の図は、14名を登録した名簿で同じファイルを再び選んだ状態です。'],
      ['写真を照合する', '「写真フォルダを選択」で「学生写真」を指定します。学籍番号、氏名、または指定した写真ファイル名で照合します。未一致の写真は、一覧から写真を選び直せます。'],
    ],
    figures: [['roster-import', '対象名簿と登録済みの行を確認してから閉じる。']],
    tip: '研究室へ新規に登録する際は、入力ファイルまたはコピー範囲を3・4年生の行に絞ります。学年の範囲はこの演習の運用ルールです。',
  },
  {
    section: '名簿と研究室', title: '2〜7列をそのまま貼り付ける',
    intro: '「名簿・出欠表」または「研究室管理」→「学生と面談頻度を編集」の「Excel から貼り付け」を使用します。',
    steps: [
      ['見出しありは列名で照合する', '学籍番号と氏名は必要です。フリガナ・学年・タグ・写真ファイル名・面談コマは、見出しがあれば列順を変えて貼り付けられます。'],
      ['見出しなしは標準の列順を使う', '2列は学籍番号・氏名。4〜7列はテンプレート順です。3列目だけの場合、4、M1 など認識できる学年は学年、それ以外の値はフリガナになります。'],
      ['プレビューで個別の値を確認する', '学年が空欄の場合のみ既定値を任意で選べます。独立名簿では面談コマを扱いません。フリガナやタグ、写真ファイル名はプレビューで確認できます。'],
    ],
    figures: [['paste', 'フリガナを含む7列の貼り付けと、登録済み・新規の判定。']],
  },
  {
    section: '名簿と研究室', title: '研究室と面談頻度を設定する',
    intro: '演習では「マルチモーダル研究室」と「AI評価・設計研究室」に3・4年生を登録しました。',
    steps: [
      ['研究室と担当教員を登録する', '「研究室を追加」で名前と担当教員を入力します。「学生と面談頻度を編集」から追加・貼り付けを行い、所属研究室と学年を確認します。'],
      ['長さと頻度を分けて考える', '面談コマ数は1回あたりの長さです。面談頻度は毎週・隔週・3週に1回・4週に1回から選びます。隔週以上は開始週を指定し、同じ希望枠の学生を別の週へ振り分けます。'],
      ['希望枠を複数選ぶ', '授業や休講で希望枠が使えない週のために代替枠を登録します。2コマ面談では連続する時限が必要です。'],
    ],
    figures: [['frequency', '学生情報編集。面談頻度、開始週と複数の希望枠。']],
  },
  {
    section: '名簿と研究室', title: '15週間の予定と休講を管理する',
    intro: '月間表示で担当授業と個別指導を見ながら、半期分の空き枠をまとめて確認します。',
    steps: [
      ['半期の開始日を指定する', '「半期分を仮配置」で開始日を選び、「仮配置を確認」を押します。演習は4月6日開始です。件数と対象週を見て、必要なときだけ保存します。'],
      ['授業とかぶるときは代替枠を確認する', 'アプリは希望枠の中で授業・登録済みの予定を避け、空き枠がない場合は未配置件数を表示します。月間表で面談をダブルクリックせず、予定のボタンをクリックして編集できます。'],
      ['祝日・休講の日を登録する', '日付行の備考欄から休講のチェックと理由を登録します。演習では4月29日を「昭和の日」と設定しました。 Excel と A4 PDF の月間出力に進めます。'],
    ],
    figures: [['zemi', '月間カレンダーと色分け。'], ['zemi-plan', '半期分の仮配置プレビュー。']],
  },
  {
    section: '名簿と研究室', title: '研究ファイルと提出状況を記録する',
    intro: '「研究ファイル・タイムライン」は、選択した学生の提出項目・実ファイル・指導メモをひとつの流れで確認できます。',
    steps: [
      ['項目名・期限・並び順を決める', '「項目・並び順を編集」で、計画書、要旨、パネル、最終発表などを設定します。異なる研究室で期限が違う場合は、各研究室で記入します。'],
      ['ファイルを関連付ける', '学生と項目を選び、ファイルを登録またはドロップします。状態は「未提出」「提出済」「確認済」から選び、レビュー内容を指導メモに残します。'],
      ['一覧を出力する', '出力範囲を「この研究室を出力」または「全研究室まとめて出力」にして「提出状況一覧を出力」を押します。対象の学生と学年を確かめます。'],
    ],
    figures: [['timeline', '学生一覧、締切、提出状態、メモ、出力範囲の切り替え。']],
  },
  {
    section: '名簿と研究室', title: '提出状況一覧の読み方',
    intro: '出力される Excel は「提出状況一覧」と「ファイル詳細」の2シート構成です。下の図は演習データから出力した一覧の一部です。',
    steps: [
      ['提出状況一覧の 1 人 1 行を見る', '上段は目安日、下段は項目名です。◎は確認済、◯は提出済、—は未提出。1項目に複数ファイルがあるときは最も進んだ状態を表示します。'],
      ['提出数と小計を確認する', '提出数は「提出済・確認済の項目数 / 対象項目数」です。全研究室では担当教員・研究室でまとまり、同じ項目名が列でそろいます。研究室によって期限が異なる場合は、各研究室の期限が表示されます。'],
      ['ファイル詳細で根拠を確認する', 'ファイル名、状態、指導メモ、更新日時を参照できます。登録済みの実ファイルだけが一覧に含まれます。幅はA4横1枚に収まる設定です。'],
    ],
    detail: 'timeline',
  },
  {
    section: '会議・出力・保全', title: '会議と共通の空き時間',
    intro: '「会議・空き時間」は授業、委員会、既存会議を考慮して、参加者の空き枠を比較します。',
    steps: [
      ['必須と任意を分けて選ぶ', '「参加者」で必須参加、任意参加を指定します。日付を空欄にすると曜日別の比較ができ、指定するとその曜日だけに絞れます。'],
      ['ヒートマップから候補を選ぶ', '緑は必須メンバー全員の空き、黄は一部に空きがある状態です。セル内の数値で必須と任意の内訳を確認し、候補のセルをクリックします。'],
      ['会議名・教室を決める', '「AI 成果交流会・担当者確認」を例に、開始時限、所要コマ、教室を指定します。配置チェックで授業などとの重なりが出ないことを確認します。'],
    ],
    figures: [['meeting', '参加者と共通の空き時間、登録済みの会議。']],
  },
  {
    section: '会議・出力・保全', title: '年間提出用 Excel を出力する',
    intro: '「年間大学提出出力」で、前期・後期を一つのファイルにまとめます。',
    steps: [
      ['配置結果を確認する', '前期と後期の配置数を見て、エラー・警告を確認します。未配置がある場合も科目一覧に記載されます。必要に応じて時間割編集に戻ります。'],
      ['4つのシートで内容を確認する', '前期と後期の総合時間割、年間の科目・教員・教室一覧、教員別の年間担当コマ集計が含まれます。先に集計を見てから学期ごとの表に戻ると確認がスムーズです。'],
      ['保存先と版を決める', '出力後は年度と確認日を含む名前で保管します。Excel を開き、記載されている学期と年度が一致していることを確かめます。'],
    ],
    figures: [['annual', '年度と配置数を確認してから「年間時間割を出力」。']],
  },
  {
    section: '会議・出力・保全', title: 'バックアップと年度引き継ぎ',
    intro: '年度の切り替えや端末移行の前に「読込・バックアップ」で SQLite を保存します。',
    steps: [
      ['データと添付ファイルを揃える', 'バックアップには全年度とスナップショットが入ります。写真と研究ファイルは別にコピーします。演習の「演習用添付ファイル」には、写真と研究ファイルの例を収録しています。'],
      ['別の端末で参照先を選び直す', '復元後に名簿・研究室ごとに「写真フォルダを選択」を行います。研究ファイルはタイムラインの対象ファイルを編集し、「ファイルを変更」で保存先を選び直します。'],
      ['次年度を選んで進める', '「次年度へ引き継ぐ」は設定や下書きを引き継ぎ、研究室所属の学生は進級し、4年とM2は卒業・修了扱いになります。独立名簿は設定のみ継承します。空白が必要な場合は「空白の正式年度を新規作成」を選びます。'],
      ['年度削除は確認して行う', '「年度を管理…」から選んだ年度を削除できます。最後の正式年度は削除できません。削除対象の年度名を確認し、必要なら先にバックアップを取ります。'],
    ],
    figures: [['settings', '年度引き継ぎ・設定と、操作マニュアルを開く入口。']],
  },
  {
    section: '付録・標準テンプレート', title: 'teachers.xlsx 記入ガイド',
    intro: 'シート1の2行目から教員1人につき1行。実際に使用する教員を入力します。',
    steps: [
      ['必須は氏名', '教員コードがあると同名の教員を見分けやすくなります。保存時に列見出しと最初のシートを保持します。'],
      ['チェック値は既知の表記を使う', '○、はい、Y、1、TRUE は有効です。×、いいえ、N、0、FALSE、空欄は無効です。プレビューの注意欄に表示された値を確認して修正します。'],
    ],
    table: [
      ['列名', '必須', '入力方法', '演習例'],
      ['教員コード', '任意', '教員を見分ける文字列', 'T006'], ['氏名', '必須', '表示名', 'デミス・ハサビス'],
      ['フリガナ', '任意', '氏名の読み', 'デミスハサビス'], ['職名', '任意', '空欄は教員', '教授'],
      ['常勤', '任意', '○ / × など。空欄は非常勤', '○'], ['規定コマ', '任意', '0以上の数。空欄は0', '8'],
      ['7.5H制限', '任意', '○で1日の拘束時間上限を使用', '○'], ['最大時限', '任意', '1〜6。空欄は上限なし', '4'],
    ],
  },
  {
    section: '付録・標準テンプレート', title: 'courses.xlsx 記入ガイド',
    intro: '1科目を1行にまとめ、クラスが複数ある場合はクラス列にカンマで列挙します。',
    steps: [
      ['科目と学期を指定する', '演習の「ローカル探索基礎演習 I」は、前期・1年・連続2コマ・必修・A,B と指定します。授業担当や教室の個別希望は取込後に設定します。'],
      ['必修と対象学年を一緒に確認する', '対象学年が指定された必修は同学年の重複判定に使われます。1行目の見出しと入力規則を保持します。'],
    ],
    table: [
      ['列名', '必須', '入力方法', '演習例'],
      ['科目名', '必須', '科目の表示名', 'ローカル探索基礎演習 I'], ['学期', '任意', '前期 / 後期 / 通年。空欄は前期', '前期'],
      ['区分', '任意', 'マスタと同じ名称。空欄は専門講義', '演習(2コマ)'], ['対象学年', '任意', '1〜4。空欄は共通', '1'],
      ['連続コマ', '任意', '1 または 2。空欄は1', '2'], ['教員定数', '任意', '0以上の整数。空欄は1', '2'],
      ['教室数', '任意', '1以上の整数。空欄は1', '2'], ['必修', '任意', '○ / × など。空欄は選択科目', '○'],
      ['クラス', '任意', 'カンマ区切り。空欄は単独クラス', 'A,B'],
    ],
  },
  {
    section: '付録・標準テンプレート', title: 'students.xlsx 記入ガイド',
    intro: '学籍番号と氏名を必須にし、名前の読みや写真ファイル名は必要な場合に入力します。',
    steps: [
      ['学籍番号は文字列にする', '先頭に0を含む場合もそのまま入力します。既存行と同一の学籍番号は取込前に表示されます。'],
      ['名簿と研究室で使う列を確認する', '面談コマは研究室の面談に使われます。写真ファイル名を省略すると、写真フォルダ内で学籍番号や氏名との照合を試みます。'],
    ],
    table: [
      ['列名', '必須', '入力方法', '演習例'],
      ['学籍番号', '必須', '文字列。先頭の0を保持', '3XXD15002'], ['氏名', '必須', '名簿と出欠表に出す表示名', 'Claude'],
      ['フリガナ', '任意', '氏名の読み', 'クロード'], ['学年', '任意', '1〜4 / M1 / M2 / D。空欄は未設定', '3'],
      ['タグ', '任意', 'カンマなどで区切ったキーワード', '評価設計,映像'], ['写真ファイル名', '任意', '拡張子を含むファイル名', '3XXD15002_claude.jpg'],
      ['面談コマ', '任意', '1 または 2。空欄は1', '2'],
    ],
    tip: '独立名簿には1〜4年の全14名を収録し、研究室名簿は3・4年の計6名です。',
  },
]

const escape = (value: string) => value.replace(/[&<>"']/gu, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function formatTable(rows: string[][]) {
  return '<table><thead><tr>' + rows[0].map(v => '<th>' + escape(v) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.slice(1).map(row => '<tr>' + row.map(text => `<td class="${text === '◎' ? 'reviewed' : text === '◯' ? 'submitted' : ''}">${escape(text).replaceAll('\n', '<br>')}</td>`).join('') + '</tr>').join('') + '</tbody></table>'
}

export async function printCourseManual() {
  const directory = resolve(process.env.GAKKA_MANUAL_OUTPUT || '')
  if (!process.env.GAKKA_MANUAL_OUTPUT) throw new Error('GAKKA_MANUAL_OUTPUT is required.')
  const stats = JSON.parse(await readFile(join(directory, 'summary.json'), 'utf8')) as Record<string, number>
  const needed = new Set(['timetable', ...pages.flatMap(page => (page.figures ?? []).map(([screen]) => screen))])
  const images = new Map(await Promise.all([...needed].map(async screen => [
    screen, 'data:image/jpeg;base64,' + (await readFile(join(directory, 'screens', screen + '.jpg'))).toString('base64'),
  ] as const)))
  const figure = ([screen, caption]: Figure) => `<figure><img src="${images.get(screen)}" alt="${escape(caption)}"><figcaption>${escape(caption)}</figcaption></figure>`
  const book = await new ExcelJS.Workbook().xlsx.readFile(join(directory, '研究ファイル提出状況_全研究室.xlsx'))
  const report = book.worksheets[0]
  const timelineHeaders = ['研究室', '学年', '氏名', ...[5, 6, 7].map(col => report.getRow(3).getCell(col).text), '提出数']
  const reportData = Array.from({ length: stats.students }, (_, i) => {
    const row = report.getRow(i + 4)
    return [row.getCell(1).text.split(' ／ ').at(-1)!, ...[2, 4, 5, 6, 7, report.columnCount - 1].map(col => row.getCell(col).text)]
  })

  const count = pages.length + 2
  const footer = (page: number) => `<footer><span>内部学習交流用 • 架空の運用例</span><span>${String(page).padStart(2, '0')} / ${count}</span></footer>`
  const header = (section: string) => `<header><span>${APP_NAME}</span><span>${section}　／　v0.4.2</span></header>`
  const cover = `<section class="cover">${header('図解操作マニュアル')}
    <div class="cover-hero"><p class="kicker">シリコンバレー×杭州AIコース</p><h1>図解操作マニュアル</h1>
    <p>空白の年度から、条件・時間割・研究室・出欠表を整える<br>2026年度の演習データでたどる実操作ガイド</p></div>
    <div class="metrics"><div><b>${stats.courses}</b><span>科目</span></div><div><b>${stats.sections}</b><span>クラス</span></div><div><b>${stats.roster}</b><span>独立名簿の学生</span></div><div><b>${stats.students}</b><span>研究室の3・4年生</span></div></div>
    ${figure(['timetable', '演習の前期時間割。配置チェックと固定状態を同じ画面から確認。'])}
    <p class="tip">教材に含まれる人物名・製品名はデモ用の配役です。実在の教育課程や所属を表すものではありません。</p>${footer(1)}</section>`
  const contents = `<section>${header('目次')}<p class="kicker">演習の進め方</p><h1>目次</h1>
    <div class="flow"><div>年度を準備</div><div>条件を入力</div><div>配置を確認</div><div>名簿を出力</div></div>
    <div class="contents">${pages.map((p, i) => `<a href="#p${i+3}"><span>${escape(p.title)}</span><b>${String(i+3).padStart(2, '0')}</b></a>`).join('')}</div>
    <p class="tip">初めて試す場合は「演習を始める二つの入口」から、完成例の復元または空白年度の作成を選んでください。</p>${footer(2)}</section>`
  const body = pages.map((p, i) => `<section id="p${i+3}">${header(p.section)}
    <p class="kicker">${escape(p.section)}</p><h1>${escape(p.title)}</h1><p class="intro">${escape(p.intro)}</p>
    <ol>${p.steps.map(([title, detail]) => `<li><b>${escape(title)}</b><p>${escape(detail)}</p></li>`).join('')}</ol>
    ${p.figures ? `<div class="figures ${p.figures.length === 2 ? 'pair' : ''}">${p.figures.map(figure).join('')}</div>` : ''}
    ${p.table ? formatTable(p.table) : p.detail ? formatTable([timelineHeaders, ...reportData]) : ''}
    ${p.tip ? `<p class="tip">${escape(p.tip)}</p>` : ''}${footer(i+3)}</section>`).join('')
  const html = `<!doctype html><html lang="ja"><meta charset="utf-8"><title>${APP_NAME} 図解操作マニュアル v0.4.2</title>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
    <style>
      @page{size:A4 portrait;margin:12mm 13mm}
      *{box-sizing:border-box}
      body{margin:0;font:10.8pt/1.48 "Yu Gothic UI","Meiryo","Hiragino Sans",sans-serif;color:#182d43}
      section{position:relative;height:271mm;break-after:page;overflow:hidden}section:last-child{break-after:auto}
      header,footer{display:flex;justify-content:space-between;gap:10mm;padding:2mm 0;font-size:8.7pt;color:#435c74}
      header{border-bottom:1px solid #aac0d5}footer{border-top:1px solid #aac0d5;position:absolute;bottom:0;left:0;right:0}
      .kicker{font-size:10pt;letter-spacing:.11em;color:#23618e;font-weight:700;margin:6mm 0 1.1mm}
      h1{font-size:26pt;letter-spacing:.015em;line-height:1.17;margin:0 0 4mm;color:#102641}
      .intro,.tip{background:#eaf4fb;border-left:1mm solid #2d77a6;padding:2.6mm 3.5mm;margin:0 0 3.8mm}
      .tip{margin-top:3.2mm;background:#eff6f5;border-color:#2d756d;font-size:9.6pt}
      ol{margin:0 0 4mm;padding-left:7mm}li{padding-left:1mm;margin-bottom:2mm}li::marker{color:#23618e;font-weight:800}
      li p{margin:.4mm 0 0}li b{color:#102f4e}
      .figures{margin:0}.pair{display:grid;grid-template-columns:1fr 1fr;gap:3mm;align-items:start}
      figure{margin:0}.figures:not(.pair) figure img,.cover figure img{max-height:108mm}
      figure img{display:block;width:100%;object-fit:contain;background:#edf4f9;border:1px solid #a5bfd4}
      figcaption{font-size:9pt;color:#3b556e;margin-top:1.2mm}
      table{border-collapse:collapse;width:100%;margin-top:3mm;font-size:9.9pt}th,td{text-align:left;padding:2.1mm;border:1px solid #b6cadb;overflow-wrap:anywhere}
      th{background:#173a58;color:#fff;font-weight:700}tbody tr:nth-child(even){background:#f0f6fb}td.reviewed{background:#deeee2;text-align:center}td.submitted{background:#dceff9;text-align:center}
      .cover-hero{margin-top:10mm;border-left:2mm solid #377aa2;padding:3mm 6mm 5mm;background:#eaf4fb}
      .cover-hero p{margin:2mm 0;color:#35546e}.cover h1{font-size:32pt;margin:3mm 0}
      .metrics,.flow{display:grid;grid-template-columns:repeat(4,1fr);gap:3mm;margin:5mm 0}
      .metrics div,.flow div{padding:2.8mm;background:#e7f0f7;color:#214d70;display:grid;justify-items:center;text-align:center;font-weight:bold}
      .metrics b{font-size:19pt}.metrics span,.flow div{font-size:9pt}
      .contents{display:grid;grid-template-columns:1fr 1fr;gap:0 7mm}
      .contents a{text-decoration:none;display:flex;justify-content:space-between;color:#173852;padding:2.3mm 1.3mm;border-bottom:1px solid #d0dfeb;font-size:9.4pt;gap:2mm}
      .contents a b{color:#23618e}
    </style><body>${cover}${contents}${body}</body></html>`
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } })
  try {
    await window.loadURL('about:blank')
    await window.webContents.executeJavaScript(`document.open(); document.write(${JSON.stringify(html)}); document.close();`)
    await window.webContents.executeJavaScript('document.fonts.ready.then(() => Promise.all(Array.from(document.images, image => image.decode())))')
    const overflows = await window.webContents.executeJavaScript(`Array.from(document.querySelectorAll('section')).flatMap((section, i) => {
      const footer = section.lastElementChild.getBoundingClientRect().top;
      return Array.from(section.children).slice(0,-1).some(el => el.getBoundingClientRect().bottom > footer - 6) ? [i+1] : [];
    })`) as number[]
    if (overflows.length) throw new Error('Manual layout exceeds page boundaries: ' + overflows.join(', '))
    const pdf = await window.webContents.printToPDF({ preferCSSPageSize: true, pageSize: 'A4', printBackground: true })
    await writeFile(join(directory, '操作マニュアル.pdf'), pdf)
    console.log('Printed manual:', count, 'pages')
  } finally { window.destroy() }
}
