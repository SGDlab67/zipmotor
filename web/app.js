import { ACTIONS, TERMS, advance, can, deadlines, initial, step } from './lease-sim.js'
import { CONFIG_PDA, CONFIG_SIZE, PROGRAM_ID, decodeConfig, getAccountInfo } from './chain.js'

const $ = (id) => document.getElementById(id)
const EXPLORER = 'https://explorer.solana.com'

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else el.setAttribute(k, v)
  }
  el.append(...kids)
  return el
}

/* ---------- Lease simulator ---------- */

const GROUPS = [
  {
    title: 'Financier signs',
    items: [
      ['create_lease', 'Open an offer. Mints the title token into escrow and locks the VIN.'],
      ['cancel_offer', 'Withdraw an unaccepted offer. Burns the title token.'],
      ['set_immobilized_on', 'Ask a tracker to lock the bike. Advisory flag only.'],
      ['set_immobilized_off', 'Clear the advisory flag.'],
      ['reclaim_title', 'Repossess after the cure window. Title goes to the financier.'],
      ['close_lease', 'Close a finished lease once the title left escrow. Frees the VIN.'],
    ],
  },
  {
    title: 'Rider signs',
    items: [
      ['accept_lease', 'Accept the offer. Creates the rider record, first due in one period.'],
      ['decline_offer', 'Refuse the offer. Burns the title token.'],
    ],
  },
  {
    title: 'Anyone can sign',
    items: [
      ['pay_installment', 'Pay one installment straight to the financier. Late payments cure a default.'],
      ['mark_default', 'Record a default once past due plus grace.'],
      ['claim_title', 'After payoff, move the title token to the rider.'],
      ['expire_offer', 'Close an unaccepted offer after its TTL. Burns the title token.'],
    ],
  },
]

const SCENARIOS = [
  [
    'Paid off, title unclaimed',
    ['create_lease', 'accept_lease', 'pay_installment', 'pay_installment', 'pay_installment'],
  ],
  ['Defaulted and locked', ['create_lease', 'accept_lease', 16, 'mark_default', 'set_immobilized_on']],
  ['Cure window over', ['create_lease', 'accept_lease', 16, 'mark_default', 'set_immobilized_on', 10]],
]

const STATUS_GLYPH = {
  None: '○',
  Offered: '◇',
  Active: '▶',
  Defaulted: '▲',
  Completed: '■',
  Repossessed: '✕',
  Closed: '○',
}
const STATUS_HINT = {
  None: 'No lease yet. A registered financier opens an offer with create_lease.',
  Offered: 'The title token is minted and escrowed. The rider accepts, or the offer unwinds.',
  Active: 'The rider pays installments. Miss the deadline and anyone can mark a default.',
  Defaulted:
    'The rider can still cure by paying until the cure window ends. After that the financier can reclaim the title.',
  Completed: 'Paid in full. Anyone can send the title to the rider, then the financier closes the lease.',
  Repossessed: 'Terminal. The title is back with the financier. Only close_lease remains.',
  Closed: 'The lease account is closed and the VIN is free. The rider record stays.',
}
const TITLE_SLOTS = [
  ['escrow', 'Escrow vault', 'owned by the lease PDA'],
  ['rider', 'Rider wallet', 'after claim_title'],
  ['financier', 'Financier wallet', 'after reclaim_title'],
  ['burned', 'Burned', 'after cancel, decline or expire'],
]
const COUNTERS = [
  ['onTime', 'On time'],
  ['late', 'Late'],
  ['defaults', 'Defaults'],
  ['leasesCompleted', 'Leases completed'],
  ['totalPaid', 'Total paid'],
]

