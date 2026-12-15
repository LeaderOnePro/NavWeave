/**
 * NavWeave Local Host: a loopback-only HTTP bridge that exposes the
 * dry-run/read-only mavctl surface to the browser through the Vite dev
 * proxy. It never opens MAVLink and never starts a daemon/SITL.
 */
import { createServer, type Server } from "node:http";

import {
  assertLoopbackBindHost,
  DEFAULT_LOCAL_HOST,
  DEFAULT_LOCAL_HOST_PORT,
} from "./config";
import {
  createMavctlRunner,
  type MavctlRunner,
  type MavctlRunnerOptions,
} from "./mavctlRunner";
import { createRequestHandler } from "./router";

export interface LocalHostOptions extends MavctlRunnerOptions {
  /** Bind address. Only 127.0.0.1 or ::1 are accepted. */
  readonly host?: string;
  /** Bind port. 0 selects an ephemeral port (tests). */
  readonly port?: number;
}

export interface RunningLocalHost {
  readonly host: string;
  readonly port: number;
  readonly url: string;
  readonly server: Server;
  close(): Promise<void>;
}

export interface LocalHostServer {
  readonly server: Server;
  readonly host: string;
  readonly runner: MavctlRunner;
}

export function createLocalHostServer(
  options: LocalHostOptions = {},
): LocalHostServer {
  const host = options.host ?? DEFAULT_LOCAL_HOST;
  assertLoopbackBindHost(host);
  const runner = createMavctlRunner(options);
  const server = createServer(createRequestHandler({ host, runner }));
  return { server, host, runner };
}

export async function startLocalHost(
  options: LocalHostOptions = {},
): Promise<RunningLocalHost> {
  const { server, host } = createLocalHostServer(options);
  const requestedPort = options.port ?? DEFAULT_LOCAL_HOST_PORT;
  if (
    !Number.isInteger(requestedPort) ||
    requestedPort < 0 ||
    requestedPort > 65535
  ) {
    throw new Error(`invalid Local Host port: ${requestedPort}`);
  }

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = (): void => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(requestedPort, host);
  });

  const address = server.address();
  const port =
    typeof address === "object" && address !== null
      ? address.port
      : requestedPort;

  let closed = false;
  return {
    host,
    port,
    url: `http://${formatHostForUrl(host)}:${port}`,
    server,
    close: (): Promise<void> => {
      if (closed) {
        return Promise.resolve();
      }
      closed = true;
      return new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error !== undefined) {
            reject(error);
            return;
          }
          resolve();
        });
        server.closeAllConnections();
      });
    },
  };
}

function formatHostForUrl(host: string): string {
  return host.includes(":") ? `[${host}]` : host;
}
