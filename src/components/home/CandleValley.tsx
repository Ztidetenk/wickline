"use client";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { canOpen } from "@/lib/access";
import { barsOf, DOWN, UP } from "@/lib/homeMarkets";
import { fetchIndiaTickers, fetchTickers, fetchUsTickers } from "@/lib/market";
import { isStill } from "@/lib/motion";
import { marketOf, ticker } from "@/lib/symbols";
import type { Candle, Timeframe } from "@/lib/types";

/** One standing chart each, nearest first. */
const rowsFor = () => (canOpen("NSE:NIFTY") ? ["BTCUSDT", "NSE:NIFTY", "US:NVDA", "ETHUSDT", "NSE:RELIANCE", "US:TSLA", "SOLUSDT", "NSE:TCS", "US:AAPL"]
  : ["BTCUSDT", "US:NVDA", "ETHUSDT", "US:TSLA", "SOLUSDT", "US:AAPL", "BNBUSDT", "US:MSFT", "XRPUSDT"]);
/** Coins move together, so each is shown over a different span. Everything else is hourly. */
const SPAN: Record<string, Timeframe> = { ETHUSDT: "1D", SOLUSDT: "1W", BNBUSDT: "15m", XRPUSDT: "4h" };
const BARS = 60;
/** Between two bars, and between two charts. */
const STEP = 1.45;
const GAP = 13;
const HEIGHT = 12;
const SKY = 0x07080a;

export interface RowPrice { id: string; price: number; /** Today, or over 24 hours for crypto. Null until it has loaded. */ change: number | null }
interface Props {
  /** 0 while the page is at the top, 1 once the flight through the candles is over. */
  progress: React.RefObject<number>;
  onRow: (row: RowPrice) => void;
  onPick: (id: string) => void;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

function label(text: string) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 128;
  const g = c.getContext("2d")!;
  g.font = '600 68px "Inter Variable", sans-serif';
  g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#e6e8ec";
  g.fillText(text, 256, 64);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.3), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 3.2;
  return mesh;
}

