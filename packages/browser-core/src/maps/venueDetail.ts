import { MercatorCoordinate, type CustomLayerInterface } from 'maplibre-gl';
import { compileScene, type Surface } from '@packages/app-core/maps/venueScene';
import { distance, geographicPoint, polygonTriangles } from '@packages/app-core/maps/venueGeometry';
import type { Design, Point } from '@packages/app-core/maps/venues';
import { drawMaterial } from './venueMaterial';

export type Model = {
  id: string;
  design: Design;
  longitude: number;
  latitude: number;
  live: boolean;
  detail: boolean;
  section?: number;
  logo?: string;
  sharedHost?: boolean;
  hostKey?: string;
};
type GL = WebGL2RenderingContext;
const stride = 9;
function pipeline(gl: GL) {
  const program = gl.createProgram()!;
  function compile(type: number, source: string) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, '#version 300 es\n' + source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader) ?? 'Shader');
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  compile(
    gl.VERTEX_SHADER,
    `
 layout(location=0) in vec3 position;
 layout(location=1) in vec3 color;
 layout(location=2) in vec3 material;
 uniform mat4 projection;
 out vec3 tint;out vec3 uv;
 void main(){gl_Position=projection*vec4(position,1.0);tint=color;uv=material;}`,
  );
  compile(
    gl.FRAGMENT_SHADER,
    `
 precision highp float;
 in vec3 tint;in vec3 uv;uniform sampler2D atlas;uniform float opacity;
 out vec4 pixel;
 void main(){
  vec4 texel=uv.z<0.5?vec4(tint,1.):texture(atlas,uv.xy);
  if(texel.a<.02)discard;
  pixel=vec4(texel.rgb*texel.a,texel.a)*opacity;
 }`,
  );
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('Venue GL program');
  return program;
}

