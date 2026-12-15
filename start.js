// Always initialise the Microsoft OpenTelemetry Distro before anything else
const { useMicrosoftOpenTelemetry } = require('@microsoft/opentelemetry')

if (process.env.APPINSIGHTS_DISABLE !== 'true' && process.env.APPINSIGHTS_INSTRUMENTATIONKEY !== '') {
  // Set service name via env (read by the distro's env resource detector) rather than the
  // `resource` option, which throws in @microsoft/opentelemetry 1.5.0 (Object.assign on ResourceImpl)
  // The name is read from package.json because npm_package_name only exists when the app is started with `npm start`,
  // and the Docker image starts it with `node start.js`
  if (!process.env.OTEL_SERVICE_NAME) {
    // eslint-disable-next-line n/global-require
    process.env.OTEL_SERVICE_NAME = require('./package.json').name
  }
  useMicrosoftOpenTelemetry({
    // Without this the distro prints every span/log/metric to stdout when no Azure Monitor connection string is set
    enableConsoleExporters: false,
    azureMonitor: {
      azureMonitorExporterOptions: {
        connectionString: process.env.APPLICATIONINSIGHTS_CONNECTION_STRING,
      },
    },
  })
}

const throng = require('throng')
const { readFileSync, unlink, writeFileSync } = require('fs')
const { join } = require('path')
const logger = require('./common/logging/logger')
const { start: _start } = require('./server')

const pidFile = join(__dirname, '/.start.pid')
const fileOptions = { encoding: 'utf-8' }
let pid

/**
 * Throng is a wrapper around node cluster
 * https://github.com/hunterloftis/throng
 */
function start() {
  throng({
    workers: process.env.NODE_WORKER_COUNT || 1,
    master: startMaster,
    start: startWorker,
  })
}

/**
 * Start master process
 */
function startMaster() {
  logger.info(`Master started. PID: ${process.pid}`)
  process.on('SIGINT', () => {
    logger.info(`Master exiting`)
    process.exit()
  })
}

/**
 * Start cluster worker. Log start and exit
 * @param  {Number} workerId
 */
function startWorker(workerId) {
  _start().then(() => {
    logger.info(`Started worker ${workerId}, PID: ${process.pid}`)
  })

  process.on('SIGINT', () => {
    logger.info(`Worker ${workerId} exiting...`)
    process.exit()
  })
}

/**
 * Make sure all child processes are cleaned up
 */
function onInterrupt() {
  pid = readFileSync(pidFile, fileOptions)
  unlink(pidFile, err => {
    if (err) throw err
    logger.info('File successfully deleted')
  })
  process.kill(pid, 'SIGTERM')
  process.exit()
}

/**
 * Keep track of processes, and clean up on SIGINT
 */
function monitor() {
  writeFileSync(pidFile, process.pid.toString(), fileOptions)
  process.on('SIGINT', onInterrupt)
}

monitor()

start()