function initSimulator() {
  let state = initial()
  let logged = 0
  const buttons = {}

  const act = (name) => {
    state = step(state, name).state
    render()
  }

  // Controls are created once so keyboard focus survives a re-render.
  for (const secs of [1, 5, 10, 30]) {
    $('sim-clock').append(
      h(
        'button',
        { type: 'button', class: 'btn', onclick: () => ((state = advance(state, secs)), render()) },
        `+${secs}s`,
      ),
    )
  }
  for (const g of GROUPS) {
    const list = h('ul', { class: 'acts' })
    for (const [name, help] of g.items) {
      const hintId = `hint-${name}`
      const btn = h(
        'button',
        { type: 'button', class: 'btn act', 'aria-describedby': hintId, onclick: () => act(name) },
        ACTIONS[name].ix,
      )
      const hint = h('span', { class: 'hint small', id: hintId })
      buttons[name] = { btn, hint, help }
      list.append(h('li', {}, btn, hint))
    }
    $('sim-actions').append(h('h4', {}, g.title), list)
  }
  for (const [label, steps] of SCENARIOS) {
    $('sim-scenarios').append(
      h(
        'button',
        {
          type: 'button',
          class: 'btn',
          onclick: () => {
            state = initial()
            for (const s of steps) state = typeof s === 'number' ? advance(state, s) : step(state, s).state
            logged = 0
            $('sim-log').replaceChildren()
            render()
          },
        },
        label,
      ),
    )
  }
  $('sim-reset').addEventListener('click', () => {
    state = initial()
    logged = 0
    $('sim-log').replaceChildren()
    render()
  })

  function render() {
    const s = state
    $('sim-now').textContent = `t=${s.now}s`
    $('sim-status').textContent =
      `Lease status: ${STATUS_GLYPH[s.status]} ${s.status === 'None' ? 'No lease' : s.status}`
    $('sim-hint').textContent = STATUS_HINT[s.status]
    $('sim-deadlines').replaceChildren(...deadlines(s).map((d) => h('li', {}, `${d.label} t=${d.t}s`)))
    $('sim-vin').textContent = s.vinLocked ? '■ Occupied (one lease per VIN hash)' : '□ Free'
    $('sim-flag').textContent = s.immobilized ? '■ Set (a tracker may act on it)' : '□ Clear'
    $('sim-paid').textContent = `${s.paid} / ${TERMS.price}`
    $('sim-title').replaceChildren(
      ...TITLE_SLOTS.map(([key, name, sub]) => {
        const here = s.title === key
        const li = h(
          'li',
          { class: here ? 'here' : '' },
          h('span', { class: 'pin' }, here ? '●' : '○'),
          h('span', {}, name, h('span', { class: 'small muted' }, ` ${sub}`)),
          here ? h('span', { class: 'chip' }, 'here') : '',
        )
        if (here) li.setAttribute('aria-current', 'true')
        return li
      }),
    )
    $('sim-record').replaceChildren(
      ...COUNTERS.map(([k, label]) =>
        h('div', {}, h('dt', {}, label), h('dd', { class: 'mono' }, String(s.record[k]))),
      ),
    )
    for (const [name, b] of Object.entries(buttons)) {
      const r = can(s, name)
      b.btn.setAttribute('aria-disabled', String(!r.ok))
      b.btn.classList.toggle('blocked', !r.ok)
      b.hint.textContent = r.ok ? b.help : `Blocked (${r.error}): ${r.reason}.`
    }
    const log = $('sim-log')
    for (const e of s.log.slice(logged)) {
      log.append(
        h(
          'li',
          { class: e.ok ? '' : 'rejected' },
          h('span', { class: 'mono t' }, `t=${e.t}s`),
          h('span', { class: 'who' }, e.signer),
          h('span', { class: 'mono ix' }, e.ix),
          h('span', { class: 'res' }, `${e.ok ? 'OK' : 'REJECTED'} `, h('span', { class: 'muted' }, e.text)),
        ),
      )
    }
    logged = s.log.length
    const empty = log.querySelector('.log-empty')
    if (s.log.length === 0 && !empty)
      log.append(h('li', { class: 'log-empty muted' }, 'No instructions sent yet. Start with create_lease.'))
    else if (s.log.length > 0 && empty) empty.remove()
  }
  render()
}

