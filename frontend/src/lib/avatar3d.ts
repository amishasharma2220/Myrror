// ─────────────────────────────────────────────────────────────
// The 3D avatar engine (three.js, no React in this file).
//
// createAvatar(container) sets up a WebGL scene inside a <div> and
// returns a small API: setBody(), setLook(), setMotion(), dispose().
// The React wrapper (components/Avatar3D.tsx) just calls those.
//
// How the figure is built:
//   - torso = a "lathe": a 2D outline spun around the vertical axis
//   - arms/legs = capsules hanging from pivot groups (shoulder, elbow,
//     hip, knee), so rotating a pivot swings everything below it
//   - clothes = the same shapes, a little bigger, in the garment colour
//
// Units are metres. Feet stand on y = 0, +z points at the camera.
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three'
import type { Garment, Look, Slot } from './garments'
import type { FaceData } from './faceCapture'

export type HairStyle = 'long' | 'bob' | 'bun' | 'short'
export type Motion = 'idle' | 'walk'

export interface BodyParams {
  universe: 'women' | 'men'
  heightCm: number
  weightKg: number
  skin: string
  hairColor: string
  hairStyle: HairStyle
  face?: FaceData | null // when set, the photo face replaces the drawn one
}

export interface AvatarApi {
  setBody: (b: BodyParams) => void
  setLook: (look: Look) => void
  setMotion: (m: Motion) => void
  dispose: () => void
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const SLOTS: Slot[] = ['bottom', 'dress', 'top', 'outer', 'shoes']
const DEPTH = 0.62 // torso is flatter front-to-back than side-to-side

// Everything the animation loop and the clothes need to find again
interface Figure {
  root: THREE.Group
  torso: THREE.Group
  head: THREE.Group
  eyes: THREE.Group[]
  arms: { shoulder: THREE.Group; elbow: THREE.Group; side: 1 | -1 }[]
  legs: { hip: THREE.Group; knee: THREE.Group; side: 1 | -1 }[]
  profile: THREE.Vector2[] // torso outline: (radius, height)
  dims: { sw: number; ww: number; hw: number; armR: number; thighR: number; shinR: number }
  skin: THREE.Color
}

function makeColor(css: string, fallback = '#cfc6b8') {
  const c = new THREE.Color(fallback)
  try {
    c.set(css)
  } catch {
    /* keep fallback */
  }
  return c
}

function buildFigure(b: BodyParams): Figure {
  const isW = b.universe === 'women'
  const bmi = b.weightKg / (b.heightCm / 100) ** 2
  const wide = clamp(0.88 + (bmi - 21) * 0.032, 0.8, 1.32)

  const sw = (isW ? 0.185 : 0.225) * (0.55 + wide * 0.45) // shoulder half-width
  const ww = (isW ? 0.125 : 0.155) * wide // waist
  const hw = (isW ? 0.178 : 0.165) * wide // hips
  const armR = 0.036 * (0.6 + wide * 0.4) * (isW ? 1 : 1.12)
  const thighR = 0.072 * wide
  const shinR = 0.047 * (0.5 + wide * 0.5)

  const skin = makeColor(b.skin, '#d6a07a')
  const skinMat = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.62 })
  const hairMat = new THREE.MeshStandardMaterial({ color: makeColor(b.hairColor, '#1c1512'), roughness: 0.5, side: THREE.DoubleSide })

  const root = new THREE.Group()
  root.scale.setScalar(clamp(b.heightCm / 168, 0.88, 1.1))

  // ── torso ──
  const outline = new THREE.SplineCurve([
    new THREE.Vector2(0.001, 0.82),
    new THREE.Vector2(hw * 0.78, 0.85),
    new THREE.Vector2(hw, 0.93),
    new THREE.Vector2(hw * 0.96, 1.0),
    new THREE.Vector2(ww, 1.12),
    new THREE.Vector2(ww * 1.06, 1.2),
    new THREE.Vector2(sw * (isW ? 0.9 : 0.94), 1.32),
    new THREE.Vector2(sw * 0.98, 1.4),
    new THREE.Vector2(sw * 0.8, 1.448),
    new THREE.Vector2(0.052, 1.475),
    new THREE.Vector2(0.045, 1.5),
  ])
  const profile = outline.getPoints(48)
  const torso = new THREE.Group()
  torso.scale.z = DEPTH
  torso.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 40), skinMat))
  root.add(torso)

  // neck
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.047, 0.12, 20), skinMat)
  neck.position.y = 1.52
  root.add(neck)

  // ── head + face ──
  const head = new THREE.Group()
  head.position.y = 1.64
  head.scale.setScalar(1.24) // slightly stylised: a bigger head reads as more face
  root.add(head)

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.105, 40, 32), skinMat)
  skull.scale.set(0.95, 1.12, 1)
  if (b.face) skull.scale.multiplyScalar(0.97) // leave room so the head never pokes through the photo face
  head.add(skull)

  const white = new THREE.MeshStandardMaterial({ color: '#f7f3ee', roughness: 0.3 })
  const iris = new THREE.MeshStandardMaterial({ color: '#3a2415', roughness: 0.3 })
  const dark = new THREE.MeshBasicMaterial({ color: '#120c0a' })
  const glint = new THREE.MeshBasicMaterial({ color: '#ffffff' })
  const eyes: THREE.Group[] = []
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.021, 12, 12), skinMat)
    ear.position.set(s * 0.098, 0.002, -0.004)
    ear.scale.set(0.45, 1, 0.7)
    head.add(ear)
    if (b.face) continue // the photo already has eyes and brows

    const eye = new THREE.Group()
    eye.position.set(s * 0.037, 0.012, 0.089)
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.0165, 20, 16), white)
    ball.scale.set(1.2, 0.98, 0.5)
    const ir = new THREE.Mesh(new THREE.SphereGeometry(0.0108, 16, 12), iris)
    ir.position.z = 0.0052
    ir.scale.z = 0.5
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0056, 12, 10), dark)
    pupil.position.z = 0.0086
    pupil.scale.z = 0.4
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.0018, 8, 8), glint)
    spark.position.set(0.0032, 0.0034, 0.0108)
    eye.add(ball, ir, pupil, spark)
    // upper lash line
    const lash = new THREE.Mesh(new THREE.TorusGeometry(0.0165, 0.0016, 6, 16, Math.PI), dark)
    lash.position.z = 0.0052
    lash.scale.set(1.2, 0.9, 1)
    eye.add(lash)
    head.add(eye)
    eyes.push(eye)

    const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.0032, 0.026, 4, 8), hairMat)
    brow.position.set(s * 0.038, 0.05, 0.091)
    brow.rotation.z = Math.PI / 2 + s * -0.16
    brow.rotation.y = s * 0.3
    head.add(brow)
  }

  if (b.face) head.add(faceMask(b.face))
  else {
  const noseMat = new THREE.MeshStandardMaterial({ color: skin.clone().multiplyScalar(0.93), roughness: 0.62 })
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.013, 16, 12), noseMat)
  nose.position.set(0, -0.018, 0.103)
  nose.scale.set(0.75, 1.15, 0.85)
  head.add(nose)

  // lips: skin tone pulled towards a rose colour
  const lipMat = new THREE.MeshStandardMaterial({ color: skin.clone().lerp(new THREE.Color(isW ? '#b0424a' : '#9a5a52'), isW ? 0.62 : 0.4), roughness: 0.45 })
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.0042, 8, 20, Math.PI * 0.72), lipMat)
  smile.position.set(0, -0.045, 0.089)
  smile.rotation.z = Math.PI + (Math.PI - Math.PI * 0.72) / 2 // open side up = a smile
  smile.rotation.x = -0.25
  head.add(smile)
  }

  // ── hair ──
  const style: HairStyle = b.hairStyle
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.1, 36, 20, 0, Math.PI * 2, 0, Math.PI * 0.5), hairMat)
  cap.scale.set(1.04, 1.24, 1.1)
  cap.rotation.x = b.face ? -0.66 : -0.52 // tip the cap back so the forehead shows
  cap.position.set(0, 0.006, -0.004)
  head.add(cap)
  if (style === 'long' || style === 'bob') {
    const len = style === 'long' ? 0.37 : 0.17
    const gap = b.face ? 1.3 : 1.05 // wider opening so hair doesn't cover a photo face
    // an open cylinder with a gap at the front, so it frames the face
    const curtain = new THREE.Mesh(
      new THREE.CylinderGeometry(0.108, style === 'long' ? 0.135 : 0.122, len, 36, 1, true, gap, Math.PI * 2 - gap * 2),
      hairMat,
    )
    curtain.position.set(0, 0.03 - len / 2, -0.008)
    head.add(curtain)
  }
  if (style === 'bun') {
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.05, 20, 16), hairMat)
    bun.position.set(0, 0.125, -0.055)
    head.add(bun)
  }

  // ── arms ──
  const arms: Figure['arms'] = []
  for (const side of [-1, 1] as const) {
    const shoulder = new THREE.Group()
    shoulder.position.set(side * (sw * 0.93 + armR * 0.3), 1.392, 0)
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(armR, 0.28, 6, 14), skinMat)
    upper.position.y = -0.14
    const elbow = new THREE.Group()
    elbow.position.y = -0.28
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(armR * 0.86, 0.25, 6, 14), skinMat)
    fore.position.y = -0.125
    const hand = new THREE.Mesh(new THREE.SphereGeometry(armR * 1.12, 14, 12), skinMat)
    hand.position.y = -0.285
    hand.scale.set(0.8, 1.25, 1)
    elbow.add(fore, hand)
    shoulder.add(upper, elbow)
    root.add(shoulder)
    arms.push({ shoulder, elbow, side })
  }

  // ── legs ──
  const legs: Figure['legs'] = []
  for (const side of [-1, 1] as const) {
    const hip = new THREE.Group()
    hip.position.set(side * hw * 0.5, 0.9, 0)
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(thighR, 0.42, 6, 16), skinMat)
    thigh.position.y = -0.21
    const knee = new THREE.Group()
    knee.position.y = -0.42
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(shinR, 0.4, 6, 14), skinMat)
    shin.position.y = -0.2
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), skinMat)
    foot.position.set(0, -0.447, 0.045)
    foot.scale.set(0.85, 0.55, 1.9)
    knee.add(shin, foot)
    hip.add(thigh, knee)
    root.add(hip)
    legs.push({ hip, knee, side })
  }

  return { root, torso, head, eyes, arms, legs, profile, dims: { sw, ww, hw, armR, thighR, shinR }, skin }
}

