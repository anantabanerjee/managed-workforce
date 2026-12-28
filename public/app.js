const $ = (selector) => document.querySelector(selector)
const tabs = { needs_review: 'Needs you', waiting: 'Waiting', completed: 'Completed' }
const caption = (row) =>
  [row.title, row.id.includes(':') ? '' : '#' + row.id, row.agent].filter(Boolean).join(' · ')
const priority = ['No shipment found', 'Quantities differ', 'Tracking is missing']
const rank = (row) =>
  row.blocked
    ? -1
    : priority.includes(row.issue)
      ? priority.indexOf(row.issue)
      : row.id.startsWith('stock:')
        ? 3
        : 4
let state,
  tab = 'needs_review',
  expanded = false,
  sequence = 0
const modal = $('dialog')
function el(tag, text, cls = '') {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = cls
  return node
}
function button(text, fn, cls = '') {
  const b = el('button', text, cls)
  b.type = 'button'
  b.onclick = fn
  return b
}
function render() {
  const ok = state.health === 'ok'
  const count = (status) => state.cases.filter((row) => row.status === status).length
  $('#business').textContent = state.business + (state.demo ? ' · Demo' : '')
  $('#demo').hidden = !state.demo
  $('#date').textContent = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })
  const n = count('needs_review')
  $('#brief').textContent = !ok
    ? 'I couldn’t verify the latest records.'
    : n
      ? 'I checked ' +
        state.checked +
        ' records. ' +
        (n === 1 ? 'One needs' : n + ' need') +
        ' your attention.'
      : 'Nothing needs your attention right now.'
  $('#alert').textContent = ok
    ? state.coverage || ''
    : 'Check paused. These records may be outdated. I’ll retry automatically.'
  $('#last').textContent = state.checkedAt
    ? 'Last checked at ' +
      new Date(state.checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) +
      ' · Checking automatically'
    : 'Waiting for the first successful check'
  $('nav').replaceChildren()
  for (const [key, name] of Object.entries(tabs)) {
    const b = button(name, () => {
      tab = key
      expanded = false
      render()
    })
    b.setAttribute('aria-pressed', key === tab)
    b.append(el('span', count(key)))
    $('nav').append(b)
  }
  const rows = state.cases
    .filter((row) => row.status === tab)
    .sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))
  $('#list').replaceChildren()
  if (!rows.length)
    $('#list').append(
      el(
        'p',
        !ok
          ? 'Waiting for fresh records.'
          : tab === 'needs_review'
            ? 'I’ll keep checking for changes.'
            : 'No items here yet.',
      ),
    )
  for (const row of rows.slice(0, expanded ? rows.length : 3)) {
    const card = el('article', ''),
      text = el('div', '')
    text.append(
      el('small', caption(row)),
      el('h3', tab === 'completed' ? 'Resolved' : row.issue),
      el('p', row.reason || row.summary),
    )
    const b = button(
      tab === 'needs_review' ? 'Review' : 'Details',
      () => openCase(row),
      tab === 'needs_review' ? 'primary' : '',
    )
    b.disabled = !ok
    card.append(text, b)
    $('#list').append(card)
  }
  $('#more').hidden = expanded || rows.length <= 3
  $('#more').textContent = 'Show all ' + rows.length
}
function openCase(row) {
  const review = row.status === 'needs_review',
    done = row.status === 'completed'
  $('#error').textContent = ''
  $('#label').textContent = caption(row)
  $('#heading').textContent = done ? 'Resolved' : row.issue
  $('#why').textContent = row.reason || row.summary
  $('#facts').replaceChildren(...row.evidence.map((s) => el('li', s)))
  $('label').textContent = row.recipient ? 'Draft for ' + row.recipient : 'Message draft'
  $('#draft').value = row.draft
  $('#draft').readOnly = !review
  $('#draft').hidden = $('label').hidden = done || !!row.blocked
  $('#note').textContent = row.blocked
    ? 'Compare the records in QuickBooks and Brex. No reminder can be approved.'
    : done
      ? 'Verified against the latest records.'
      : 'Nothing is sent automatically.'
  const act = (action) =>
    request('/api/decision', {
      id: row.id,
      revision: row.revision,
      action,
      draft: $('#draft').value,
    })
  const actions = $('#actions')
  actions.replaceChildren()
  if (review && row.blocked) {
    $('#review').onsubmit = (e) => e.preventDefault()
    actions.append(
      button('Review tomorrow', () => act('defer'), 'primary'),
      button('Flag a mistake', () => act('flag')),
    )
  } else if (review) {
    if (state.ai && !row.id.startsWith('finance:'))
      actions.append(
        button('Suggest wording', async (e) => {
          const b = e.currentTarget,
            original = $('#draft').value
          b.disabled = true
          try {
            const res = await fetch('/api/suggest', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: row.id, revision: row.revision }),
            })
            const result = await res.json()
            if (!res.ok) throw Error(result.error)
            if (b.isConnected && $('#draft').value === original) $('#draft').value = result.draft
          } catch (error) {
            if (b.isConnected) $('#error').textContent = error.message
          } finally {
            b.disabled = false
          }
        }),
      )
    const approve = el('button', 'Approve draft', 'primary')
    $('#review').onsubmit = (e) => {
      e.preventDefault()
      act('approve')
    }
    actions.append(
      approve,
      button('Tomorrow', () => act('defer')),
      button('Flag a mistake', () => act('flag')),
    )
  } else if (!done && !row.paused) {
    if (row.reason.startsWith('Draft approved'))
      actions.append(
        button(
          'Copy draft',
          async (e) => {
            try {
              await navigator.clipboard.writeText(row.draft)
              e.target.textContent = 'Copied'
            } catch {
              $('#draft').select()
              $('#error').textContent = 'Select and copy the text above.'
            }
          },
          'primary',
        ),
      )
    actions.append(button('Review again', () => act('reopen')))
  }
  if (!modal.open) modal.showModal()
}
async function request(url = '/api/today', body) {
  const seq = ++sequence
  try {
    const res = await fetch(
      url,
      body
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        : {},
    )
    const data = await res.json()
    if (seq !== sequence) return
    if (!res.ok) throw Error(data.error)
    const changed =
      !state ||
      state.health !== data.health ||
      state.checkedAt !== data.checkedAt ||
      body ||
      $('#alert').textContent
    state = data
    if (changed) render()
    if (body?.action === 'approve') openCase(state.cases.find((c) => c.id === body.id))
    else if (body) modal.close()
  } catch (e) {
    const message =
      e instanceof TypeError ? 'Connection lost. Reconnecting automatically.' : e.message
    $(modal.open ? '#error' : '#alert').textContent = message
    if (!modal.open) $('#last').textContent = 'Checks unavailable'
  }
}
$('#close').onclick = () => modal.close()
modal.onclose = () => request()
$('#more').onclick = () => {
  expanded = true
  render()
}
$('#settle').onclick = () => request('/api/demo', { action: 'settle' })
$('#track').onclick = () => request('/api/demo', { action: 'tracking' })
$('#reset').onclick = () => {
  if (confirm('Clear demo decisions and start over?')) {
    tab = 'needs_review'
    request('/api/demo', { action: 'reset' })
  }
}
request()
setInterval(() => {
  if (!modal.open && !document.hidden) request()
}, 15000)
