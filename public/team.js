const $ = (sel, root = document) => root.querySelector(sel)
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)]

const views = {
  brand: { label: 'Brand & voice', title: 'Brand & voice', tpl: '#tpl-brand' },
  contacts: { label: 'Contacts', title: 'Contacts', tpl: '#tpl-contacts' },
  automation: { label: 'Automatic checks', title: 'Automatic checks', tpl: '#tpl-automation' },
}

let state = null
let savedSnapshot = ''
let view = 'brand'
let agentId = null
let loading = true
let saving = false

function snapshot(data) {
  return JSON.stringify(data)
}

function isDirty() {
  return state && snapshot(state) !== savedSnapshot
}

function setDirtyUi() {
  const dirty = isDirty()
  $('#dirty-pill').hidden = !dirty
  $('#save').disabled = saving || loading || !dirty
}

function showBanner(message, kind = 'error') {
  const el = $('#banner')
  if (!message) {
    el.hidden = true
    el.textContent = ''
    el.classList.remove('banner--info')
    return
  }
  el.hidden = false
  el.textContent = message
  el.classList.toggle('banner--info', kind === 'info')
}

function healthClass(health) {
  const h = String(health || '').toLowerCase()
  if (h === 'ok' || h === 'healthy') return 'pill--ok'
  if (h === 'incomplete' || h === 'degraded' || h === 'error') return 'pill--bad'
  return ''
}

function updateHealthPill() {
  const pill = $('#health-pill')
  if (!state) {
    pill.hidden = true
    return
  }
  pill.hidden = false
  pill.textContent = 'Source · ' + (state.health || 'unknown')
  pill.className = 'pill ' + healthClass(state.health)
}

function validateTemplate(text) {
  return text.includes('{order}') && text.includes('{request}')
}

function validateClient() {
  const minutes = Number(state.intervalMinutes)
  if (!Number.isFinite(minutes) || minutes < 5 || minutes > 1440) {
    return 'Automatic checks must run every 5–1440 minutes.'
  }
  if (!String(state.business || '').trim()) return 'Business name is required.'
  for (const agent of state.agents || []) {
    const template = String(agent.template ?? '')
    if (!validateTemplate(template)) {
      return `Template for “${agent.name || agent.role}” must include {order} and {request}.`
    }
  }
  for (const contact of state.contacts || []) {
    if (!contact.name.trim() || !contact.role.trim() || !contact.email.trim())
      return 'Add a name, role and email for each contact.'
    if (contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) {
      return `Contact “${contact.name || contact.email}” needs a valid email.`
    }
  }
  return ''
}

function normalizeAgent(agent) {
  if (!Object.prototype.hasOwnProperty.call(agent, 'template')) agent.template = ''
  return agent
}