// ── the photo face ──
// Head shape used above: an ellipsoid with these half-sizes (x, y, z).
const SKULL = { a: 0.09975, b: 0.1176, c: 0.105 }
const skullZ = (x: number, y: number) => SKULL.c * Math.sqrt(Math.max(0, 1 - (x / SKULL.a) ** 2 - (y / SKULL.b) ** 2))

// Turn the captured face points into a mesh that sits on the front of
// the head, textured with the photo. Its outer edge fades to transparent
// so it blends into the skin-coloured head underneath.
function faceMask(face: FaceData): THREE.Mesh {
  const n = face.pts.length / 3
  const FW = 0.186 // face width on the head, in metres
  const CY = -0.014 // face centre sits slightly below the head centre

  // edge points = points on an edge that belongs to only one triangle
  const edgeUse = new Map<string, number>()
  for (let i = 0; i < face.tris.length; i += 3) {
    const t = [face.tris[i], face.tris[i + 1], face.tris[i + 2]]
    for (let e = 0; e < 3; e++) {
      const a = Math.min(t[e], t[(e + 1) % 3])
      const c = Math.max(t[e], t[(e + 1) % 3])
      edgeUse.set(`${a}-${c}`, (edgeUse.get(`${a}-${c}`) ?? 0) + 1)
    }
  }
  const rim = new Set<number>()
  for (const [k, uses] of edgeUse) if (uses === 1) k.split('-').forEach((v) => rim.add(+v))

  // line the face's depth up with the head: rim points should lie on the skull
  let off = 0
  for (const i of rim) off += skullZ(face.pts[i * 3] * FW, face.pts[i * 3 + 1] * FW + CY) - face.pts[i * 3 + 2] * FW
  off /= Math.max(1, rim.size)

  const pos = new Float32Array(n * 3)
  const uv = new Float32Array(n * 2)
  const col = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    const x = face.pts[i * 3] * FW
    const y = face.pts[i * 3 + 1] * FW + CY
    const base = skullZ(x, y)
    const z = rim.has(i) ? base + 0.0015 : Math.max(face.pts[i * 3 + 2] * FW + off, base + 0.006)
    pos.set([x, y, z], i * 3)
    uv.set([0.5 + face.pts[i * 3] / face.span, 0.5 + face.pts[i * 3 + 1] / face.span], i * 2)
    col.set([1, 1, 1, rim.has(i) ? 0 : 1], i * 4)
  }

  // make every triangle face the viewer (counter-clockwise from the front)
  const idx = face.tris.slice()
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b2, c] = [idx[i], idx[i + 1], idx[i + 2]]
    const cross = (pos[b2 * 3] - pos[a * 3]) * (pos[c * 3 + 1] - pos[a * 3 + 1]) - (pos[b2 * 3 + 1] - pos[a * 3 + 1]) * (pos[c * 3] - pos[a * 3])
    if (cross < 0) {
      idx[i + 1] = c
      idx[i + 2] = b2
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4))
  geo.setIndex(idx)
  geo.computeVertexNormals()

  const map = new THREE.TextureLoader().load(face.tex)
  map.colorSpace = THREE.SRGBColorSpace
  // Unlit on purpose: the photo already contains real light and shadow,
  // so lighting it a second time makes the face look dull.
  const mat = new THREE.MeshBasicMaterial({ map, vertexColors: true, transparent: true })
  return new THREE.Mesh(geo, mat)
}

