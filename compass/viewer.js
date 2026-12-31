/* 원본 보기: 서버가 관리자에게만 보내는 원본 파일을 받아 이 화면 안에서 그린다.
   파일은 이 브라우저의 메모리에만 있고 저장하지 않는다. 관리자로 접속하지 않으면 서버가 보내지 않는다.
   한글(hwp, hwpx)은 @rhwp/core 0.9.3(MIT), PDF는 pdf.js 6.5.438(Apache-2.0)로 그린다. */
const Viewer = (() => {
  let run = 0, close = () => {}, hwpReady = null, pdfReady = null, Pack = null;
  const un64 = t => { const s = atob(t), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };

  async function getFile(id, step) {
    const f = await api('origin', { id }), out = new Uint8Array(f.size); let at = 0;
    for (let n = 0; n < f.parts; n++) { step(n, f.parts); const b = un64((await api('part', { t: f.t, n })).data); out.set(b, at); at += b.length; }
    if (at !== f.size) throw Error('원본을 끝까지 받지 못했습니다.');
    return out;
  }
  function loadHwp() {
    return hwpReady ||= (async () => {
      const ctx = document.createElement('canvas').getContext('2d'); let last = '';
      globalThis.measureTextWidth = (font, text) => { if (font !== last) { ctx.font = font; last = font; } return ctx.measureText(text).width; };
      const m = await import('./rhwp.js'), res = await fetch('https://cdn.jsdelivr.net/npm/@rhwp/core@0.9.3/rhwp_bg.wasm', { integrity: 'sha384-ajWrnmmElY1MrRpKcTtQiDB+i7pCFxiZk2hSu3sDg/EXMNMtqhPljz/SzyAoAlXh' }); if (!res.ok) throw 0;
      await m.default({ module_or_path: await res.arrayBuffer() }); return m.HwpDocument;
    })().catch(e => { hwpReady = null; throw e; });
  }
  function loadPdf() {
    return pdfReady ||= (async () => {
      const lib = await import('./pdf.js'); lib.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.js', document.baseURI).href;
      let data = null; const pack = () => data ||= fetch('pdf-data.json').then(r => r.json());
      Pack = class { async fetch({ filename }) { const d = (await pack())[filename]; if (!d) throw Error(filename); return un64(d); } };
      return lib;
    })().catch(e => { pdfReady = null; throw e; });
  }
  /* 쪽 자리를 먼저 만들고 화면에 가까워진 쪽만 그린다. */
  function pages(box, count, size, draw) {
    const jobs = new Map(), io = new IntersectionObserver(es => es.forEach(e => {
      const n = +e.target.dataset.n;
      if (e.isIntersecting && !jobs.has(n)) { jobs.set(n, 1); Promise.resolve(draw(n, e.target)).catch(() => { e.target.textContent = `${n + 1}쪽을 그리지 못했습니다.`; }); }
      else if (!e.isIntersecting && jobs.has(n)) { jobs.delete(n); e.target.querySelectorAll('img').forEach(i => URL.revokeObjectURL(i.src)); e.target.replaceChildren(); }
    }), { rootMargin: '1200px 0px' });
    box.replaceChildren();
    for (let n = 0; n < count; n++) { const d = document.createElement('div'), [w, h] = size(n); d.className = 'page'; d.dataset.n = n; d.style.aspectRatio = `${w}/${h}`; d.setAttribute('role', 'img'); d.setAttribute('aria-label', `${n + 1}쪽`); box.append(d); io.observe(d); }
    return () => io.disconnect();
  }
  async function hwp(bytes, box) {
    const H = await loadHwp(), doc = new H(bytes), n = doc.pageCount(), first = doc.renderPageSvg(0);
    const dim = s => { const v = s.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/); return v ? [+v[1], +v[2]] : [794, 1123]; };
    const stop = pages(box, n, () => dim(first), (i, el) => {
      const svg = i ? doc.renderPageSvg(i) : first, img = new Image(), [w, h] = dim(svg);
      el.style.aspectRatio = `${w}/${h}`; img.alt = ''; img.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })); el.replaceChildren(img);
    });
    return [n, () => { stop(); doc.free(); }];
  }
  async function pdf(bytes, box) {
    const lib = await loadPdf(), task = lib.getDocument({ data: bytes, BinaryDataFactory: Pack, cMapUrl: 'x/', standardFontDataUrl: 'x/', wasmUrl: 'x/', cMapPacked: true, useWorkerFetch: false });
    const doc = await task.promise, v = (await doc.getPage(1)).getViewport({ scale: 1 });
    const stop = pages(box, doc.numPages, () => [v.width, v.height], async (i, el) => {
      const p = await doc.getPage(i + 1), one = p.getViewport({ scale: 1 }); el.style.aspectRatio = `${one.width}/${one.height}`;
      const vp = p.getViewport({ scale: Math.min(3, el.clientWidth / one.width * Math.min(2, devicePixelRatio || 1)) }), c = document.createElement('canvas');
      c.width = vp.width; c.height = vp.height; el.replaceChildren(c); await p.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: vp }).promise;
    });
    return [doc.numPages, () => { stop(); task.destroy(); }];
  }
  /* 열기. say(글, 상태)로 진행을 알린다. */
  async function open(box, say, id, path, size) {
    stop(); const my = run, ext = path.split('.').pop().toLowerCase(), live = () => my === run;
    if (!['hwp', 'hwpx', 'pdf', 'md'].includes(ext)) { say('이 형식은 앱 안에서 볼 수 없습니다. 아래 구글 드라이브에서 열어 주세요.', 'fail'); return; }
    say('원본을 가져오는 중입니다.', 'work');
    let bytes;
    try { bytes = await getFile(id, (n, all) => { if (live() && all > 1) say(`원본을 가져오는 중입니다. ${all}개로 나눈 것 가운데 ${n + 1}번째를 받고 있습니다.`, 'work'); }); } catch (e) { if (live()) say(e.message + ' 아래 구글 드라이브에서 열 수도 있습니다.', 'fail'); return; }
    if (!live()) return;
    say('문서를 그리는 중입니다.', 'work');
    try {
      if (ext === 'md') { const d = document.createElement('div'); d.className = 'plain'; d.textContent = new TextDecoder().decode(bytes); box.replaceChildren(d); say(''); return; }
      const [n, end] = await (ext === 'pdf' ? pdf : hwp)(bytes, box);
      if (!live()) return end();
      close = end; say(`${n}쪽${ext === 'pdf' ? '' : '. 글꼴이나 표 모양이 한글 프로그램과 조금 다를 수 있습니다.'}`);
    } catch { if (live()) { box.replaceChildren(); say('문서를 그리지 못했습니다. 아래 구글 드라이브에서 열어 주세요.', 'fail'); } }
  }
  function stop() { run++; close(); close = () => {}; }
  return { open, stop };
})();
