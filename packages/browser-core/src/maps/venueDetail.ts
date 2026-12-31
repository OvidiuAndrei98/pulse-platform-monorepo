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
  interior?: string;
  logo?: string;
  sharedHost?: boolean;
  hostKey?: string;
};
type GL = WebGL2RenderingContext;
const stride = 12;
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
 layout(location=3) in vec3 normal;
 uniform mat4 projection;
 out vec3 tint;out vec3 uv;out vec3 surface;out vec3 world;
 void main(){gl_Position=projection*vec4(position,1.0);tint=color;uv=material;surface=normal;world=position;}`,
  );
  compile(
    gl.FRAGMENT_SHADER,
    `
 precision highp float;
 in vec3 tint;in vec3 uv;in vec3 world;in vec3 surface;
 uniform sampler2D atlas;uniform float opacity;uniform vec3 eye;
 uniform float power;
 uniform int emitterCount;
 uniform vec3 emitters[12];
 out vec4 pixel;
 float grain(vec2 p){return fract(sin(dot(p,vec2(53.71,91.37)))*4375.3);}
 void main(){
  float type=round(uv.z);
  if(type==1.){
    vec4 texel=texture(atlas,uv.xy);
    if(texel.a<.02)discard;
    pixel=vec4(texel.rgb*texel.a,texel.a)*opacity;return;
  }
  vec3 n=normalize(surface);
  vec3 key=normalize(vec3(-.6,-.48,.96));
  vec3 albedo=pow(max(tint,vec3(0.)),vec3(2.2));
  float spec=pow(max(0.,dot(n,normalize(eye+key))),24.);
  float fresnel=pow(1.-clamp(abs(dot(n,eye)),0.,1.),3.);
  vec3 irradiance=vec3(.44,.49,.59)+max(dot(n,key),0.)*vec3(.91,.8,.69);
  float aa=1.-smoothstep(.025,.19,length(fwidth(world)));
  float alpha=1.;
  float rough=.05;
  if(type==2.){
    float plank=floor(world.y*3.1);
    float seam=1.-smoothstep(.008,.028,abs(fract(world.y*3.1)-.5));
    float textureValue=grain(vec2(floor(world.x*3.),floor(world.y*57.)));
    albedo*=1.+aa*(.15*(textureValue-.5)-.28*seam+.115*sin(plank*13.));
  }else if(type==3.){
    alpha=.18+.4*fresnel;
    albedo*=.78+.22*sin(world.z*2.+world.x*.23);
    rough=.75;
  }else if(type==4.){
    irradiance+=power*vec3(1.45,.96,.46);
  }else if(type==5.){rough=.48;}
  else if(type==6.){
    albedo*=1.+.11*sin(world.x*4.+world.y*13.)*aa;
    rough=.85;
  }
  if(power>0. && type!=4. && type!=7.) {
    // Use the nearest point of each short light strip in local metres.
    for(int i=0;i<6;i++) {
      if(i>=emitterCount)break;
      vec3 a=emitters[i*2], axis=emitters[i*2+1]-a;
      vec3 delta=a-world+axis*clamp(dot(world-a,axis)/max(.001,dot(axis,axis)),0.,1.);
      float d2=dot(delta,delta);
      float falloff=(1.-smoothstep(.2,12.,d2))/(.48+d2);
      float cosine=max(dot(n,delta)*inversesqrt(d2+.001),0.);
      irradiance+=power*(.16+cosine)*falloff*vec3(2.7,1.32,.52);
    }
  }
  if(type==7.){
    vec2 p=uv.xy*2.-1.;
    float edge=1.-smoothstep(.38,1.,length(p));
    float warm=power*edge;
    alpha=edge*(.33+.24*warm);
    albedo=mix(vec3(.012,.006,.003),vec3(.69,.235,.048),warm);
    irradiance=vec3(1.);
  }
  vec3 linear=albedo*irradiance+rough*(spec*.42+fresnel*.14)*vec3(.96,.92,.84);
  vec3 mapped=linear/(1.+linear*.43);
  pixel=vec4(pow(mapped,vec3(1./2.2))*alpha,alpha)*opacity;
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
// Solve the inverse projection on the given horizontal plane directly.
// This avoids subtracting two almost identical world-space positions.
export function localPlane(m: ArrayLike<number>, x: number, y: number, z: number) {
  const a = m[0]! - x * m[3]!,
    b = m[4]! - x * m[7]!,
    c = m[1]! - y * m[3]!,
    d = m[5]! - y * m[7]!;
  const u = x * (m[15]! + m[11]! * z) - m[12]! - m[8]! * z,
    v = y * (m[15]! + m[11]! * z) - m[13]! - m[9]! * z;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-12) return;
  const p = { x: (u * d - b * v) / det, y: (a * v - u * c) / det };
  if (Number.isFinite(p.x) && Number.isFinite(p.y) && m[3]! * p.x + m[7]! * p.y + m[11]! * z + m[15]! > 1e-7)
    return p;
}
function buffer(gl: GL, model: Model, host: boolean, refresh: () => void) {
  const { design: d, detail } = model,
    scene = compileScene(d, model.live, detail, model.section, model.interior);
  // A bounded set of strip lights is shared by the bar, its stools and
  // nearby surfaces. Reuse this allocation during camera motion and drags.
  const emitters = new Float32Array(36);
  const sources: { id?: string; a: Point; b: Point }[] = [];
  if (detail && model.live && d.lights) {
    for (const light of scene.volumes) {
      if (light.part !== 'stripLight') continue;
      const ring = light.points;
      const a = ring[0]!,
        b = ring.reduce((p, q) =>
          Math.hypot(q.x - a.x, q.y - a.y) > Math.hypot(p.x - a.x, p.y - a.y) ? q : p,
        );
      if (Math.hypot(b.x - a.x, b.y - a.y) < 0.8) continue;
      if (
        sources.some(
          (s, i) =>
            Math.hypot(s.a.x - a.x, s.a.y - a.y) < 0.3 && Math.abs(emitters[i * 6 + 2]! - light.base) < 0.2,
        )
      )
        continue;
      emitters.set([a.x, a.y, light.base, b.x, b.y, light.base], sources.length * 6);
      sources.push({ id: light.objectId, a, b });
      if (sources.length === 6) break;
    }
  }
  const points: number[] = [],
    atlas = document.createElement('canvas'),
    size = detail ? 1024 : 1;
  atlas.width = atlas.height = size;
  const c = atlas.getContext('2d')!,
    slots = new Map<string, number>();
  const owners: { start: number; end: number; objectId?: string; spaceId?: string }[] = [];
  let nx = 0,
    ny = 0,
    nz = 1,
    materialId = 0;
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
      t || materialId,
      nx,
      ny,
      nz,
    );
  };
  let shell = 0;
  // Neutral supports can represent more than one tenant. Keep them in a
  // separate range so a visible terrace or shopfront wins a precise tap.
  const neutral = (item: (typeof scene.volumes)[number]) => item.part === 'host' || item.part === 'roof';
  const volume = (item: (typeof scene.volumes)[number]) => {
    const start = points.length;
    const { objectId, spaceId } = item;
    const { points: outer, holes = [], base, top, color, part } = item;
    if (!host && ['host', 'roof'].includes(part)) return;
    materialId =
      part === 'deck'
        ? 2
        : part === 'pane'
          ? 3
          : ['stripLight', 'candle', 'lamp'].includes(part)
            ? 4
            : ['rim', 'mullion', 'rail', 'jamb', 'bezel'].includes(part)
              ? 5
              : part === 'water'
                ? 6
                : 0;
    nx = ny = 0;
    nz = 1;
    if (part === 'contact' && outer.length === 4) {
      for (const i of [0, 1, 2, 0, 2, 3])
        v(outer[i]!, top, color, 1, i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0, 7);
      owners.push({ start, end: points.length, objectId });
      return;
    }
    if (part === 'canopyFabric' || part === 'leaf') {
      outer.forEach((p, i) =>
        v(p, part === 'leaf' ? (i === 0 ? base : top - (i % 2) * 0.08) : i === 0 ? top : base, color, 1),
      );
      if (outer.length === 4)
        for (const i of [0, 2, 3]) v(outer[i]!, i ? top - (i % 2) * 0.08 : base, color, 1);
      owners.push({ start, end: points.length, objectId, spaceId });
      return;
    }
    const triangles =
      outer.length === 4 &&
      !holes.length &&
      !['deck', 'host', 'facade', 'roof', 'floor', 'roomRoof'].includes(part)
        ? [
            [outer[0]!, outer[1]!, outer[2]!],
            [outer[0]!, outer[2]!, outer[3]!],
          ]
        : polygonTriangles({ outer, holes });
    for (const tri of triangles) for (const p of tri) v(p, top, color, 1);
    for (const ring of [outer, ...holes]) {
      const winding =
        Math.sign(
          ring.reduce(
            (s, p, i) => s + p.x * ring[(i + 1) % ring.length]!.y - p.y * ring[(i + 1) % ring.length]!.x,
            0,
          ),
        ) * (ring === outer ? 1 : -1);
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length]!,
          l = distance(a, b);
        if (l < 1e-6) return;
        nx = ((b.y - a.y) * winding) / l;
        ny = ((a.x - b.x) * winding) / l;
        nz = 0;
        const k = 1;
        v(a, base, color, k * 0.72);
        v(b, base, color, k * 0.72);
        v(b, top, color, k);
        v(a, base, color, k * 0.72);
        v(b, top, color, k);
        v(a, top, color, k);
      });
    }
    if (neutral(item)) shell = points.length;
    if (objectId || spaceId) owners.push({ start, end: points.length, objectId, spaceId });
  };
  for (const item of scene.volumes) if (neutral(item)) volume(item);
  for (const item of scene.volumes)
    if (!neutral(item) && item.part !== 'pane' && item.part !== 'contact') volume(item);
  materialId = 0;
  nx = ny = 0;
  nz = 1;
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
    if (slot === undefined) {
      // A full atlas degrades to solid material. Keep both triangles and depth.
      for (const [p, z] of [
        [s.a, s.bottom],
        [s.b, s.bottom],
        [s.b, s.top],
        [s.a, s.bottom],
        [s.b, s.top],
        [s.a, s.top],
      ] as const)
        v(p, z, s.color, 1);
      return;
    }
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
  for (const item of scene.volumes) if (item.part === 'contact') volume(item);
  for (const item of scene.volumes) if (item.part === 'pane') volume(item);
  materialId = 0;
  const glassEnd = points.length / stride;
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
  for (let i = 0; i < 4; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 3, gl.FLOAT, false, stride * 4, i * 12);
  }
  gl.bindVertexArray(null);
  return {
    opaque,
    glassEnd,
    owners,
    emitters,
    emitterCount: sources.length,
    move(ids: string[], delta: Point) {
      sources.forEach(({ id, a, b }, i) => {
        if (!id || !ids.includes(id)) return;
        emitters[6 * i] = a.x + delta.x;
        emitters[6 * i + 1] = a.y + delta.y;
        emitters[6 * i + 3] = b.x + delta.x;
        emitters[6 * i + 4] = b.y + delta.y;
      });
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      for (const r of owners) {
        if (!r.objectId || !ids.includes(r.objectId)) continue;
        const slice = data.slice(r.start, r.end);
        for (let i = 0; i < slice.length; i += stride) {
          slice[i]! += delta.x;
          slice[i + 1]! += delta.y;
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, r.start * 4, slice);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    },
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
  let index = -1;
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
        index = i;
        neutral = i < mesh.shell;
      }
    }
  }
  if (Number.isFinite(depth))
    return {
      model: mesh.model,
      depth,
      neutral,
      owner: mesh.owners.find((r) => r.start <= index && r.end > index),
    };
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
        const pitch = (thisMap!.getPitch() * Math.PI) / 180,
          bearing = (thisMap!.getBearing() * Math.PI) / 180;
        gl.uniform3f(
          gl.getUniformLocation(program, 'eye'),
          -Math.sin(bearing) * Math.sin(pitch),
          -Math.cos(bearing) * Math.sin(pitch),
          Math.cos(pitch),
        );
        const power = gl.getUniformLocation(program, 'power');
        const emitterCount = gl.getUniformLocation(program, 'emitterCount');
        const emitters = gl.getUniformLocation(program, 'emitters[0]');
        for (const pass of [0, 1, 2, 3]) {
          gl.colorMask(pass !== 0, pass !== 0, pass !== 0, pass !== 0);
          gl.depthMask(pass === 0);
          if (pass === 3) gl.blendFunc(gl.ONE, gl.ONE);
          for (const mesh of meshes.values()) {
            if (!mesh.opaque) continue;
            gl.uniformMatrix4fv(matrix, false, mesh.matrix);
            mesh.bind();
            const count = pass === 1 || pass === 2 ? mesh.emitterCount : 0;
            gl.uniform1i(emitterCount, count);
            if (count) gl.uniform3fv(emitters, mesh.emitters);
            gl.uniform1f(
              power,
              mesh.model.live && mesh.model.design.lights ? mesh.model.design.intensity : 0,
            );
            if (pass === 2) gl.drawArrays(gl.TRIANGLES, mesh.opaque, mesh.glassEnd - mesh.opaque);
            else if (pass === 3) gl.drawArrays(gl.TRIANGLES, mesh.glassEnd, mesh.total - mesh.glassEnd);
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
    pick(x: number, y: number) {
      const canvas = thisMap?.getCanvas(),
        mesh = meshes.values().next().value;
      if (canvas && mesh)
        return hit(mesh, (2 * x) / canvas.clientWidth - 1, 1 - (2 * y) / canvas.clientHeight)?.owner;
    },
    plane(p: Point, z: number) {
      const el = thisMap?.getCanvas(),
        m = meshes.values().next().value?.matrix;
      if (!el || !m) return;
      return localPlane(m, (2 * p.x) / el.clientWidth - 1, 1 - (2 * p.y) / el.clientHeight, z);
    },
    project(p: Point, z: number) {
      const el = thisMap?.getCanvas(),
        m = meshes.values().next().value?.matrix;
      if (!el || !m) return;
      const at = (i: number) => p.x * m[i]! + p.y * m[i + 4]! + z * m[i + 8]! + m[i + 12]!;
      const w = at(3);
      if (!(w > 0)) return;
      return { x: ((1 + at(0) / w) * el.clientWidth) / 2, y: ((1 - at(1) / w) * el.clientHeight) / 2 };
    },
    move(ids: string[], delta: Point) {
      meshes.values().next().value?.move(ids, delta);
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
