// ジャンル（アクション・SF・サスペンス…）の収集バッチ
//
// 楽天のジャンルは「少年・少女・青年」までしかないので、作品の中身のジャンルは
// AniList から取る。data/manga-all.json の各シリーズを AniList で引き、
// ジャンル名（英語のまま）だけを data/genres.json に落とす。
// 日本語の表示名への変換は rakuten-adapter.js の THEME_GENRES が持つ。
// 作品ページ（detail.html）のジャンル欄と、ホームのテーマ絞り込みがこれを使う。
//
//   node scripts/collect-genres.js            全件
//   node scripts/collect-genres.js --limit 50 先頭50件だけ（動作確認用）
//
// AniList は APIキー不要・レート制限 30req/分。
// 1リクエストに10件をエイリアスで相乗りさせ、2.2秒間隔で回して約5分。

const fs = require('fs');
const path = require('path');
const { normalizeSearchKey } = require('../search-normalize.js');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'data', 'manga-all.json');
const OUT = path.join(ROOT, 'data', 'genres.json');

// 索引のキーは画面側が引く時とまったく同じ作り方にしないと引けない。
// 作品ページもホームも normalizeSearchKey(extractSeriesName(title)) で引くので、
// extractSeriesName を rakuten-adapter.js から現物のまま持ってくる
// （collect-anime.js と同じやり方。理由もあちらに書いてある）
const extractSeriesName = (() => {
  const src = fs.readFileSync(path.join(ROOT, 'rakuten-adapter.js'), 'utf8');
  const m = src.match(/function extractSeriesName\(title\)\s*\{[\s\S]*?\n\}/);
  if (!m) throw new Error('rakuten-adapter.js から extractSeriesName を取り出せませんでした');
  return new Function(`${m[0]}; return extractSeriesName;`)();
})();

const ENDPOINT = 'https://graphql.anilist.co';
const BATCH = 10;      // 1リクエストに載せる作品数
const CANDIDATES = 5;  // 1作品あたり見る検索結果の数（1位が別作品のことがあるため）
const INTERVAL = 2200; // ms。30req/分に収める

// 成人向けの区分はジャンルとして出さない
const EXCLUDED_GENRES = new Set(['Ecchi', 'Hentai']);

const limitArg = process.argv.indexOf('--limit');
const LIMIT = limitArg > -1 ? Number(process.argv[limitArg + 1]) : Infinity;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Page でラップするのは collect-anime.js と同じ理由（1件でも未ヒットだと
// Media 直引きは 404 になり、相乗りの他作品まで null になる）
const FIELDS = `media(search:$s%i, type:MANGA){
  title{ native romaji english }
  synonyms
  genres
  staff(perPage:6){ nodes{ name{ native } } }
}`;

function buildQuery(n) {
  const vars = Array.from({ length: n }, (_, i) => `$s${i}:String`).join(',');
  const body = Array.from({ length: n }, (_, i) =>
    `m${i}:Page(perPage:${CANDIDATES}){${FIELDS.replace('%i', i)}}`
  ).join('\n');
  return `query(${vars}){\n${body}\n}`;
}

async function request(titles) {
  const query = buildQuery(titles.length);
  const variables = {};
  titles.forEach((t, i) => { variables[`s${i}`] = t; });

  for (let attempt = 0; attempt < 4; attempt++) {
    // 応答が返らないまま待ち続けて全体が止まったことがあるので、30秒で打ち切って再試行する
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(30000),
      });

      if (res.status === 429) {
        const wait = Math.min(Number(res.headers.get('retry-after')) || 60, 120) + 1;
        console.log(`\n  レート制限。${wait}秒待機`);
        await sleep(wait * 1000);
        continue;
      }
      if (!res.ok && res.status !== 404) {
        console.log(`\n  HTTP ${res.status}。5秒後に再試行`);
        await sleep(5000);
        continue;
      }
      const json = await res.json();
      return json.data || {};
    } catch (err) {
      console.log(`\n  通信エラー（${err.name}）。5秒後に再試行`);
      await sleep(5000);
    }
  }
  return {};
}

