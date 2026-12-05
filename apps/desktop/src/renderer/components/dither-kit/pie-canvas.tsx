"use client"

import { useEffect, useRef } from "react"
import {
  BAYER,
  backingSize,
  bloomLayerStyle,
  easeInOutCubic,
  OFF_TIER,
  prefersReducedMotion,
} from "./dither-paint"
import { rgb } from "./palette"
import { sliceAtAngle, type PieSlice } from "./polar"
import { usePolarChart } from "./polar-context"
import { scheduleCanvas, type CanvasScheduler } from "./canvas-scheduler"

const TOP = -Math.PI / 2
const TAU = Math.PI * 2
const POP = 6
const SELECTION_DURATION = 360

function fillSelectedSlice(slices: PieSlice[], key: string | null): PieSlice[] {
  const selected = slices.findIndex(slice => slice.name === key)
  if (selected < 0) return slices
  return slices.map((slice, index) => {
    const start = index <= selected ? TOP : TOP + TAU
    const end = index < selected ? TOP : TOP + TAU
    return { ...slice, start, end, mid: (start + end) / 2 }
  })
}

/**
 * Dither canvas for pie / donut charts. Each backing pixel is mapped back to
 * plot space, tested for its slice by angle, and filled with the ordered-dither
 * scatter. The pie sweeps in clockwise on mount and hovered slices bulge out.
 */
