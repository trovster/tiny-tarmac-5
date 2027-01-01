import { icons } from '../game/icons'
import type { Control, Input } from '../game/Input'
import { BAG_VALUE, CAUGHT_AFTER, LEVELS } from '../game/Run'
import type { Run } from '../game/Run'
import { loadBest, loadSteering, saveSteering } from '../game/Storage'
import type { Steering } from '../game/Storage'
import { CAPACITY } from '../game/Vehicle'
import { LOGO } from './logo'

export const clockTime = (s: number) => { const t = Math.floor(s * 10 + 1e-6); return `${Math.floor(t / 600)}:${String(Math.floor(t / 10) % 60).padStart(2, '0')}.${t % 10}` }
export const pounds = (n: number) => `£${n.toLocaleString('en-GB')}`
/** ?unlock opens every level. Never saved. */
export const unlocked = (i: number) => i === 0 || new URLSearchParams(globalThis.location?.search).has('unlock') || !!loadBest(LEVELS[i - 1].id)
const BREAKS: Record<string, string> = { city: 'Laying low', rush: 'Stuck at the lights', dust: 'Cooling off', canyon: 'Hiding out', woods: 'Under the trees' }
export interface Actions { start(i: number): void; resume(): void; restart(): void; menu(): void; pause(): void; mute(): void; preview(i: number): void }

const starRow = (stars: boolean[]) => `<span class="stars" aria-label="${stars.filter(Boolean).length} of 3 stars">${stars.map(s => `<i class="${s ? 'on' : ''}">${icons.star}</i>`).join('')}</span>`
const pad = (control: Control, label: string, icon: string, text = '') => `<button class="pad ${control}" data-control="${control}" aria-label="${label}">${icon}${text && `<span>${text}</span>`}</button>`

export class UI {
  readonly root = document.createElement('div')
  private $ = <T extends HTMLElement>(s: string) => this.root.querySelector<T>(s)!
  private clock = ''
  private load = -1
  private toastTimer = 0
  private steering: Steering = loadSteering()

