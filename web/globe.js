/* Offline port map. The host supplies THREE r159, Natural Earth GeoJSON and its own port observations. */
(function () {
  'use strict';

  const DEG = Math.PI / 180;
  const DEFAULT_VIEW = { lon: 121, lat: 23.8, zoom: 9 };
  const PALETTES = {
    dark: {
      surface: '#0e2431', field: '#081a25', water: '#123e4e', polar: '#0b293a',
      land: '#327363', coast: '#87ba9b', grid: '#588187', rim: '#71c8be',
      text: '#e7f9ef', muted: '#a8c7ca', tag: '#122e3b', line: '#749591',
      pin: '#88e5c2', active: '#ffcb79', empty: '#829d9f', ink: '#0a252c'
    },
    light: {
      surface: '#e0eee9', field: '#f1f6f2', water: '#a8cdd0', polar: '#b7d6da',
      land: '#78a493', coast: '#4f806d', grid: '#8daeb2', rim: '#76aaa2',
      text: '#193b40', muted: '#406367', tag: '#fafcf8', line: '#637e7b',
      pin: '#08735c', active: '#a65818', empty: '#788986', ink: '#fbfdf6'
    }
  };

  const CSS = `
    .og-map{width:100%;height:100%;min-height:240px;position:relative;overflow:hidden;isolation:isolate;touch-action:none;user-select:none;cursor:grab;color:var(--og-text);background:radial-gradient(ellipse at 50% 43%,var(--og-surface),var(--og-field) 83%);font-family:inherit;box-sizing:border-box}
    .og-map.og-dragging{cursor:grabbing}.og-map:focus-visible,.og-map button:focus-visible{outline:2px solid var(--og-active);outline-offset:-2px}
    .og-map canvas,.og-map .og-labels{position:absolute;inset:0;width:100%;height:100%;display:block}
    .og-map .og-drawing,.og-map .og-labels{pointer-events:none}.og-map .og-labels{overflow:hidden}
    .og-map button{font:inherit;letter-spacing:normal;text-transform:none;color:var(--og-text);background:var(--og-tag);border:1px solid var(--og-line);box-sizing:border-box;cursor:pointer;margin:0}
    .og-map .og-label{position:absolute;top:0;left:0;height:31px;min-width:40px;max-width:46%;padding:2px 7px;white-space:nowrap;display:flex;align-items:center;gap:5px;border-radius:5px;pointer-events:auto;line-height:1;box-shadow:0 1px 3px #101c2324}
    .og-map .og-label[hidden]{display:none}.og-map .og-label span{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis}
    .og-map .og-label .og-value{font-size:12px;font-variant-numeric:tabular-nums;color:var(--og-muted)}
    .og-map .og-label[aria-pressed=true]{border-color:var(--og-pin)}.og-map .og-label.og-focus{border-color:var(--og-active);color:var(--og-active)}
    .og-map .og-controls{position:absolute;display:flex;right:8px;bottom:8px;gap:3px;z-index:2}
    .og-map .og-controls button{display:grid;place-items:center;border-radius:5px;height:30px;width:32px;line-height:1;padding:0;font-size:18px}
    .og-map .og-controls button:disabled{opacity:.45;cursor:default}.og-map .og-controls svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
    .og-map .og-flat-label{position:absolute;left:9px;bottom:9px;color:var(--og-muted);font-size:12px;pointer-events:none}
    @media(max-width:500px){.og-map .og-label{padding:2px 5px;gap:4px}.og-map .og-label span{font-size:12px}.og-map .og-label .og-value{font-size:11px}}
  `;

  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function wrap(lon) { return ((lon + 540) % 360 + 360) % 360 - 180; }
  function themeKey(value) { return ['light', 'day', 'bright'].includes(value) ? 'light' : 'dark'; }
  function geoVector(lon, lat) {
    const a = lon * DEG, b = lat * DEG, c = Math.cos(b);
    return [c * Math.cos(a), Math.sin(b), -c * Math.sin(a)];
  }

  function polygons(geometry, out) {
    if (!geometry) return out;
    if (geometry.type === 'FeatureCollection') geometry.features.forEach(f => polygons(f, out));
    else if (geometry.type === 'Feature') polygons(geometry.geometry, out);
    else if (geometry.type === 'GeometryCollection') geometry.geometries.forEach(g => polygons(g, out));
    else if (geometry.type === 'MultiPolygon') geometry.coordinates.forEach(p => out.push(p));
    else if (geometry.type === 'Polygon') out.push(geometry.coordinates);
    return out;
  }

  function makeTexture(shapes, color) {
    const sheet = document.createElement('canvas');
    sheet.width = 2048;
    sheet.height = 1024;
    const ctx = sheet.getContext('2d');
    const width = sheet.width, height = sheet.height;
    const ocean = ctx.createLinearGradient(0, 0, 0, height);
    ocean.addColorStop(0, color.polar); ocean.addColorStop(.5, color.water); ocean.addColorStop(1, color.polar);
    ctx.fillStyle = ocean; ctx.fillRect(0, 0, width, height);
    ctx.lineWidth = 1.5; ctx.lineJoin = 'round'; ctx.strokeStyle = color.coast; ctx.fillStyle = color.land;
    for (const polygon of shapes) {
      if (!polygon.length || !polygon[0].length) continue;
      const firstX = (polygon[0][0][0] + 180) * width / 360;
      const rings = polygon.map(ring => {
        let previous = firstX;
        return ring.map(([lon, lat]) => {
          let x = (lon + 180) * width / 360;
          x += Math.round((previous - x) / width) * width;
          previous = x;
          return [x, (90 - lat) * height / 180];
        });
      });
      for (const shift of [-width, 0, width]) {
        ctx.beginPath();
        for (const ring of rings) {
          ring.forEach(([x, y], i) => i ? ctx.lineTo(x + shift, y) : ctx.moveTo(x + shift, y));
          ctx.closePath();
        }
        ctx.fill('evenodd'); ctx.stroke();
      }
    }
    ctx.lineWidth = .9; ctx.strokeStyle = color.grid; ctx.globalAlpha = .48; ctx.beginPath();
    for (let lon = -180; lon < 180; lon += 15) {
      const x = (lon + 180) * width / 360;
      ctx.moveTo(x, 0); ctx.lineTo(x, height);
    }
    for (let lat = -75; lat <= 75; lat += 15) {
      const y = (90 - lat) * height / 180;
      ctx.moveTo(0, y); ctx.lineTo(width, y);
    }
    ctx.stroke(); ctx.globalAlpha = 1;
    return sheet;
  }

  function makeSphere(THREE, canvas, image, color) {
    if (!THREE || !THREE.WebGLRenderer) return null;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({canvas, alpha: true, antialias: true, powerPreference: 'low-power'});
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      const scene = new THREE.Scene();
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 12);
      const texture = new THREE.CanvasTexture(image);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      const surfaceGeometry = new THREE.SphereGeometry(1, 96, 64);
      const surfaceMaterial = new THREE.MeshBasicMaterial({map: texture});
      scene.add(new THREE.Mesh(surfaceGeometry, surfaceMaterial));
      const rimMaterial = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: {tint: {value: new THREE.Color(color.rim)}},
        vertexShader: 'varying float edge; void main(){ vec3 n=normalize(normalMatrix*normal); edge=1.0-max(n.z,0.0); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 tint; varying float edge; void main(){ gl_FragColor=vec4(tint,.32*pow(edge,3.8));\n#include <colorspace_fragment>\n}'
      });
      const rim = new THREE.Mesh(surfaceGeometry, rimMaterial);
      rim.scale.setScalar(1.001); scene.add(rim);
      let lastSize = '';
      return {
        recolor(next, palette) {
          texture.image = next; texture.needsUpdate = true; rimMaterial.uniforms.tint.value.set(palette.rim);
        },
        draw(width, height, ratio, radius, facing) {
          const key = `${width},${height},${ratio}`;
          if (key !== lastSize) {
            renderer.setPixelRatio(ratio); renderer.setSize(width, height, false); lastSize = key;
          }
          camera.left = -width / (2 * radius); camera.right = -camera.left;
          camera.top = height / (2 * radius); camera.bottom = -camera.top; camera.updateProjectionMatrix();
          camera.position.set(facing[0] * 4, facing[1] * 4, facing[2] * 4);
          camera.lookAt(0, 0, 0); camera.updateMatrixWorld(); renderer.render(scene, camera);
        },
        dispose() {
          texture.dispose(); surfaceMaterial.dispose(); rimMaterial.dispose(); surfaceGeometry.dispose(); renderer.dispose();
          renderer.forceContextLoss();
        }
      };
    } catch (error) {
      if (renderer) renderer.dispose();
      return null;
    }
  }

  function mount(container, options) {
    options = options || {};
    const rows = (options.ports || []).filter(p => p && p.id != null && Number.isFinite(p.lat) && Number.isFinite(p.lon));
    const ports = rows.map(p => ({...p, dir: geoVector(p.lon, p.lat)}));
    let selected = new Set(options.selected == null ? ports.map(p => p.id) : options.selected);
    let values = options.values || {}, key = themeKey(options.theme), color = PALETTES[key];
    let focusId = null, alive = true, frameID = 0;
    let view = {...DEFAULT_VIEW}, width = 0, height = 0, radius = 0, visible = [];
    const frame = document.createElement('div'); frame.className = 'og-map'; frame.tabIndex = 0;
    frame.setAttribute('role','group'); frame.setAttribute('aria-label','台灣港口地圖，拖曳或使用方向鍵移動，使用加減鍵縮放');
    const style = document.createElement('style'); style.textContent = CSS;
    const world = document.createElement('canvas'); world.setAttribute('aria-hidden','true');
    const drawing = document.createElement('canvas'); drawing.className = 'og-drawing'; drawing.setAttribute('aria-hidden','true');
    const labels = document.createElement('div'); labels.className = 'og-labels';
    const controls = document.createElement('div'); controls.className = 'og-controls';
    const flatNote = document.createElement('span'); flatNote.className = 'og-flat-label';
    frame.append(style, world, drawing, labels, controls, flatNote); container.appendChild(frame);
    const ink = drawing.getContext('2d');
    const signal = new AbortController();
    function on(el, type, handler, extra) { el.addEventListener(type, handler, {...extra, signal: signal.signal}); }
    const format = new Intl.NumberFormat('zh-TW', {maximumFractionDigits: 2});
    const shapes = polygons(options.land, []);
    let texture = makeTexture(shapes, color);
    let sphere = makeSphere(window.THREE, world, texture, color);

    function setColors() {
      for (const [name, value] of Object.entries(color)) frame.style.setProperty('--og-' + name, value);
    }
    function setMode() {
      world.hidden = !sphere; world.style.display = sphere ? '' : 'none'; flatNote.hidden = !!sphere;
      frame.dataset.mode = sphere ? '3d' : '2d';
    }
    function selectPort(port) {
      focusId = port.id;
      if (typeof options.onPick === 'function') options.onPick(port.id);
      else if (selected.has(port.id)) selected.delete(port.id);
      else selected.add(port.id);
      schedule();
    }
    for (const port of ports) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'og-label';
      button.dataset.portId = String(port.id);
      const text = document.createElement('span'); text.textContent = port.label || String(port.id);
      const value = document.createElement('span'); value.className = 'og-value';
      button.append(text, value); labels.appendChild(button); port.button = button; port.valueNode = value;
      on(button, 'click', () => selectPort(port));
    }
    function changeZoom(factor) { view.zoom = clamp(view.zoom * factor, .65, 24); schedule(); }
    function reset() { view = {...DEFAULT_VIEW}; schedule(); }
    function control(label, html, action) {
      const b = document.createElement('button'); b.type = 'button'; b.title = label; b.setAttribute('aria-label',label);
      b.innerHTML = html; on(b, 'click', action); controls.appendChild(b); return b;
    }
    const plus = control('放大地圖','＋',() => changeZoom(1.32));
    const minus = control('縮小地圖','−',() => changeZoom(1 / 1.32));
    control('地球全景','◎',() => { view = {...DEFAULT_VIEW, zoom: 1}; schedule(); });
    control('回到台灣','<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 8a6.7 6.7 0 1 1 .9 6.2M3.4 3.9v4.4h4.4"/></svg>', reset);

    function measure() {
      const rect = frame.getBoundingClientRect();
      width = Math.round(rect.width); height = Math.round(rect.height);
      radius = Math.min(width * .428, height * .465) * view.zoom;
    }
    function geoProjection() {
      const lon = view.lon * DEG, lat = view.lat * DEG;
      const east = [-Math.sin(lon), 0, -Math.cos(lon)];
      const north = [-Math.sin(lat) * Math.cos(lon), Math.cos(lat), Math.sin(lat) * Math.sin(lon)];
      const front = geoVector(view.lon,view.lat);
      const dot = (a,b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
      const yScale = radius / 48, xScale = yScale * Math.max(.34, Math.cos(lat));
      return {front, xScale, yScale, point(p) {
        if (sphere) return {x:width / 2 + radius * dot(east,p.dir), y:height / 2 - radius * dot(north,p.dir), facing:dot(front,p.dir) > .055};
        return {x:width / 2 + wrap(p.lon-view.lon)*xScale, y:height / 2 + (view.lat-p.lat)*yScale, facing:true};
      }};
    }
    function flatLand(proj) {
      const mapWidth = proj.xScale * 360, mapHeight = proj.yScale * 180;
      const left = width / 2 - (view.lon + 180) * proj.xScale;
      const top = height / 2 + (view.lat - 90) * proj.yScale;
      ink.fillStyle = color.polar; ink.fillRect(0,0,width,height);
      const first = Math.floor(-left / mapWidth), last = Math.floor((width-left) / mapWidth);
      for (let i=first; i<=last; i++) ink.drawImage(texture, left+i*mapWidth,top,mapWidth,mapHeight);
    }

    function tags() {
      // Allocate actual clickable labels on either side. Shanghai and Zhoushan stay separately selectable at globe scale.
      const ordered = visible.slice().sort((a,b) => a.x-b.x);
      const midpoint = Math.ceil(ordered.length / 2);
      const sides = [ordered.slice(0,midpoint),ordered.slice(midpoint)];
      const top = 5, bottom = Math.max(top, height-44-31), labelHeight = 31;
      sides.forEach((group, side) => {
        if (!group.length) return;
        group.sort((a,b) => a.y-b.y || a.x-b.x);
        const step = Math.min(36, (bottom-top) / Math.max(1,group.length-1));
        let floor = top;
        for (const item of group) {
          item.ly = Math.max(floor, clamp(item.y-labelHeight / 2,top,bottom)); floor = item.ly+step;
        }
        let ceiling = bottom;
        for (let i=group.length-1; i>=0; i--) {group[i].ly = Math.min(group[i].ly, ceiling); ceiling = group[i].ly-step;}
        group.forEach(item => {
          const {p,x,y} = item, button = p.button, bw = button.offsetWidth;
          const gap = clamp(width * .09, 21, 45);
          const lx = side ? clamp(x+gap,width/2+2,width-bw-5) : clamp(x-gap-bw,5,Math.max(5,width/2-bw-2));
          const endX = side ? lx : lx+bw, endY = item.ly+labelHeight/2;
          button.style.transform = `translate(${Math.round(lx)}px,${Math.round(item.ly)}px)`;
          ink.lineWidth = (p.id === focusId ? 1.8 : 1); ink.strokeStyle = p.id === focusId ? color.active : color.line;
          ink.globalAlpha = .83; ink.beginPath(); ink.moveTo(x,y); ink.lineTo(endX+(side?-7:7),endY); ink.lineTo(endX,endY); ink.stroke(); ink.globalAlpha = 1;
        });
      });
      visible.forEach(({p,x,y}) => {
        const active = p.id === focusId;
        const tint = active ? color.active : selected.has(p.id) ? color.pin : color.empty;
        ink.beginPath(); ink.arc(x,y,active?7:5.4,0,2*Math.PI); ink.fillStyle=color.ink; ink.fill();
        ink.beginPath(); ink.arc(x,y,active?4.8:3.5,0,2*Math.PI); ink.fillStyle=tint; ink.fill();
      });
    }
    function paint() {
      frameID=0;
      if (!alive) return;
      measure(); if (!width || !height) return;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      const pixelWidth = Math.round(width*pixelRatio), pixelHeight = Math.round(height*pixelRatio);
      if (drawing.width !== pixelWidth || drawing.height !== pixelHeight) {drawing.width=pixelWidth; drawing.height=pixelHeight;}
      ink.setTransform(pixelRatio,0,0,pixelRatio,0,0); ink.clearRect(0,0,width,height);
      const projection = geoProjection();
      if (sphere) {
        try {sphere.draw(width,height,pixelRatio,radius,projection.front);}
        catch (e) {fallback(); return;}
        ink.strokeStyle=color.rim; ink.globalAlpha=.58; ink.lineWidth=1; ink.beginPath(); ink.arc(width/2,height/2,radius+.5,0,2*Math.PI); ink.stroke(); ink.globalAlpha=1;
      } else flatLand(projection);
      visible = [];
      for (const p of ports) {
        const pos = projection.point(p);
        const onScreen = pos.facing && pos.x>=2 && pos.x<=width-2 && pos.y>=2 && pos.y<=height-2;
        p.button.hidden = !onScreen;
        if (!onScreen) continue;
        const v = values instanceof Map ? values.get(p.id) : values[p.id];
        const display = Number.isFinite(v) ? format.format(v) : '';
        if (p.valueNode.textContent !== display) p.valueNode.textContent = display;
        p.valueNode.hidden = !display;
        p.button.title = `${p.label || p.id}，${display ? display+' 美元／公噸' : '所選期間無報價'}`;
        p.button.setAttribute('aria-pressed',String(selected.has(p.id)));
        p.button.classList.toggle('og-focus',p.id === focusId);
        visible.push({p,...pos});
      }
      tags(); plus.disabled = view.zoom >= 24; minus.disabled = view.zoom <= .651;
    }
    function schedule() { if (alive && !frameID) frameID = requestAnimationFrame(paint); }
    function fallback() {
      if (!sphere) return;
      const prior = sphere; sphere = null; setMode(); prior.dispose(); schedule();
    }
    on(world, 'webglcontextlost', e => { e.preventDefault(); fallback(); });
    setColors(); setMode();

    const touches = new Map();
    let lastDistance = 0, dragDistance = 0, lastTap = null;
    function touchGap() { const [a,b] = [...touches.values()]; return a && b ? Math.hypot(a.x-b.x,a.y-b.y) : 0; }
    on(frame, 'pointerdown', e => {
      if (e.target.closest('button') || (e.pointerType==='mouse' && e.button!==0)) return;
      e.preventDefault(); frame.focus({preventScroll:true}); frame.setPointerCapture(e.pointerId);
      if (!touches.size) dragDistance=0;
      touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if (touches.size>1) {lastDistance=touchGap(); dragDistance=10;}
      frame.classList.add('og-dragging');
    });
    on(frame,'pointermove',e => {
      const prior=touches.get(e.pointerId); if (!prior) return;
      const dx=e.clientX-prior.x, dy=e.clientY-prior.y;
      touches.set(e.pointerId,{x:e.clientX,y:e.clientY}); dragDistance+=Math.hypot(dx,dy);
      if (touches.size>1) {
        const d=touchGap(); if (lastDistance>1 && d>1) changeZoom(d/lastDistance); lastDistance=d;
      } else {
        const gain=(sphere?61:50)/Math.max(45,radius);
        view.lon=wrap(view.lon-dx*gain/Math.max(.4,Math.cos(view.lat*DEG))); view.lat=clamp(view.lat+dy*gain,-83,83); schedule();
      }
    });
    function release(e) {
      if (!touches.has(e.pointerId)) return;
      touches.delete(e.pointerId);
      if (!touches.size) frame.classList.remove('og-dragging');
      if (e.type!=='pointerup' || dragDistance>5) return;
      const box=frame.getBoundingClientRect(), x=e.clientX-box.left, y=e.clientY-box.top;
      const nearby=visible.map(n=>({p:n.p,dist:Math.hypot(n.x-x,n.y-y)})).filter(n=>n.dist<=16).sort((a,b)=>a.dist-b.dist);
      if (!nearby.length) return;
      const repeated=lastTap && Math.hypot(lastTap.x-x,lastTap.y-y)<5 && Date.now()-lastTap.time<1500;
      const lastIndex=repeated ? nearby.findIndex(n=>n.p.id===lastTap.id) : -1;
      const hit=nearby[(lastIndex+1)%nearby.length].p; lastTap={x,y,time:Date.now(),id:hit.id}; selectPort(hit);
    }
    on(frame,'pointerup',release); on(frame,'pointercancel',release); on(frame,'lostpointercapture',release);
    on(frame,'wheel',e=>{e.preventDefault(); const d=e.deltaMode===1 ? e.deltaY*14 : e.deltaY; changeZoom(Math.exp(-clamp(d,-160,160)*.003));},{passive:false});
    on(frame,'keydown',e=>{
      if (e.target!==frame) return;
      const step=10/view.zoom;
      if (e.key==='ArrowLeft') view.lon=wrap(view.lon-step);
      else if (e.key==='ArrowRight') view.lon=wrap(view.lon+step);
      else if (e.key==='ArrowUp') view.lat=clamp(view.lat+step,-83,83);
      else if (e.key==='ArrowDown') view.lat=clamp(view.lat-step,-83,83);
      else if (e.key==='+'||e.key==='=') changeZoom(1.25);
      else if (e.key==='-') changeZoom(1/1.25);
      else if (e.key==='Home') reset(); else return;
      e.preventDefault(); schedule();
    });
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    if (observer) observer.observe(frame); else on(window,'resize',schedule);
    schedule();
    return {
      update(next) {
        if (!alive || !next) return;
        if (next.selected != null) selected=new Set(next.selected);
        if (next.focus !== undefined) focusId=next.focus;
        if (Object.prototype.hasOwnProperty.call(next,'values')) values=next.values || {};
        if (next.theme != null && themeKey(next.theme)!==key) {
          key=themeKey(next.theme); color=PALETTES[key]; setColors(); texture=makeTexture(shapes,color);
          if (sphere) sphere.recolor(texture,color);
        }
        schedule();
      },
      reset,
      dispose() {
        if (!alive) return;
        alive=false; signal.abort(); if(observer) observer.disconnect(); cancelAnimationFrame(frameID);
        if(sphere) sphere.dispose(); frame.remove(); texture=null; visible=[]; touches.clear();
      }
    };
  }

  window.OilGlobe = {mount};
}());
