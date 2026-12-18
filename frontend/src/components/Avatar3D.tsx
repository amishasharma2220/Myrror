// React wrapper around the three.js avatar (lib/avatar3d.ts).
// React owns the <div>; the engine owns the <canvas> inside it.
// If the browser has no WebGL, we fall back to the flat SVG avatar.
import { useEffect, useRef, useState } from 'react'
import AvatarFigure from './AvatarFigure'
import { createAvatar } from '../lib/avatar3d'
import type { AvatarApi, Motion } from '../lib/avatar3d'
import type { Look } from '../lib/garments'
import type { Profile } from '../context/ProfileContext'

interface Avatar3DProps {
  look: Look
  profile: Profile
  motion?: Motion
  interactive?: boolean // drag to turn
  className?: string
}

export default function Avatar3D({ look, profile, motion = 'idle', interactive = false, className = '' }: Avatar3DProps) {
  const box = useRef<HTMLDivElement>(null)
  const api = useRef<AvatarApi | null>(null)
  const [failed, setFailed] = useState(false)
  const { universe, heightCm, weightKg, skinTone, hairColor, hairStyle, face } = profile

  // 1. create the scene once
  useEffect(() => {
    if (!box.current) return
    try {
      api.current = createAvatar(box.current, { interactive })
    } catch {
      setFailed(true) // no WebGL
    }
    return () => {
      api.current?.dispose()
      api.current = null
    }
  }, [interactive])

  // 2. push changes into it (these run after the effect above)
  useEffect(() => {
    api.current?.setBody({ universe, heightCm, weightKg, skin: skinTone, hairColor, hairStyle, face })
  }, [universe, heightCm, weightKg, skinTone, hairColor, hairStyle, face])

  useEffect(() => {
    api.current?.setLook(look)
  }, [look])

  useEffect(() => {
    api.current?.setMotion(motion)
  }, [motion])

  if (failed) {
    return (
      <div className={`flex items-center justify-center ${className}`}>
        <AvatarFigure look={look} universe={universe} skin={skinTone} heightCm={heightCm} weightKg={weightKg} className="h-full" />
      </div>
    )
  }
  return <div ref={box} className={className} role="img" aria-label="Your 3D avatar" />
}
