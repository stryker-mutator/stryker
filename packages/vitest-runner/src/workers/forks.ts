import type * as VitestWorkerModule from 'vitest/worker';

// Adapted from Vitest's forks worker (packages/vitest/src/runtime/workers/init-forks.ts),
// but it starts listening again after teardown, so the worker can run the next test run.
// https://github.com/vitest-dev/vitest/blob/v4.1.12/packages/vitest/src/runtime/workers/init-forks.ts

if (!process.send) {
  throw new Error('Expected worker to be run in node:child_process');
}
// Store globals in case tests overwrite them
const processExit = process.exit.bind(process);
const processSend = process.send.bind(process);
const processOn = process.on.bind(process);
const processOff = process.off.bind(process);
const processRemoveAllListeners = process.removeAllListeners.bind(process);

// Prevent loops where the worker sends a message to a closed parent, errors, and sends that error
processOn('error', (error: NodeJS.ErrnoException) => {
  if (error?.code === 'ERR_IPC_CHANNEL_CLOSED' || error?.code === 'EPIPE') {
    processExit(1);
  }
});

const { init, runBaseTests, setupEnvironment } = (await import(
  process.argv[2]
)) as typeof VitestWorkerModule;

async function executeTests(
  method: 'run' | 'collect',
  ...args: Parameters<typeof runBaseTests> extends [unknown, ...infer Rest]
    ? Rest
    : never
) {
  try {
    await runBaseTests(method, ...args);
  } finally {
    process.exit = processExit;
  }
}

function listen() {
  init({
    post: (response) => processSend(response),
    on: (callback) => processOn('message', callback),
    off: (callback) => processOff('message', callback),
    teardown: () => {
      processRemoveAllListeners('message');
      listen();
    },
    runTests: (state, traces) => executeTests('run', state, traces),
    collectTests: (state, traces) => executeTests('collect', state, traces),
    setup: setupEnvironment,
  });
}

listen();
