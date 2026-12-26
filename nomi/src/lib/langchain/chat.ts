// import { ChatBedrockConverse } from "@langchain/aws";

// export const llm = new ChatBedrockConverse({
//   model: "amazon.nova-lite-v1:0",
//   region: process.env.NOMI_AWS_REGION || process.env.AWS_DEFAULT_REGION,
//   credentials: {
//     accessKeyId: process.env.AWS_ACCESSKEY!,
//     secretAccessKey: process.env.AWS_SECRET_ACCESSKEY!,
//   },
//   maxRetries: 2,
// });

import { ChatGroq } from "@langchain/groq";

export const llm = new ChatGroq({
  model: "openai/gpt-oss-120b",
  apiKey: process.env.GROQ_API_KEY!,
  maxRetries: 2,
});
