import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, animate, motion, useReducedMotion } from 'motion/react'

import { cn } from '@/lib/utils'

const EASE = [0.2, 0, 0, 1] as const
const seenViews = new Set<string>()

/**
 * Staged entrance for a view. It plays once per page load: tabs are switched
 * constantly in a work tool, and replaying it would tax every visit.
 */
export function Stagger({ view, children, className }: { view: string; children: ReactNode; className?: string }) {
  const [isFirstVisit] = useState(() => !seenViews.has(view))
  useEffect(() => {
    seenViews.add(view)
  }, [view])

  return (
    <motion.div
      className={className}
      initial={isFirstVisit ? 'hidden' : false}
      animate="visible"
      variants={{ visible: { transition: { staggerChildren: 0.07 } } }}
    >
      {children}
    </motion.div>
  )
}

export function StaggerItem({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div
      className={cn('min-w-0', className)}
      variants={{
        hidden: { opacity: 0, y: 10 },
        visible: { opacity: 1, y: 0, transition: { duration: 0.35, ease: EASE } },
      }}
    >
      {children}
    </motion.div>
  )
}

/** Rolls from the previous value when polling brings a new one; static otherwise. */
export function AnimatedNumber({
  value,
  format = (current) => String(Math.round(current)),
}: {
  value: number
  format?: (value: number) => string
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const previous = useRef(value)
  const formatRef = useRef(format)
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    formatRef.current = format
  })

  useEffect(() => {
    const from = previous.current
    previous.current = value
    const node = ref.current
    if (!node || from === value) return
    const controls = animate(from, value, {
      duration: reduceMotion ? 0 : 0.5,
      ease: EASE,
      onUpdate: (current) => {
        node.textContent = formatRef.current(current)
      },
    })
    return () => {
      controls.stop()
      node.textContent = formatRef.current(value)
    }
  }, [value, reduceMotion])

  // The text is owned by the effect after mount, so React must not diff it.
  const [initial] = useState(() => format(value))
  return <span ref={ref} className="tabular">{initial}</span>
}

/** Cross-fades between icons that stand for different states of one control. */
export function IconSwap({ id, children }: { id: string; children: ReactNode }) {
  return (
    <span className="relative inline-grid size-4 place-items-center" aria-hidden="true">
      <AnimatePresence initial={false}>
        <motion.span
          key={id}
          className="absolute inset-0 grid place-items-center"
          initial={{ opacity: 0, scale: 0.25, filter: 'blur(4px)' }}
          animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
          exit={{ opacity: 0, scale: 0.25, filter: 'blur(4px)' }}
          transition={{ type: 'spring', duration: 0.3, bounce: 0 }}
        >
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}