// Multiply in double precision before the final float conversion. Mercator
// translations lose the width of an entrance at street zoom in float32.
function projection(m: ArrayLike<number>, model: Model, center: number) {
  const origin = MercatorCoordinate.fromLngLat([model.longitude, model.latitude]);
  const mx = MercatorCoordinate.fromLngLat(geographicPoint(model, { x: 1, y: 0 })).x - origin.x;
  const my = MercatorCoordinate.fromLngLat(geographicPoint(model, { x: 0, y: 1 })).y - origin.y;
  const out = new Float32Array(16),
    x = origin.x + Math.round((center - model.longitude) / 360);
  for (let i = 0; i < 4; i++) {
    out[i] = m[i]! * (mx - Math.round(mx));
    out[4 + i] = m[4 + i]! * my;
    out[8 + i] = m[8 + i]! * origin.meterInMercatorCoordinateUnits();
    out[12 + i] = m[i]! * x + m[i + 4]! * origin.y + m[i + 12]!;
  }
  return out;
}
function buffer(gl: GL, model: Model, host: boolean, refresh: () => void) {
  const { design: d, detail } = model,
    scene = compileScene(d, model.live, detail, model.section);
  const points: number[] = [],
    atlas = document.createElement('canvas'),
    size = detail ? 1024 : 1;
  atlas.width = atlas.height = size;
  const c = atlas.getContext('2d')!,
    slots = new Map<string, number>();
  const v = (p: Point, z: number, color: string, shade: number, u = 0, v = 0, t = 0) => {
    const rgb = parseInt(color.slice(1), 16);
    points.push(
      p.x,
      p.y,
      z,
      (shade * (rgb >> 16)) / 255,
      (shade * ((rgb >> 8) & 255)) / 255,
      (shade * (rgb & 255)) / 255,
      u,
      v,
      t,
    );
  };
  let shell = 0;
  // Neutral supports can represent more than one tenant. Keep them in a
  // separate range so a visible terrace or shopfront wins a precise tap.
  const neutral = (item: (typeof scene.volumes)[number]) => item.part === 'host' || item.part === 'roof';
  for (const item of [...scene.volumes.filter(neutral), ...scene.volumes.filter((v) => !neutral(v))]) {
    const { points: outer, holes = [], base, top, color, part } = item;
    if (!host && ['host', 'roof'].includes(part)) continue;
    const triangles =
      outer.length === 4 && !holes.length && !['deck', 'host', 'facade', 'roof', 'floor'].includes(part)
        ? [
            [outer[0]!, outer[1]!, outer[2]!],
            [outer[0]!, outer[2]!, outer[3]!],
          ]
        : polygonTriangles({ outer, holes });
    for (const tri of triangles) for (const p of tri) v(p, top, color, 1.12);
    for (const ring of [outer, ...holes])
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length]!,
          l = distance(a, b);
        const k = 0.74 + (0.17 * (b.x - a.x)) / Math.max(l, 0.001);
        v(a, base, color, k * 0.72);
        v(b, base, color, k * 0.72);
        v(b, top, color, k);
        v(a, base, color, k * 0.72);
        v(b, top, color, k);
        v(a, top, color, k);
      });
    if (neutral(item)) shell = points.length;
  }
  const solids = points.length / stride;
  const texture = gl.createTexture()!;
  function upload() {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }
  let logo: HTMLImageElement | undefined,
    dirty = false;
  const signs: (() => void)[] = [];
  function material(s: Surface) {
    const key = [s.texture, s.color, Math.min(4, s.count), s.lit].join('/');
    let slot = slots.get(key);
    if (slot === undefined) {
      slot = slots.size;
      if (slot >= 16) return;
      slots.set(key, slot);
      const x = (slot % 2) * 512,
        y = Math.floor(slot / 2) * 128;
      const paint = () => {
        c.save();
        c.translate(x, y);
        c.beginPath();
        c.rect(0, 0, 512, 128);
        c.clip();
        c.clearRect(0, 0, 512, 128);
        c.scale(1, 2 / 3);
        drawMaterial(c, s, d, logo);
        c.restore();
      };
      paint();
      if (s.texture === 'sign') signs.push(paint);
    }
    return slot;
  }
  const face = (s: Surface) => {
    const slot = material(s);
    if (slot === undefined) return;
    const x = (slot % 2) * 512,
      y = Math.floor(slot / 2) * 128,
      u = (x + 1) / size,
      U = (x + 511) / size,
      V = (y + 1) / size,
      B = (y + 127) / size;
    const n = s.texture === 'wall' ? Math.max(1, Math.ceil(s.count / 4)) : 1;
    const at = (t: number) => ({ x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t });
    const right = (s.b.x - s.a.x) * s.normal.y - (s.b.y - s.a.y) * s.normal.x;
    for (let i = 0; i < n; i++) {
      const a = at(right < 0 ? i / n : 1 - i / n),
        b = at(right < 0 ? (i + 1) / n : 1 - (i + 1) / n);
      v(a, s.bottom, s.color, 1, u, B, 1);
      v(b, s.bottom, s.color, 1, U, B, 1);
      v(b, s.top, s.color, 1, U, V, 1);
      v(a, s.bottom, s.color, 1, u, B, 1);
      v(b, s.top, s.color, 1, U, V, 1);
      v(a, s.top, s.color, 1, u, V, 1);
    }
  };
  for (const s of scene.faces) if (s.texture !== 'halo') face(s);
  const opaque = points.length / stride;
  for (const s of scene.faces) if (s.texture === 'halo') face(s);
  upload();
  if (
    model.logo &&
    signs.length &&
    (/^https:\/\//.test(model.logo) ||
      (model.logo.length <= 48023 && /^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(model.logo)))
  ) {
    logo = new Image();
    logo.crossOrigin = 'anonymous';
    logo.onload = () => {
      signs.forEach((draw) => draw());
      dirty = true;
      refresh();
    };
    logo.src = model.logo;
  }
  const vao = gl.createVertexArray()!,
    vbo = gl.createBuffer()!,
    data = Float32Array.from(points);
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  for (let i = 0; i < 3; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 3, gl.FLOAT, false, stride * 4, i * 12);
  }
  gl.bindVertexArray(null);
  return {
    opaque,
    solids,
    shell,
    total: data.length / stride,
    model,
    data,
    matrix: new Float32Array(16),
    bind() {
      if (dirty) {
        upload();
        dirty = false;
      }
      gl.bindVertexArray(vao);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    },
    dispose() {
      if (logo) logo.onload = null;
      gl.deleteBuffer(vbo);
      gl.deleteVertexArray(vao);
      gl.deleteTexture(texture);
    },
  };
}