function contactOptions(selected = '') {
  const opts = ['<option value="">— No contact —</option>']
  for (const c of state.contacts || []) {
    if (!c.email) continue
    const sel = c.email === selected ? ' selected' : ''
    const label = c.name ? `${c.name} · ${c.email}` : c.email
    opts.push(`<option value="${escapeAttr(c.email)}"${sel}>${escapeHtml(label)}</option>`)
  }
  return opts.join('')
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function escapeAttr(s) {
  return escapeHtml(s).replace(/'/g, '&#39;')
}

function renderRoster() {
  const list = $('#roster')
  list.replaceChildren()
  for (const agent of state.agents || []) {
    const li = document.createElement('li')
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'roster-btn' + (agent.enabled ? '' : ' roster-btn--paused')
    btn.dataset.agentId = agent.id
    btn.setAttribute('aria-current', agentId === agent.id ? 'page' : 'false')
    const name = document.createElement('span')
    name.className = 'roster-btn__name'
    name.textContent = agent.name || agent.role || 'Agent'
    const meta = document.createElement('span')
    meta.className = 'roster-btn__meta'
    meta.textContent = agent.enabled ? agent.role || 'Active' : 'Paused · ' + (agent.role || 'Role')
    btn.append(name, meta)
    btn.addEventListener('click', () => {
      view = 'agent'
      agentId = agent.id
      render()
    })
    li.append(btn)
    list.append(li)
  }
}

function bindBrand(panel) {
  const fields = ['business', 'voice', 'signature', 'rules']
  for (const key of fields) {
    const input = panel.querySelector(`[name="${key}"]`)
    if (!input) continue
    input.value = state[key] ?? ''
    input.addEventListener('input', () => {
      state[key] = input.value
      setDirtyUi()
    })
  }
}

function renderContactsRows(panel) {
  const body = $('#contacts-body', panel)
  body.replaceChildren()
  state.contacts = state.contacts || []
  state.contacts.forEach((row, index) => {
    const tr = document.createElement('tr')
    tr.innerHTML = `
      <td><input type="text" data-field="name" aria-label="Contact name" maxlength="120" value="${escapeAttr(row.name || '')}" /></td>
      <td><input type="email" data-field="email" aria-label="Contact email" maxlength="200" value="${escapeAttr(row.email || '')}" /></td>
      <td><input type="text" data-field="role" aria-label="Contact role" maxlength="120" value="${escapeAttr(row.role || '')}" /></td>
      <td><button type="button" class="btn btn--danger" data-remove>Remove</button></td>`
    $$('input', tr).forEach((input) => {
      input.addEventListener('input', () => {
        if (input.dataset.field === 'email' && row.email) {
          for (const agent of state.agents)
            if (agent.contact === row.email) agent.contact = input.value
        }
        row[input.dataset.field] = input.value
        if (input.dataset.field === 'email') refreshAgentContactSelects()
        setDirtyUi()
      })
    })
    $('[data-remove]', tr).addEventListener('click', () => {
      state.contacts.splice(index, 1)
      const emails = new Set(state.contacts.map((c) => c.email).filter(Boolean))
      for (const agent of state.agents) {
        if (agent.contact && !emails.has(agent.contact)) agent.contact = ''
      }
      renderContactsRows(panel)
      refreshAgentContactSelects()
      setDirtyUi()
    })
    body.append(tr)
  })
}

function bindContacts(panel) {
  renderContactsRows(panel)
  $('#add-contact', panel).addEventListener('click', () => {
    state.contacts.push({ name: '', email: '', role: '' })
    renderContactsRows(panel)
    setDirtyUi()
  })
}

function bindAutomation(panel) {
  const input = $('[name="intervalMinutes"]', panel)
  input.value = state.intervalMinutes ?? 60
  input.addEventListener('input', () => {
    state.intervalMinutes = Number(input.value)
    setDirtyUi()
  })
  $('#meta-source', panel).textContent = state.source || '—'
  $('#meta-health', panel).textContent = state.health || '—'
  $('#meta-revision', panel).textContent = state.revision != null ? String(state.revision) : '—'
}

function refreshAgentContactSelects() {
  const select = document.querySelector('#panel [name="contact"]')
  if (!select || agentId == null) return
  const agent = state.agents.find((a) => a.id === agentId)
  if (!agent) return
  const current = agent.contact || ''
  select.innerHTML = contactOptions(current)
}

function bindAgent(panel) {
  const agent = state.agents.find((a) => a.id === agentId)
  if (!agent) {
    panel.textContent = 'This agent is no longer on the team.'
    return
  }
  normalizeAgent(agent)
  if (agent.id === 'sales' || agent.id === 'finance')
    panel.querySelector('select').closest('label').hidden = true
  $('#agent-role', panel).textContent = agent.role || '—'
  const map = {
    enabled: (el) => {
      el.checked = !!agent.enabled
      el.addEventListener('change', () => {
        agent.enabled = el.checked
        renderRoster()
        setDirtyUi()
      })
    },
    name: (el) => {
      el.value = agent.name || ''
      el.addEventListener('input', () => {
        agent.name = el.value
        renderRoster()
        setDirtyUi()
      })
    },
    contact: (el) => {
      el.innerHTML = contactOptions(agent.contact || '')
      el.addEventListener('change', () => {
        agent.contact = el.value
        setDirtyUi()
      })
    },
    instructions: (el) => {
      el.value = agent.instructions || ''
      el.addEventListener('input', () => {
        agent.instructions = el.value
        setDirtyUi()
      })
    },
    memory: (el) => {
      el.value = agent.memory || ''
      el.addEventListener('input', () => {
        agent.memory = el.value
        setDirtyUi()
      })
    },
    template: (el) => {
      el.value = agent.template || ''
      el.addEventListener('input', () => {
        agent.template = el.value
        setDirtyUi()
      })
    },
  }
  for (const [name, bind] of Object.entries(map)) {
    const el = panel.querySelector(`[name="${name}"]`)
    if (el) bind(el)
  }
}

function renderPanel() {
  const panel = $('#panel')
  panel.replaceChildren()
  if (!state) {
    panel.textContent = 'Loading team settings…'
    return
  }

  if (view === 'agent') {
    const agent = state.agents.find((a) => a.id === agentId)
    $('#view-label').textContent = 'Team member'
    $('#page-title').textContent = agent ? agent.name || agent.role : 'Agent'
    panel.append(document.importNode($('#tpl-agent').content, true))
    bindAgent(panel)
    $$('.nav-btn').forEach((b) => b.setAttribute('aria-current', 'false'))
    return
  }

  const conf = views[view]
  $('#view-label').textContent = conf.label
  $('#page-title').textContent = conf.title
  const fragment = document.importNode($(conf.tpl).content, true)
  panel.append(fragment)
  if (view === 'brand') bindBrand(panel)
  if (view === 'contacts') bindContacts(panel)
  if (view === 'automation') bindAutomation(panel)
}

function render() {
  renderRoster()
  $$('.nav-btn').forEach((btn) => {
    btn.setAttribute('aria-current', view === btn.dataset.view ? 'page' : 'false')
  })
  renderPanel()
  updateHealthPill()
  setDirtyUi()
}

async function load() {
  loading = true
  setDirtyUi()
  showBanner('')
  try {
    const res = await fetch('/api/team', { headers: { Accept: 'application/json' } })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'Could not load team settings.')
    state = data
    state.contacts = state.contacts || []
    state.agents = (state.agents || []).map(normalizeAgent)
    savedSnapshot = snapshot(state)
    if (agentId && !state.agents.some((a) => a.id === agentId)) {
      agentId = null
      view = 'brand'
    }
  } catch (err) {
    showBanner(err.message || 'Could not load team settings.')
    state = state || {
      revision: 0,
      business: '',
      voice: '',
      signature: '',
      rules: '',
      contacts: [],
      agents: [],
      intervalMinutes: 60,
      source: '',
      health: 'unknown',
    }
  } finally {
    loading = false
    render()
  }
}

async function save() {
  if (!state || saving) return
  const problem = validateClient()
  if (problem) {
    showBanner(problem)
    return
  }
  saving = true
  setDirtyUi()
  showBanner('Saving…', 'info')
  try {
    const res = await fetch('/api/team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: snapshot(state),
    })
    const data = await res.json()
    if (!res.ok || data.error) throw new Error(data.error || 'Save failed.')
    state = data
    state.contacts = state.contacts || []
    state.agents = (state.agents || []).map(normalizeAgent)
    savedSnapshot = snapshot(state)
    showBanner('')
  } catch (err) {
    showBanner(err.message || 'Could not save changes.')
  } finally {
    saving = false
    render()
  }
}

function initNav() {
  $$('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      view = btn.dataset.view
      agentId = null
      showBanner('')
      render()
    })
  })
  $('#save').addEventListener('click', save)
  window.addEventListener('beforeunload', (e) => {
    if (isDirty()) {
      e.preventDefault()
      e.returnValue = ''
    }
  })
}

initNav()
load()