// A garment "shell" around the torso: the body outline between two
// heights, pushed outwards by `off`. A hem below the hips hangs straight.
function shellPoints(fig: Figure, off: number, yMin: number, yMax: number, flare = 0) {
  const pts: THREE.Vector2[] = []
  const hipY = 0.93
  if (yMin < hipY) pts.push(new THREE.Vector2(fig.dims.hw + off + flare, yMin))
  for (const p of fig.profile) {
    if (p.y >= Math.max(yMin, hipY) && p.y <= yMax) pts.push(new THREE.Vector2(p.x + off, p.y))
  }
  return pts
}

function garmentKind(g: Garment) {
  const t = `${g.category} ${g.name}`.toLowerCase()
  return {
    skirt: t.includes('skirt'),
    shorts: t.includes('short'),
    longTop: /kurta|kurti|tunic/.test(t),
    sleeveless: /tank|sleeveless|cami|slip/.test(t),
    longSleeve: /sweater|hoodie|full|long sleeve|kurta|kurti|shirt/.test(t) && !/t-shirt|tee/.test(t),
    boots: t.includes('boot'),
  }
}

// Build the meshes for one garment and attach them to the right body parts.
function dress(fig: Figure, g: Garment, animate: boolean): THREE.Mesh[] {
  const target = makeColor(g.color)
  const mat = new THREE.MeshStandardMaterial({
    color: animate ? fig.skin.clone() : target.clone(), // fades from skin to cloth colour
    roughness: 0.88,
    side: THREE.DoubleSide,
  })
  mat.userData.target = target
  const made: THREE.Mesh[] = []
  const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, place?: (m: THREE.Mesh) => void) => {
    const m = new THREE.Mesh(geo, mat)
    place?.(m)
    parent.add(m)
    made.push(m)
  }
  const { armR, thighR, shinR, ww, hw } = fig.dims
  const k = garmentKind(g)

  const sleeves = (off: number, long: boolean) => {
    for (const a of fig.arms) {
      const len = long ? 0.28 : 0.15
      add(a.shoulder, new THREE.CapsuleGeometry(armR + off, len, 6, 14), (m) => (m.position.y = -len / 2 - 0.005))
      if (long) add(a.elbow, new THREE.CapsuleGeometry(armR * 0.86 + off, 0.22, 6, 14), (m) => (m.position.y = -0.11))
    }
  }
  const skirt = (hem: number, flare: number, off: number) => {
    const pts = [new THREE.Vector2(hw + flare, hem), new THREE.Vector2(hw + off + 0.012, 0.93), new THREE.Vector2(ww + off, 1.1)]
    add(fig.torso, new THREE.LatheGeometry(new THREE.SplineCurve(pts).getPoints(16), 40), (m) => (m.scale.z = 1.22))
  }

  switch (g.slot) {
    case 'top': {
      add(fig.torso, new THREE.LatheGeometry(shellPoints(fig, 0.02, k.longTop ? 0.62 : 0.89, 1.462, k.longTop ? 0.02 : 0.004), 40))
      if (!k.sleeveless) sleeves(0.012, k.longSleeve)
      break
    }
    case 'outer': {
      // open at the front: the lathe stops short of a full circle
      const gap = 0.3
      add(fig.torso, new THREE.LatheGeometry(shellPoints(fig, 0.038, 0.8, 1.47, 0.012), 40, gap, Math.PI * 2 - gap * 2))
      sleeves(0.026, true)
      break
    }
    case 'dress': {
      add(fig.torso, new THREE.LatheGeometry(shellPoints(fig, 0.012, 1.02, 1.455), 40))
      skirt(0.5, 0.1, 0.012)
      if (!k.sleeveless) sleeves(0.011, false)
      break
    }
    case 'bottom': {
      if (k.skirt) {
        skirt(0.56, 0.085, 0.016)
        break
      }
      // seat of the trousers (uses the closed bottom of the torso outline)
      const seat = fig.profile.filter((p) => p.y <= 1.09).map((p) => new THREE.Vector2(p.x + 0.014, p.y - 0.004))
      add(fig.torso, new THREE.LatheGeometry(seat, 40))
      for (const l of fig.legs) {
        const tl = k.shorts ? 0.22 : 0.44
        const kneeR = k.shorts ? thighR + 0.012 : shinR + 0.034
        add(l.hip, new THREE.CylinderGeometry(thighR + 0.018, kneeR, tl, 20), (m) => (m.position.y = -tl / 2 + 0.01))
        if (!k.shorts) {
          add(l.knee, new THREE.SphereGeometry(kneeR, 18, 14)) // rounds the knee when the leg bends
          add(l.knee, new THREE.CylinderGeometry(kneeR, shinR + 0.03, 0.42, 20), (m) => (m.position.y = -0.21))
        }
      }
      break
    }
    case 'shoes': {
      for (const l of fig.legs) {
        add(l.knee, new THREE.SphereGeometry(0.056, 18, 14), (m) => {
          m.position.set(0, -0.44, 0.05)
          m.scale.set(0.9, 0.62, 2.0)
        })
        // sole
        add(l.knee, new THREE.CylinderGeometry(0.05, 0.05, 0.018, 18), (m) => {
          m.position.set(0, -0.468, 0.05)
          m.scale.set(0.92, 1, 2.05)
        })
        if (k.boots) add(l.knee, new THREE.CylinderGeometry(shinR + 0.016, shinR + 0.012, 0.16, 16), (m) => (m.position.y = -0.36))
      }
      break
    }
  }
  return made
}