type Mesh = ReturnType<typeof buffer>;
function hit(mesh: Mesh, x: number, y: number) {
  const m = mesh.matrix,
    points = mesh.data;
  function screen(i: number) {
    const u = points[i]!,
      v = points[i + 1]!,
      z = points[i + 2]!;
    const coord = (j: number) => m[j]! * u + m[4 + j]! * v + m[8 + j]! * z + m[12 + j]!;
    const w = coord(3);
    return { x: coord(0) / w - x, y: coord(1) / w - y, w };
  }
  const side = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
  let depth = Infinity,
    neutral = false;
  for (let i = 0; i < mesh.opaque * stride; i += stride * 3) {
    const a = screen(i),
      b = screen(i + stride),
      c = screen(i + 2 * stride);
    if (Math.min(a.w, b.w, c.w) <= 0) continue;
    const p = side(a, b),
      q = side(b, c),
      r = side(c, a);
    if (((p >= 0 && q >= 0 && r >= 0) || (p <= 0 && q <= 0 && r <= 0)) && p + q + r !== 0) {
      // Interpolate reciprocal camera distance in screen barycentrics.
      const w = (p + q + r) / (q / a.w + r / b.w + p / c.w);
      if (w <= depth) {
        depth = w;
        neutral = i < mesh.shell;
      }
    }
  }
  if (Number.isFinite(depth)) return { model: mesh.model, depth, neutral };
}
export function venueRenderer(id: string, opacity: (zoom: number) => number, notify: (ok: boolean) => void) {
  let models: Model[] = [],
    changed = true,
    program: WebGLProgram | undefined,
    failed = false;
  const meshes = new Map<string, Mesh>(),
    ready = new Set<string>();
  const layer: CustomLayerInterface = {
    id,
    type: 'custom',
    renderingMode: '3d',
    onAdd(map) {
      thisMap = map;
      failed = false;
      changed = true;
    },
    render(gl, options) {
      if (failed || gl.isContextLost()) return;
      const amount = opacity(thisMap!.getZoom());
      if (!amount && !changed) return;
      try {
        if (!program) program = pipeline(gl);
        gl.activeTexture(gl.TEXTURE0);
        if (changed) {
          const retained = new Set<string>(),
            hosts = new Set<string>();
          ready.clear();
          for (const model of models) {
            const hostId = model.hostKey,
              includeHost = !hostId || !hosts.has(hostId);
            if (hostId) hosts.add(hostId);
            const key = JSON.stringify([model, includeHost]);
            retained.add(key);
            if (!meshes.has(key))
              meshes.set(
                key,
                buffer(gl, model, includeHost, () => thisMap?.triggerRepaint()),
              );
          }
          for (const [key, mesh] of meshes)
            if (!retained.has(key)) {
              mesh.dispose();
              meshes.delete(key);
            }
        }
        gl.useProgram(program);
        const matrix = gl.getUniformLocation(program, 'projection');
        gl.uniform1i(gl.getUniformLocation(program, 'atlas'), 0);
        gl.uniform1f(gl.getUniformLocation(program, 'opacity'), amount);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.depthMask(true);
        gl.disable(gl.CULL_FACE);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        for (const mesh of meshes.values())
          mesh.matrix = projection(
            options.defaultProjectionData.mainMatrix,
            mesh.model,
            thisMap!.getCenter().lng,
          );
        // Shared local depth pass occludes rear-facing signs even during the pin fade.
        for (const pass of [0, 1, 2]) {
          gl.colorMask(pass !== 0, pass !== 0, pass !== 0, pass !== 0);
          gl.depthMask(pass === 0);
          if (pass === 2) gl.blendFunc(gl.ONE, gl.ONE);
          for (const mesh of meshes.values()) {
            if (!mesh.opaque) continue;
            gl.uniformMatrix4fv(matrix, false, mesh.matrix);
            mesh.bind();
            if (pass === 2) gl.drawArrays(gl.TRIANGLES, mesh.opaque, mesh.total - mesh.opaque);
            else {
              gl.disable(gl.CULL_FACE);
              gl.drawArrays(gl.TRIANGLES, 0, mesh.solids);
              gl.enable(gl.CULL_FACE);
              gl.frontFace(gl.CCW);
              gl.cullFace(gl.BACK);
              gl.drawArrays(gl.TRIANGLES, mesh.solids, mesh.opaque - mesh.solids);
              gl.disable(gl.CULL_FACE);
              ready.add(mesh.model.id);
            }
          }
        }
        if (changed) {
          changed = false;
          notify(true);
        }
      } catch {
        ready.clear();
        failed = true;
        notify(false);
      } finally {
        gl.colorMask(true, true, true, true);
        gl.depthMask(true);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.disable(gl.CULL_FACE);
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.useProgram(null);
      }
    },
    onRemove(_map, gl) {
      ready.clear();
      meshes.forEach((m) => m.dispose());
      meshes.clear();
      if (program) gl.deleteProgram(program);
      program = undefined;
      thisMap = undefined;
    },
  };
  let thisMap: import('maplibre-gl').Map | undefined;

  return {
    layer,
    ready,
    set(next: Model[]) {
      models = next;
      changed = true;
      failed = false;
      for (const id of ready) if (!next.some((model) => model.id === id)) ready.delete(id);
      thisMap?.triggerRepaint();
    },
    hits(x: number, y: number) {
      const el = thisMap?.getCanvas();
      if (!el) return [];
      const hits = Array.from(meshes.values())
        .filter((m) => ready.has(m.model.id))
        .map((m) => hit(m, (x * 2) / el.clientWidth - 1, 1 - (y * 2) / el.clientHeight))
        .filter((v) => v !== undefined)
        .sort((a, b) => a.depth - b.depth);
      const front = hits[0];
      if (!front) return [];
      const visible = hits.filter((h) => h.depth <= front.depth * 1.00001);
      const specific = visible.filter((h) => !h.neutral);
      if (specific.length) return specific.map((h) => h.model.id);
      const owners = new Set(visible.map((h) => h.model.id));
      const shared = new Set(visible.map((h) => h.model.hostKey).filter(Boolean));
      for (const model of models) if (shared.has(model.hostKey) && ready.has(model.id)) owners.add(model.id);
      return [...owners];
    },
  };
}
