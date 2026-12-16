import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createDurableApp } from '../durable/app.ts'
import { createApprovalTicket } from '../durable/governance.ts'

const app = await createDurableApp({ stateDir: mkdtempSync(join(tmpdir(), 'pi-dbg-')) })
const ticket = await createApprovalTicket(app.harness, app.root.id, 'T-001', {
  tool: 'write_file',
  inputSummary: 'x',
})
console.log('TICKET=' + JSON.stringify(ticket))
const snapshot = await app.harness.snapshot(
  (await import('../durable/governance.ts')).ApprovalDoc,
  app.root.id,
  'T-001',
  BACKGROUND_CONTEXT,
)
console.log('SNAPSHOT=' + JSON.stringify(snapshot))
await app.close()