// 著者が同じか。楽天の著者欄は「大場 つぐみ/小畑 健」のように複数人・空白入りなので、
// 空白を除いた著者欄に AniList のスタッフ（日本語名）の誰かが含まれていれば同じとみる。
// 日本語名が1人も登録されていない作品は判定できないので null を返す
function authorMatch(author, media) {
  const names = (media.staff && media.staff.nodes || [])
    .map((n) => n.name && n.name.native)
    .filter(Boolean)
    .map((n) => n.replace(/[\s　]/g, ''));
  if (names.length === 0) return null;
  const a = (author || '').replace(/[\s　]/g, '');
  if (!a) return null;
  return names.some((n) => a.includes(n));
}

function titleKeys(media) {
  return [media.title.native, media.title.romaji, media.title.english, ...(media.synonyms || [])]
    .filter(Boolean)
    .map(normalizeSearchKey)
    .filter(Boolean);
}

// 検索結果の中から同じ作品を選ぶ。AniList の検索はあいまいなので、
//   1. 作品名が問い合わせと同じキーに正規化され、著者も食い違わないもの
//   2. 著者が一致していて、作品名が一方を含むもの
//      （「The JOJOLands」→「ジョジョの奇妙な冒険 The JOJOLands」、
//        「花より男子」→「花より男子(だんご)」のような表記違いを拾う）
// の順に探す。著者を見ないと「風光る」で同名の別作品（野球漫画）を拾ってしまう
function pickSameWork(queryTitle, author, medias) {
  const key = normalizeSearchKey(queryTitle);
  if (!key) return null;

  const exact = medias.find((m) =>
    titleKeys(m).includes(key) && authorMatch(author, m) !== false
  );
  if (exact) return exact;

  return medias.find((m) =>
    authorMatch(author, m) === true &&
    titleKeys(m).some((k) => k.includes(key) || key.includes(k))
  ) || null;
}

(async () => {
  const all = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const series = all.slice(0, Math.min(all.length, LIMIT));
  console.log(`対象: ${series.length}件 / バッチ${BATCH}件 = ${Math.ceil(series.length / BATCH)}リクエスト`);

  const out = {};
  let found = 0, noGenre = 0, mismatched = 0, noHit = 0;

  for (let i = 0; i < series.length; i += BATCH) {
    const chunk = series.slice(i, i + BATCH);
    const titles = chunk.map((x) => extractSeriesName(x.displayTitle || x.title));
    const data = await request(titles);

    chunk.forEach((item, k) => {
      const queryTitle = titles[k];
      const medias = (data[`m${k}`] && data[`m${k}`].media) || [];
      if (medias.length === 0) { noHit++; return; }

      const media = pickSameWork(queryTitle, item.author, medias);
      if (!media) { mismatched++; return; }

      const genres = (media.genres || []).filter((g) => !EXCLUDED_GENRES.has(g));
      if (genres.length === 0) { noGenre++; return; }

      out[normalizeSearchKey(queryTitle)] = genres;
      found++;
    });

    const done = Math.min(i + BATCH, series.length);
    process.stdout.write(`\r  ${done}/${series.length}  ジャンルあり ${found}件`);
    if (done < series.length) await sleep(INTERVAL);
  }

  console.log('');
  fs.writeFileSync(OUT, JSON.stringify(out), 'utf8');

  const counts = {};
  Object.values(out).flat().forEach((g) => { counts[g] = (counts[g] || 0) + 1; });

  console.log(`\n===== 完了 =====`);
  console.log(`ジャンルあり : ${found}件 (${(found / series.length * 100).toFixed(1)}%)`);
  console.log(`別作品と判定 : ${mismatched}件（あいまい検索の誤ヒットを除外）`);
  console.log(`ジャンル未登録: ${noGenre}件`);
  console.log(`AniList未収録: ${noHit}件`);
  console.log('ジャンル別:', Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([g, n]) => `${g} ${n}`).join(' / '));
  console.log(`出力: data/genres.json (${(fs.statSync(OUT).size / 1024).toFixed(1)} KB)`);
})();
