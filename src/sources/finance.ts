import { reader } from './http.ts'
import { readInvoices, QBO_PRODUCTION_ORIGIN, QBO_SANDBOX_ORIGIN } from './quickbooks.ts'
import { readDeposits, BREX_API_ORIGIN } from './brex.ts'
import { quickbooksToken } from './intuit-auth.ts'

export async function financeInputs(env: NodeJS.ProcessEnv, transport: typeof fetch = fetch) {
  const { QBO_REALM_ID: realm, BREX_ACCOUNT_ID: account, BREX_TOKEN: token } = env
  if (!realm || !account || !token) throw Error('Missing finance configuration')
  const deadline = AbortSignal.timeout(90000)
  const request: typeof fetch = (url, init) =>
    transport(url, {
      ...init,
      signal: init?.signal ? AbortSignal.any([deadline, init.signal]) : deadline,
    })
  const sandbox = env.QBO_SANDBOX === '1'
  const access = await quickbooksToken(env, request)
  const books = reader(
    sandbox ? QBO_SANDBOX_ORIGIN : QBO_PRODUCTION_ORIGIN,
    { Authorization: 'Bearer ' + access, Accept: 'application/json' },
    request,
  )
  const cash = reader(
    BREX_API_ORIGIN,
    { Authorization: 'Bearer ' + token, Accept: 'application/json' },
    request,
  )
  const invoices = await readInvoices(books, realm, sandbox)
  const since =
    invoices
      .filter((i) => i.balance > 0)
      .map((i) => i.issued)
      .sort()[0] ?? new Date().toISOString().slice(0, 10)
  const deposits = await readDeposits(cash, account, since)
  return { invoices, deposits }
}