export function PieCanvas({ expandOnHover = true, fillOnSelection = false }: {
  expandOnHover?: boolean; fillOnSelection?: boolean
}) {
  const ctx = usePolarChart()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const bloomRef = useRef<HTMLCanvasElement>(null)

  const { width, height } = ctx.plot
  const { cols, rows } = backingSize(width, height)
  const state = useRef(ctx)
  const lastRevisionRef = useRef(ctx.revision)
  const schedulerRef = useRef<CanvasScheduler | undefined>(undefined)
  useEffect(() => {
    state.current = ctx
    const full = lastRevisionRef.current !== ctx.revision
    lastRevisionRef.current = ctx.revision
    schedulerRef.current?.invalidate(full)
  })

  useEffect(() => {
    const canvas = canvasRef.current
    const c = canvas?.getContext("2d")
    if (!(canvas && c) || cols <= 0 || rows <= 0) return
    canvas.width = cols
    canvas.height = rows

    const bloomCanvas = bloomRef.current
    const bloomCtx = bloomCanvas?.getContext("2d") ?? null
    if (bloomCanvas) {
      bloomCanvas.width = cols
      bloomCanvas.height = rows
    }

    const reduce = prefersReducedMotion()
    const animate = state.current.animate && !reduce
    const duration = state.current.animationDuration
    let animStart = 0
    let lastProg = -1
    let lastRevision = state.current.revision
    let intensity = 0
    let popEase = 0
    let needsFill = true
    let lastPaintSig = ""
    let lastSelected: string | null | undefined = Symbol() as never
    let lastHover: number | null | undefined = Symbol() as never
    let basePie: PieSlice[] | null = null
    let shownPie: PieSlice[] | null = null
    let targetPie: PieSlice[] | null = null
    let ringSelection: string | null = null
    let sweep: { from: PieSlice[]; start: number } | null = null

    const paint = (prog: number, slices: PieSlice[]) => {
      const s = state.current
      c.clearRect(0, 0, cols, rows)
      const cx = s.center.x
      const cy = s.center.y
      const outerR = s.outerRadius
      const innerR = s.innerRadius
      const revealAngle = TOP + easeInOutCubic(prog) * TAU

      for (let y = 0; y < rows; y++) {
        const py = ((y + 0.5) * height) / rows
        for (let x = 0; x < cols; x++) {
          const px = ((x + 0.5) * width) / cols
          const dx = px - cx
          const dy = py - cy
          const r = Math.hypot(dx, dy)
          if (r < innerR) continue
          const angle = Math.atan2(dy, dx)
          let normalizedAngle = angle
          while (normalizedAngle < TOP) normalizedAngle += TAU
          while (normalizedAngle >= TOP + TAU) normalizedAngle -= TAU
          if (normalizedAngle > revealAngle) continue
          const sliceIndex = sliceAtAngle(slices, angle)
          if (sliceIndex < 0) continue
          const slice = slices[sliceIndex]
          const active = (!fillOnSelection || s.selectedDataKey === null) && s.hoverIndex === sliceIndex
          const expansion = active && expandOnHover ? popEase : 0
          const localOuter = outerR + POP * expansion
          if (r > localOuter) continue

          const seed = s.seedOf(slice.name)
          const variant = s.variantOf(slice.name)
          const emphasis = s.selectedDataKey ?? s.focusDataKey
          const selectionDim =
            !fillOnSelection && emphasis !== null && emphasis !== slice.name ? 0.3 : 1
          const activeIntensity = intensity + (active ? 0.4 * popEase : 0)

          if (localOuter - r < 1.4 + expansion) {
            c.fillStyle = rgb(seed.fill, 1, selectionDim)
            c.fillRect(x, y, 1, 1)
            continue
          }
          const density = (r - innerR) / Math.max(localOuter - innerR, 1)
          const bias = variant === "dotted" ? 0.12 : 0
          if (variant === "hatched" && ((x + y) & 3) >= 2) continue
          const lit =
            variant === "solid" ||
            density >
              BAYER[y & 3][x & 3] - 0.1 * activeIntensity - bias
          if (variant === "dotted" && !lit) continue
          const opacity =
            (0.35 + density * 0.65) * (1 + 0.22 * activeIntensity)
          const alpha = Math.min(
            1,
            (lit ? opacity : opacity * OFF_TIER) * selectionDim
          )
          c.fillStyle = rgb(seed.fill, 1, alpha)
          c.fillRect(x, y, 1, 1)
        }
      }
    }

    const draw = (now: number, full: boolean) => {
      const s = state.current
      if (!s.ready || !s.pie) return
      if (full) needsFill = true
      if (s.revision !== lastRevision) {
        lastRevision = s.revision
        animStart = 0
        lastProg = -1
      }
      if (!animStart) animStart = now
      const prog = animate ? Math.min(1, (now - animStart) / duration) : 1
      if (fillOnSelection && (s.pie !== basePie || ringSelection !== s.selectedDataKey)) {
        targetPie = fillSelectedSlice(s.pie, s.selectedDataKey)
        const sameOrder = basePie?.length === s.pie.length && s.pie.every((slice, index) => slice.name === basePie?.[index].name)
        if (shownPie && sameOrder && ringSelection !== s.selectedDataKey && !prefersReducedMotion()) {
          // A new selection starts from the angles on screen, including mid-sweep.
          sweep = { from: shownPie, start: now }
        } else if (!sameOrder || prefersReducedMotion()) {
          sweep = null
        }
        if (!sweep) shownPie = targetPie
        basePie = s.pie
        ringSelection = s.selectedDataKey
        needsFill = true
      }
      if (sweep && targetPie) {
        const { from, start } = sweep
        const progress = easeInOutCubic(Math.min(1, (now - start) / SELECTION_DURATION))
        shownPie = targetPie.map((slice, index) => ({
          ...slice,
          start: from[index].start + (slice.start - from[index].start) * progress,
          end: from[index].end + (slice.end - from[index].end) * progress,
        }))
        if (progress === 1) sweep = null
        needsFill = true
      }

      const emphasisNow = s.selectedDataKey ?? s.focusDataKey
      if (emphasisNow !== lastSelected) {
        lastSelected = emphasisNow
        needsFill = true
      }
      if (s.hoverIndex !== lastHover) {
        lastHover = s.hoverIndex
        popEase = 0
        needsFill = true
      }
      const intensityTarget = s.isMouseInChart ? 1 : 0
      if (Math.abs(intensity - intensityTarget) > 0.001) {
        intensity +=
          (intensityTarget - intensity) * (reduce ? 1 : 0.16)
        needsFill = true
      } else intensity = intensityTarget
      const popTarget = s.hoverIndex != null ? 1 : 0
      if (Math.abs(popEase - popTarget) > 0.001) {
        popEase += (popTarget - popEase) * (reduce ? 1 : 0.22)
        needsFill = true
      } else popEase = popTarget
      if (prog !== lastProg) {
        lastProg = prog
        needsFill = true
      }

      const paintSig = `${s.innerRadius}|${s.pie
        .map((slice) => s.variantOf(slice.name))
        .join(",")}`
      if (paintSig !== lastPaintSig) {
        lastPaintSig = paintSig
        needsFill = true
      }

      if (!needsFill) return
      paint(prog, shownPie ?? s.pie)
      needsFill = false
      if (bloomCtx) {
        bloomCtx.clearRect(0, 0, cols, rows)
        if (s.bloom !== "off") bloomCtx.drawImage(canvas, 0, 0)
      }
      return sweep !== null || prog < 1 || Math.abs(intensity - intensityTarget) > 0.001 || Math.abs(popEase - popTarget) > 0.001
    }

    const scheduler = scheduleCanvas(canvas, draw)
    schedulerRef.current = scheduler
    return () => { scheduler.dispose(); schedulerRef.current = undefined }
  }, [cols, rows, width, height, expandOnHover, fillOnSelection])

  const bloom = bloomLayerStyle(
    ctx.bloom,
    ctx.bloomOnHover ? ctx.isMouseInChart : true
  )
  const pos = {
    left: ctx.margins.left,
    top: ctx.margins.top,
    width,
    height,
  } as const

  return (
    <>
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute"
        style={{ ...pos, imageRendering: "pixelated" }}
      />
      <canvas
        ref={bloomRef}
        className="pointer-events-none absolute"
        style={{
          ...pos,
          transition: "opacity 220ms ease",
          ...(bloom ?? { opacity: 0 }),
        }}
      />
    </>
  )
}
