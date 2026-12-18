import { FlatMap, mapPoint } from "./flat-map.js";
import { defaults } from "./appearance.js";
import { sunDirection } from "./solar.js";
import { colors } from "./archive.js";
const RAD = Math.PI / 180;
const labelPlaces = [
  ["UNITED STATES", -99, 39],
  ["MEXICO", -103, 24],
  ["CANADA", -105, 57],
  ["BRAZIL", -52, -11],
  ["PERU", -75, -10],
  ["ARGENTINA", -65, -39],
  ["GREENLAND", -42, 72],
  ["AUSTRALIA", 134, -25],
  ["INDONESIA", 115, -3],
  ["CHINA", 104, 35],
  ["INDIA", 79, 22],
  ["JAPAN", 138, 37],
  ["MADAGASCAR", 47, -20],
  ["SOUTH AFRICA", 25, -30],
  ["ALGERIA", 2, 28],
  ["NIGERIA", 8, 10],
  ["RUSSIA", 97, 59],
  ["SPAIN", -4, 40],
  ["CHILE", -71, -25],
  ["NEW ZEALAND", 173, -42],
  ["MONGOLIA", 103, 47],
  ["IRAN", 53, 32],
  ["SAUDI ARABIA", 44, 24],
];
export const ramp = [
  "#332d64",
  "#69488b",
  "#bf5ba8",
  "#f78d9b",
  "#ffcb82",
  "#ffecad",
];
const globeVS = `#version 300 es
layout(location=0) in vec2 pt;
out vec2 loc;void main(){loc=pt;gl_Position=vec4(pt,0.,1.);}`;
const globeFS = `#version 300 es
precision highp float;
in vec2 loc;out vec4 frag;
uniform vec2 scale;uniform vec3 rightV,upV,frontV;
uniform sampler2D earth,heat,land;uniform int density,dayNight;
uniform vec3 oceanColor,sun;uniform float atmosphere;
void main(){
 vec2 p=loc/scale;float rr=length(p);
 if(rr>=1.){
  float a=exp(-max(0.,rr-1.)*80.)*.45*atmosphere;
  if(a<.002)discard;
  frag=vec4(.34,.47,.85,a);return;
 }
 float z=sqrt(max(0.,1.-dot(p,p)));
 vec3 n=normalize(p.x*rightV+p.y*upV+z*frontV);
 vec2 uv=vec2(atan(n.z,n.x)/6.283185307+.5,acos(clamp(n.y,-1.,1.))/3.141592654);
 vec3 col=texture(earth,uv).rgb;
 float mask=texture(land,uv).r;
 col=mix(oceanColor*(.82+col.r*2.),col,mask);
 vec2 degrees=uv*vec2(360.,180.);
 vec2 g=abs(fract(degrees/15.+.5)-.5)*15.;
 float grid=1.-smoothstep(.0,.17,min(g.x,g.y));
 col=mix(col,vec3(.38,.44,.59),grid*.15);
 col*=.76+.30*z+.12*max(0.,p.y-p.x);
 if(dayNight==1){
  float light=smoothstep(-.14,.22,dot(n,sun));
  col*=mix(.19,1.15,light);
  col+=vec3(.08,.06,.10)*exp(-abs(dot(n,sun)) * 22.)*.22;
 }
 if(density==1){vec4 h=texture(heat,uv);col=mix(col,h.rgb,h.a*.91);}
 col+=vec3(.15,.24,.54)*pow(1.-z,4.4)*atmosphere;
 frag=vec4(col,1.);
}`;
const ribbonVS = `#version 300 es
precision highp float;precision highp int;
layout(location=0) in vec3 startPos;layout(location=1) in vec3 endPos;
layout(location=2) in vec2 bands;layout(location=3) in ivec2 times;
uniform vec2 scale,viewport;uniform vec3 rightV,upV,frontV;
uniform int cutoff;uniform float thickness,glow;
out float depth,late,intensity,across;
out float coreSize,outerSize;
void main(){
 if((dot(startPos,frontV)<0.&&dot(endPos,frontV)<0.)||(times.x>cutoff&&times.y>cutoff)){
  depth=-1.;late=1.;intensity=0.;across=0.;coreSize=1.;outerSize=1.;
  gl_Position=vec4(2.,2.,0.,1.);return;
 }
 vec2 a=vec2(dot(startPos,rightV),dot(startPos,upV))*scale;
 vec2 b=vec2(dot(endPos,rightV),dot(endPos,upV))*scale;
 vec2 delta=(b-a)*viewport;
 vec2 normal=vec2(-delta.y,delta.x)/max(length(delta),.00001);
 vec2 corner[6]=vec2[6](vec2(0.,-1.),vec2(1.,-1.),vec2(0.,1.),vec2(0.,1.),vec2(1.,-1.),vec2(1.,1.));
 vec2 c=corner[gl_VertexID];
 intensity=mix(bands.x,bands.y,c.x);
 float strength=.50+intensity/10.;
 coreSize=thickness*.5;
 outerSize=coreSize+1.+glow*2.8*strength;
 vec2 pos=mix(a,b,c.x)+normal*c.y*outerSize*2./viewport;
 depth=mix(dot(startPos,frontV),dot(endPos,frontV),c.x);
 late=mix(float(times.x-cutoff),float(times.y-cutoff),c.x);
 across=c.y;
 gl_Position=vec4(pos,0.,1.);
}`;
const ribbonFS = `#version 300 es
precision highp float;
in float depth,late,intensity,across,coreSize,outerSize;
uniform vec3 palette[8];uniform float opacity,glow,fadeMinutes;
uniform int fading;
out vec4 frag;
void main(){
 if(depth<.008||late>0.)discard;
 int i=int(clamp(floor(intensity+.5),0.,7.));
 float dist=abs(across)*outerSize;
 float core=1.-smoothstep(max(0.,coreSize-.5),coreSize+.65,dist);
 float halo=exp(-max(0.,dist-coreSize)*1.4/max(.15,glow))*.19*glow;
 float strength=.5+intensity/10.;
 float a=opacity*(core+halo*strength);
 if(i==0)a*=.32;
 if(fading==1)a*=.045+.955*exp(min(0.,late)/max(1.,fadeMinutes));
 frag=vec4(palette[i],clamp(a,0.,.97));
}`;
const trackVS = `#version 300 es
precision highp float;precision highp int;
layout(location=0) in vec3 pos;layout(location=1) in float band;layout(location=2) in int obs;
uniform vec2 scale;uniform vec3 rightV,upV,frontV;uniform int cutoff;uniform float pointSize;uniform vec2 shift;
out float depth;out float late;out float intensity;
void main(){depth=dot(pos,frontV);intensity=band;late=float(obs-cutoff);gl_Position=vec4(vec2(dot(pos,rightV),dot(pos,upV))*scale+shift,0.,1.);gl_PointSize=pointSize;}`;
const trackFS = `#version 300 es
precision highp float;in float depth,intensity,late;uniform vec3 palette[8];uniform float opacity;uniform int layer;
out vec4 frag;void main(){
 if(depth<0.008||late>0.)discard;
 int i=int(clamp(floor(intensity+.5),0.,7.));vec3 col=palette[i];float a=opacity;
 if(layer>=1){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;
 if(layer==1){col=vec3(1.,.70,.39);a*=1.-smoothstep(.6,1.,d);}
 if(layer==3){a*=pow(1.-d,2.);}
 if(layer==2){col=vec3(.85,1.,.99);a*=1.-smoothstep(.6,1.,d);}
 }
 if(layer==0&&i==0)a*=.36;frag=vec4(col,a);
}`;
function program(gl, v, f) {
  const p = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, v],
    [gl.FRAGMENT_SHADER, f],
  ]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(p));
  const names = [
    "scale",
    "rightV",
    "upV",
    "frontV",
    "earth",
    "heat",
    "density",
    "cutoff",
    "pointSize",
    "opacity",
    "layer",
    "shift",
    "palette[0]",
    "land",
    "dayNight",
    "oceanColor",
    "sun",
    "atmosphere",
    "viewport",
    "thickness",
    "glow",
    "fading",
    "fadeMinutes",
  ];
  return {
    p,
    u: Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)])),
  };
}
const rgb = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const dot = (x, y, z, b) => x * b[0] + y * b[1] + z * b[2];
export class Globe {
  constructor(canvas, data) {
    this.canvas = canvas;
    this.projection = "globe";
    this.pixelRatio = 1.75;
    this.flat = new FlatMap(document.getElementById("flatMap"));
    this.d = data;
    this.lon = -90;
    this.lat = 20;
    this.zoom = 1;
    this.mode = "tracks";
    this.rotating = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.dirty = true;
    this.cut = 2147483640;
    this.tracks = [];
    this.selected = null;
    this.settings = { ...defaults };
    this.lightDate = new Date();
    this.camera = null;
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: false,
      antialias: true,
      preserveDrawingBuffer: false,
    });
    if (!gl)
      throw Error(
        "WebGL 2 is unavailable. Enable hardware acceleration or update your graphics driver, then reopen the atlas.",
      );
    this.gl = gl;
    this.surface = program(gl, globeVS, globeFS);
    this.path = program(gl, trackVS, trackFS);
    this.ribbon = program(gl, ribbonVS, ribbonFS);
    this.ribbons = this.ribbonBuffer();
    this.focusRibbons = this.ribbonBuffer();
    this.majorRibbons = this.ribbonBuffer();
    this.quad = gl.createVertexArray();
    gl.bindVertexArray(this.quad);
    this.attribute(
      0,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      2,
      gl.FLOAT,
    );
    this.lines = gl.createVertexArray();
    gl.bindVertexArray(this.lines);
    this.attribute(0, data.xyz, 3, gl.FLOAT);
    this.attribute(1, data.band, 1, gl.UNSIGNED_BYTE);
    this.attribute(2, data.minute, 1, gl.INT, true);
    this.seg = gl.createBuffer();
    this.markers = gl.createBuffer();
    this.singles = gl.createBuffer();
    gl.useProgram(this.path.p);
    gl.uniform3fv(
      this.path.u["palette[0]"],
      new Float32Array(colors.flatMap((c) => rgb(c).map((x) => x / 255))),
    );
    gl.useProgram(this.ribbon.p);
    gl.uniform3fv(
      this.ribbon.u["palette[0]"],
      new Float32Array(colors.flatMap((c) => rgb(c).map((x) => x / 255))),
    );
    this.land = this.texture(2);
    this.earth = this.texture(0);
    this.heat = this.texture(1);
    this.setPixels(1, 1, new Uint8Array(4));
    this.labels = labelPlaces.map(([name, x, y]) => {
      const el = document.createElement("span");
      el.textContent = name;
      document.querySelector("#labels").append(el);
      return {
        el,
        v: [
          Math.cos(y * RAD) * Math.cos(x * RAD),
          Math.sin(y * RAD),
          Math.cos(y * RAD) * Math.sin(x * RAD),
        ],
      };
    });
  }
  async loadEarth(limit = 8192) {
    const request = (this.textureRequest = (this.textureRequest || 0) + 1);
    const images = await Promise.all(
      ["earth.jpg", "land-mask.png"].map(async (url) => {
        const image = new Image();
        image.src = url;
        await image.decode();
        return image;
      }),
    );
    const gl = this.gl,
      max = Math.min(limit, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    for (const [index, unit, texture] of [
      [0, 0, this.earth],
      [1, 2, this.land],
    ]) {
      const image = images[index];
      let source = image;
      if (image.width > max || image.height > max) {
        const scale = Math.min(max / image.width, max / image.height);
        source = document.createElement("canvas");
        source.width = Math.floor(image.width * scale);
        source.height = Math.floor(image.height * scale);
        source
          .getContext("2d")
          .drawImage(image, 0, 0, source.width, source.height);
      }
      if (index === 0) this.earthImage = source;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        source,
      );
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR,
      );
    }
    this.dirty = true;
  }
  ribbonBuffer() {
    const gl = this.gl,
      vao = gl.createVertexArray(),
      buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (const [i, size, offset] of [
      [0, 3, 0],
      [1, 3, 12],
      [2, 2, 24],
    ]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, 40, offset);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.enableVertexAttribArray(3);
    gl.vertexAttribIPointer(3, 2, gl.INT, 40, 32);
    gl.vertexAttribDivisor(3, 1);
    return { vao, buffer, count: 0 };
  }
  uploadRibbons(target, pairs) {
    const gl = this.gl,
      d = this.d,
      values = new Float32Array((pairs.length / 2) * 10),
      ints = new Int32Array(values.buffer);
    for (let j = 0; j < pairs.length; j += 2) {
      const a = pairs[j],
        b = pairs[j + 1],
        k = (j / 2) * 10;
      values.set(d.xyz.subarray(a * 3, a * 3 + 3), k);
      values.set(d.xyz.subarray(b * 3, b * 3 + 3), k + 3);
      values[k + 6] = d.band[a];
      values[k + 7] = d.band[b];
      ints[k + 8] = d.minute[a];
      ints[k + 9] = d.minute[b];
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, target.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, values, gl.DYNAMIC_DRAW);
    target.count = pairs.length / 2;
  }
  flyTo(lon, lat, zoom = this.zoom) {
    const target = {
      lon,
      lat: Math.max(-86, Math.min(86, lat)),
      zoom: Math.max(0.55, Math.min(4.2, zoom)),
    };
    if (!this.settings.motion) {
      Object.assign(this, target);
      this.camera = null;
    } else
      this.camera = {
        from: { lon: this.lon, lat: this.lat, zoom: this.zoom },
        target,
        elapsed: 0,
      };
    this.dirty = true;
  }
  frameTrack(t) {
    const d = this.d,
      mean = [0, 0, 0];
    for (let i = t.o; i < t.o + t.n; i++)
      for (let j = 0; j < 3; j++) mean[j] += d.xyz[i * 3 + j];
    const length = Math.hypot(...mean);
    if (length < 0.01) {
      this.flyTo(d.lon[t.o], d.lat[t.o], 0.85);
      return;
    }
    const center = mean.map((x) => x / length);
    const lon = Math.atan2(center[2], center[0]) / RAD,
      lat = Math.asin(center[1]) / RAD;
    let angular = 8 * RAD;
    for (let i = t.o; i < t.o + t.n; i++)
      angular = Math.max(
        angular,
        Math.acos(
          Math.max(
            -1,
            Math.min(1, dot(...d.xyz.subarray(i * 3, i * 3 + 3), center)),
          ),
        ),
      );
    const zoom =
      angular >= Math.PI / 2 ? 0.85 : Math.min(3.5, 0.67 / Math.sin(angular));
    this.flyTo(lon, lat, zoom);
  }
  tick(dt) {
    if (this.camera) {
      const c = this.camera;
      c.elapsed += dt;
      const t = Math.min(1, c.elapsed / 1.15),
        q = t * t * (3 - 2 * t);
      const delta = ((c.target.lon - c.from.lon + 540) % 360) - 180;
      this.lon = ((c.from.lon + delta * q + 540) % 360) - 180;
      this.lat = c.from.lat + (c.target.lat - c.from.lat) * q;
      this.zoom = c.from.zoom + (c.target.zoom - c.from.zoom) * q;
      if (t >= 1) this.camera = null;
      this.dirty = true;
    } else if (this.rotating) {
      this.lon = ((this.lon + dt * 2.5 + 540) % 360) - 180;
      this.dirty = true;
    }
  }
  attribute(i, data, count, type, integer = false) {
    const gl = this.gl,
      b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(i);
    if (integer) gl.vertexAttribIPointer(i, count, type, 0, 0);
    else gl.vertexAttribPointer(i, count, type, false, 0, 0);
  }
  texture(unit) {
    const gl = this.gl,
      t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    for (const p of [gl.TEXTURE_MAG_FILTER, gl.TEXTURE_MIN_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    return t;
  }
  setPixels(w, h, px) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.heat);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      w,
      h,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      px,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const heat = document.createElement("canvas");
    heat.width = w;
    heat.height = h;
    heat
      .getContext("2d")
      .putImageData(new ImageData(new Uint8ClampedArray(px), w, h), 0, 0);
    this.heatImage = heat;
  }
  upload(buf, arr) {
    const gl = this.gl;
    gl.bindVertexArray(this.lines);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ELEMENT_ARRAY_BUFFER,
      new Uint32Array(arr),
      gl.DYNAMIC_DRAW,
    );
  }
  setTracks(tracks, mode) {
    this.tracks = tracks;
    this.mode = mode;
    const d = this.d,
      segments = [],
      strong = [[], [], []],
      land = [],
      singles = [],
      counts = new Uint16Array(180 * 90),
      seen = new Int32Array(counts.length).fill(-1);
    tracks.forEach((t, j) => {
      for (let i = t.o; i < t.o + t.n; i++) {
        const next = i + 1 < t.o + t.n && d.minute[i + 1] - d.minute[i] <= 2880;
        if (next) {
          segments.push(i, i + 1);
          const b = Math.min(d.band[i], d.band[i + 1]);
          if (b >= 5) strong[b - 5].push(i, i + 1);
        }
        if (!next && (i === t.o || d.minute[i] - d.minute[i - 1] > 2880))
          singles.push(i);
        if (d.flags[i] & 3) land.push(i);
        if (mode === "density") {
          const cell =
            Math.min(89, Math.floor((90 - d.lat[i]) / 2)) * 180 +
            (Math.floor((d.lon[i] + 180) / 2) % 180);
          if (seen[cell] !== j) {
            seen[cell] = j;
            counts[cell]++;
          }
        }
      }
    });
    const major = strong.flat();
    this.uploadRibbons(this.majorRibbons, major);
    this.uploadRibbons(this.ribbons, segments);
    this.upload(this.seg, segments);
    this.upload(this.markers, land);
    this.upload(this.singles, singles);
    this.ns = segments.length;
    this.nm = land.length;
    this.np = singles.length;
    if (mode === "density") {
      const max = counts.reduce((m, v) => Math.max(v, m), 1),
        px = new Uint8Array(counts.length * 4),
        pal = ramp.map(rgb);
      counts.forEach((ct, j) => {
        if (!ct) return;
        const v = (Math.log1p(ct) / Math.log1p(max)) * (pal.length - 1),
          a = Math.floor(v),
          b = Math.min(a + 1, pal.length - 1),
          q = v - a;
        for (let k = 0; k < 3; k++)
          px[j * 4 + k] = pal[a][k] * (1 - q) + pal[b][k] * q;
        px[j * 4 + 3] = 212;
      });
      this.setPixels(180, 90, px);
      this.densityMax = max;
      this.cells = counts;
    }
    this.dirty = true;
  }
  focusOn(t, index) {
    this.selected = t;
    this.at = index;
    const seg = [];
    if (t)
      for (let i = t.o; i < t.o + t.n - 1; i++)
        if (this.d.minute[i + 1] - this.d.minute[i] <= 2880) seg.push(i, i + 1);
    this.uploadRibbons(this.focusRibbons, seg);
    this.dirty = true;
  }
  inverse(x, y) {
    if (this.projection === "flat")
      return {
        lon:
          ((this.lon + ((x - this.width / 2) / this.worldWidth) * 360 + 540) %
            360) -
          180,
        lat: Math.max(
          -90,
          Math.min(
            90,
            this.lat - ((y - this.height / 2) / this.worldWidth) * 360,
          ),
        ),
      };
    const a = (x - this.width / 2) / this.rad,
      b = (this.height / 2 - y) / this.rad,
      r = a * a + b * b;
    if (r > 1) return null;
    const z = Math.sqrt(1 - r),
      v = this.front.map((n, i) => a * this.right[i] + b * this.up[i] + z * n);
    return {
      lon: (Math.atan2(v[2], v[0]) * 180) / Math.PI,
      lat: (Math.asin(v[1]) * 180) / Math.PI,
    };
  }
  center(i) {
    this.flyTo(this.d.lon[i], this.d.lat[i]);
  }
  look(program) {
    const gl = this.gl,
      u = program.u;
    gl.useProgram(program.p);
    gl.uniform2f(u.scale, this.sx, this.sy);
    gl.uniform3fv(u.frontV, this.front);
    gl.uniform3fv(u.upV, this.up);
    gl.uniform3fv(u.rightV, this.right);
  }
  render() {
    if (this.projection === "flat") {
      this.flat.render(this);
      return;
    }
    const c = this.canvas,
      gl = this.gl,
      w = c.clientWidth,
      h = c.clientHeight;
    if (!w || !h) return;
    const dp = Math.min(devicePixelRatio || 1, this.pixelRatio);
    if (c.width !== Math.round(w * dp) || c.height !== Math.round(h * dp)) {
      c.width = Math.round(w * dp);
      c.height = Math.round(h * dp);
    }
    this.width = w;
    this.height = h;
    this.rad = Math.min(w, h) * 0.448 * this.zoom;
    this.sx = (this.rad * 2) / w;
    this.sy = (this.rad * 2) / h;
    const lo = this.lon * RAD,
      la = this.lat * RAD,
      co = Math.cos(lo),
      so = Math.sin(lo),
      ca = Math.cos(la),
      sa = Math.sin(la);
    this.front = [ca * co, sa, ca * so];
    this.right = [-so, 0, co];
    this.up = [-sa * co, ca, -sa * so];
    gl.viewport(0, 0, c.width, c.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(
      gl.SRC_ALPHA,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA,
    );
    this.look(this.surface);
    gl.bindVertexArray(this.quad);
    gl.uniform1i(this.surface.u.earth, 0);
    gl.uniform1i(this.surface.u.land, 2);
    gl.uniform1i(this.surface.u.dayNight, +this.settings.dayNight);
    gl.uniform3fv(this.surface.u.sun, sunDirection(this.lightDate));
    gl.uniform3fv(
      this.surface.u.oceanColor,
      rgb(this.settings.ocean).map((x) => x / 255),
    );
    gl.uniform1f(this.surface.u.atmosphere, 0.85);
    gl.uniform1i(this.surface.u.heat, 1);
    gl.uniform1i(this.surface.u.density, +(this.mode === "density"));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.look(this.path);
    gl.bindVertexArray(this.lines);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(
      gl.SRC_ALPHA,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA,
    );
    const u = this.path.u;
    gl.uniform1i(u.cutoff, this.cut);
    gl.uniform2f(u.shift, 0, 0);
    const draw = (buf, num, kind, layer, opacity, size) => {
      if (!num) return;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf);
      gl.uniform1i(u.layer, layer);
      gl.uniform1f(u.opacity, opacity);
      gl.uniform1f(u.pointSize, size * dp);
      gl.drawElements(kind, num, gl.UNSIGNED_INT, 0);
    };
    const alpha = Math.min(0.96, 0.3 + 25 / Math.sqrt(this.tracks.length + 1));
    const stroke = (target, opacity, width, glow) => {
      this.look(this.ribbon);
      const u = this.ribbon.u;
      gl.uniform2f(u.viewport, w, h);
      gl.uniform1i(u.cutoff, this.cut);
      gl.uniform1f(u.thickness, width);
      gl.uniform1f(
        u.glow,
        this.settings.graphics === "low" ? Math.min(0.15, glow) : glow,
      );
      gl.uniform1f(u.opacity, opacity);
      gl.uniform1i(u.fading, +(this.settings.fade && this.cut < 2147483640));
      gl.uniform1f(u.fadeMinutes, this.selected ? 2 * 1440 : 8 * 365.25 * 1440);
      gl.bindVertexArray(target.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, target.count);
    };
    if (this.mode !== "density") {
      const opacity = this.selected
        ? 0.024
        : this.mode === "landfalls"
          ? 0.095
          : alpha * 0.77;
      if (this.selected) {
        this.look(this.path);
        gl.bindVertexArray(this.lines);
        draw(this.seg, this.ns, gl.LINES, 0, opacity, 1);
      } else {
        stroke(
          this.ribbons,
          opacity,
          this.settings.thickness,
          this.settings.glow,
        );
        if (this.mode === "tracks")
          stroke(
            this.majorRibbons,
            0.86,
            this.settings.thickness * 1.12,
            this.settings.glow * 1.15,
          );
      }
      this.look(this.path);
      gl.bindVertexArray(this.lines);
      draw(
        this.singles,
        this.np,
        gl.POINTS,
        0,
        opacity,
        2 * this.settings.thickness,
      );
      if (this.mode === "landfalls")
        draw(
          this.markers,
          this.nm,
          gl.POINTS,
          1,
          this.selected ? 0.18 : 0.75,
          4,
        );
    }
    if (this.selected) {
      stroke(
        this.focusRibbons,
        1,
        this.settings.thickness + 1.5,
        this.settings.glow * 1.4,
      );
    }
    const visible = [];
    for (const l of this.labels) {
      const [x, y, z] = l.v,
        p = this.project(x, y, z);
      const ok =
        p.z > 0.32 &&
        p.x > 37 &&
        p.y > 18 &&
        p.x < w - 37 &&
        p.y < h - 18 &&
        visible.every(
          (q) =>
            Math.abs(q.x - p.x) > this.settings.labels * 7 ||
            Math.abs(q.y - p.y) > this.settings.labels * 1.6,
        );
      l.el.hidden = !ok;
      if (ok) {
        l.el.style.left = p.x + "px";
        l.el.style.top = p.y + "px";
        visible.push(p);
      }
    }
    this.dirty = false;
  }
  project(x, y, z) {
    if (this.projection === "flat")
      return mapPoint(
        (Math.atan2(z, x) * 180) / Math.PI,
        (Math.asin(Math.max(-1, Math.min(1, y))) * 180) / Math.PI,
        this,
      );
    return {
      x: this.width / 2 + this.rad * dot(x, y, z, this.right),
      y: this.height / 2 - this.rad * dot(x, y, z, this.up),
      z: dot(x, y, z, this.front),
    };
  }
  pick(x, y) {
    if (!this.rad) return null;
    const d = this.d;
    let best = 9 * 9,
      hit = null;
    for (const t of this.selected ? [this.selected] : this.tracks) {
      let prev = null;
      for (let i = t.o; i < t.o + t.n; i++) {
        if (d.minute[i] > this.cut) break;
        if (this.mode === "landfalls" && !(d.flags[i] & 3)) {
          prev = null;
          continue;
        }
        const k = i * 3,
          xx = d.xyz[k],
          yy = d.xyz[k + 1],
          zz = d.xyz[k + 2];
        if (this.projection !== "flat" && dot(xx, yy, zz, this.front) < 0.01) {
          prev = null;
          continue;
        }
        const p = this.project(xx, yy, zz);
        if (this.projection === "flat")
          p.x += Math.round((x - p.x) / this.worldWidth) * this.worldWidth;
        let dx = p.x - x,
          dy = p.y - y,
          chosen = i;
        if (
          prev &&
          this.mode !== "landfalls" &&
          d.minute[i] - d.minute[i - 1] <= 2880 &&
          (this.projection !== "flat" ||
            Math.abs(p.x - prev.x) < this.width / 2)
        ) {
          const vx = prev.x - p.x,
            vy = prev.y - p.y,
            len = vx * vx + vy * vy;
          const q = len
            ? Math.max(0, Math.min(1, -(dx * vx + dy * vy) / len))
            : 0;
          dx += vx * q;
          dy += vy * q;
          if (q > 0.5) chosen = i - 1;
        }
        const dd = dx * dx + dy * dy;
        if (dd < best) {
          best = dd;
          hit = { t, i: chosen };
        }
        prev = p;
      }
    }
    return hit;
  }
}
