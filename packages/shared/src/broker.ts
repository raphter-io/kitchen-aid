import { Connection } from "rabbitmq-client";

export const EVENTS_EXCHANGE = "events";

/** Opens a connection that reconnects on its own. */
export function connectBroker(url: string, onError: (error: unknown) => void): Connection {
  const connection = new Connection(url);
  connection.on("error", onError);
  return connection;
}
