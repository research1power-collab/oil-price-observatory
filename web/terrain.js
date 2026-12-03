(function () {
  'use strict';
  const PAL = {
    dark: { bg: '#0b1820', floor: '#12262f', grid: '#2a4651', text: '#e9f4f2', dim: '#b4cacd', sel: '#ffffff',
      stops: ['#1f5f6b', '#2f8f8a', '#6cc3a0', '#e7c46f', '#f29a5b'] },
    light: { bg: '#f4f8f6', floor: '#e3ece9', grid: '#c3d4cf', text: '#12303a', dim: '#3f5c63', sel: '#0b2a33',
      stops: ['#9fd0cc', '#55a99f', '#2f7f74', '#c98a2b', '#b4561c'] }
  };
  const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  function ramp(stops, t) {
    t = Math.max(0, Math.min(1, t)); const k = t * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(k)), f = k - i;
    const a = hex(stops[i]), b = hex(stops[i + 1]); return a.map((v, j) => v + (b[j] - v) * f);
  }
  const css = c => 'rgb(' + c.map(v => Math.round(v * 255)).join(',') + ')';

  function mount(el, opt) {
    const all = opt.rows.map(([k, v]) => ({ key: k, y: +k.slice(0, 4), m: +k.slice(5, 7) - 1, v }));
    const vmax = Math.max(...all.map(c => c.v)), vmin = Math.min(...all.map(c => c.v));
    const norm = v => (v - vmin) / (vmax - vmin);
    let theme = opt.theme === 'light' ? 'light' : 'dark', years = opt.years.slice(), pickKey = opt.pick || all.at(-1).key;
    let yaw = -0.3, pitch = 0.5, frame = 0, alive = true, introT = 0;
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const root = document.createElement('div'); root.className = 'tr-root'; el.appendChild(root);
    const canvas = document.createElement('canvas'); canvas.className = 'tr-canvas'; root.appendChild(canvas);
    const labels = document.createElement('div'); labels.className = 'tr-labels'; labels.setAttribute('aria-hidden', 'true'); root.appendChild(labels);
    const flat = document.createElement('div'); flat.className = 'tr-flat'; root.appendChild(flat);
    let gl = null;
    try {
      const T = window.THREE; if (!T) throw new Error('no three');
      const probe = document.createElement('canvas');
      if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) throw new Error('no webgl');
      const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
      renderer.outputColorSpace = T.SRGBColorSpace;
      const scene = new T.Scene();
      const camera = new T.PerspectiveCamera(34, 1, 0.1, 400);
      scene.add(new T.HemisphereLight(0xffffff, 0x334455, 1.15));
      const sun = new T.DirectionalLight(0xffffff, 1.35); sun.position.set(-20, 40, 30); scene.add(sun);
      const box = new T.BoxGeometry(0.86, 1, 0.86); box.translate(0, 0.5, 0);
      const mat = new T.MeshLambertMaterial({ vertexColors: false });
      const floorMat = new T.MeshBasicMaterial({ color: 0xffffff });
      const floor = new T.Mesh(new T.PlaneGeometry(1, 1), floorMat); floor.rotation.x = -Math.PI / 2; scene.add(floor);
      const selMat = new T.MeshBasicMaterial({ color: 0xffffff, wireframe: false, transparent: true, opacity: 0.0 });
      const edge = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(1.0, 1, 1.0).translate(0, 0.5, 0)), new T.LineBasicMaterial({ color: 0xffffff }));
      scene.add(edge);
      let mesh = null, cells = [];
      gl = { T, renderer, scene, camera, box, mat, floor, floorMat, edge, selMat,
        build() {
          if (mesh) { scene.remove(mesh); mesh.dispose(); }
          cells = all.filter(c => c.y >= years[0] && c.y <= years[1]);
          mesh = new T.InstancedMesh(box, mat, cells.length); mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
          scene.add(mesh); gl.mesh = mesh; gl.cells = cells; gl.recolor(); gl.place(1);
          const ny = years[1] - years[0] + 1; floor.scale.set(ny + 1, 13, 1); floor.position.set((ny - 1) / 2, 0, 5.5);
        },
        // v1.1：年份由左到右（x），月份往前（z，1 月在後、12 月在前）
        x: y => y - years[0],
        h: v => 0.25 + norm(v) * 9,
        place(t) {
          const M = new T.Matrix4();
          cells.forEach((c, i) => { const s = Math.max(0.001, gl.h(c.v) * t); M.makeScale(1, s, 1); M.setPosition(gl.x(c.y), 0, c.m); mesh.setMatrixAt(i, M); });
          mesh.instanceMatrix.needsUpdate = true;
        },
        recolor() {
          const p = PAL[theme], C = new T.Color();
          cells.forEach((c, i) => { const [r, g, b] = ramp(p.stops, norm(c.v)); C.setRGB(r, g, b, T.SRGBColorSpace); mesh.setColorAt(i, C); });
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
          floorMat.color.set(p.floor); edge.material.color.set(p.sel);
        }
      };
      gl.build();
    } catch (e) { gl = null; }
    root.dataset.mode = gl ? '3d' : '2d';

    function size() { const r = root.getBoundingClientRect(); return [Math.max(1, Math.round(r.width)), Math.max(1, Math.round(r.height))]; }
    function camera(w, h) {
      const C = gl.camera, ny = years[1] - years[0] + 1, aspect = w / h;
      // 讓整片地形（寬 ny、深 12、高約 9）剛好塞滿畫面
      const fitW = (ny + 3) / (2 * Math.tan(C.fov * Math.PI / 360) * aspect), fitH = 15 / (2 * Math.tan(C.fov * Math.PI / 360));
      const cx = (ny - 1) / 2, cz = 5.5, dist = Math.max(fitW, fitH) * 1.02 + 6;
      C.aspect = aspect; C.position.set(cx + Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist + 2, cz + Math.cos(yaw) * Math.cos(pitch) * dist);
      C.lookAt(cx, 3.2, cz); C.updateProjectionMatrix(); C.updateMatrixWorld();
    }
    function project(x, y, z, w, h) { const v = new gl.T.Vector3(x, y, z).project(gl.camera); return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, ok: v.z < 1 }; }
    function drawLabels(w, h) {
      const out = [], ny = years[1] - years[0] + 1, px = w / (ny + 3), step = Math.max(1, [1, 2, 5, 10].find(s => px * s >= 46) || 10);
      for (let y = years[0]; y <= years[1]; y++) { if ((years[1] - y) % step) continue; const q = project(gl.x(y), 0, 12.3, w, h); if (q.ok) out.push(`<span class="tr-y" style="transform:translate(${q.x.toFixed(0)}px,${q.y.toFixed(0)}px)">${y}</span>`); }
      if (w >= 600) [0, 3, 6, 9, 11].forEach(i => { const q = project(ny - 1 + 2.0, 0, i, w, h); if (q.ok) out.push(`<span class="tr-m" style="transform:translate(${q.x.toFixed(0)}px,${q.y.toFixed(0)}px)">${MONTHS[i]}</span>`); });
      const sel = gl.cells.find(c => c.key === pickKey);
      if (sel) { const q = project(gl.x(sel.y), gl.h(sel.v) + 0.4, sel.m, w, h); q.x = Math.max(64, Math.min(w - 72, q.x)); q.y = Math.max(64, q.y); if (q.ok) out.push(`<span class="tr-pin" style="transform:translate(${q.x.toFixed(0)}px,${q.y.toFixed(0)}px)"><b>${sel.y} 年 ${sel.m + 1} 月</b>${sel.v.toFixed(2)}</span>`); }
      labels.innerHTML = out.join('');
      // 依實際畫出的文字方框避讓：選取標籤優先，其次年份、月份；和已保留者重疊（含 4px 間距）就移除
      const kept = [], order = [...labels.querySelectorAll('.tr-pin'), ...labels.querySelectorAll('.tr-y'), ...labels.querySelectorAll('.tr-m')];
      const hit = (a, b) => a.left < b.right + 4 && b.left < a.right + 4 && a.top < b.bottom + 4 && b.top < a.bottom + 4;
      order.forEach(e => { const r = e.getBoundingClientRect(); if (kept.some(k => hit(r, k))) e.remove(); else kept.push(r); });
    }
    function paint() {
      frame = 0; if (!alive) return;
      if (!gl) { flat2d(); return; }
      const [w, h] = size(), ratio = Math.min(devicePixelRatio || 1, 2);
      gl.renderer.setPixelRatio(ratio); gl.renderer.setSize(w, h, false); camera(w, h);
      const sel = gl.cells.find(c => c.key === pickKey);
      gl.edge.visible = !!sel && introT >= 1;
      if (sel) { gl.edge.scale.set(1, gl.h(sel.v), 1); gl.edge.position.set(gl.x(sel.y), 0, sel.m); }
      gl.renderer.render(gl.scene, gl.camera); drawLabels(w, h);
    }
    function schedule() { if (alive && !frame) frame = requestAnimationFrame(paint); }
    function intro() {
      if (!gl) return; if (reduce) { introT = 1; gl.place(1); schedule(); return; }
      const t0 = performance.now();
      const step = now => { if (!alive) return; introT = Math.min(1, (now - t0) / 900); const e = 1 - Math.pow(1 - introT, 3); gl.place(e); paint(); if (introT < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }
    function flat2d() {
      const p = PAL[theme], cells = all.filter(c => c.y >= years[0] && c.y <= years[1]);
      const ny = years[1] - years[0] + 1, fs = getComputedStyle(flat), w = Math.max(240, flat.clientWidth - parseFloat(fs.paddingLeft) - parseFloat(fs.paddingRight)), lab = w < 600 ? 44 : 56, cw = (w - lab - 8) / 12, ch = Math.max(9, Math.min(28, (size()[1] - 40) / ny));
      let s = `<svg viewBox="0 0 ${w} ${ny * ch + 34}" width="${w}" height="${ny * ch + 34}" role="img" aria-label="WTI 月均價熱度表">`;
      cells.forEach(c => { const x = lab + c.m * cw, y = (years[1] - c.y) * ch; s += `<rect data-key="${c.key}" x="${x + 1}" y="${y + 1}" width="${cw - 2}" height="${ch - 2}" rx="2" fill="${css(ramp(p.stops, norm(c.v)))}"${c.key === pickKey ? ` stroke="${p.sel}" stroke-width="2.5"` : ''}><title>${c.key} ${c.v.toFixed(2)} 美元／桶</title></rect>`; });
      const step = ny > 24 ? 5 : ny > 12 ? 2 : 1;
      for (let y = years[0]; y <= years[1]; y++) if (!((years[1] - y) % step)) s += `<text x="${lab - 8}" y="${(years[1] - y) * ch + ch / 2 + 5}" text-anchor="end">${y}</text>`;
      MONTHS.forEach((m, i) => { if (w < 600 && i % 2) return; s += `<text x="${lab + i * cw + cw / 2}" y="${ny * ch + 24}" text-anchor="middle">${m}</text>`; });
      flat.innerHTML = s + '</svg>';
    }
    // 互動：拖曳轉視角（有限範圍）、點柱選月份
    let drag = null;
    root.addEventListener('pointerdown', e => { if (!gl) return; drag = { x: e.clientX, y: e.clientY, moved: 0 }; root.setPointerCapture(e.pointerId); });
    root.addEventListener('pointermove', e => {
      if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY;
      yaw = Math.max(-1.25, Math.min(1.25, yaw - dx * 0.006)); pitch = Math.max(0.22, Math.min(1.25, pitch + dy * 0.004)); schedule();
    });
    root.addEventListener('pointerup', e => {
      const d = drag; drag = null; if (!gl || !d || d.moved > 6) return;
      const r = root.getBoundingClientRect(), ray = new gl.T.Raycaster();
      ray.setFromCamera(new gl.T.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), gl.camera);
      const hit = ray.intersectObject(gl.mesh)[0];
      if (hit && hit.instanceId != null) choose(gl.cells[hit.instanceId].key);
    });
    flat.addEventListener('click', e => { const k = e.target.closest('rect')?.dataset.key; if (k) choose(k); });
    root.tabIndex = 0; root.setAttribute('role', 'application'); root.setAttribute('aria-label', 'WTI 月均價地形。左右鍵換年份，上下鍵換月份');
    root.addEventListener('keydown', e => {
      const i = all.findIndex(c => c.key === pickKey); let j = i;
      if (e.key === 'ArrowLeft') j = i - 12; else if (e.key === 'ArrowRight') j = i + 12; else if (e.key === 'ArrowUp') j = i - 1; else if (e.key === 'ArrowDown') j = i + 1; else return;
      e.preventDefault(); j = Math.max(0, Math.min(all.length - 1, j)); const c = all[j]; if (c.y >= years[0] && c.y <= years[1]) choose(c.key);
    });
    function choose(key) { pickKey = key; schedule(); if (opt.onPick) opt.onPick(all.find(c => c.key === key)); }
    const ro = new ResizeObserver(schedule); ro.observe(root);
    intro(); schedule();
    return {
      mode: root.dataset.mode,
      update(n) {
        if (n.theme && n.theme !== theme) { theme = n.theme; if (gl) gl.recolor(); }
        if (n.years && (n.years[0] !== years[0] || n.years[1] !== years[1])) { years = n.years.slice(); if (gl) { gl.build(); introT = 0; intro(); } }
        if (n.pick) pickKey = n.pick;
        schedule();
      },
      legend: () => ({ min: vmin, max: vmax, stops: PAL[theme].stops }),
      dispose() { alive = false; ro.disconnect(); if (gl) { gl.renderer.dispose(); gl.renderer.forceContextLoss(); } root.remove(); }
    };
  }
  window.OilTerrain = { mount };
}());
