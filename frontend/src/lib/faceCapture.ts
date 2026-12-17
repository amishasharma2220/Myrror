// ─────────────────────────────────────────────────────────────
// Photo → 3D face.
//
// Uses Google's MediaPipe Face Landmarker, which runs entirely in
// the browser (the photo is never uploaded anywhere). It finds 468
// points on the face, each with x, y and a depth value. We turn
// those into:
//   pts  – the 3D position of every point (a face-shaped surface)
//   tris – which points join up into triangles
//   tex  – the photo, cropped and straightened, to paint on top
//   skin – the average skin colour, so the body can match the face
//
// This file is loaded only when a photo is uploaded (dynamic import),
// because the face model is large.
// ─────────────────────────────────────────────────────────────
import { FaceLandmarker } from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'

const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'

export interface FaceData {
  tex: string // data URL of the cropped face photo
  pts: number[] // x,y,z per point. Unit = one face width, y up, z towards the viewer
  tris: number[] // point indices, three per triangle
  skin: string // hex
  span: number // how many face widths the texture covers (for UV mapping)
}

const N = 468 // face surface points (the model also returns 10 iris points we skip)
const SPAN = 1.7
const TEX = 384

let landmarker: Promise<FaceLandmarker> | null = null
function getLandmarker() {
  landmarker ??= FaceLandmarker.createFromOptions(
    { wasmLoaderPath, wasmBinaryPath },
    { baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 1 },
  ).catch((e) => {
    landmarker = null // allow a retry next time
    throw e
  })
  return landmarker
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not read that image'))
    img.src = URL.createObjectURL(file)
  })
}

// The model gives us edges between points. Every set of three points
// that are all connected to each other is one triangle of the surface.
// The surface has holes where the eyes (and mouth opening) are. We close
// each hole by adding one extra point at its centre and a fan of triangles.
let trisCache: { tris: number[]; holes: number[][] } | null = null
function triangles() {
  if (trisCache) return trisCache
  const adj: Set<number>[] = Array.from({ length: N }, () => new Set())
  for (const { start, end } of FaceLandmarker.FACE_LANDMARKS_TESSELATION) {
    if (start < N && end < N) {
      adj[start].add(end)
      adj[end].add(start)
    }
  }
  const out: number[] = []
  for (let a = 0; a < N; a++)
    for (const b of adj[a])
      if (b > a) for (const c of adj[b]) if (c > b && adj[a].has(c)) out.push(a, b, c)

  // edges used by only one triangle lie on a border: the outer rim or a hole
  const uses = new Map<number, number>()
  const key = (a: number, b: number) => Math.min(a, b) * 1000 + Math.max(a, b)
  for (let i = 0; i < out.length; i += 3)
    for (let e = 0; e < 3; e++) {
      const k = key(out[i + e], out[i + ((e + 1) % 3)])
      uses.set(k, (uses.get(k) ?? 0) + 1)
    }
  const next = new Map<number, number[]>()
  for (const [k, n] of uses)
    if (n === 1) {
      const a = Math.floor(k / 1000)
      const b = k % 1000
      next.set(a, [...(next.get(a) ?? []), b])
      next.set(b, [...(next.get(b) ?? []), a])
    }
  // walk each border loop
  const loops: number[][] = []
  const seen = new Set<number>()
  for (const start of next.keys()) {
    if (seen.has(start)) continue
    const loop = [start]
    seen.add(start)
    let cur = start
    for (;;) {
      const step = (next.get(cur) ?? []).find((v) => !seen.has(v))
      if (step === undefined) break
      loop.push(step)
      seen.add(step)
      cur = step
    }
    loops.push(loop)
  }
  loops.sort((a, b) => b.length - a.length)
  const holes = loops.slice(1).filter((l) => l.length >= 3) // loops[0] is the outer rim of the face
  holes.forEach((loop, h) => {
    const centre = N + h
    for (let i = 0; i < loop.length; i++) out.push(loop[i], loop[(i + 1) % loop.length], centre)
  })
  trisCache = { tris: out, holes }
  return trisCache
}