function disposeTree(obj: THREE.Object3D) {
  obj.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.isMesh) {
      m.geometry.dispose()
      const mats = Array.isArray(m.material) ? m.material : [m.material]
      mats.forEach((x) => {
        ;(x as THREE.MeshStandardMaterial).map?.dispose()
        x.dispose()
      })
    }
  })
}

// Soft round shadow under the feet, drawn on a canvas and used as a texture
function shadowDisc() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62)
  g.addColorStop(0, 'rgba(43,38,34,0.42)')
  g.addColorStop(1, 'rgba(43,38,34,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(c)
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.5), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }))
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = 0.002
  return mesh
}

export function createAvatar(container: HTMLElement, opts: { interactive?: boolean; turn?: number } = {}): AvatarApi {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  const canvas = renderer.domElement
  canvas.style.cssText = 'width:100%;height:100%;display:block;touch-action:pan-y;'
  container.appendChild(canvas)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50)
  scene.add(new THREE.HemisphereLight('#fffaf2', '#c4b39c', 1.85))
  const key = new THREE.DirectionalLight('#ffffff', 1.75)
  key.position.set(1.6, 3, 3.2)
  const rim = new THREE.DirectionalLight('#ffe2c4', 0.7)
  rim.position.set(-2.5, 2, -2)
  scene.add(key, rim, shadowDisc())

  // spinner: the group the user rotates by dragging
  const spinner = new THREE.Group()
  scene.add(spinner)

  let body: BodyParams = { universe: 'women', heightCm: 165, weightKg: 58, skin: '#d6a07a', hairColor: '#1c1512', hairStyle: 'long' }
  let look: Look = {}
  let motion: Motion = 'idle'
  let fig = buildFigure(body)
  spinner.add(fig.root)
  const worn: Partial<Record<Slot, { id: string; meshes: THREE.Mesh[] }>> = {}

  function undress(slot: Slot) {
    const w = worn[slot]
    if (!w) return
    w.meshes[0]?.material && (w.meshes[0].material as THREE.Material).dispose()
    for (const m of w.meshes) {
      m.removeFromParent()
      m.geometry.dispose()
    }
    delete worn[slot]
  }

  function applyLook(animate: boolean) {
    for (const slot of SLOTS) {
      const g = look[slot]
      if (worn[slot] && worn[slot]!.id === g?.id) continue
      undress(slot)
      if (g) worn[slot] = { id: g.id, meshes: dress(fig, g, animate) }
    }
  }

  // ── sizing: keep the whole figure in frame for any box shape ──
  function fit() {
    const w = container.clientWidth || 1
    const h = container.clientHeight || 1
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    const dist = Math.max(2.02 / (2 * t), 0.98 / (2 * t * camera.aspect))
    camera.position.set(0, 0.98, dist)
    camera.lookAt(0, 0.9, 0)
    camera.updateProjectionMatrix()
  }
  const ro = new ResizeObserver(fit)
  ro.observe(container)
  fit()

  // ── drag to turn ──
  const rest = opts.turn ?? -0.18
  let rotY = rest
  let vel = 0
  let dragging = false
  let lastX = 0
  const onDown = (e: PointerEvent) => {
    dragging = true
    lastX = e.clientX
    canvas.setPointerCapture(e.pointerId)
    canvas.style.cursor = 'grabbing'
  }
  const onMove = (e: PointerEvent) => {
    if (!dragging) return
    const dx = e.clientX - lastX
    lastX = e.clientX
    vel = dx * 0.011
    rotY += vel
  }
  const onUp = () => {
    dragging = false
    canvas.style.cursor = 'grab'
  }
  if (opts.interactive) {
    canvas.style.cursor = 'grab'
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onUp)
  }

  // ── eyes follow the pointer ──
  let lookX = 0
  let lookY = 0
  const onPointer = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect()
    lookX = clamp((e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2), -1, 1)
    lookY = clamp((e.clientY - (r.top + r.height * 0.2)) / (window.innerHeight / 2), -1, 1)
  }
  window.addEventListener('pointermove', onPointer)

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const clock = new THREE.Clock()
  let nextBlink = 2
  let blinkT = -1
  let walkAmt = 0 // 0 = idle, 1 = walking (eased, so switching is smooth)
  let raf = 0

  function frame() {
    raf = requestAnimationFrame(frame)
    const dt = Math.min(clock.getDelta(), 0.05)
    const t = still ? 0 : clock.elapsedTime

    // turning + inertia
    if (!dragging) {
      rotY += vel
      vel *= 0.92
    }
    spinner.rotation.y = rotY

    walkAmt += ((motion === 'walk' && !still ? 1 : 0) - walkAmt) * Math.min(1, dt * 4)
    const skirted = Boolean(worn.dress || (look.bottom && /skirt/i.test(`${look.bottom.category} ${look.bottom.name}`)))
    const stride = (skirted ? 0.16 : 0.42) * walkAmt
    const phase = t * 4.2

    for (const l of fig.legs) {
      const s = Math.sin(phase + (l.side > 0 ? 0 : Math.PI))
      l.hip.rotation.x = -s * stride
      l.knee.rotation.x = Math.max(0, -Math.cos(phase + (l.side > 0 ? 0 : Math.PI))) * stride * 1.5
      l.hip.rotation.z = l.side * 0.012
    }
    for (const a of fig.arms) {
      const s = Math.sin(phase + (a.side > 0 ? Math.PI : 0))
      a.shoulder.rotation.x = -s * stride * 0.75 + Math.sin(t * 1.3 + a.side) * 0.015
      a.shoulder.rotation.z = a.side * (0.11 + Math.sin(t * 1.6) * 0.008)
      a.elbow.rotation.x = -0.16 - walkAmt * 0.25 - Math.max(0, -s) * stride * 0.6
    }
    // breathing + step bounce + slight weight shift
    fig.root.position.y = Math.sin(t * 1.6) * 0.003 + Math.abs(Math.sin(phase)) * 0.018 * walkAmt
    fig.root.rotation.z = Math.sin(t * 0.7) * 0.008 * (1 - walkAmt)
    fig.torso.rotation.y = Math.sin(phase) * 0.06 * walkAmt

    // head: looks towards the pointer, with a little life of its own
    const hy = clamp(lookX * 0.55 - rotY * 0.6, -0.6, 0.6)
    fig.head.rotation.y += (hy + Math.sin(t * 0.5) * 0.04 - fig.head.rotation.y) * 0.08
    fig.head.rotation.x += (lookY * 0.22 + Math.sin(t * 0.8) * 0.015 - fig.head.rotation.x) * 0.08

    // blinking
    if (!still) {
      nextBlink -= dt
      if (nextBlink <= 0) {
        blinkT = 0
        nextBlink = 2.2 + Math.random() * 3
      }
      if (blinkT >= 0) {
        blinkT += dt
        const p = blinkT / 0.16
        const open = p >= 1 ? 1 : Math.abs(1 - p * 2)
        for (const e of fig.eyes) e.scale.y = 0.12 + open * 0.88
        if (p >= 1) blinkT = -1
      }
    }

    // clothes fade from skin tone to their colour
    for (const slot of SLOTS) {
      const m = worn[slot]?.meshes[0]?.material as THREE.MeshStandardMaterial | undefined
      if (m) m.color.lerp(m.userData.target as THREE.Color, Math.min(1, dt * 7))
    }

    renderer.render(scene, camera)
  }
  frame()

  return {
    setBody(b) {
      const same = (Object.keys(b) as (keyof BodyParams)[]).every((kk) => b[kk] === body[kk])
      if (same) return
      body = { ...b }
      const keep = { hy: fig.head.rotation.y, hx: fig.head.rotation.x }
      for (const slot of SLOTS) undress(slot)
      spinner.remove(fig.root)
      disposeTree(fig.root)
      fig = buildFigure(body)
      fig.head.rotation.set(keep.hx, keep.hy, 0)
      spinner.add(fig.root)
      applyLook(false)
    },
    setLook(l) {
      look = l
      applyLook(true)
    },
    setMotion(m) {
      motion = m
    },
    dispose() {
      cancelAnimationFrame(raf)
      ro.disconnect()
      window.removeEventListener('pointermove', onPointer)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
      disposeTree(scene)
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
