import { AsyncLocalStorage } from "node:async_hooks";
import type {
  BedrockRuntimeClient,
  ConverseCommandInput,
  ConverseStreamOutput,
  TokenUsage,
} from "@aws-sdk/client-bedrock-runtime";
import { pool } from "../db/pool";

export function setting(name: string, fallback: number) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isFinite(value) || value <= 0) throw Error("Invalid " + name);
  return value;
}
const inputRate = setting("NOMI_INPUT_USD_PER_MILLION", 0.15);
const outputRate = setting("NOMI_OUTPUT_USD_PER_MILLION", 0.6);
const cost = (input: number, output: number) =>
  (input * inputRate + output * outputRate) / 1e6;
const counters = () => ({
  calls: 0,
  inputTokens: 0,
  outputTokens: 0,
  missingUsage: 0,
  estimatedUSD: 0,
  blocked: 0,
});
const turns = new AsyncLocalStorage<ReturnType<typeof counters>>();
export async function measureTurn<T>(fn: () => Promise<T>) {
  const start = Date.now(),
    stats = counters();
  try {
    return await turns.run(stats, fn);
  } finally {
    console.info("nomi.bedrock", { ...stats, latencyMs: Date.now() - start });
  }
}

// Reserve atomically across workers. Keep the reservation if usage is unavailable
// (including a stream cut short after AWS accepted the request).
export async function reserve(usd: number) {
  if (process.env.NOMI_MONTHLY_USD === undefined) return;
  const limit = setting("NOMI_MONTHLY_USD", 0);
  const month = new Date().toISOString().slice(0, 7);
  const result = await pool.query(
    `INSERT INTO public.nomi_model_spend AS s(month,usd)
 SELECT $1,$2::numeric WHERE $2::numeric <= $3::numeric
 ON CONFLICT(month) DO UPDATE SET usd=s.usd+excluded.usd
 WHERE s.usd+excluded.usd <= $3::numeric RETURNING month`,
    [month, usd, limit],
  );
  if (!result.rowCount) {
    const stats = turns.getStore();
    if (stats) stats.blocked++;
    throw Error("Monthly inference budget reached");
  }
  return async (actual: number) => {
    await pool
      .query(
        "UPDATE public.nomi_model_spend SET usd=usd+$2::numeric WHERE month=$1",
        [month, actual - usd],
      )
      .catch(() => console.warn("Inference reservation retained"));
  };
}

export function monitor(client: BedrockRuntimeClient) {
  client.middlewareStack.add(
    (next) => async (args) => {
      const request = args.input as ConverseCommandInput;
      const effort = process.env.NOMI_REASONING_EFFORT;
      if (effort) {
        if (!["low", "medium", "high"].includes(effort))
          throw Error("Invalid reasoning effort");
        request.additionalModelRequestFields = {
          ...(request.additionalModelRequestFields as
            Record<string, string> | undefined),
          reasoning_effort: effort,
        };
      }
      const settle = await reserve(
        cost(
          Buffer.byteLength(JSON.stringify(request)) + 512,
          request.inferenceConfig?.maxTokens ?? 4096,
        ),
      );
      const stats = turns.getStore();
      if (stats) {
        stats.calls++;
        stats.missingUsage++;
      }
      let recorded = false;
      async function record(usage?: TokenUsage) {
        if (
          recorded ||
          usage?.inputTokens == null ||
          usage.outputTokens == null
        )
          return;
        recorded = true;
        const actual = cost(usage.inputTokens, usage.outputTokens);
        if (stats) {
          stats.inputTokens += usage.inputTokens;
          stats.outputTokens += usage.outputTokens;
          stats.estimatedUSD += actual;
          stats.missingUsage--;
        }
        await settle?.(actual);
      }
      const result = await next(args);
      const out = result.output as {
        usage?: TokenUsage;
        stream?: AsyncIterable<ConverseStreamOutput>;
      };
      await record(out.usage);
      const stream = out.stream;
      if (stream)
        out.stream = (async function* () {
          for await (const event of stream) {
            await record(event.metadata?.usage);
            yield event;
          }
        })();
      return result;
    },
    { step: "initialize", name: "nomiUsage" },
  );
}
