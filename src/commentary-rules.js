// Calls for offside, cards, penalties, the video review and one-twos. They are kept
// apart from COMMENTARY_BANK, whose size and shape are fixed.
const scripts = {
  offside: ['旗が上がりました、オフサイドです。|{player}、わずかに飛び出していました。オフサイド。|{team}のボールです。ラインの裏は、オフサイドの判定。',
    '最終ラインとの駆け引きが続きます。|あと半歩、我慢できるかどうかです。'],
  yellowCard: ['イエローカード！ {player}に警告です。|主審がカードを掲げました、{player}に黄色。|ここは警告が出ます。{player}、イエローカード。',
    'この後の守り方が難しくなります。|次の接触には気を付けたいところ。'],
  redCard: ['レッドカード！ {player}が退場です！|赤いカードが出ました！ {player}、ピッチを去ります。|退場です！ {player}はここで試合を終えます。',
    '残りの時間を一人少ない人数で戦います。|配置の組み直しを迫られます。'],
  penalty: ['笛が鳴った！ ペナルティキックです！|主審がスポットを指しました、PKです！|エリア内のファウル、{team}にペナルティキック！',
    'キーパーとの一対一になります。|スタジアムの視線が一点に集まります。'],
  varCheck: ['ここで得点の確認が入ります。ビデオ判定です。|主審が耳に手を当てています。オフサイドの確認です。|VARのチェックが入りました。',
    '判定を待ちましょう。|得点は認められるでしょうか。'],
  oneTwo: ['ワンツー！ {receiver}が抜け出した！|壁パスで一人かわしました、{receiver}！|出して、もらって、{receiver}が前へ！',
    '相手が食いついた裏を使いました。|息の合った連係です、{team}。'],
  noGoal: ['ノーゴール！ オフサイドで得点は取り消しです。|取り消されました！ その前にオフサイドがありました。|ゴールは認められません、オフサイドです。',
    'スコアは{score}に戻ります。|{opponent}にとっては命拾いとなりました。'],
};
export const RULES_BANK = Object.fromEntries(Object.entries(scripts).map(([category, [calls, replies]]) => [category,
  calls.split('|').flatMap((call, i) => replies.split('|').map((reply, j) => ({ id: `${category}-${i * 5 + j}`, text: call + reply })))]));
