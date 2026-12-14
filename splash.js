/* スプラッシュ（index.html / home.html）。同一セッションで1回だけ。
   長さは 表示2.45秒 ＋ フェード0.55秒 ＝ 3.0秒。

   白い画面にロゴ「ATLAS COMIC」がふわっと出て、電気のように「チリチリッ」と3回走る演出。
     0.15秒〜    ロゴがふわっと浮かぶ（0.5秒）
     0.65秒      「チリチリッ」（強）
     1.15秒      「チリッ」（弱）
     1.65秒      「チリチリッ」（強）
     2.1〜2.45秒 ロゴだけ先に消える（.splash-out）
     2.45〜3.0秒 白い幕がフェードアウトしてサイトへ
   ・ロゴを白い幕と一緒に消すと、ホームが見え始めても黒い文字が半透明で残って見えてきつかったので、
     ロゴを消し切ってから幕を開ける。タップで飛ばした時も、ロゴは幕より早く消える
   ・「チリチリッ」1回（約0.42秒）の中身：
     - ロゴがカクカクと横にぶれて傾き、グレーの残像が左右にずれる（.splash-title の transform / text-shadow）
     - ロゴの横帯（ロゴを帯状に切ったもの .splash-slice）が左右にずれて出たり消えたりする。1本は白黒反転の帯
     - 文字のまわりと文字どうしの間に、黒い放電が走る（canvas .splash-spark）。放電の形は0.045秒ごとに変わる
   ・色は白と黒（とその間のグレー）だけ。色の付いたにじみ・放電は使わない
   ・画面全体の明るさは変えない（黒い画面・稲光・白黒反転は目に悪いとのことでやめた）。派手にするのはロゴのまわりだけ
   ・OSの「視差効果を減らす」（prefers-reduced-motion）が有効なら、動かさずにロゴを出すだけ
   ・タップ／クリック／キー操作でいつでも飛ばせる（その場でフェード）
   ・隠しコマンド：スプラッシュ中にタイトル「ATLAS COMIC」そのものを押すと、約1分のモーションビデオ
     『THE ATLAS EXPEDITION』（adventure.js）が流れる。見終わる／スキップするとそのままサイトへ
   ※2026-12-02 に雷の版をいくつか試した（黒い画面＋稲光＋白黒反転、白地に黒い稲妻でロゴが裂ける＋集中線）。
     目にきつい・雷はいらないとのことで「チリッ」だけ残した。
     （ロゴは動かさずにまわりを電撃がぐるぐる回るだけの版も試したが、この版に戻した）
     その前は白地にロゴが奥からぼわっと浮かぶだけのシンプル版（commit 514041f まで）、
     さらに前は1文字ずつ上から叩きつける版（87ef710 まで）。どちらも git の履歴に残っている */
