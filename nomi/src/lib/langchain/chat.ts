import { ChatBedrockConverse } from "@langchain/aws";

import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { monitor, setting } from "./usage";
const maxTokens = setting("NOMI_MAX_OUTPUT_TOKENS", 4096);
if (!Number.isSafeInteger(maxTokens))
  throw Error("Expected integer NOMI_MAX_OUTPUT_TOKENS");
const client = new BedrockRuntimeClient({
  maxAttempts: 1,
  region:
    process.env.NOMI_AWS_REGION ||
    process.env.AWS_DEFAULT_REGION ||
    "us-east-1",
  credentials: {
    accessKeyId: process.env.AWS_ACCESSKEY!,
    secretAccessKey: process.env.AWS_SECRET_ACCESSKEY!,
  },
});
monitor(client);
export const llm = new ChatBedrockConverse({
  client,
  model: "openai.gpt-oss-120b-1:0",
  maxTokens,
  maxRetries: 0,
});