/* ---------- Devnet panel ---------- */

const row = (k, v) => h('div', {}, h('dt', {}, k), h('dd', { class: 'mono' }, v))
const skeleton = () => h('div', { class: 'skel', 'aria-label': 'Loading from devnet' }, h('i'), h('i'), h('i'))
const link = (path, text) => h('a', { href: `${EXPLORER}/${path}?cluster=devnet` }, text)

function renderError(target, err, retry) {
  target.replaceChildren(
    h('p', { class: 'err' }, `Could not read devnet: ${err.message || err}`),
    h('button', { type: 'button', class: 'btn', onclick: retry }, 'Retry'),
  )
}

async function loadProgram(signal) {
  const { account } = await getAccountInfo(PROGRAM_ID, { signal })
  return [
    h(
      'dl',
      { class: 'grid' },
      row('program deployed', account?.executable ? 'yes' : 'no'),
      row('loader', account ? account.owner : 'none'),
    ),
    h('p', { class: 'small' }, link(`address/${PROGRAM_ID}`, 'Open in Solana Explorer')),
  ]
}

async function loadConfig(signal) {
  const { account } = await getAccountInfo(CONFIG_PDA, { signal })
  if (!account) throw new Error('The config account does not exist yet. init_config has not been called.')
  if (account.owner !== PROGRAM_ID) throw new Error(`The config account is owned by ${account.owner}, not the program.`)
  const c = decodeConfig(account.data)
  return [
    h(
      'dl',
      { class: 'grid cfg' },
      row('admin', c.admin),
      row('min_period_secs', String(c.minPeriodSecs)),
      row('min_grace_secs', String(c.minGraceSecs)),
      row('max_installments', String(c.maxInstallments)),
      row('offer_ttl_secs', String(c.offerTtlSecs)),
      row('bump', String(c.bump)),
    ),
    h(
      'p',
      { class: 'small muted' },
      `Decoded in this browser from ${CONFIG_SIZE} bytes: 8-byte discriminator, admin, i64, i64, u32, i64, u8 (see state.rs). `,
      link(`address/${CONFIG_PDA}`, 'Open in Solana Explorer'),
    ),
  ]
}

function loadDevnet() {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(new Error('The request timed out after 10 seconds.')), 10000)
  const panels = [
    ['dn-program-body', loadProgram],
    ['dn-config-body', loadConfig],
  ]
  for (const [id] of panels) $(id).replaceChildren(skeleton())
  Promise.all(
    panels.map(async ([id, load]) => {
      try {
        $(id).replaceChildren(...(await load(ctl.signal)))
      } catch (err) {
        renderError($(id), ctl.signal.aborted ? ctl.signal.reason : err, loadDevnet)
      }
    }),
  ).finally(() => {
    clearTimeout(timer)
    $('dn-meta').textContent = `Public RPC, getAccountInfo, base64. Checked ${new Date().toLocaleTimeString()}.`
  })
}

async function loadRun() {
  const box = $('dn-txs')
  const pending = () => box.replaceChildren(h('p', { class: 'empty' }, 'Devnet demo run pending'))
  try {
    const res = await fetch('devnet-run.json')
    if (!res.ok) throw new Error(String(res.status))
    const run = await res.json()
    if (!run.transactions?.length) return pending()
    box.replaceChildren(
      run.runAt ? h('p', { class: 'small muted' }, `Run at ${run.runAt}`) : '',
      h(
        'ol',
        { class: 'txs' },
        ...run.transactions.map((t) =>
          h(
            'li',
            {},
            h('span', {}, t.label),
            link(`tx/${encodeURIComponent(t.signature)}`, `${t.signature.slice(0, 8)}...${t.signature.slice(-8)}`),
          ),
        ),
      ),
    )
  } catch {
    pending()
  }
}

initSimulator()
$('dn-program-id').textContent = PROGRAM_ID
$('dn-config-id').textContent = CONFIG_PDA
loadDevnet()
loadRun()