/** Real hourly candles from nine markets, one standing chart behind another. Scrolling flies the camera through them. */
export default function CandleValley({ progress, onRow, onPick }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const calls = useRef({ onRow, onPick });
  calls.current = { onRow, onPick };

  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    // Without 3D graphics the page keeps its dark background and works as before.
    try { renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" }); } catch { return; }
    const still = isStill();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    renderer.setClearColor(SKY);
    renderer.domElement.className = "block size-full";
    el.append(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(SKY, 26, 104);
    const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 140);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x20242c, 1.5));
    const sun = new THREE.DirectionalLight(0xffffff, 2.4);
    sun.position.set(-14, 22, 12);
    // A white light that runs along the charts, from the oldest bar to the newest.
    const sweep = new THREE.PointLight(0xffffff, 210, 34, 1.5);
    scene.add(sun, sweep);

    const floor = new THREE.GridHelper(240, 100, 0x2a2f38, 0x171a20);
    floor.position.y = -0.02;
    scene.add(floor);

    const uniforms = { uTime: { value: still ? 99 : 0 }, uAt: { value: new THREE.Vector3(0, 0, 999) }, uRow: { value: -1 }, uDim: { value: 0 } };
    const material = new THREE.MeshStandardMaterial({ roughness: 0.34, metalness: 0.18 });
    // The growing, the lift under the pointer and the row highlight all run on the graphics card, so the page itself stays free.
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>
          uniform float uTime; uniform vec3 uAt; uniform float uRow; uniform float uDim; varying float vLit;`)
        .replace("#include <project_vertex>", `
          vec4 mvPosition = instanceMatrix * vec4(transformed, 1.0);
          vec2 at = instanceMatrix[3].xz;
          float grow = clamp((uTime - 0.1 - (at.x + 46.0) * 0.011 + at.y * 0.006) / 0.9, 0.0, 1.0);
          grow = 1.0 - pow(1.0 - grow, 4.0);
          mvPosition.y *= grow;
          float away = distance(at, uAt.xz);
          mvPosition.y += uAt.y * exp(-away * away / 14.0);
          float row = floor(-at.y / ${GAP.toFixed(2)} + 0.5);
          vLit = mix(1.0, abs(row - uRow) < 0.5 ? 1.25 : 0.3, uDim);
          mvPosition = modelViewMatrix * mvPosition;
          gl_Position = projectionMatrix * mvPosition;`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vLit;")
        .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= vLit;")
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.22;");
    };
    const box = new THREE.BoxGeometry(1, 1, 1);
    const ROWS = rowsFor();
    const count = ROWS.length * BARS;
    const bodies = new THREE.InstancedMesh(box, material, count);
    const wicks = new THREE.InstancedMesh(box, material, count);
    for (const m of [bodies, wicks]) { m.frustumCulled = false; m.count = count; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); }
    scene.add(bodies, wicks);

    const up = new THREE.Color(UP), down = new THREE.Color(DOWN);
    const m4 = new THREE.Matrix4();
    const flat = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const size = new THREE.Vector3();
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    const rowZ = (r: number) => -r * GAP;
    const barX = (k: number) => (k - (BARS - 1) / 2) * STEP;
    const today: Record<string, number> = {};
    const series: (Candle[] | null)[] = ROWS.map(() => null);
    for (let i = 0; i < count; i++) { bodies.setMatrixAt(i, hidden); wicks.setMatrixAt(i, hidden); bodies.setColorAt(i, up); wicks.setColorAt(i, up); }

    const place = (r: number) => {
      const bars = series[r]!;
      const lo = Math.min(...bars.map((b) => b.low)), hi = Math.max(...bars.map((b) => b.high));
      const y = (v: number) => 0.35 + ((v - lo) / (hi - lo || 1)) * HEIGHT;
      bars.forEach((b, k) => {
        const slot = k + BARS - bars.length;
        const i = r * BARS + slot;
        const x = barX(slot);
        const top = y(Math.max(b.open, b.close)), base = y(Math.min(b.open, b.close));
        bodies.setMatrixAt(i, m4.compose(pos.set(x, (top + base) / 2, rowZ(r)), flat, size.set(1.08, Math.max(0.12, top - base), 1.08)));
        wicks.setMatrixAt(i, m4.compose(pos.set(x, (y(b.high) + y(b.low)) / 2, rowZ(r)), flat, size.set(0.12, Math.max(0.09, y(b.high) - y(b.low)), 0.12)));
        const c = b.close >= b.open ? up : down;
        bodies.setColorAt(i, c); wicks.setColorAt(i, c);
      });
      for (const m of [bodies, wicks]) { m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; m.boundingSphere = null; }
    };

    let gone = false;
    let raf = 0;
    let visible = true;
    let start = 0;
    let focus = 0;
    const tell = (r: number) => {
      const bars = series[r];
      if (bars) calls.current.onRow({ id: ROWS[r], price: bars[bars.length - 1].close, change: today[ROWS[r]] ?? null });
    };
    const labels = ROWS.map((id, r) => {
      const mesh = label(ticker(id).replace(/USDT$/, ""));
      mesh.position.set(-4, 0.4, rowZ(r) + 1.9);
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    });

    const loaded = Promise.allSettled(ROWS.map(async (id, r) => {
      const bars = await barsOf(id, SPAN[id]);
      if (gone) return;
      series[r] = bars.slice(-BARS).map((b) => ({ ...b }));
      place(r);
      labels[r].visible = true;
      if (r === focus) tell(r);
      if (still) draw();
    }));

    // Live prices move the newest bar of each row.
    const poll = async (all: boolean) => {
      if (document.hidden || !visible) return;
      const of = (m: string) => ROWS.filter((id) => marketOf(id) === m);
      const got = await Promise.allSettled([fetchTickers(), fetchUsTickers(of("us")), ...(all && of("india").length ? [fetchIndiaTickers(of("india"))] : [])]);
      if (gone) return;
      const now = Object.assign({}, ...got.map((g) => (g.status === "fulfilled" ? g.value : {}))) as Record<string, { price: number; changePct: number }>;
      ROWS.forEach((id, r) => {
        const last = series[r]?.at(-1);
        const price = now[id]?.price;
        if (!last || !price) return;
        today[id] = now[id].changePct;
        last.close = price; last.high = Math.max(last.high, price); last.low = Math.min(last.low, price);
        place(r);
        if (r === focus) tell(r);
      });
      if (still) draw();
    };
    let round = 0;
    const timer = setInterval(() => void poll(++round % 4 === 0), 4000);
    void loaded.then(() => poll(true));

    /* ---------- Pointer ---------- */
    const mouse = new THREE.Vector2(0, 0);
    const eased = new THREE.Vector2(0, 0);
    const rest = new THREE.Vector2(0, 0);
    const ray = new THREE.Raycaster();
    const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -2);
    const hit = new THREE.Vector3();
    const target = new THREE.Vector3(0, 0, 999);
    let inside = false, moved = false;
    const over = () => {
      ray.setFromCamera(mouse, camera);
      const first = ray.intersectObjects([bodies, wicks], false)[0];
      const onLabel = ray.intersectObjects(labels.filter((l) => l.visible), false)[0];
      return onLabel ? labels.indexOf(onLabel.object as (typeof labels)[number]) : first?.instanceId === undefined ? -1 : Math.floor(first.instanceId / BARS);
    };
    const look = () => {
      moved = false;
      const r = over();
      uniforms.uRow.value = r < 0 ? uniforms.uRow.value : r;
      lit = r < 0 ? 0 : 1;
      el.style.cursor = r < 0 ? "" : "pointer";
      if (r >= 0 && r !== focus) { focus = r; tell(r); }
      if (ray.ray.intersectPlane(ground, hit)) target.set(hit.x, 1.7, hit.z); else target.y = 0;
    };
    let lit = 0;
    const onMove = (e: PointerEvent) => {
      const b = el.getBoundingClientRect();
      mouse.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
      inside = moved = true;
      if (still) { look(); uniforms.uDim.value = lit; draw(); }
    };
    const onLeave = () => { inside = false; lit = 0; target.y = 0; if (still) { uniforms.uDim.value = 0; draw(); } };
    const onClick = (e: MouseEvent) => {
      const b = el.getBoundingClientRect();
      mouse.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
      // The candles sway, so a click opens the market that is lit and named, whatever has drifted under the pointer. A tap has nothing lit yet.
      const r = lit && (e as PointerEvent).pointerType !== "touch" ? focus : over();
      if (r >= 0 && series[r]) calls.current.onPick(ROWS[r]);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("click", onClick);

    /* ---------- Camera ---------- */
    const aim = new THREE.Vector3();
    let flight = 0;
    const frame = (t: number) => {
      const wide = Math.min(1, camera.aspect / 1.5);
      const p = smooth(Math.min(1, Math.max(0, flight)));
      const sway = still ? 0 : Math.sin(t * 0.24) * 3.4;
      camera.position.set(
        THREE.MathUtils.lerp(-13, 4, p) + sway + eased.x * 7,
        THREE.MathUtils.lerp(10.5, 8, p) + eased.y * 2.4 + (still ? 0 : Math.sin(t * 0.33) * 0.5),
        THREE.MathUtils.lerp(25 + (1 - wide) * 5, -80, p),
      );
      // The charts sit in the lower half, so the headline has the dark sky to itself.
      camera.lookAt(aim.set(camera.position.x + THREE.MathUtils.lerp(13, -6, p) - sway * 0.8, THREE.MathUtils.lerp(12.4, 7, p), camera.position.z - 30));
    };
    const draw = () => { frame(0); renderer.render(scene, camera); };
    const tick = (now: number) => {
      raf = 0;
      if (gone || !visible) return;
      start ||= now;
      const t = (now - start) / 1000;
      uniforms.uTime.value = t;
      if (moved) look();
      eased.lerp(inside ? mouse : rest, 0.045);
      uniforms.uAt.value.x += (target.x - uniforms.uAt.value.x) * 0.14;
      uniforms.uAt.value.z += (target.z - uniforms.uAt.value.z) * 0.14;
      uniforms.uAt.value.y += ((inside ? target.y : 0) - uniforms.uAt.value.y) * 0.1;
      uniforms.uDim.value += (lit - uniforms.uDim.value) * 0.12;
      flight += ((progress.current ?? 0) - flight) * 0.09;
      const run = (t % 5) / 5;
      sweep.position.set((run - 0.5) * (BARS * STEP + 30), 9, 6 - flight * 84);
      frame(t);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    const wake = () => { if (!still && !raf && visible && !document.hidden) raf = requestAnimationFrame(tick); };

    const fit = () => {
      const { clientWidth: w, clientHeight: h } = el;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (still) draw();
    };
    const sizes = new ResizeObserver(fit);
    sizes.observe(el);
    const seen = new IntersectionObserver(([e]) => { visible = e.isIntersecting; wake(); });
    seen.observe(el);
    document.addEventListener("visibilitychange", wake);
    fit();
    // The entrance starts with the first bars, not while they are still on their way.
    void Promise.race([loaded, new Promise((r) => setTimeout(r, 1500))]).then(() => { if (!gone) wake(); });

    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      clearInterval(timer);
      sizes.disconnect(); seen.disconnect();
      document.removeEventListener("visibilitychange", wake);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("click", onClick);
      labels.forEach((l) => { l.geometry.dispose(); l.material.map?.dispose(); l.material.dispose(); });
      box.dispose(); material.dispose(); bodies.dispose(); wicks.dispose(); floor.dispose(); renderer.dispose();
      renderer.domElement.remove();
    };
  }, [progress]);

  return <div ref={host} aria-hidden className="absolute inset-0" />;
}
