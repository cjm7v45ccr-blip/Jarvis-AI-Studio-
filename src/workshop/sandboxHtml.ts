/**
 * Generates the self-contained HTML document for the sandboxed 3D Workshop iframe:
 *   <iframe sandbox="allow-scripts" srcDoc={buildWorkshopSandboxHtml(origin)} />
 *
 * Security & CSP:
 * - Strict CSP: default-src 'none'; connect-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' <origin>;
 * - Zero external network access (Three.js bundle served from local origin /vendor/workshop-three.js).
 * - Communicates with host strictly via window.postMessage.
 */
export function buildWorkshopSandboxHtml(origin: string): string {
  const safeOrigin = origin.replace(/["'<>]/g, '');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' ${safeOrigin}; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none';" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; overflow: hidden; background: #0B0D12; font-family: system-ui, -apple-system, sans-serif; }
    #stage { position: relative; width: 100%; height: 100%; }
    canvas { display: block; width: 100%; height: 100%; outline: none; }
    #leaders {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      overflow: visible;
    }
    .leader-line {
      fill: none;
      stroke: rgba(148, 163, 184, 0.72);
      stroke-width: 1.15;
    }
    .leader-dot {
      fill: #38BDF8;
      stroke: #0B0D12;
      stroke-width: 1.5;
    }
    .leader-bg {
      fill: rgba(15, 20, 30, 0.88);
      stroke: rgba(148, 163, 184, 0.3);
      stroke-width: 1;
    }
    .leader-text {
      fill: #E6EAF2;
      font-size: 11px;
      font-weight: 500;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      dominant-baseline: middle;
    }
    #empty-hint {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-direction: column;
      gap: 8px;
      pointer-events: none;
      color: rgba(148, 163, 184, 0.75);
      font-size: 13px;
      letter-spacing: 0.01em;
    }
    #empty-hint.hidden { display: none; }
  </style>
  <script src="${safeOrigin}/vendor/workshop-three.js"></script>
</head>
<body>
  <div id="stage">
    <svg id="leaders" xmlns="http://www.w3.org/2000/svg"></svg>
    <div id="empty-hint">
      <div>3D Workshop Stage Ready</div>
      <div style="font-size:11px;opacity:0.7;">Ask J.A.R.V.I.S. to build a model or describe one below</div>
    </div>
  </div>
  <script>
  (function() {
    const THREE = window.THREE;
    const OrbitControls = window.OrbitControls;
    const RoomEnvironment = window.RoomEnvironment;
    const STLExporter = window.STLExporter;
    const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;

    if (!THREE) {
      window.parent.postMessage({ type: 'sandbox_error', error: 'Three.js runtime failed to load.' }, '*');
      return;
    }

    const stageEl = document.getElementById('stage');
    const leadersSvg = document.getElementById('leaders');
    const emptyHintEl = document.getElementById('empty-hint');

    // Detect software WebGL (SwiftShader / llvmpipe / WARP) for rendering cost pacing only
    const isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0D1017);
    scene.fog = new THREE.FogExp2(0x0D1017, 0.018);

    const camera = new THREE.PerspectiveCamera(42, stageEl.clientWidth / Math.max(1, stageEl.clientHeight), 0.05, 400);
    camera.position.set(6.5, 4.8, 7.2);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(stageEl.clientWidth, stageEl.clientHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    stageEl.insertBefore(renderer.domElement, leadersSvg);

    // Mandatory studio environment map via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.target.set(0, 0.8, 0);
    controls.minDistance = 0.8;
    controls.maxDistance = 85;
    controls.maxPolarAngle = Math.PI * 0.495;

    // 3-point Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xdce8ff, 0x1b202c, 0.7);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.2);
    keyLight.position.set(8, 12, 7);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 45;
    keyLight.shadow.camera.left = -10;
    keyLight.shadow.camera.right = 10;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -10;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7cc4fa, 1.0);
    rimLight.position.set(-8, 6, -7);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xcbd5e1, 0.45);
    fillLight.position.set(-6, 3, 8);
    scene.add(fillLight);

    // Subtle grounded floor + contact shadow plane
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x111622,
      roughness: 0.88,
      metalness: 0.08
    });
    const groundMesh = new THREE.Mesh(new THREE.CircleGeometry(32, 64), groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.y = -0.005;
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    const gridHelper = new THREE.GridHelper(24, 24, 0x263147, 0x182030);
    gridHelper.position.y = 0.001;
    gridHelper.material.transparent = true;
    gridHelper.material.opacity = 0.45;
    scene.add(gridHelper);

    const assemblyRoot = new THREE.Group();
    assemblyRoot.name = 'jarvis-assembly';
    scene.add(assemblyRoot);

    // State
    const partsMap = new Map(); // name -> { name, wrapper, object, scaleT, basePos, explodeVec, tickFns, localBox, physPos, physVel, mass }
    let exploded = false;
    let explodeProgress = 0;
    let isSpinning = false;
    let physicsEnabled = false;
    let camTransition = null; // { targetPos, targetLook }

    // Pointer raycast interaction state for physics dragging & tossing
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const dragPlane = new THREE.Plane();
    const dragHitPoint = new THREE.Vector3();
    const dragOffset = new THREE.Vector3();
    let draggedEntry = null;
    let dragStartClientX = 0;
    let dragStartClientY = 0;
    let dragMoved = false;
    const prevDragPos = new THREE.Vector3();
    const dragVel = new THREE.Vector3();

    controls.addEventListener('start', () => {
      camTransition = null;
    });

    // Procedural texture helpers (anisotropy: 0 strictly enforced per spec)
    function makePcbTexture() {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 512;
      const g = c.getContext('2d');
      g.fillStyle = '#0d5c3a';
      g.fillRect(0, 0, 512, 512);
      // Subtle copper traces
      g.strokeStyle = '#198754';
      g.lineWidth = 3;
      for (let i = 32; i < 480; i += 36) {
        g.beginPath();
        g.moveTo(24, i);
        g.lineTo(140, i);
        g.lineTo(175, i + 18);
        g.lineTo(488, i + 18);
        g.stroke();
      }
      // Gold pads
      g.fillStyle = '#d4af37';
      for (let x = 48; x < 480; x += 64) {
        for (let y = 48; y < 480; y += 64) {
          g.beginPath();
          g.arc(x, y, 5, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = '#072a1a';
          g.beginPath();
          g.arc(x, y, 2, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = '#d4af37';
        }
      }
      // White silkscreen border
      g.strokeStyle = 'rgba(240,248,255,0.65)';
      g.lineWidth = 2;
      g.strokeRect(12, 12, 488, 488);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 0;
      return tex;
    }

    function makeWalnutTexture() {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#4a2e1b';
      g.fillRect(0, 0, 256, 256);
      for (let y = 0; y < 256; y += 3) {
        const shade = Math.sin(y * 0.14) * 14 + Math.cos(y * 0.05) * 10;
        g.fillStyle = 'rgb(' + Math.round(74 + shade) + ',' + Math.round(46 + shade * 0.65) + ',' + Math.round(27 + shade * 0.4) + ')';
        g.fillRect(0, y, 256, 3);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 0;
      return tex;
    }

    const pcbTex = makePcbTexture();
    const walnutTex = makeWalnutTexture();

    // Rich W Builder Kit
    function safeNum(v, fallback) {
      const n = Number(v);
      return Number.isFinite(n) ? n : fallback;
    }

    function safePos(v, fallback) {
      const n = Number(v);
      return Number.isFinite(n) && n > 0.0001 ? n : fallback;
    }

    function createPbrMaterial(preset, overrides) {
      const p = String(preset || 'matte-abs').toLowerCase();
      let opts = { color: 0x334155, roughness: 0.55, metalness: 0.1 };
      switch (p) {
        case 'anodized-black':
          opts = { color: 0x1a1e26, roughness: 0.34, metalness: 0.78, clearcoat: 0.15, clearcoatRoughness: 0.4 };
          break;
        case 'brushed-alu':
          opts = { color: 0xcbd5e1, roughness: 0.28, metalness: 0.92 };
          break;
        case 'machined-steel':
          opts = { color: 0x8b95a5, roughness: 0.22, metalness: 0.96 };
          break;
        case 'brass':
          opts = { color: 0xd4a44a, roughness: 0.24, metalness: 0.92 };
          break;
        case 'copper':
          opts = { color: 0xc8754b, roughness: 0.26, metalness: 0.94 };
          break;
        case 'pcb-green':
          opts = { color: 0xffffff, map: pcbTex, roughness: 0.42, metalness: 0.18, clearcoat: 0.35, clearcoatRoughness: 0.25 };
          break;
        case 'matte-abs':
          opts = { color: 0x2b3240, roughness: 0.68, metalness: 0.04 };
          break;
        case 'frosted-glass':
          opts = {
            color: 0xdbeafe,
            roughness: 0.18,
            metalness: 0.05,
            transparent: true,
            opacity: isSoftwareGl ? 0.42 : 0.48,
            clearcoat: 0.9,
            depthWrite: false
          };
          break;
        case 'emissive-cyan':
          opts = { color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 1.35, roughness: 0.25, metalness: 0.1 };
          break;
        case 'walnut':
          opts = { color: 0xffffff, map: walnutTex, roughness: 0.62, metalness: 0.05 };
          break;
      }
      const merged = Object.assign({}, opts, overrides || {});
      // Enforce anisotropy: 0 per spec
      merged.anisotropy = 0;
      const mat = new THREE.MeshPhysicalMaterial(merged);
      if (mat.map) mat.map.anisotropy = 0;
      return mat;
    }

    function createBuilderKit(tickCollector) {
      const W = {
        pbr(preset, overrides) {
          return createPbrMaterial(preset, overrides);
        },

        bevelBox(w, h, d, bevel, mat) {
          const bw = safePos(w, 1);
          const bh = safePos(h, 1);
          const bd = safePos(d, 1);
          const r = Math.min(safePos(bevel, Math.min(bw, bh, bd) * 0.08), Math.min(bw, bh, bd) * 0.35);
          const iw = Math.max(0.01, bw - r * 2);
          const ih = Math.max(0.01, bh - r * 2);
          const shape = new THREE.Shape();
          shape.moveTo(-iw / 2, -ih / 2);
          shape.lineTo(iw / 2, -ih / 2);
          shape.lineTo(iw / 2, ih / 2);
          shape.lineTo(-iw / 2, ih / 2);
          shape.closePath();

          const depth = Math.max(0.01, bd - r * 2);
          const geo = new THREE.ExtrudeGeometry(shape, {
            depth,
            bevelEnabled: true,
            bevelThickness: r,
            bevelSize: r,
            bevelSegments: 3,
            curveSegments: 8
          });
          geo.center();
          const mesh = new THREE.Mesh(geo, mat || W.pbr('anodized-black'));
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          return mesh;
        },

        chamferCyl(rTop, rBot, h, chamfer, segs, mat) {
          const rt = safePos(rTop, 0.5);
          const rb = safePos(rBot, rt);
          const ch = safePos(h, 1);
          const c = Math.min(safePos(chamfer, Math.min(rt, rb, ch) * 0.1), Math.min(rt, rb, ch * 0.4));
          const s = Math.max(8, Math.min(64, Math.round(safePos(segs, 32))));
          const pts = [
            new THREE.Vector2(0, -ch / 2),
            new THREE.Vector2(Math.max(0.005, rb - c), -ch / 2),
            new THREE.Vector2(rb, -ch / 2 + c),
            new THREE.Vector2(rt, ch / 2 - c),
            new THREE.Vector2(Math.max(0.005, rt - c), ch / 2),
            new THREE.Vector2(0, ch / 2)
          ];
          const geo = new THREE.LatheGeometry(pts, s);
          geo.computeVertexNormals();
          const mesh = new THREE.Mesh(geo, mat || W.pbr('machined-steel'));
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          return mesh;
        },

        gear(teeth, radius, thickness, boreRadius, mat) {
          const n = Math.max(6, Math.min(60, Math.round(safePos(teeth, 16))));
          const outerR = safePos(radius, 0.8);
          const thick = safePos(thickness, 0.18);
          const rootR = outerR * 0.82;
          const boreR = Math.min(rootR * 0.72, safePos(boreRadius, outerR * 0.26));

          const shape = new THREE.Shape();
          const step = (Math.PI * 2) / n;
          for (let i = 0; i < n; i++) {
            const a0 = i * step;
            const a1 = a0 + step * 0.18;
            const a2 = a0 + step * 0.34;
            const a3 = a0 + step * 0.62;
            const a4 = a0 + step * 0.78;
            const p0x = Math.cos(a0) * rootR, p0y = Math.sin(a0) * rootR;
            if (i === 0) shape.moveTo(p0x, p0y); else shape.lineTo(p0x, p0y);
            shape.lineTo(Math.cos(a1) * rootR, Math.sin(a1) * rootR);
            shape.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
            shape.lineTo(Math.cos(a3) * outerR, Math.sin(a3) * outerR);
            shape.lineTo(Math.cos(a4) * rootR, Math.sin(a4) * rootR);
          }
          shape.closePath();

          if (boreR > 0.01) {
            const hole = new THREE.Path();
            hole.absarc(0, 0, boreR, 0, Math.PI * 2, true);
            shape.holes.push(hole);
          }

          const geo = new THREE.ExtrudeGeometry(shape, {
            depth: thick,
            bevelEnabled: true,
            bevelThickness: Math.min(0.02, thick * 0.12),
            bevelSize: Math.min(0.015, outerR * 0.03),
            bevelSegments: 2
          });
          geo.center();
          geo.rotateX(Math.PI / 2);
          const mesh = new THREE.Mesh(geo, mat || W.pbr('brass'));
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          return mesh;
        },

        knurledKnob(radius, height, ridges, mat) {
          const r = safePos(radius, 0.45);
          const h = safePos(height, 0.4);
          const n = Math.max(12, Math.min(48, Math.round(safePos(ridges, 28))));
          const group = new THREE.Group();
          const bodyMat = mat || W.pbr('anodized-black');
          const core = W.chamferCyl(r * 0.96, r, h, Math.min(0.04, h * 0.12), 32, bodyMat);
          group.add(core);

          const ridgeGeo = new THREE.BoxGeometry(r * 0.07, h * 0.72, r * 0.1);
          const ridgeMesh = new THREE.InstancedMesh(ridgeGeo, bodyMat, n);
          const dummy = new THREE.Object3D();
          for (let i = 0; i < n; i++) {
            const ang = (i / n) * Math.PI * 2;
            dummy.position.set(Math.cos(ang) * r * 0.97, 0, Math.sin(ang) * r * 0.97);
            dummy.rotation.set(0, -ang, 0);
            dummy.updateMatrix();
            ridgeMesh.setMatrixAt(i, dummy.matrix);
          }
          ridgeMesh.computeBoundingSphere();
          group.add(ridgeMesh);

          const indicator = new THREE.Mesh(
            new THREE.BoxGeometry(r * 0.12, 0.02, r * 0.55),
            W.pbr('emissive-cyan')
          );
          indicator.position.set(0, h / 2 + 0.008, r * 0.34);
          group.add(indicator);
          return group;
        },

        pcb(w, d, thickness, opts) {
          const pw = safePos(w, 4);
          const pd = safePos(d, 4);
          const pt = safePos(thickness, 0.12);
          const group = new THREE.Group();
          const board = W.bevelBox(pw, pt, pd, Math.min(0.02, pt * 0.25), W.pbr('pcb-green'));
          group.add(board);

          // Corner mounting holes with brass pads
          const padMat = W.pbr('brass');
          const holeMat = W.pbr('anodized-black', { color: 0x090b10, roughness: 0.9 });
          const ox = pw / 2 - Math.min(0.28, pw * 0.1);
          const oz = pd / 2 - Math.min(0.28, pd * 0.1);
          for (const sx of [-1, 1]) {
            for (const sz of [-1, 1]) {
              const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, pt + 0.012, 16), padMat);
              pad.position.set(sx * ox, 0, sz * oz);
              group.add(pad);
              const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, pt + 0.018, 12), holeMat);
              hole.position.set(sx * ox, 0, sz * oz);
              group.add(hole);
            }
          }
          if (opts && opts.title) {
            const lbl = W.text(opts.title, { width: Math.min(pw * 0.65, 2.4), height: 0.35, bg: 'rgba(13,92,58,0)', fg: '#e2f7ec' });
            lbl.rotation.x = -Math.PI / 2;
            lbl.position.set(0, pt / 2 + 0.012, pd * 0.34);
            group.add(lbl);
          }
          return group;
        },

        screw(diameter, length, headType, mat) {
          const dia = safePos(diameter, 0.16);
          const len = safePos(length, 0.5);
          const group = new THREE.Group();
          const m = mat || W.pbr('machined-steel');
          const headH = dia * 0.65;
          const head = W.chamferCyl(dia * 0.85, dia * 0.85, headH, dia * 0.12, 20, m);
          head.position.y = headH / 2;
          group.add(head);

          const socketMat = W.pbr('anodized-black', { roughness: 0.8 });
          if (headType === 'phillips') {
            const s1 = new THREE.Mesh(new THREE.BoxGeometry(dia * 0.9, 0.02, dia * 0.18), socketMat);
            const s2 = new THREE.Mesh(new THREE.BoxGeometry(dia * 0.18, 0.02, dia * 0.9), socketMat);
            s1.position.y = headH + 0.004;
            s2.position.y = headH + 0.004;
            group.add(s1, s2);
          } else {
            const hex = new THREE.Mesh(new THREE.CylinderGeometry(dia * 0.42, dia * 0.42, 0.03, 6), socketMat);
            hex.position.y = headH - 0.004;
            group.add(hex);
          }

          const shaft = new THREE.Mesh(new THREE.CylinderGeometry(dia * 0.46, dia * 0.42, len, 14), m);
          shaft.position.y = -len / 2;
          group.add(shaft);
          return group;
        },

        tube(points, radius, tubularSegments, radialSegments, mat) {
          const validPts = [];
          if (Array.isArray(points)) {
            for (const p of points) {
              if (Array.isArray(p) && p.length >= 3) {
                const x = safeNum(p[0], 0), y = safeNum(p[1], 0), z = safeNum(p[2], 0);
                validPts.push(new THREE.Vector3(x, y, z));
              } else if (p && typeof p === 'object') {
                validPts.push(new THREE.Vector3(safeNum(p.x, 0), safeNum(p.y, 0), safeNum(p.z, 0)));
              }
            }
          }
          if (validPts.length < 2) {
            validPts.push(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0));
          }
          const curve = new THREE.CatmullRomCurve3(validPts);
          const geo = new THREE.TubeGeometry(
            curve,
            Math.max(8, Math.round(safePos(tubularSegments, 32))),
            safePos(radius, 0.08),
            Math.max(6, Math.round(safePos(radialSegments, 12))),
            false
          );
          const mesh = new THREE.Mesh(geo, mat || W.pbr('copper'));
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          return mesh;
        },

        text(str, opts) {
          const o = opts || {};
          const w = safePos(o.width, 1.8);
          const h = safePos(o.height, 0.42);
          const c = document.createElement('canvas');
          c.width = 512;
          c.height = Math.max(64, Math.round(512 * (h / w)));
          const ctx = c.getContext('2d');
          if (o.bg && o.bg !== 'transparent') {
            ctx.fillStyle = o.bg;
            ctx.fillRect(0, 0, c.width, c.height);
          } else if (!o.bg) {
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, c.width, c.height);
          }
          ctx.fillStyle = o.fg || '#e2e8f0';
          const fSize = safePos(o.fontSize, Math.round(c.height * 0.52));
          ctx.font = '600 ' + fSize + 'px ui-monospace, SFMono-Regular, Menlo, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(str || ''), c.width / 2, c.height / 2);

          const tex = new THREE.CanvasTexture(c);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 0;
          const mat = new THREE.MeshStandardMaterial({
            map: tex,
            transparent: true,
            roughness: 0.45,
            metalness: 0.05,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1
          });
          return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
        },

        floorplan(rooms, wallHeight, wallThickness) {
          const wh = safePos(wallHeight, 2.2);
          const wt = safePos(wallThickness, 0.14);
          const group = new THREE.Group();
          const floorMat = W.pbr('walnut');
          const wallMat = W.pbr('matte-abs', { color: 0xdbe2ee, roughness: 0.78 });
          const list = Array.isArray(rooms) && rooms.length ? rooms : [{ x: 0, z: 0, w: 6, d: 5 }];
          for (const rm of list) {
            const rx = safeNum(rm.x, 0), rz = safeNum(rm.z, 0);
            const rw = safePos(rm.w, 4), rd = safePos(rm.d, 4);
            const floor = W.bevelBox(rw, 0.12, rd, 0.02, floorMat);
            floor.position.set(rx, 0.06, rz);
            group.add(floor);
            const wN = W.bevelBox(rw, wh, wt, 0.015, wallMat);
            wN.position.set(rx, wh / 2 + 0.12, rz - rd / 2);
            const wS = W.bevelBox(rw, wh, wt, 0.015, wallMat);
            wS.position.set(rx, wh / 2 + 0.12, rz + rd / 2);
            const wW = W.bevelBox(wt, wh, rd, 0.015, wallMat);
            wW.position.set(rx - rw / 2, wh / 2 + 0.12, rz);
            const wE = W.bevelBox(wt, wh, rd, 0.015, wallMat);
            wE.position.set(rx + rw / 2, wh / 2 + 0.12, rz);
            group.add(wN, wS, wW, wE);
          }
          return group;
        },

        furniture(kind, w, h, d, mat) {
          const fw = safePos(w, 1.6);
          const fh = safePos(h, 0.85);
          const fd = safePos(d, 0.9);
          const k = String(kind || 'desk').toLowerCase();
          const group = new THREE.Group();
          const primary = mat || W.pbr('walnut');
          const frame = W.pbr('anodized-black');

          if (k === 'desk' || k === 'table') {
            const top = W.bevelBox(fw, 0.08, fd, 0.02, primary);
            top.position.y = fh - 0.04;
            group.add(top);
            for (const sx of [-1, 1]) {
              for (const sz of [-1, 1]) {
                const leg = W.chamferCyl(0.035, 0.03, fh - 0.08, 0.01, 12, frame);
                leg.position.set(sx * (fw / 2 - 0.1), (fh - 0.08) / 2, sz * (fd / 2 - 0.1));
                group.add(leg);
              }
            }
          } else if (k === 'chair') {
            const seatH = fh * 0.48;
            const seat = W.bevelBox(fw, 0.08, fd, 0.02, primary);
            seat.position.y = seatH;
            group.add(seat);
            const back = W.bevelBox(fw, fh - seatH, 0.07, 0.02, primary);
            back.position.set(0, seatH + (fh - seatH) / 2, -fd / 2 + 0.04);
            group.add(back);
            for (const sx of [-1, 1]) {
              for (const sz of [-1, 1]) {
                const leg = W.chamferCyl(0.025, 0.022, seatH, 0.008, 10, frame);
                leg.position.set(sx * (fw / 2 - 0.06), seatH / 2, sz * (fd / 2 - 0.06));
                group.add(leg);
              }
            }
          } else if (k === 'sofa' || k === 'bed') {
            const base = W.bevelBox(fw, fh * 0.55, fd, 0.05, primary);
            base.position.y = fh * 0.275;
            group.add(base);
            const back = W.bevelBox(fw, fh * 0.65, fd * 0.22, 0.05, primary);
            back.position.set(0, fh * 0.62, -fd / 2 + fd * 0.12);
            group.add(back);
          } else if (k === 'monitor') {
            const screen = W.bevelBox(fw, fh * 0.72, 0.06, 0.015, frame);
            screen.position.y = fh * 0.64;
            const glow = new THREE.Mesh(new THREE.PlaneGeometry(fw * 0.92, fh * 0.62), W.pbr('emissive-cyan', { emissiveIntensity: 0.45 }));
            glow.position.set(0, fh * 0.64, 0.034);
            const stand = W.chamferCyl(0.04, 0.05, fh * 0.35, 0.01, 16, W.pbr('brushed-alu'));
            stand.position.y = fh * 0.2;
            const foot = W.bevelBox(fw * 0.38, 0.04, fd * 0.4, 0.01, W.pbr('brushed-alu'));
            foot.position.y = 0.02;
            group.add(screen, glow, stand, foot);
          } else {
            // shelf / cabinet
            const levels = 4;
            for (let i = 0; i < levels; i++) {
              const shelf = W.bevelBox(fw, 0.05, fd, 0.01, primary);
              shelf.position.y = (i / (levels - 1)) * (fh - 0.06) + 0.03;
              group.add(shelf);
            }
            for (const sx of [-1, 1]) {
              const post = W.bevelBox(0.05, fh, fd, 0.01, frame);
              post.position.set(sx * (fw / 2 - 0.03), fh / 2, 0);
              group.add(post);
            }
          }
          return group;
        },

        roof(w, d, height, style, mat) {
          const rw = safePos(w, 6);
          const rd = safePos(d, 5);
          const rh = safePos(height, 1.6);
          const m = mat || W.pbr('matte-abs', { color: 0x3b4454, roughness: 0.72 });
          const group = new THREE.Group();
          if (String(style || 'gable').toLowerCase() === 'flat') {
            const slab = W.bevelBox(rw + 0.3, Math.max(0.18, rh * 0.25), rd + 0.3, 0.03, m);
            slab.position.y = rh * 0.125;
            group.add(slab);
            return group;
          }
          const shape = new THREE.Shape();
          shape.moveTo(-rw / 2 - 0.2, 0);
          shape.lineTo(rw / 2 + 0.2, 0);
          shape.lineTo(0, rh);
          shape.closePath();
          const geo = new THREE.ExtrudeGeometry(shape, { depth: rd + 0.4, bevelEnabled: false });
          geo.translate(0, 0, -(rd + 0.4) / 2);
          const mesh = new THREE.Mesh(geo, m);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          group.add(mesh);
          return group;
        },

        onTick(fn) {
          if (typeof fn === 'function') {
            tickCollector.push(fn);
          }
        }
      };
      return W;
    }

    // NaN-Safe Render Guard
    function sanitizeObject3D(root) {
      let meshCount = 0;
      root.traverse((obj) => {
        if (!Number.isFinite(obj.position.x)) obj.position.x = 0;
        if (!Number.isFinite(obj.position.y)) obj.position.y = 0;
        if (!Number.isFinite(obj.position.z)) obj.position.z = 0;
        if (!Number.isFinite(obj.rotation.x)) obj.rotation.x = 0;
        if (!Number.isFinite(obj.rotation.y)) obj.rotation.y = 0;
        if (!Number.isFinite(obj.rotation.z)) obj.rotation.z = 0;
        if (!Number.isFinite(obj.scale.x) || obj.scale.x === 0) obj.scale.x = 1;
        if (!Number.isFinite(obj.scale.y) || obj.scale.y === 0) obj.scale.y = 1;
        if (!Number.isFinite(obj.scale.z) || obj.scale.z === 0) obj.scale.z = 1;

        if (obj.isMesh && obj.geometry) {
          meshCount++;
          const pos = obj.geometry.attributes && obj.geometry.attributes.position;
          if (pos && pos.array) {
            let fixed = false;
            for (let i = 0; i < pos.array.length; i++) {
              if (!Number.isFinite(pos.array[i])) {
                pos.array[i] = 0;
                fixed = true;
              }
            }
            if (fixed) {
              pos.needsUpdate = true;
              obj.geometry.computeBoundingBox();
              obj.geometry.computeBoundingSphere();
            }
          }
          // Enforce anisotropy: 0 on any material created inside part
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m && typeof m === 'object') {
              if ('anisotropy' in m) m.anisotropy = 0;
              if (m.map) m.map.anisotropy = 0;
            }
          }
        }
      });
      return meshCount;
    }

    function disposeObject(obj) {
      obj.traverse((child) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          for (const m of mats) {
            if (m && m.dispose) m.dispose();
          }
        }
      });
    }

    function computeExplodeVectors() {
      const entries = Array.from(partsMap.values());
      if (entries.length === 0) return;
      const fullBox = new THREE.Box3();
      const centers = new Map();

      for (const e of entries) {
        const savedPos = e.wrapper.position.clone();
        const savedScale = e.wrapper.scale.clone();
        e.wrapper.position.set(0, 0, 0);
        e.wrapper.scale.set(1, 1, 1);
        e.wrapper.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(e.object);
        const c = new THREE.Vector3();
        box.getCenter(c);
        centers.set(e.name, { center: c, box });
        fullBox.union(box);
        e.wrapper.position.copy(savedPos);
        e.wrapper.scale.copy(savedScale);
      }

      const globalCenter = new THREE.Vector3();
      const globalSize = new THREE.Vector3();
      fullBox.getCenter(globalCenter);
      fullBox.getSize(globalSize);
      const span = Math.max(1.5, globalSize.length());

      entries.forEach((e, idx) => {
        const info = centers.get(e.name);
        const dir = info.center.clone().sub(globalCenter);
        if (dir.lengthSq() < 0.001) {
          const angle = (idx / Math.max(1, entries.length)) * Math.PI * 2;
          dir.set(Math.cos(angle), 0.5 + idx * 0.15, Math.sin(angle));
        }
        dir.normalize();
        const dist = span * 0.34;
        e.explodeVec.set(dir.x * dist, Math.max(0.15, dir.y * dist + idx * 0.18), dir.z * dist);
        e.localAnchor = info.center.clone();

        // 6-DOF Rigid body geometry & inertia tensor properties
        if (!e.localCenter) e.localCenter = new THREE.Vector3();
        if (!e.halfSize) e.halfSize = new THREE.Vector3(0.5, 0.5, 0.5);
        if (!e.invInertiaLocal) e.invInertiaLocal = new THREE.Vector3(1, 1, 1);
        if (!e.physQuat) e.physQuat = new THREE.Quaternion();
        if (!e.angVel) e.angVel = new THREE.Vector3();

        e.localCenter.copy(info.center);
        const boxSize = new THREE.Vector3();
        info.box.getSize(boxSize);
        e.halfSize.set(
          Math.max(0.06, boxSize.x * 0.5),
          Math.max(0.06, boxSize.y * 0.5),
          Math.max(0.06, boxSize.z * 0.5)
        );
        e.radius = e.halfSize.length();
        const hx = e.halfSize.x, hy = e.halfSize.y, hz = e.halfSize.z;
        e.mass = Math.max(0.2, (hx * 2) * (hy * 2) * (hz * 2) * 1.4);
        e.invMass = 1 / e.mass;
        const Ix = (1 / 3) * e.mass * (hy * hy + hz * hz);
        const Iy = (1 / 3) * e.mass * (hx * hx + hz * hz);
        const Iz = (1 / 3) * e.mass * (hx * hx + hy * hy);
        e.invInertiaLocal.set(1 / Math.max(0.001, Ix), 1 / Math.max(0.001, Iy), 1 / Math.max(0.001, Iz));
      });
    }

    function frameAssembly(preset) {
      if (partsMap.size === 0) return;
      const box = new THREE.Box3().setFromObject(assemblyRoot);
      if (box.isEmpty()) return;
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z, 1.5);
      const dist = maxDim * 1.85;

      let offset = new THREE.Vector3(dist * 0.78, dist * 0.56, dist * 0.84);
      if (preset === 'top') offset.set(0.01, dist * 1.35, 0.01);
      else if (preset === 'front') offset.set(0, dist * 0.25, dist * 1.28);
      else if (preset === 'side') offset.set(dist * 1.28, dist * 0.25, 0);

      camTransition = {
        targetPos: center.clone().add(offset),
        targetLook: center.clone()
      };
    }

    function applyLightingPreset(preset) {
      const p = String(preset || 'studio').toLowerCase();
      if (p === 'day') {
        scene.background = new THREE.Color(0xdbe4f0);
        scene.fog = new THREE.FogExp2(0xdbe4f0, 0.012);
        keyLight.color.setHex(0xfffaf0); keyLight.intensity = 2.6; keyLight.position.set(10, 16, 8);
        hemiLight.color.setHex(0xffffff); hemiLight.groundColor.setHex(0x94a3b8); hemiLight.intensity = 1.05;
        rimLight.color.setHex(0x93c5fd); rimLight.intensity = 0.7;
        groundMat.color.setHex(0xcbd5e1);
      } else if (p === 'sunset') {
        scene.background = new THREE.Color(0x1f1726);
        scene.fog = new THREE.FogExp2(0x1f1726, 0.018);
        keyLight.color.setHex(0xff9457); keyLight.intensity = 2.7; keyLight.position.set(12, 5, 6);
        hemiLight.color.setHex(0xfda4af); hemiLight.groundColor.setHex(0x1e1b4b); hemiLight.intensity = 0.75;
        rimLight.color.setHex(0x6366f1); rimLight.intensity = 1.35;
        groundMat.color.setHex(0x181322);
      } else if (p === 'night') {
        scene.background = new THREE.Color(0x06080e);
        scene.fog = new THREE.FogExp2(0x06080e, 0.022);
        keyLight.color.setHex(0x60a5fa); keyLight.intensity = 1.4; keyLight.position.set(6, 12, 8);
        hemiLight.color.setHex(0x38bdf8); hemiLight.groundColor.setHex(0x090d16); hemiLight.intensity = 0.45;
        rimLight.color.setHex(0x22d3ee); rimLight.intensity = 1.8;
        groundMat.color.setHex(0x090c14);
      } else {
        // studio
        scene.background = new THREE.Color(0x0D1017);
        scene.fog = new THREE.FogExp2(0x0D1017, 0.018);
        keyLight.color.setHex(0xfff4e6); keyLight.intensity = 2.2; keyLight.position.set(8, 12, 7);
        hemiLight.color.setHex(0xdce8ff); hemiLight.groundColor.setHex(0x1b202c); hemiLight.intensity = 0.7;
        rimLight.color.setHex(0x7cc4fa); rimLight.intensity = 1.0;
        groundMat.color.setHex(0x111622);
      }
    }

    // Two-column non-crossing vertex-anchored SVG leader labels for exploded view
    const _proj = new THREE.Vector3();
    function renderExplodedLeaders() {
      if (explodeProgress < 0.08 || partsMap.size === 0) {
        if (leadersSvg.childNodes.length > 0) leadersSvg.innerHTML = '';
        return;
      }
      const w = stageEl.clientWidth;
      const h = stageEl.clientHeight;
      const leftItems = [];
      const rightItems = [];

      for (const entry of partsMap.values()) {
        const anchorWorld = (entry.localAnchor || new THREE.Vector3()).clone().add(entry.wrapper.position);
        _proj.copy(anchorWorld).project(camera);
        if (_proj.z > 1) continue;
        const sx = (_proj.x * 0.5 + 0.5) * w;
        const sy = (-_proj.y * 0.5 + 0.5) * h;
        const item = { name: entry.name, sx, sy };
        if (sx < w * 0.5) leftItems.push(item);
        else rightItems.push(item);
      }

      // Sort each column top-to-bottom by anchor Y so leader lines NEVER cross!
      leftItems.sort((a, b) => a.sy - b.sy);
      rightItems.sort((a, b) => a.sy - b.sy);

      function assignColumnY(items) {
        const padTop = 58;
        const padBot = 96;
        const usableH = Math.max(120, h - padTop - padBot);
        const minGap = 28;
        const ys = items.map((it) => Math.max(padTop, Math.min(h - padBot, it.sy)));
        for (let i = 1; i < ys.length; i++) {
          if (ys[i] - ys[i - 1] < minGap) ys[i] = ys[i - 1] + minGap;
        }
        if (ys.length > 0 && ys[ys.length - 1] > h - padBot) {
          const shift = ys[ys.length - 1] - (h - padBot);
          for (let i = ys.length - 1; i >= 0; i--) {
            ys[i] -= shift;
            if (i > 0 && ys[i] - ys[i - 1] < minGap) ys[i - 1] = ys[i] - minGap;
          }
        }
        return items.map((it, idx) => Object.assign({}, it, { ly: Math.max(padTop, Math.min(padTop + usableH, ys[idx])) }));
      }

      const leftPlaced = assignColumnY(leftItems);
      const rightPlaced = assignColumnY(rightItems);
      const opacity = Math.min(1, (explodeProgress - 0.08) / 0.35).toFixed(2);

      let svg = '<g opacity="' + opacity + '">';
      const drawCol = (items, isLeft) => {
        const marginX = 16;
        const boxH = 22;
        for (const it of items) {
          const label = it.name;
          const boxW = Math.min(180, Math.max(76, label.length * 7.1 + 18));
          const boxX = isLeft ? marginX : w - marginX - boxW;
          const elbowX = isLeft ? boxX + boxW + 22 : boxX - 22;
          const anchorEdgeX = isLeft ? boxX + boxW : boxX;

          svg += '<polyline class="leader-line" points="' +
            it.sx.toFixed(1) + ',' + it.sy.toFixed(1) + ' ' +
            elbowX.toFixed(1) + ',' + it.ly.toFixed(1) + ' ' +
            anchorEdgeX.toFixed(1) + ',' + it.ly.toFixed(1) + '" />';
          svg += '<circle class="leader-dot" cx="' + it.sx.toFixed(1) + '" cy="' + it.sy.toFixed(1) + '" r="3.2" />';
          svg += '<rect class="leader-bg" x="' + boxX.toFixed(1) + '" y="' + (it.ly - boxH / 2).toFixed(1) + '" width="' + boxW.toFixed(1) + '" height="' + boxH + '" rx="4" />';
          svg += '<text class="leader-text" x="' + (boxX + 9).toFixed(1) + '" y="' + it.ly.toFixed(1) + '">' +
            label.replace(/[<>&"]/g, '') + '</text>';
        }
      };
      drawCol(leftPlaced, true);
      drawCol(rightPlaced, false);
      svg += '</g>';
      leadersSvg.innerHTML = svg;
    }

    async function addOrReplacePart(name, code) {
      const tickCollector = [];
      const W = createBuilderKit(tickCollector);
      try {
        let cleaned = (code || '').trim();
        let result = null;
        // If code is emitted as an arrow function or function declaration:
        // e.g. async (THREE, W) => { ... } or (THREE, W) => { ... } or async function(THREE, W) { ... }
        if (/^\\s*(async\\s*)?\\([^)]*\\)\\s*=>/.test(cleaned) || /^\\s*(async\\s*)?function\\b/.test(cleaned)) {
          try {
            const wrappedFn = new AsyncFunction('THREE', 'W', 'return (' + cleaned + ')(THREE, W);');
            result = await wrappedFn(THREE, W);
          } catch (wrappedErr) {
            console.warn('[Sandbox] Direct wrapped function execution error:', wrappedErr);
          }
        }

        // If not already resolved or didn't return an object, execute as direct function body
        if (!result || !result.isObject3D) {
          const fn = new AsyncFunction('THREE', 'W', cleaned);
          result = await fn(THREE, W);
        }

        // If result is a function (e.g. model returned an arrow function inside the body), invoke it
        if (typeof result === 'function') {
          result = await result(THREE, W);
        }

        if (!result || !result.isObject3D) {
          throw new Error('Part must return a THREE.Object3D (Group or Mesh).');
        }
        const meshCount = sanitizeObject3D(result);
        if (meshCount === 0) {
          throw new Error('Part returned an empty Object3D with no meshes.');
        }

        const isFirstPart = partsMap.size === 0;
        const existing = partsMap.get(name);
        if (existing) {
          assemblyRoot.remove(existing.wrapper);
          disposeObject(existing.object);
          partsMap.delete(name);
        }

        const wrapper = new THREE.Group();
        wrapper.name = 'part:' + name;
        wrapper.scale.setScalar(0.01);
        wrapper.add(result);
        assemblyRoot.add(wrapper);

        result.updateMatrixWorld(true);
        const localBox = new THREE.Box3().setFromObject(result);
        const boxSize = new THREE.Vector3();
        localBox.getSize(boxSize);
        const hx = Math.max(0.08, boxSize.x * 0.5);
        const hy = Math.max(0.08, boxSize.y * 0.5);
        const hz = Math.max(0.08, boxSize.z * 0.5);
        const mass = Math.max(0.2, (hx * 2) * (hy * 2) * (hz * 2) * 1.4);
        const Ix = (1 / 3) * mass * (hy * hy + hz * hz);
        const Iy = (1 / 3) * mass * (hx * hx + hz * hz);
        const Iz = (1 / 3) * mass * (hx * hx + hy * hy);

        partsMap.set(name, {
          name,
          wrapper,
          object: result,
          scaleT: 0,
          explodeVec: new THREE.Vector3(),
          localAnchor: new THREE.Vector3(),
          localBox,
          mass,
          invMass: 1 / mass,
          physPos: new THREE.Vector3(),
          physVel: new THREE.Vector3(),
          physQuat: new THREE.Quaternion(),
          angVel: new THREE.Vector3(),
          localCenter: new THREE.Vector3(),
          halfSize: new THREE.Vector3(hx, hy, hz),
          invInertiaLocal: new THREE.Vector3(1 / Math.max(0.001, Ix), 1 / Math.max(0.001, Iy), 1 / Math.max(0.001, Iz)),
          radius: Math.hypot(hx, hy, hz),
          tickFns: tickCollector
        });

        emptyHintEl.classList.add('hidden');
        computeExplodeVectors();
        if (isFirstPart) {
          frameAssembly('iso');
        }

        window.parent.postMessage({ type: 'part_loaded', name, partCount: partsMap.size }, '*');
      } catch (err) {
        window.parent.postMessage({
          type: 'part_error',
          name,
          error: String(err && err.message ? err.message : err),
          code
        }, '*');
      }
    }

    function clearStage() {
      for (const entry of partsMap.values()) {
        assemblyRoot.remove(entry.wrapper);
        disposeObject(entry.object);
      }
      partsMap.clear();
      exploded = false;
      explodeProgress = 0;
      physicsEnabled = false;
      draggedEntry = null;
      controls.enabled = true;
      renderer.domElement.style.cursor = 'grab';
      leadersSvg.innerHTML = '';
      emptyHintEl.classList.remove('hidden');
    }

    function exportAllStl() {
      if (partsMap.size === 0) {
        window.parent.postMessage({ type: 'stl_export_error', error: 'No 3D parts on stage to export.' }, '*');
        return;
      }
      const exporter = new STLExporter();
      const files = [];
      for (const entry of partsMap.values()) {
        const savedScale = entry.wrapper.scale.clone();
        const savedPos = entry.wrapper.position.clone();
        entry.wrapper.scale.set(1, 1, 1);
        entry.wrapper.position.set(0, 0, 0);
        entry.wrapper.updateMatrixWorld(true);
        const dv = exporter.parse(entry.object, { binary: true });
        entry.wrapper.scale.copy(savedScale);
        entry.wrapper.position.copy(savedPos);
        const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
        const copy = new Uint8Array(bytes.length);
        copy.set(bytes);
        files.push({ filename: entry.name + '.stl', buffer: copy.buffer });
      }
      window.parent.postMessage({ type: 'stl_exported', files }, '*', files.map((f) => f.buffer));
    }

    // Host message listener
    window.addEventListener('message', (ev) => {
      const msg = ev.data;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'clear') {
        clearStage();
      } else if (msg.type === 'load_part') {
        void addOrReplacePart(String(msg.name || 'part'), String(msg.code || ''));
      } else if (msg.type === 'stage_command') {
        const cmd = String(msg.command || '').toLowerCase();
        const val = String(msg.value || '').toLowerCase();
        if (cmd === 'explode') {
          computeExplodeVectors();
          exploded = true;
        } else if (cmd === 'assemble') {
          exploded = false;
        } else if (cmd === 'camera') {
          if (val === 'zoom_in') {
            const dir = camera.position.clone().sub(controls.target).multiplyScalar(0.72);
            camTransition = { targetPos: controls.target.clone().add(dir), targetLook: controls.target.clone() };
          } else if (val === 'zoom_out') {
            const dir = camera.position.clone().sub(controls.target).multiplyScalar(1.38);
            camTransition = { targetPos: controls.target.clone().add(dir), targetLook: controls.target.clone() };
          } else {
            frameAssembly(val || 'iso');
          }
        } else if (cmd === 'orbit') {
          const angle = val === 'left' ? -0.52 : val === 'right' ? 0.52 : 0.52;
          const offset = camera.position.clone().sub(controls.target);
          offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
          camTransition = { targetPos: controls.target.clone().add(offset), targetLook: controls.target.clone() };
        } else if (cmd === 'lighting') {
          applyLightingPreset(val || 'studio');
        } else if (cmd === 'stop_spinning') {
          isSpinning = false;
        } else if (cmd === 'toggle_spin') {
          isSpinning = !isSpinning;
        } else if (cmd === 'toggle-physics' || cmd === 'toggle_physics') {
          const nextState = typeof msg.value === 'string' && (msg.value === 'on' || msg.value === 'off')
            ? msg.value === 'on'
            : !physicsEnabled;
          physicsEnabled = nextState;
          draggedEntry = null;
          controls.enabled = true;
          renderer.domElement.style.cursor = physicsEnabled ? 'pointer' : 'grab';

          if (physicsEnabled) {
            computeExplodeVectors();
            const entries = Array.from(partsMap.values());
            entries.forEach((entry) => {
              // Set rigid body center of mass in world space
              entry.physPos.copy(entry.wrapper.position).add(entry.localCenter);
              entry.physQuat.copy(entry.wrapper.quaternion);
              entry.physVel.set(0, 0, 0);
              entry.angVel.set(0, 0, 0);
            });
          }
          window.parent.postMessage({ type: 'physics_state', enabled: physicsEnabled }, '*');
        } else if (cmd === 'export_stl') {
          exportAllStl();
        }
      }
    });

    // Pointer interaction for dragging & tossing parts with realistic 6-DOF physics
    function updatePointerNdc(ev) {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointerNdc.y = -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    }

    function findPartEntryForObject(obj) {
      let cur = obj;
      while (cur) {
        for (const entry of partsMap.values()) {
          if (entry.wrapper === cur || entry.object === cur) return entry;
        }
        cur = cur.parent;
      }
      return null;
    }

    const dragPointLocal = new THREE.Vector3();

    renderer.domElement.addEventListener('pointerdown', (ev) => {
      if (!physicsEnabled || partsMap.size === 0 || ev.button !== 0) return;
      updatePointerNdc(ev);
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(assemblyRoot.children, true);
      if (hits.length === 0) return;

      const hit = hits[0];
      const entry = findPartEntryForObject(hit.object);
      if (!entry) return;

      draggedEntry = entry;
      dragMoved = false;
      dragStartClientX = ev.clientX;
      dragStartClientY = ev.clientY;
      controls.enabled = false;
      renderer.domElement.style.cursor = 'grabbing';

      const camDir = new THREE.Vector3();
      camera.getWorldDirection(camDir);
      dragPlane.setFromNormalAndCoplanarPoint(camDir.negate(), hit.point);
      dragOffset.copy(entry.physPos).sub(hit.point);
      dragPointLocal.copy(hit.point).sub(entry.physPos);
      prevDragPos.copy(entry.physPos);
      dragVel.set(0, 0, 0);
      entry.physVel.set(0, 0, 0);
      entry.angVel.set(0, 0, 0);
      try {
        renderer.domElement.setPointerCapture(ev.pointerId);
      } catch {
        // ignore pointer capture failure
      }
    });

    renderer.domElement.addEventListener('pointermove', (ev) => {
      if (!physicsEnabled) return;
      if (!draggedEntry) {
        updatePointerNdc(ev);
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(assemblyRoot.children, true);
        renderer.domElement.style.cursor = hits.length > 0 ? 'grab' : 'default';
        return;
      }

      if (Math.hypot(ev.clientX - dragStartClientX, ev.clientY - dragStartClientY) > 4) {
        dragMoved = true;
      }
      updatePointerNdc(ev);
      raycaster.setFromCamera(pointerNdc, camera);
      if (raycaster.ray.intersectPlane(dragPlane, dragHitPoint)) {
        const nextPos = dragHitPoint.clone().add(dragOffset);
        // Floor limit for center of mass: keep at least halfSize.y above ground
        const minY = Math.max(0.08, draggedEntry.halfSize.y);
        if (nextPos.y < minY) nextPos.y = minY;
        nextPos.x = Math.max(-13.5, Math.min(13.5, nextPos.x));
        nextPos.z = Math.max(-13.5, Math.min(13.5, nextPos.z));

        dragVel.copy(nextPos).sub(prevDragPos).multiplyScalar(30);
        dragVel.clampLength(0, 20);
        prevDragPos.copy(nextPos);
        draggedEntry.physPos.copy(nextPos);
        draggedEntry.physVel.copy(dragVel);
      }
    });

    function releaseDraggedPart(ev) {
      if (!draggedEntry) return;
      if (!dragMoved) {
        // Playful tap hop + tumble
        draggedEntry.physVel.set(
          (Math.random() - 0.5) * 1.6,
          4.2,
          (Math.random() - 0.5) * 1.6
        );
        draggedEntry.angVel.set(
          (Math.random() - 0.5) * 6.0,
          (Math.random() - 0.5) * 6.0,
          (Math.random() - 0.5) * 6.0
        );
      } else {
        draggedEntry.physVel.copy(dragVel);
        // Impart realistic toss torque based on grab point lever arm and throw direction
        const tossTorque = new THREE.Vector3().crossVectors(dragPointLocal, dragVel).multiplyScalar(0.75);
        tossTorque.clampLength(0, 16);
        draggedEntry.angVel.copy(tossTorque);
      }
      draggedEntry = null;
      controls.enabled = true;
      renderer.domElement.style.cursor = physicsEnabled ? 'grab' : 'default';
      try {
        if (ev && renderer.domElement.hasPointerCapture(ev.pointerId)) {
          renderer.domElement.releasePointerCapture(ev.pointerId);
        }
      } catch {
        // ignore
      }
    }

    renderer.domElement.addEventListener('pointerup', releaseDraggedPart);
    renderer.domElement.addEventListener('pointercancel', releaseDraggedPart);

    window.addEventListener('resize', () => {
      const w = Math.max(1, stageEl.clientWidth);
      const h = Math.max(1, stageEl.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });

    // 6-DOF Rigid Body Physics Engine for 3D Workshop (IRL Newtonian Mechanics)
    const _normal = new THREE.Vector3(0, 1, 0);
    const _leverArm = new THREE.Vector3();
    const _cornerWorld = new THREE.Vector3();
    const _vContact = new THREE.Vector3();
    const _rxn = new THREE.Vector3();
    const _torque = new THREE.Vector3();
    const _rxnLocal = new THREE.Vector3();
    const _termLocal = new THREE.Vector3();
    const _termWorld = new THREE.Vector3();
    const _vTan = new THREE.Vector3();
    const _qInv = new THREE.Quaternion();
    const _rotatedCenter = new THREE.Vector3();
    const _identityQuat = new THREE.Quaternion(0, 0, 0, 1);

    const CORNER_SIGNS = [
      [ 1,  1,  1],
      [-1,  1,  1],
      [ 1, -1,  1],
      [-1, -1,  1],
      [ 1,  1, -1],
      [-1,  1, -1],
      [ 1, -1, -1],
      [-1, -1, -1],
    ];

    function applyBodyTorque(body, tau) {
      _qInv.copy(body.physQuat).invert();
      _rxnLocal.copy(tau).applyQuaternion(_qInv);
      _termLocal.set(
        _rxnLocal.x * body.invInertiaLocal.x,
        _rxnLocal.y * body.invInertiaLocal.y,
        _rxnLocal.z * body.invInertiaLocal.z
      );
      _termWorld.copy(_termLocal).applyQuaternion(body.physQuat);
      body.angVel.add(_termWorld);
    }

    function testBodyToBody(a, b) {
      const aPinned = a === draggedEntry;
      const bPinned = b === draggedEntry;
      if (aPinned && bPinned) return;

      const invMassA = aPinned ? 0 : a.invMass;
      const invMassB = bPinned ? 0 : b.invMass;
      const invSum = invMassA + invMassB;
      if (invSum <= 0) return;

      _qInv.copy(b.physQuat).invert();

      for (let c = 0; c < 8; c++) {
        const s = CORNER_SIGNS[c];
        _leverArm.set(s[0] * a.halfSize.x, s[1] * a.halfSize.y, s[2] * a.halfSize.z).applyQuaternion(a.physQuat);
        _cornerWorld.copy(a.physPos).add(_leverArm);

        // Transform corner of a into b's local OBB frame
        _termLocal.copy(_cornerWorld).sub(b.physPos).applyQuaternion(_qInv);

        const hx = b.halfSize.x, hy = b.halfSize.y, hz = b.halfSize.z;
        const dx = hx - Math.abs(_termLocal.x);
        const dy = hy - Math.abs(_termLocal.y);
        const dz = hz - Math.abs(_termLocal.z);

        if (dx > 0 && dy > 0 && dz > 0) {
          // Inside b's box! Determine shallowest normal in b's local space
          let nxLocal = 0, nyLocal = 0, nzLocal = 0, pen = 0;
          if (dy <= dx && dy <= dz) {
            nyLocal = _termLocal.y >= 0 ? 1 : -1;
            pen = dy;
          } else if (dx <= dz) {
            nxLocal = _termLocal.x >= 0 ? 1 : -1;
            pen = dx;
          } else {
            nzLocal = _termLocal.z >= 0 ? 1 : -1;
            pen = dz;
          }

          _rxnLocal.set(nxLocal, nyLocal, nzLocal);
          const normalWorld = _rxnLocal.applyQuaternion(b.physQuat); // Normal pointing outward from b to a

          // Softened de-penetration to prevent explosive pops
          const softPen = Math.min(0.07, pen * 0.7);
          if (!aPinned) a.physPos.addScaledVector(normalWorld, softPen * (invMassA / invSum));
          if (!bPinned) b.physPos.addScaledVector(normalWorld, -softPen * (invMassB / invSum));

          // Contact lever arms
          const rB = _cornerWorld.clone().sub(b.physPos);
          const rA = _leverArm;

          // Relative velocity: vA_contact - vB_contact
          const vA = a.physVel.clone().add(new THREE.Vector3().crossVectors(a.angVel, rA));
          const vB = b.physVel.clone().add(new THREE.Vector3().crossVectors(b.angVel, rB));
          const vRel = vA.sub(vB);

          const vn = vRel.dot(normalWorld);
          if (vn < 0) {
            const rxnA = new THREE.Vector3().crossVectors(rA, normalWorld);
            const rxnB = new THREE.Vector3().crossVectors(rB, normalWorld);

            const qInvA = a.physQuat.clone().invert();
            const qInvB = b.physQuat.clone().invert();

            const termA = rxnA.clone().applyQuaternion(qInvA);
            termA.set(termA.x * a.invInertiaLocal.x, termA.y * a.invInertiaLocal.y, termA.z * a.invInertiaLocal.z).applyQuaternion(a.physQuat);

            const termB = rxnB.clone().applyQuaternion(qInvB);
            termB.set(termB.x * b.invInertiaLocal.x, termB.y * b.invInertiaLocal.y, termB.z * b.invInertiaLocal.z).applyQuaternion(b.physQuat);

            const K = invSum +
              (aPinned ? 0 : new THREE.Vector3().crossVectors(termA, rA).dot(normalWorld)) +
              (bPinned ? 0 : new THREE.Vector3().crossVectors(termB, rB).dot(normalWorld));

            const restitution = Math.abs(vn) > 0.5 ? 0.22 : 0.04;
            const jn = -(1 + restitution) * vn / Math.max(0.0001, K);

            if (!aPinned) {
              a.physVel.addScaledVector(normalWorld, jn * invMassA);
              applyBodyTorque(a, new THREE.Vector3().crossVectors(rA, normalWorld).multiplyScalar(jn));
            }
            if (!bPinned) {
              b.physVel.addScaledVector(normalWorld, -jn * invMassB);
              applyBodyTorque(b, new THREE.Vector3().crossVectors(rB, normalWorld).multiplyScalar(-jn));
            }

            // Tangential friction
            const vTan = vRel.clone().addScaledVector(normalWorld, -vn);
            const speed = vTan.length();
            if (speed > 0.001) {
              vTan.multiplyScalar(1 / speed);
              const jFric = Math.min(speed / Math.max(0.0001, K), 0.42 * jn);
              if (!aPinned) {
                a.physVel.addScaledVector(vTan, -jFric * invMassA);
                applyBodyTorque(a, new THREE.Vector3().crossVectors(rA, vTan).multiplyScalar(-jFric));
              }
              if (!bPinned) {
                b.physVel.addScaledVector(vTan, jFric * invMassB);
                applyBodyTorque(b, new THREE.Vector3().crossVectors(rB, vTan).multiplyScalar(jFric));
              }
            }
          }
        }
      }
    }

    function stepPhysics(dt) {
      const entries = Array.from(partsMap.values());
      if (entries.length === 0) return;

      const subSteps = 4;
      const subDt = dt / subSteps;
      const gravity = -16.0;
      const stageRadius = 13.5;

      for (let step = 0; step < subSteps; step++) {
        // 1. Integration & Floor collision
        for (const e of entries) {
          if (e === draggedEntry) continue;

          // Gravity and linear air damping
          e.physVel.y += gravity * subDt;
          e.physVel.multiplyScalar(0.997);
          e.angVel.multiplyScalar(0.991);

          // Position update
          e.physPos.addScaledVector(e.physVel, subDt);

          // Angular rotation update: dq = 0.5 * w * q * dt
          const w = e.angVel;
          const q = e.physQuat;
          const qDotX = 0.5 * (w.x * q.w + w.y * q.z - w.z * q.y);
          const qDotY = 0.5 * (w.y * q.w + w.z * q.x - w.x * q.z);
          const qDotZ = 0.5 * (w.z * q.w + w.x * q.y - w.y * q.x);
          const qDotW = -0.5 * (w.x * q.x + w.y * q.y + w.z * q.z);
          q.x += qDotX * subDt;
          q.y += qDotY * subDt;
          q.z += qDotZ * subDt;
          q.w += qDotW * subDt;
          q.normalize();

          // 8-Corner Floor Contact (Tumble & Land Flat)
          let numFloorContacts = 0;
          for (let c = 0; c < 8; c++) {
            const s = CORNER_SIGNS[c];
            _leverArm.set(s[0] * e.halfSize.x, s[1] * e.halfSize.y, s[2] * e.halfSize.z).applyQuaternion(e.physQuat);
            _cornerWorld.copy(e.physPos).add(_leverArm);

            if (_cornerWorld.y < 0) {
              numFloorContacts++;
              const pen = -_cornerWorld.y;
              e.physPos.y += Math.min(0.08, pen * 0.75);

              _vContact.crossVectors(e.angVel, _leverArm).add(e.physVel);
              if (_vContact.y < 0) {
                _rxn.crossVectors(_leverArm, _normal);
                _qInv.copy(e.physQuat).invert();
                _rxnLocal.copy(_rxn).applyQuaternion(_qInv);
                _termLocal.set(
                  _rxnLocal.x * e.invInertiaLocal.x,
                  _rxnLocal.y * e.invInertiaLocal.y,
                  _rxnLocal.z * e.invInertiaLocal.z
                );
                _termWorld.copy(_termLocal).applyQuaternion(e.physQuat);
                const K = e.invMass + _rxn.crossVectors(_termWorld, _leverArm).dot(_normal);

                const restitution = Math.abs(_vContact.y) > 0.6 ? 0.28 : 0.05;
                const jn = -(1 + restitution) * _vContact.y / Math.max(0.0001, K);

                e.physVel.y += jn * e.invMass;
                _torque.crossVectors(_leverArm, new THREE.Vector3(0, jn, 0));
                applyBodyTorque(e, _torque);

                // Kinetic & static friction along floor
                _vTan.set(_vContact.x, 0, _vContact.z);
                const speed = _vTan.length();
                if (speed > 0.001) {
                  _vTan.multiplyScalar(1 / speed);
                  const jFric = Math.min(speed / Math.max(0.0001, K), 0.52 * jn);
                  e.physVel.x -= _vTan.x * jFric * e.invMass;
                  e.physVel.z -= _vTan.z * jFric * e.invMass;
                  _torque.crossVectors(_leverArm, new THREE.Vector3(-_vTan.x * jFric, 0, -_vTan.z * jFric));
                  applyBodyTorque(e, _torque);
                }
              }
            }
          }

          // Resting stabilization on floor
          if (numFloorContacts >= 3 && Math.abs(e.physVel.y) < 0.2) {
            e.physVel.y = 0;
            e.physVel.x *= 0.90;
            e.physVel.z *= 0.90;
            e.angVel.multiplyScalar(0.88);
          }

          // Stage boundary containment
          const distFromCenter = Math.hypot(e.physPos.x, e.physPos.z);
          if (distFromCenter > stageRadius) {
            const push = distFromCenter - stageRadius;
            const nx = e.physPos.x / distFromCenter;
            const nz = e.physPos.z / distFromCenter;
            e.physPos.x -= nx * push;
            e.physPos.z -= nz * push;
            const dot = e.physVel.x * nx + e.physVel.z * nz;
            if (dot > 0) {
              e.physVel.x -= (1 + 0.3) * dot * nx;
              e.physVel.z -= (1 + 0.3) * dot * nz;
            }
          }
        }

        // 2. Inter-Body Pairwise Collisions
        for (let i = 0; i < entries.length; i++) {
          const a = entries[i];
          for (let j = i + 1; j < entries.length; j++) {
            const b = entries[j];
            const maxDist = a.radius + b.radius;
            if (a.physPos.distanceToSquared(b.physPos) > maxDist * maxDist) continue;

            testBodyToBody(a, b);
            testBodyToBody(b, a);
          }
        }
      }
    }

    // Render loop with software WebGL fence pacing
    let lastTime = performance.now();
    let elapsed = 0;

    function afterDraw(cb) {
      const gl = renderer.getContext();
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            window.setTimeout(cb, 80);
          }
        };
        window.setTimeout(poll, 5);
      } else {
        window.setTimeout(cb, 80);
      }
    }

    const _targetPos = new THREE.Vector3();
    function tick() {
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      // 250ms cubic-out scale-in per part + eased exploded view
      const targetExplode = exploded ? 1 : 0;
      explodeProgress = THREE.MathUtils.damp(explodeProgress, targetExplode, 6.5, dt);

      if (physicsEnabled) {
        stepPhysics(dt);
      }

      for (const entry of partsMap.values()) {
        if (entry.scaleT < 1) {
          entry.scaleT = Math.min(1, entry.scaleT + dt / 0.25);
          const eased = 1 - Math.pow(1 - entry.scaleT, 3);
          entry.wrapper.scale.setScalar(0.01 + 0.99 * eased);
        }

        if (physicsEnabled) {
          _rotatedCenter.copy(entry.localCenter).applyQuaternion(entry.physQuat);
          entry.wrapper.position.copy(entry.physPos).sub(_rotatedCenter);
          entry.wrapper.quaternion.copy(entry.physQuat);
        } else {
          _targetPos.copy(entry.explodeVec).multiplyScalar(explodeProgress);
          entry.wrapper.position.lerp(_targetPos, 1 - Math.exp(-8 * dt));
          entry.wrapper.quaternion.slerp(_identityQuat, 1 - Math.exp(-8 * dt));
        }

        for (const fn of entry.tickFns) {
          try {
            fn(dt, elapsed);
          } catch {
            // isolate tick error
          }
        }
      }

      if (isSpinning && !camTransition) {
        const offset = camera.position.clone().sub(controls.target);
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.42);
        camera.position.copy(controls.target).add(offset);
      }

      if (camTransition) {
        const alpha = 1 - Math.exp(-7 * dt);
        camera.position.lerp(camTransition.targetPos, alpha);
        controls.target.lerp(camTransition.targetLook, alpha);
        if (
          camera.position.distanceTo(camTransition.targetPos) < 0.03 &&
          controls.target.distanceTo(camTransition.targetLook) < 0.03
        ) {
          camTransition = null;
        }
      }

      controls.update();
      renderer.render(scene, camera);
      renderExplodedLeaders();

      if (isSoftwareGl) afterDraw(tick);
      else requestAnimationFrame(tick);
    }

    window.parent.postMessage({ type: 'sandbox_ready' }, '*');
    tick();
  })();
  </script>
</body>
</html>`;
}
