import type {
  PoolOptions,
  PoolRunnerInitializer,
  PoolWorker,
} from './vitest-wrapper.js';

type Listener = (arg: any) => void;

/**
 * A Vitest worker (a worker thread or a child process) that can be parked between test runs.
 */
export interface VitestWorkerHandle {
  readonly env: Partial<NodeJS.ProcessEnv>;
  readonly execArgv: string[];
  on(event: string, listener: Listener): void;
  off(event: string, listener: Listener): void;
  send(message: unknown): void;
  /**
   * Forward the output of this worker and `ref` it.
   */
  attach(stdout: NodeJS.WritableStream, stderr: NodeJS.WritableStream): void;
  /**
   * Stop forwarding the output of this worker and `unref` it.
   */
  detach(stdout: NodeJS.WritableStream, stderr: NodeJS.WritableStream): void;
  terminate(): Promise<void>;
}

export type VitestWorkerHandleFactory = (
  options: PoolOptions,
) => VitestWorkerHandle;

interface WorkerResponse {
  __vitest_worker_response__?: boolean;
  type?: string;
  error?: unknown;
}

/**
 * A Vitest pool that keeps (parks) the Vitest pool worker of a project when Vitest stops it,
 * and starts the next test run in that same worker. Vitest normally stops its pool workers after each `vitest.start()`.
 * Use one instance per Vitest project: module caches and configs differ between projects.
 */
export class ReusablePool implements PoolRunnerInitializer {
  #parked?: VitestWorkerHandle;

  constructor(
    public readonly name: string,
    private readonly createHandle: VitestWorkerHandleFactory,
  ) {}

  public createPoolWorker(options: PoolOptions): PoolWorker {
    return new ReusablePoolWorker(this.name, options, this);
  }

  /**
   * Take the parked worker if it was started with the same `env` and `execArgv`, otherwise start a new one.
   */
  public acquire(options: PoolOptions): VitestWorkerHandle {
    const parked = this.#unpark();
    if (
      parked &&
      isEqualEnv(parked.env, options.env) &&
      isEqualArray(parked.execArgv, options.execArgv)
    ) {
      return parked;
    }
    void parked?.terminate();
    return this.createHandle(options);
  }

  public park(handle: VitestWorkerHandle): void {
    void this.#unpark()?.terminate();
    handle.on('exit', this.#onParkedExit);
    handle.on('error', this.#onParkedError);
    this.#parked = handle;
  }

  public async dispose(): Promise<void> {
    await this.#unpark()?.terminate();
  }

  #unpark(): VitestWorkerHandle | undefined {
    const parked = this.#parked;
    this.#parked = undefined;
    parked?.off('exit', this.#onParkedExit);
    parked?.off('error', this.#onParkedError);
    return parked;
  }

  readonly #onParkedExit = () => {
    this.#unpark();
  };

  readonly #onParkedError = () => {
    void this.#unpark()?.terminate();
  };
}

/**
 * Vitest's `PoolWorker` for a {@link ReusablePool}.
 * It parks its worker only after a clean stop: the worker answered Vitest's `stop` request with `stopped` without an error.
 * In all other cases (forced stop, timeout, error, exit) it terminates the worker.
 */
export class ReusablePoolWorker implements PoolWorker {
  #handle?: VitestWorkerHandle;
  readonly #listeners: [string, Listener][] = [];
  #stopRequested = false;
  #stoppedCleanly = false;
  #failed = false;
  readonly #stdout: NodeJS.WritableStream;
  readonly #stderr: NodeJS.WritableStream;

  constructor(
    public readonly name: string,
    private readonly options: PoolOptions,
    private readonly pool: ReusablePool,
  ) {
    this.#stdout = options.project.vitest.logger.outputStream;
    this.#stderr = options.project.vitest.logger.errorStream;
  }

  public on(event: string, listener: Listener): void {
    this.#current.on(event, listener);
    this.#listeners.push([event, listener]);
  }

  public off(event: string, listener: Listener): void {
    this.#current.off(event, listener);
    const index = this.#listeners.findIndex(
      ([e, l]) => e === event && l === listener,
    );
    if (index !== -1) {
      this.#listeners.splice(index, 1);
    }
  }

  public send(message: Parameters<PoolWorker['send']>[0]): void {
    if (message.type === 'stop') {
      this.#stopRequested = true;
    }
    this.#current.send(message);
  }

  public deserialize(data: unknown): unknown {
    return data;
  }

  public start(): Promise<void> {
    if (this.#handle) {
      return Promise.resolve();
    }
    this.#handle = this.pool.acquire(this.options);
    this.#handle.on('message', this.#onMessage);
    this.#handle.on('error', this.#onFailure);
    this.#handle.on('exit', this.#onFailure);
    this.#handle.attach(this.#stdout, this.#stderr);
    return Promise.resolve();
  }

  public async stop(): Promise<void> {
    const handle = this.#current;
    this.#handle = undefined;
    handle.off('message', this.#onMessage);
    handle.off('error', this.#onFailure);
    handle.off('exit', this.#onFailure);
    this.#listeners
      .splice(0)
      .forEach(([event, listener]) => handle.off(event, listener));
    handle.detach(this.#stdout, this.#stderr);
    if (this.#stopRequested && this.#stoppedCleanly && !this.#failed) {
      this.pool.park(handle);
    } else {
      await handle.terminate();
    }
  }

  readonly #onMessage = (message: WorkerResponse) => {
    if (
      this.#stopRequested &&
      message?.__vitest_worker_response__ &&
      message.type === 'stopped'
    ) {
      this.#stoppedCleanly = !message.error;
    }
  };

  readonly #onFailure = () => {
    this.#failed = true;
  };

  get #current(): VitestWorkerHandle {
    if (!this.#handle) {
      throw new Error(
        'The Vitest pool worker was torn down or never started. This is a bug in StrykerJS.',
      );
    }
    return this.#handle;
  }
}

function isEqualEnv(
  a: Partial<NodeJS.ProcessEnv>,
  b: Partial<NodeJS.ProcessEnv>,
): boolean {
  const aKeys = Object.keys(a);
  return (
    aKeys.length === Object.keys(b).length &&
    aKeys.every((key) => a[key] === b[key])
  );
}

function isEqualArray(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}