export async function captureFace(file: File): Promise<FaceData> {
  const img = await loadImage(file)
  let lm: FaceLandmarker
  try {
    lm = await getLandmarker()
  } catch {
    throw new Error("Couldn't load the face model. Check your internet connection and try again.")
  }

  // work on a canvas no bigger than 1280px so phones' huge photos stay fast
  const k0 = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight))
  const W = Math.round(img.naturalWidth * k0)
  const H = Math.round(img.naturalHeight * k0)
  const src = document.createElement('canvas')
  src.width = W
  src.height = H
  src.getContext('2d')!.drawImage(img, 0, 0, W, H)
  URL.revokeObjectURL(img.src)

  const found = lm.detect(src).faceLandmarks[0]
  if (!found || found.length < N) throw new Error('No face found. Use a clear, front-facing photo with good light.')

  // to pixels (depth uses the same scale as x)
  const P = found.slice(0, N).map((p) => ({ x: p.x * W, y: p.y * H, z: p.z * W }))

  // straighten: rotate so the line between the outer eye corners is level
  const roll = Math.atan2(P[263].y - P[33].y, P[263].x - P[33].x)
  const cx = P.reduce((s, p) => s + p.x, 0) / N
  const cy = P.reduce((s, p) => s + p.y, 0) / N
  const cos = Math.cos(-roll)
  const sin = Math.sin(-roll)
  const R = P.map((p) => ({ x: (p.x - cx) * cos - (p.y - cy) * sin, y: (p.x - cx) * sin + (p.y - cy) * cos, z: p.z }))

  const xs = R.map((p) => p.x)
  const ys = R.map((p) => p.y)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const fw = maxX - minX // face width in pixels: our unit of length
  const dx = (minX + maxX) / 2
  const dy = (minY + maxY) / 2
  if (fw < 40) throw new Error('The face is too small in this photo. Try one where your face fills more of the frame.')

  // the texture: same rotation and centre as the points, so they line up
  const tex = document.createElement('canvas')
  tex.width = tex.height = TEX
  const ctx = tex.getContext('2d', { willReadFrequently: true })!
  const scale = TEX / (SPAN * fw)
  ctx.fillStyle = '#888'
  ctx.fillRect(0, 0, TEX, TEX)
  ctx.translate(TEX / 2, TEX / 2)
  ctx.scale(scale, scale)
  ctx.translate(-dx, -dy)
  ctx.rotate(-roll)
  ctx.drawImage(src, -cx, -cy)
  ctx.setTransform(1, 0, 0, 1, 0, 0)

  // centre point of each hole = average of the points around it
  const { tris, holes } = triangles()
  for (const loop of holes) {
    const c = { x: 0, y: 0, z: 0 }
    for (const i of loop) {
      c.x += R[i].x / loop.length
      c.y += R[i].y / loop.length
      c.z += R[i].z / loop.length
    }
    R.push(c)
  }

  const pts: number[] = []
  for (const p of R) pts.push(+((p.x - dx) / fw).toFixed(4), +(-(p.y - dy) / fw).toFixed(4), +(-p.z / fw).toFixed(4))

  // skin colour: average a few patches on the cheeks and forehead
  let r = 0
  let g = 0
  let b = 0
  let n = 0
  for (const i of [50, 280, 205, 425, 151, 101, 330]) {
    const u = Math.round(TEX / 2 + ((R[i].x - dx) / fw / SPAN) * TEX)
    const v = Math.round(TEX / 2 + ((R[i].y - dy) / fw / SPAN) * TEX)
    const d = ctx.getImageData(clampPx(u - 3), clampPx(v - 3), 7, 7).data
    for (let j = 0; j < d.length; j += 4) {
      r += d[j]
      g += d[j + 1]
      b += d[j + 2]
      n++
    }
  }
  const hex = (v: number) => Math.round(v / n).toString(16).padStart(2, '0')

  return { tex: tex.toDataURL('image/jpeg', 0.9), pts, tris, skin: `#${hex(r)}${hex(g)}${hex(b)}`, span: SPAN }
}

function clampPx(v: number) {
  return Math.max(0, Math.min(TEX - 7, v))
}
