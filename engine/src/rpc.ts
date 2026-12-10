import { Encoder, decodeMultiStream } from "@msgpack/msgpack";
import { z } from "zod";

const Message = z.union([
  z.tuple([z.literal(0), z.number().int(), z.string(), z.array(z.unknown())]),
  z.tuple([z.literal(2), z.string(), z.array(z.unknown())]),
]);

export type RpcHandlers = {
  request(method: string, params: unknown[]): unknown;
  notification(method: string, params: unknown[]): unknown;
};

export function createRpc(input: NodeJS.ReadableStream, output: NodeJS.WritableStream) {
  const encoder = new Encoder();
  const write = (message: unknown[]) => output.write(encoder.encode(message));
  return {
    notify(method: string, params: unknown[]) {
      write([2, method, params]);
    },
    async serve(handlers: RpcHandlers) {
      for await (const raw of decodeMultiStream(input)) {
        const message = Message.parse(raw);
        if (message[0] === 2) {
          await handlers.notification(message[1], message[2]);
          continue;
        }
        const [, id, method, params] = message;
        try {
          write([1, id, null, (await handlers.request(method, params)) ?? null]);
        } catch (error) {
          write([1, id, error instanceof Error ? error.message : String(error), null]);
        }
      }
    },
  };
}
