import process from 'node:process'
import dotenv from 'dotenv'
import { checkGateway, gatewayConnectionConfig } from './sms-worker.js'

if (process.env.SMS_WORKER_ENV_FILE) {
  const result = dotenv.config({ path: process.env.SMS_WORKER_ENV_FILE, quiet: true })
  if (result.error) {
    console.error('Cannot read the SMS worker environment file:', result.error.message)
    process.exitCode = 1
  }
}

if (!process.exitCode) {
  try {
    await checkGateway(gatewayConnectionConfig(process.env))
    console.log('Gateway reachable and authenticated. Read-only check; no SMS sent.')
  } catch (error) {
    console.error('Gateway check failed:', error.message)
    process.exitCode = 1
  }
}
