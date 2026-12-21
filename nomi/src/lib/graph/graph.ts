import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { builder } from "./builder";

let compiledGraphPromise: Promise<ReturnType<typeof builder.compile>> | null =
  null;

export function getCompiledGraph() {
  if (!compiledGraphPromise) {
    compiledGraphPromise = (async () => {
      const checkpointer = PostgresSaver.fromConnString(
        process.env.DATABASE_URL!,
      );

      // Setup executes schema DDL. Running it in every serverless cold start
      // adds latency and can race with another production instance. Production
      // tables are persistent and already migrated; keep setup available for
      // local development or an explicit one-off migration.
      if (
        process.env.NODE_ENV !== "production" ||
        process.env.LANGGRAPH_SETUP === "true"
      )
        await checkpointer.setup();

      return builder.compile({
        checkpointer,
      });
    })().catch((error) => {
      compiledGraphPromise = null;
      throw error;
    });
  }

  return compiledGraphPromise;
}
