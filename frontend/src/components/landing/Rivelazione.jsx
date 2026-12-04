import React, { useEffect, useRef, useState } from 'react'

/**
 * Come entrano le sezioni della pagina pubblica mentre si scorre.
 *
 * Qui c'e' solo quello che serve alla pagina di presentazione: la pagina di
 * lavoro (consegne, clienti, cassa) resta ferma, perche' chi lavora al banco non
 * deve aspettare un'animazione. Tutto e' fatto con CSS e IntersectionObserver,
 * senza librerie: nessun peso aggiunto al telefono di chi apre il sito, e chi ha
 * chiesto meno animazioni al sistema non vede nessun movimento.
 */

/** Vero se il sistema chiede meno animazioni. */
export function movimentoRidotto() {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Dice quando un elemento e' arrivato a schermo. Una volta sola: tornando su non
 * si rianima, altrimenti la pagina sembra sempre in movimento.
 */
export function useInVista(soglia = 0.15) {
  const riferimento = useRef(null)
  const [inVista, setInVista] = useState(false)

  useEffect(() => {
    const nodo = riferimento.current
    if (!nodo) return
    // Senza IntersectionObserver (browser vecchi, test) si mostra subito: meglio
    // niente animazione che una sezione invisibile per sempre.
    if (typeof IntersectionObserver === 'undefined' || movimentoRidotto()) {
      setInVista(true)
      return
    }
    const osservatore = new IntersectionObserver(
      (voci) => {
        for (const voce of voci) {
          if (voce.isIntersecting) {
            setInVista(true)
            osservatore.disconnect()
          }
        }
      },
      { threshold: soglia, rootMargin: '0px 0px -8% 0px' },
    )
    osservatore.observe(nodo)
    return () => osservatore.disconnect()
  }, [soglia])

  return [riferimento, inVista]
}

const DIREZIONI = { su: 'rivela-su', sinistra: 'rivela-sinistra', destra: 'rivela-destra', scala: 'rivela-scala' }

/**
 * Il contenitore che entra a schermo. `direzione` sceglie da dove arriva,
 * `delay` sfalsa i fratelli (le card in fila entrano una dopo l'altra).
 */
export function RevealSection({ children, className = '', delay = 0, direzione = 'su', ...resto }) {
  const [riferimento, inVista] = useInVista()
  return (
    <div
      ref={riferimento}
      className={`rivela ${DIREZIONI[direzione] || DIREZIONI.su} ${inVista ? 'rivela-in-vista' : ''} ${className}`}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
      data-in-vista={inVista ? 'si' : 'no'}
      {...resto}
    >
      {children}
    </div>
  )
}

/**
 * Parallasse leggero per i livelli decorativi (i cerchi sfocati del fondo).
 *
 * Non muove niente che si legge: solo aloni. Usa requestAnimationFrame, quindi
 * non fa lavoro extra a ogni evento di scorrimento, e resta fermo se la sezione
 * non e' a schermo o se il sistema chiede meno animazioni.
 */
export function Parallasse({ velocita = 0.12, className = '', children, ...resto }) {
  const riferimento = useRef(null)

  useEffect(() => {
    const nodo = riferimento.current
    if (!nodo || movimentoRidotto()) return

    let richiesta = null
    const aggiorna = () => {
      richiesta = null
      const rettangolo = nodo.getBoundingClientRect()
      const altezza = window.innerHeight || 1
      if (rettangolo.bottom < -200 || rettangolo.top > altezza + 200) return
      const centro = rettangolo.top + rettangolo.height / 2
      const scostamento = (altezza / 2 - centro) * velocita
      nodo.style.setProperty('--parallasse', `${scostamento.toFixed(1)}px`)
    }
    const suScorrimento = () => {
      if (richiesta === null) richiesta = window.requestAnimationFrame(aggiorna)
    }

    aggiorna()
    window.addEventListener('scroll', suScorrimento, { passive: true })
    window.addEventListener('resize', suScorrimento)
    return () => {
      window.removeEventListener('scroll', suScorrimento)
      window.removeEventListener('resize', suScorrimento)
      if (richiesta !== null) window.cancelAnimationFrame(richiesta)
    }
  }, [velocita])

  return (
    <div ref={riferimento} className={`parallasse ${className}`} aria-hidden="true" {...resto}>
      {children}
    </div>
  )
}