  private actions: Actions
  constructor(parent: HTMLElement, input: Input, actions: Actions) {
    this.actions = actions
    this.root.className = 'ui'
    this.root.innerHTML = `
      <section class="title" aria-label="Title screen">
        <div class="lockup">${LOGO}</div>
        <div class="levels"></div>
        <p class="keys"><span><kbd>← → ↑ ↓</kbd> or <kbd>WASD</kbd> Drive</span><span><kbd>Space</kbd> Handbrake</span><span><kbd>H</kbd> Horn</span><span><kbd>L</kbd> Lights</span><span><kbd>R</kbd> Reset</span><span><kbd>E</kbd> Dump a bag</span></p>
      </section>
      <section class="hud" aria-label="Getaway">
        <div class="card load"><div class="slots">${`<i>${icons.bag}</i>`.repeat(CAPACITY)}</div><span class="worth"></span></div>
        <div class="card time"><b>0:00.0</b></div>
        <div class="caught">${icons.siren}<span>Boxed in!</span><i><i></i></i></div>
        <div class="distance"></div>
        <div class="toast" role="status" aria-live="polite"></div>
      </section>
      <nav class="tools" aria-label="Game controls"><button class="mute"></button><button class="pause" aria-label="Pause">${icons.pause}</button></nav>
      <div class="touch-controls">
        <div class="steer">${pad('left', 'Steer left', icons.left)}${pad('right', 'Steer right', icons.right)}</div>
        <div class="stick" aria-label="Thumbstick: push the way you want to go"><i></i></div>
        <div class="pedals">${pad('dump', 'Dump a bag', icons.bag, 'Dump')}${pad('handbrake', 'Handbrake', icons.handbrake)}${pad('brake', 'Brake and reverse', icons.down, 'Brake')}${pad('throttle', 'Drive', icons.up, 'Drive')}</div>
        ${pad('reset', 'Reset the truck', icons.reset)}
      </div>
      <section class="sheet paused" aria-label="Paused" hidden><div>
        <h2></h2>
        <button class="big resume">${icons.play} Carry on</button>
        <button class="big plain restart">${icons.reset} Start again</button>
        <fieldset class="steering"><legend>Steering</legend>${(['buttons', 'stick'] as const).map(s => `<label><input type="radio" name="steering" value="${s}"><span>${s === 'stick' ? 'Thumbstick' : 'Buttons'}</span></label>`).join('')}</fieldset>
        <button class="link menu">Give up</button>
      </div></section>
      <section class="sheet results" aria-label="Results" hidden><div>
        <h2></h2>
        <ol class="won"></ol>
        <dl></dl>
        <button class="big next"></button>
        <button class="big plain restart">${icons.reset} Try again</button>
        <button class="link menu">Give up</button>
      </div></section>`
    parent.append(this.root)
    this.root.querySelectorAll<HTMLElement>('[data-control]').forEach(el => input.bind(el, el.dataset.control as Control))
    input.bindStick(this.$('.stick'))
    const on = (s: string, f: () => void) => this.root.querySelectorAll(s).forEach(el => el.addEventListener('click', f))
    on('.resume', actions.resume); on('.restart', actions.restart); on('.menu', actions.menu); on('.pause', actions.pause); on('.mute', actions.mute)
    this.root.querySelectorAll<HTMLInputElement>('[name=steering]').forEach(el => { el.checked = el.value === this.steering; el.addEventListener('change', () => { this.steering = el.value as Steering; saveSteering(this.steering); this.applySteering() }) })
    this.applySteering()
    const touch = () => document.body.classList.add('touch')
    if (matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).get('touch') === '1') touch()
    addEventListener('touchstart', touch, { once: true, passive: true })
    this.root.addEventListener('contextmenu', e => e.preventDefault())
  }
  private applySteering() { document.body.classList.toggle('sticks', this.steering === 'stick') }

  private screen(name: 'title' | 'playing' | 'paused' | 'results') {
    document.body.dataset.screen = name
    this.$('.paused').hidden = name !== 'paused'; this.$('.results').hidden = name !== 'results'
    this.$('.title').inert = name !== 'title'
  }
  title() {
    this.screen('title')
    const list = this.$('.levels')
    list.innerHTML = LEVELS.map((l, i) => {
      const best = loadBest(l.id), free = unlocked(i)
      return `<button class="level ${l.id}" ${free ? '' : 'disabled'}><b>${l.name}</b><small>${free ? best ? `best ${pounds(best.score)}` : `beat ${clockTime(l.par)}` : `Escape ${LEVELS[i - 1].name} first`}</small>${free ? starRow(best?.stars ?? [false, false, false]) : `<span class="lock">${icons.lock}</span>`}</button>`
    }).join('')
    list.querySelectorAll('button').forEach((el, i) => {
      el.addEventListener('click', () => this.actions.start(i))
      if (!el.disabled) for (const type of ['pointerenter', 'focus']) el.addEventListener(type, () => this.actions.preview(i))
    })
  }
  play(run: Run) { this.load = -1; this.update(run, null); this.screen('playing'); this.toast(''); if (document.activeElement instanceof HTMLElement) document.activeElement.blur() }
  pause() { this.$('.paused h2').textContent = BREAKS[document.body.dataset.mood ?? ''] ?? 'Laying low'; this.screen('paused'); this.$('.resume').focus({ preventScroll: true }) }
  results(index: number, run: Run, stars: boolean[], record: boolean, onStar: (i: number) => void) {
    this.screen('results')
    const level = run.level, next = run.done && index + 1 < LEVELS.length, el = this.$('.results')
    el.classList.toggle('lost', !run.done)
    el.querySelector('h2')!.textContent = !run.done ? 'Caught!' : stars.every(Boolean) ? 'Clean getaway!' : 'You made it!'
    el.querySelector('.won')!.innerHTML = ['Escaped', `${level.keep} bags or more`, `Under ${clockTime(level.par)}`].map((t, i) => `<li class="${stars[i] ? 'on' : ''}" style="--i:${i}"><i>${icons.star}</i>${t}</li>`).join('')
    const best = loadBest(level.id)
    el.querySelector('dl')!.innerHTML = [
      ['Time', clockTime(run.time)], ['Bags kept', `${run.onboard} of ${CAPACITY}`], ['Score', `${pounds(run.score)}${record ? ' <mark>New best</mark>' : ''}`],
      ...(best && !record ? [['Best score', pounds(best.score)]] : []),
    ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')
    const button = el.querySelector<HTMLButtonElement>('.next')!
    button.hidden = !next
    button.innerHTML = next ? `${icons.play} ${LEVELS[index + 1].name}` : ''
    button.onclick = () => this.actions.start(index + 1)
    stars.forEach((s, i) => { if (s) setTimeout(() => { if (document.body.dataset.screen === 'results') onStar(i) }, 350 + i * 260) })
    el.querySelector<HTMLElement>(next ? '.next' : '.restart')!.focus({ preventScroll: true })
  }
  muted(on: boolean) { const b = this.$('.mute'); b.innerHTML = on ? icons.muted : icons.sound; b.setAttribute('aria-label', on ? 'Unmute' : 'Mute') }
  toast(text: string, warn = false) {
    const el = this.$('.toast')
    clearTimeout(this.toastTimer)
    el.className = 'toast'; void el.offsetWidth
    el.textContent = text; if (!text) return
    el.classList.add('show'); el.classList.toggle('warn', warn)
    this.toastTimer = window.setTimeout(() => el.classList.remove('show'), 2600)
  }
  /** Called every frame; only touches the page when something has changed. */
  update(run: Run, label: { x: number; y: number; metres: number } | null) {
    const time = clockTime(run.time)
    if (time !== this.clock) this.$('.time b').textContent = this.clock = time
    if (run.onboard !== this.load) {
      this.load = run.onboard
      this.root.querySelectorAll('.slots i').forEach((el, i) => el.classList.toggle('on', i < run.onboard))
      this.$('.worth').textContent = pounds(run.onboard * BAG_VALUE)
    }
    const caught = this.$('.caught'), pinned = run.pinned / CAUGHT_AFTER
    caught.classList.toggle('show', pinned > 0.05); caught.style.setProperty('--p', String(Math.min(1, pinned)))
    const d = this.$('.distance')
    d.style.opacity = label ? '1' : '0'
    if (label) { d.style.translate = `calc(${label.x}px - 50%) calc(${label.y}px - 50%)`; const m = `${label.metres} m`; if (d.textContent !== m) d.textContent = m }
  }
}