(function () {
    var HOLD_MS = 2450;
    var FADE_MS = 550;
    var T_SHOW = 150;     // ロゴが浮かび始める
    var SHOW_MS = 500;
    var TITLE_OUT_MS = 350;   // 幕より先にロゴだけ消す時間（style.css の .splash-out と同じ値）
    var ZAPS = [          // 「チリチリッ」の時刻と強さ（1＝いちばん強い）。最後の1回はロゴが消え始める前に終わらせる
        { t: 650, power: 1 },
        { t: 1150, power: 0.55 },
        { t: 1650, power: 1 }
    ];
    var ZAP_MS = 420;     // 「チリチリッ」1回の長さ
    var T_END = HOLD_MS + FADE_MS;

    function run() {
        if (sessionStorage.getItem('splashShown')) {
            var el = document.getElementById('splashOverlay');
            if (el) el.remove();
            return;
        }
        sessionStorage.setItem('splashShown', '1');

        var overlay = document.getElementById('splashOverlay');
        var title = overlay && overlay.querySelector('.splash-title');
        if (!overlay || !title) return;

        document.body.style.overflow = 'hidden';

        var reduce = window.matchMedia &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        var canMove = !reduce && Element.prototype.animate &&
            !!document.createElement('canvas').getContext;
        var stopSpark = canMove ? spark(overlay, title) : null;
        if (!canMove) overlay.classList.add('splash-calm');

        function hideTitle() {
            title.classList.add('splash-out');
        }

        var ended = false;
        function fadeOut() {
            if (ended) return;
            ended = true;
            hideTitle();
            overlay.classList.add('splash-fadeout');
            window.removeEventListener('keydown', fadeOut);
            setTimeout(function () {
                if (stopSpark) stopSpark();
                overlay.remove();
                document.body.style.overflow = '';
            }, FADE_MS);
        }
        var titleTimer = setTimeout(hideTitle, HOLD_MS - TITLE_OUT_MS);
        var holdTimer = setTimeout(fadeOut, HOLD_MS);
        overlay.addEventListener('pointerdown', fadeOut);
        window.addEventListener('keydown', fadeOut);

        // 隠しコマンド。押した瞬間に自動フェードを止めて adventure.js を読み込む。
        // 音を鳴らす許可はユーザー操作の中でしか下りないので、AudioContext はここで作っておく
        var secretAc = null, secretOn = false;
        title.addEventListener('pointerdown', function (e) {
            e.stopPropagation();   // 背景の「押したら閉じる」には渡さない
            if (ended || secretOn) return;
            secretOn = true;
            clearTimeout(titleTimer);
            clearTimeout(holdTimer);
            window.removeEventListener('keydown', fadeOut);
            var AC = window.AudioContext || window.webkitAudioContext;
            try { secretAc = AC ? new AC() : null; } catch (err) { secretAc = null; }
            unlockAudio(secretAc);
            loadAdventure(function (ok) {
                if (!ok || !window.AtlasAdventure) {
                    if (secretAc && secretAc.close) secretAc.close().catch(function () {});
                    fadeOut();
                    return;
                }
                window.AtlasAdventure.play({ audioContext: secretAc, onEnd: fadeOut });
            });
        });
        // iOS は pointerdown だけでは音の許可が下りないことがあるので、指を離した時（click）にもう一度起こす
        title.addEventListener('click', function (e) {
            e.stopPropagation();
            unlockAudio(secretAc);
        });
    }

    // 無音を1回鳴らして音声を使える状態にする（主に iOS 向け）
    function unlockAudio(ac) {
        if (!ac) return;
        try {
            var src = ac.createBufferSource();
            src.buffer = ac.createBuffer(1, 1, 22050);
            src.connect(ac.destination);
            src.start(0);
            if (ac.resume) ac.resume().catch(function () {});
        } catch (e) { /* 音が出なくても映像は流す */ }
    }

    function loadAdventure(cb) {
        if (window.AtlasAdventure) { cb(true); return; }
        var s = document.createElement('script');
        s.src = '/adventure.js';
        s.onload = function () { cb(true); };
        s.onerror = function () { cb(false); };
        document.head.appendChild(s);
    }

    // ===== ロゴの出現と「チリッ」。止める関数を返す =====
    function spark(overlay, title) {
        var vw = window.innerWidth, vh = window.innerHeight;
        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        var canvas = document.createElement('canvas');
        canvas.className = 'splash-spark';
        canvas.width = Math.round(vw * dpr);
        canvas.height = Math.round(vh * dpr);
        overlay.appendChild(canvas);
        var ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        title.classList.add('splash-lit');
        title.animate([
            { opacity: 0, filter: 'blur(6px)' },
            { opacity: 1, filter: 'blur(0)' }
        ], { duration: SHOW_MS, delay: T_SHOW, easing: 'cubic-bezier(.25,.1,.25,1)', fill: 'backwards' });

        var main = title.querySelector('.splash-main') || title;
        var label = main.textContent;   // 帯（.splash-slice）を足す前の文字を覚えておく

        var arcs = [];   // 放電 { from, to, pts, step, born, power }
        var events = ZAPS.slice();
        var start = performance.now();
        var raf = requestAnimationFrame(frame);
        var stopped = false;

        function frame(now) {
            if (stopped) return;
            var t = now - start;
            while (events.length && t >= events[0].t) {
                var ev = events.shift();
                zap(start + ev.t, ev.power);
            }
            draw(now);
            if (t < T_END) raf = requestAnimationFrame(frame);
        }

        // 「チリチリッ」1回。power で強さ（ぶれ幅・帯の数・放電の数と長さ）が変わる
        function zap(at, power) {
            jolt(power);
            slices(power);
            var r = title.getBoundingClientRect();
            var n = Math.round(8 * power);
            for (var i = 0; i < n; i++) {
                var x = r.left + 16 + Math.random() * (r.width - 32);
                var y = r.top + Math.random() * r.height;
                var to;
                if (i % 3 === 2) {
                    // 3本に1本は、文字から文字へ横に飛ぶ長めの放電
                    var dist = (40 + Math.random() * 90) * power * (Math.random() < 0.5 ? -1 : 1);
                    to = [Math.min(Math.max(x + dist, r.left + 16), r.right - 16), r.top + Math.random() * r.height];
                } else {
                    // それ以外は文字から外へ飛び出す短い放電
                    var ang = Math.random() * Math.PI * 2, len = (18 + Math.random() * 42) * (0.6 + power * 0.4);
                    to = [x + Math.cos(ang) * len, y + Math.sin(ang) * len];
                }
                arcs.push({
                    from: [x, y], to: to, step: -1, pts: null,
                    born: at + Math.random() * (ZAP_MS - 140), power: 0.55 + 0.45 * power
                });
            }
        }

        // ロゴ全体がカクカクと横にぶれて傾き、グレーの残像が左右にずれる（なめらかに動かさず、段々に飛ぶ）
        function jolt(power) {
            var keys = [];
            for (var i = 0; i < 9; i++) {
                var x = (Math.random() - 0.5) * 10 * power;
                var k = (Math.random() - 0.5) * 12 * power;
                var c = (2 + Math.random() * 3) * power * (Math.random() < 0.5 ? -1 : 1);
                keys.push({
                    transform: 'translateX(' + x.toFixed(1) + 'px) skewX(' + k.toFixed(1) + 'deg)',
                    textShadow: c.toFixed(1) + 'px 0 rgba(16,11,6,.4), ' + (-c).toFixed(1) +
                        'px 0 rgba(16,11,6,.18)',
                    easing: 'steps(1, end)'
                });
            }
            keys.unshift({ transform: 'none', easing: 'steps(1, end)' });
            keys.push({ transform: 'none' });
            title.animate(keys, { duration: ZAP_MS, easing: 'linear' });
        }

        // ロゴの横帯：ロゴを帯状に切って（白地に黒文字）重ね、左右にずらして出したり消したりする。
        // 帯は白い地ごと動くので、元の文字がその帯の所だけ横にずれたように見える。2本目だけ白黒反転（黒地に白文字）
        function slices(power) {
            var n = Math.round(4 * power);
            for (var i = 0; i < n; i++) {
                var top = Math.random() * 85, h = 6 + Math.random() * 22;
                var el = document.createElement('span');
                el.className = 'splash-slice';
                el.setAttribute('aria-hidden', 'true');
                el.textContent = label;
                el.style.clipPath = 'inset(' + top.toFixed(1) + '% 0 ' + Math.max(0, 100 - top - h).toFixed(1) + '% 0)';
                if (i === 1) el.classList.add('splash-slice-invert');
                main.appendChild(el);
                var keys = [];
                for (var k = 0; k < 7; k++) {
                    keys.push({
                        transform: 'translateX(' + ((Math.random() - 0.5) * 28 * power).toFixed(1) + 'px)',
                        opacity: Math.random() < 0.65 ? 1 : 0,
                        easing: 'steps(1, end)'
                    });
                }
                keys.push({ transform: 'none', opacity: 0 });
                var anim = el.animate(keys, {
                    duration: ZAP_MS * (0.5 + Math.random() * 0.5),
                    delay: Math.random() * ZAP_MS * 0.4, easing: 'linear', fill: 'both'
                });
                anim.onfinish = remover(el);
            }
        }

        function remover(el) {
            return function () { el.remove(); };
        }

        // 放電：0.04秒で伸びて、0.12秒そのまま、0.2秒で薄れる。その間、形は0.045秒ごとに作り直してバチバチさせる
        var GROW = 40, HOLD = 120, LIFE = 200;
        function draw(now) {
            ctx.clearRect(0, 0, vw, vh);
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            for (var i = 0; i < arcs.length; i++) {
                var a = arcs[i], age = now - a.born;
                if (age < 0 || age > GROW + HOLD + LIFE) continue;
                var step = Math.floor(age / 45);
                if (step !== a.step) {
                    var len = Math.hypot(a.to[0] - a.from[0], a.to[1] - a.from[1]);
                    a.pts = jagged([a.from, a.to], len * 0.45, 5);
                    a.step = step;
                }
                var prog = Math.min(age / GROW, 1);
                var k = age < GROW + HOLD ? 1 : 1 - (age - GROW - HOLD) / LIFE;
                stroke(a.pts, Math.max(1, Math.ceil(prog * (a.pts.length - 1))), 1, k * a.power);
            }
        }

        // 黒い放電：外側の薄いグレーのぼかし → グレー → 黒い芯、の3重に描く（色はサイトの黒 #100B06）
        function stroke(pts, n, w, a) {
            var passes = [
                [w * 6, 'rgba(16,11,6,' + (0.08 * a) + ')', 12],
                [w * 2.4, 'rgba(16,11,6,' + (0.3 * a) + ')', 4],
                [Math.max(w * 1.2, 1), 'rgba(16,11,6,' + a + ')', 0]
            ];
            for (var p = 0; p < passes.length; p++) {
                ctx.lineWidth = passes[p][0];
                ctx.strokeStyle = passes[p][1];
                ctx.shadowBlur = passes[p][2];
                ctx.shadowColor = 'rgba(16,11,6,' + (0.35 * a) + ')';
                ctx.beginPath();
                ctx.moveTo(pts[0][0], pts[0][1]);
                for (var i = 1; i <= n && i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
                ctx.stroke();
            }
            ctx.shadowBlur = 0;
        }

        return function () {
            stopped = true;
            cancelAnimationFrame(raf);
        };
    }

    // 折れ線の各区間を「真ん中をずらして2つに割る」を levels 回くり返して、放電のギザギザを作る
    function jagged(pts, disp, levels) {
        for (var lv = 0; lv < levels; lv++) {
            var next = [pts[0]];
            for (var i = 1; i < pts.length; i++) {
                var a = pts[i - 1], b = pts[i];
                var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
                var off = (Math.random() - 0.5) * disp;
                next.push([(a[0] + b[0]) / 2 - dy / len * off, (a[1] + b[1]) / 2 + dx / len * off]);
                next.push(b);
            }
            pts = next;
            disp *= 0.55;
        }
        return pts;
    }

    // ナビの先読み（Speculation Rules / nav-menu.js）でこのページが裏で
    // レンダリングされている間は何もしない。ここで走らせてしまうと
    // 実際には表示されないまま splashShown を立ててしまい、
    // 本当に開いた時にスプラッシュが出なくなる。
    // 表に出た（＝先読みが採用された）タイミングで初めて実行する。
    if (document.prerendering) {
        document.addEventListener('prerenderingchange', run, { once: true });
    } else {
        run();
    }
})();
